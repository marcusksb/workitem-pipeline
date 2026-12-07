import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

import concurrent_write

BIN = Path(__file__).parent / "skills/workitem-pipeline/bin"
RUN_ITEMS = Path(__file__).parent / "skills/workitem-pipeline/watch/run-items"


class RunItemsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name, "ws")
        self.file = self.root / "T-1-a/workitem.md"
        self.file.parent.mkdir(parents=True)

    def tearDown(self):
        self.tmp.cleanup()

    def test_blocking_an_item_keeps_a_concurrent_write(self):
        self.file.write_text("---\ntitle: t\nagent_status: ok\nhandler_attempts: 3\n---\nbody\n")
        # The first read decides, the second is the write's own read.
        env = {**concurrent_write.env(self.tmp.name, self.file, "pr_state: open", after=2),
               "WORKITEM_STAGE": "build", "WORKITEM_DIR_ROOT": str(self.root), "WORKITEM_MOVE": str(BIN / "workitem-move")}
        items = json.dumps([{"dir": "T-1-a", "agent_status": "ok"}])
        subprocess.run(["python3", str(RUN_ITEMS)], input=items, text=True, env=env, check=True)
        self.assertEqual(
            self.file.read_text(),
            "---\ntitle: t\nagent_status: blocked: max attempts reached in stage build\nhandler_attempts: 3\npr_state: open\n---\nbody\n",
        )
        self.assertEqual(sorted(p.name for p in self.file.parent.iterdir()), ["workitem.md"])

    def run_items(self, frontmatter, *args):
        """Runs the watcher once over the item with a stub handler launcher; returns the file's text."""
        self.file.write_text(f"---\ntitle: t\nagent_status: ok\n{frontmatter}---\nbody\n")
        bin_dir = Path(self.tmp.name, "bin")
        bin_dir.mkdir(exist_ok=True)
        (bin_dir / "workitem-move").write_text("")
        (bin_dir / "workitem-run-item").write_text("#!/bin/sh\nexit 0\n")
        (bin_dir / "workitem-run-item").chmod(0o755)
        for helper in BIN.glob("workitem_*.py"):
            (bin_dir / helper.name).write_text(helper.read_text())
        env = {**os.environ, "WORKITEM_STAGE": "build", "WORKITEM_DIR_ROOT": str(self.root),
               "WORKITEM_MOVE": str(bin_dir / "workitem-move")}
        items = json.dumps([{"dir": "T-1-a", "agent_status": "ok"}])
        subprocess.run(["python3", str(RUN_ITEMS), *args], input=items, text=True, env=env, check=True)
        return self.file.read_text()

    def test_progress_since_the_last_start_starts_the_attempts_over(self):
        text = self.run_items("handler_attempts: 3\nhandler_progress: 0\nself_review_round: 1\n",
                              "--progress", "self_review_round")
        self.assertIn("handler_attempts: 1\n", text)
        self.assertIn("handler_progress: 1\n", text)
        self.assertIn("agent_status: ok\n", text)

    def test_no_progress_still_blocks_at_the_cap(self):
        text = self.run_items("handler_attempts: 3\nhandler_progress: 1\nself_review_round: 1\n",
                              "--progress", "self_review_round")
        self.assertIn("agent_status: blocked: max attempts reached in stage build", text)

    def test_a_missing_progress_field_matches_a_missing_record(self):
        text = self.run_items("handler_attempts: 3\n", "--progress", "self_review_round")
        self.assertIn("agent_status: blocked: max attempts reached in stage build", text)

    def test_without_progress_the_cap_applies(self):
        text = self.run_items("handler_attempts: 3\nself_review_round: 1\n")
        self.assertIn("agent_status: blocked: max attempts reached in stage build", text)

    def test_a_start_records_the_progress_value(self):
        text = self.run_items("self_review_round: 2\n", "--progress", "self_review_round")
        self.assertIn("handler_attempts: 1\n", text)
        self.assertIn("handler_progress: 2\n", text)

    def test_a_start_after_progress_counts_a_hand_over(self):
        text = self.run_items("handler_attempts: 1\nhandler_progress: 1\nself_review_round: 2\n",
                              "--progress", "self_review_round")
        self.assertIn("handler_handovers: 1\n", text)

    def test_hand_overs_past_the_cap_no_longer_start_the_attempts_over(self):
        text = self.run_items("handler_attempts: 3\nhandler_progress: 2\nhandler_handovers: 3\nself_review_round: 3\n",
                              "--progress", "self_review_round")
        self.assertIn("agent_status: blocked: max attempts reached in stage build", text)

    def test_a_bad_option_is_refused(self):
        for args in (["--progress"], ["--progres", "self_review_round"]):
            with self.assertRaises(subprocess.CalledProcessError):
                self.run_items("handler_attempts: 3\n", *args)


if __name__ == "__main__":
    unittest.main()
