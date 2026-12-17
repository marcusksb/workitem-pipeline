import json, os, subprocess, sys, tempfile, unittest

sys.dont_write_bytecode = True

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "skills/workitem-pipeline/watch/request-review")
sys.path.insert(0, os.path.join(HERE, "skills/workitem-pipeline/bin"))
from workitem_fields import read_fields  # noqa: E402

PR = "https://github.com/storyblok/storyrails/pull/42"


class RequestReviewTest(unittest.TestCase):
    """The whole script against a temp workspace, with the column on stdin."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = self.tmp.name
        os.makedirs(os.path.join(self.root, "boards"))
        self.board("storyrails", "analyze")
        self.board("storyrails-review", "backlog")

    def tearDown(self):
        self.tmp.cleanup()

    def board(self, name, entry):
        with open(os.path.join(self.root, "boards", f"{name}.json"), "w") as f:
            json.dump({"entry": entry, "stages": [], "repo": "/r"} if entry else {"stages": []}, f)

    def write(self, name, **fields):
        os.makedirs(os.path.join(self.root, name), exist_ok=True)
        head = "".join(f"{k}: {v}\n" for k, v in fields.items())
        with open(self.path(name), "w") as f:
            f.write(f"---\n{head}---\n\n# body\n")

    def source(self, name="SHAPE-1-fix", **extra):
        fields = {"title": "Fix the thing", "board": "storyrails", "stage": "in_review", "issue": "SHAPE-1",
                  "pr": PR, "agent_status": "ok", **extra}
        self.write(name, **fields)

    def path(self, name):
        return os.path.join(self.root, name, "workitem.md")

    def run_script(self, *args, items=("SHAPE-1-fix",), board="storyrails"):
        env = {**os.environ, "WORKITEM_DIR_ROOT": self.root, "WORKITEM_BOARD": board, "WORKITEM_STAGE": "in_review"}
        env.pop("WORKITEM_MOVE", None)
        stdin = json.dumps([{"dir": d, "pr": ""} for d in items])
        return subprocess.run([sys.executable, SCRIPT, *args], input=stdin, env=env, capture_output=True, text=True)

    def test_creates_the_review_item_on_the_entry_stage(self):
        self.source()
        result = self.run_script("--board", "storyrails-review")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("created review item pr-42 on storyrails-review", result.stdout)
        fields = read_fields(self.path("pr-42"))
        for key, value in {"title": "Review PR #42: Fix the thing", "type": "review", "source": "text",
                           "issue": "none", "system_error": "none", "pr": PR, "worktree_needed": "false",
                           "pr_mode": "none", "stage": "backlog", "board": "storyrails-review",
                           "approved": "false", "agent_status": "ok", "created_by": "request-review",
                           "review_of": "SHAPE-1-fix"}.items():
            self.assertEqual(fields.get(key), value, key)
        self.assertRegex(fields["created"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")
        self.assertNotIn("repo", fields)
        with open(self.path("pr-42")) as f:
            body = f.read()
        self.assertIn("# Review PR #42: Fix the thing\n", body)
        self.assertIn(f"## Summary\n\nReview {PR}, opened for workitem `SHAPE-1-fix` on board `storyrails`. "
                      "Issue: SHAPE-1.\n", body)
        self.assertIn("## Focus\n\nNone given.\n", body)
        self.assertEqual(read_fields(self.path("SHAPE-1-fix"))["review_item"], "pr-42")
        self.assertEqual(os.listdir(os.path.join(self.root, "pr-42")), ["workitem.md"], "no temp file left")

    def test_runs_once_per_item(self):
        self.source()
        self.run_script("--board", "storyrails-review")
        os.remove(self.path("pr-42"))  # a human removed the review item
        result = self.run_script("--board", "storyrails-review")
        self.assertEqual(result.stdout, "")
        self.assertFalse(os.path.exists(self.path("pr-42")))

    def test_links_an_existing_review_item_for_the_same_pr(self):
        self.source()
        self.write("review-by-hand", board="storyrails-review", stage="reviewed", pr=PR + "/files")
        result = self.run_script("--board", "storyrails-review")
        self.assertIn("linked review item review-by-hand", result.stdout)
        self.assertFalse(os.path.exists(os.path.join(self.root, "pr-42")))
        self.assertEqual(read_fields(self.path("SHAPE-1-fix"))["review_item"], "review-by-hand")
        self.assertNotIn("review_of", read_fields(self.path("review-by-hand")))

    def test_another_repos_pr_with_the_same_number(self):
        self.source()
        self.write("pr-42", board="storyfront-review", pr="https://github.com/storyblok/storyfront/pull/42")
        result = self.run_script("--board", "storyrails-review")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(read_fields(self.path("SHAPE-1-fix"))["review_item"], "pr-storyrails-42")
        self.assertEqual(read_fields(self.path("pr-storyrails-42"))["board"], "storyrails-review")
        self.assertEqual(read_fields(self.path("pr-42"))["board"], "storyfront-review", "left alone")

    def test_takes_over_an_empty_folder(self):
        self.source()
        os.mkdir(os.path.join(self.root, "pr-42"))
        self.run_script("--board", "storyrails-review")
        self.assertEqual(read_fields(self.path("pr-42"))["review_of"], "SHAPE-1-fix")

    def test_skips(self):
        cases = {"linked": {"review_item": "pr-7"}, "no-pr": {"pr": ""}, "merged": {"pr_state": "merged"},
                 "closed": {"pr_state": "closed"}, "moved-on": {"stage": "done"}, "other-board": {"board": "storyfront"},
                 "no-link": {"pr": "#42"}}
        for name, extra in cases.items():
            self.source(name, **extra)
        result = self.run_script("--board", "storyrails-review", items=(*cases, "gone"))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "")
        self.assertIn("for no-link: #42 is not a pull request link", result.stderr)
        self.assertFalse(os.path.exists(os.path.join(self.root, "pr-42")))
        for name in cases:
            self.assertNotEqual(read_fields(self.path(name)).get("review_item"), "pr-42", name)

    def test_refuses_a_bad_board(self):
        self.source()
        self.board("no-entry", None)
        for args, message in ((), "usage"), (("--board",), "usage"), (("--board", "nope"), "cannot read board nope"), \
                (("--board", "storyrails"), "own board"), (("--board", "no-entry"), "no entry stage"), \
                (("--bored", "x"), "unknown option"):
            result = self.run_script(*args)
            self.assertNotEqual(result.returncode, 0, args)
            self.assertIn(message, result.stderr, args)
        self.assertNotIn("review_item", read_fields(self.path("SHAPE-1-fix")))


if __name__ == "__main__":
    unittest.main()
