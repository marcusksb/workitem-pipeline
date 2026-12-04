//! Agent runs of an item (decision 95): every Claude item session is one run, recorded in
//! `<item>/runs.jsonl` at launch with the session id the launcher picked. Tokens come from the
//! session's transcript and are frozen into the record once the session is over, so the numbers
//! outlive Claude's transcript cleanup. Cost is tokens times a price table, computed on read.

use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use serde_json::Value;

const FILE: &str = "runs.jsonl";

/// Held by every write of a `runs.jsonl`, so storing totals cannot drop a run appended meanwhile.
static WRITE: Mutex<()> = Mutex::new(());

/// USD per million tokens.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Price {
    pub input: f64,
    pub output: f64,
    pub cache_write_5m: f64,
    pub cache_write_1h: f64,
    pub cache_read: f64,
}

const fn price(input: f64, output: f64, cache_write_5m: f64, cache_write_1h: f64, cache_read: f64) -> Price {
    Price { input, output, cache_write_5m, cache_write_1h, cache_read }
}

/// List prices by model id prefix; the longest matching prefix wins. Cache writes cost 1.25x
/// (5 minutes) and 2x (1 hour) the input price; reads differ per model.
const PRICES: &[(&str, Price)] = &[
    ("claude-fable-5-2", price(8.0, 40.0, 10.0, 16.0, 0.2)),
    ("claude-mythos-5-2", price(8.0, 40.0, 10.0, 16.0, 0.2)),
    ("claude-fable-5-1", price(10.0, 50.0, 12.5, 20.0, 0.25)),
    ("claude-mythos-5-1", price(10.0, 50.0, 12.5, 20.0, 0.25)),
    ("claude-fable-5", price(10.0, 50.0, 12.5, 20.0, 1.0)),
    ("claude-opus-5-5", price(4.0, 20.0, 5.0, 8.0, 0.2)),
    ("claude-opus-5", price(5.0, 25.0, 6.25, 10.0, 0.5)),
    ("claude-opus-4-", price(5.0, 25.0, 6.25, 10.0, 0.5)),
    ("claude-sonnet-5-5", price(2.0, 10.0, 2.5, 4.0, 0.1)),
    ("claude-sonnet-5", price(2.0, 10.0, 2.5, 4.0, 0.2)),
    ("claude-sonnet-4-", price(3.0, 15.0, 3.75, 6.0, 0.3)),
    ("claude-haiku-5-5", price(0.1, 0.5, 0.125, 0.2, 0.005)),
    ("claude-haiku-4-5", price(1.0, 5.0, 1.25, 2.0, 0.1)),
];

/// The price of `model`: `overrides` (from `config.toml`) before the bundled table, each by
/// longest matching prefix.
pub fn price_of(model: &str, overrides: &BTreeMap<String, Price>) -> Option<Price> {
    let own = overrides.iter().filter(|(prefix, _)| model.starts_with(prefix.as_str())).max_by_key(|(prefix, _)| prefix.len());
    let bundled = PRICES.iter().filter(|(prefix, _)| model.starts_with(prefix)).max_by_key(|(prefix, _)| prefix.len());
    own.map(|(_, price)| *price).or(bundled.map(|(_, price)| *price))
}

#[derive(Clone, Copy, Default, Debug, PartialEq, Serialize, Deserialize)]
pub struct Tokens {
    pub input: u64,
    pub output: u64,
    pub cache_write_5m: u64,
    pub cache_write_1h: u64,
    pub cache_read: u64,
}

impl Tokens {
    fn add(&mut self, other: &Tokens) {
        self.input += other.input;
        self.output += other.output;
        self.cache_write_5m += other.cache_write_5m;
        self.cache_write_1h += other.cache_write_1h;
        self.cache_read += other.cache_read;
    }

    fn cost(&self, price: &Price) -> f64 {
        let per = |tokens: u64, usd: f64| tokens as f64 * usd / 1_000_000.0;
        per(self.input, price.input) + per(self.output, price.output) + per(self.cache_write_5m, price.cache_write_5m) + per(self.cache_write_1h, price.cache_write_1h) + per(self.cache_read, price.cache_read)
    }
}

/// One line of `runs.jsonl`. `usage` and `ended` are written once the session is over.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Record {
    pub session_id: String,
    /// Unix seconds.
    pub started: u64,
    pub stage: String,
    pub model: Option<String>,
    pub cwd: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub usage: Option<BTreeMap<String, Tokens>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ended: Option<u64>,
}

pub fn now() -> u64 {
    std::time::SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Appends a run to the item folder's record.
pub fn append(item_dir: &Path, record: &Record) -> std::io::Result<()> {
    let _lock = WRITE.lock().unwrap_or_else(|e| e.into_inner());
    let mut file = fs::OpenOptions::new().create(true).append(true).open(item_dir.join(FILE))?;
    writeln!(file, "{}", serde_json::to_string(record).expect("a record serializes"))
}

pub fn read(item_dir: &Path) -> Vec<Record> {
    let text = fs::read_to_string(item_dir.join(FILE)).unwrap_or_default();
    text.lines().filter_map(|line| serde_json::from_str(line).ok()).collect()
}

/// The newest run of the item.
pub fn last(item_dir: &Path) -> Option<Record> {
    read(item_dir).pop()
}

/// Makes run `session_id` live again: drops its frozen totals, so the continued conversation is
/// counted from its transcript and frozen once more when it ends.
pub fn reopen(item_dir: &Path, session_id: &str) {
    let _lock = WRITE.lock().unwrap_or_else(|e| e.into_inner());
    let records: Vec<Record> = read(item_dir).into_iter().map(|r| if r.session_id == session_id { Record { usage: None, ended: None, ..r } } else { r }).collect();
    write(item_dir, &records);
}

/// Whether Claude kept a transcript of the session in some project folder under `projects`.
pub fn transcript_exists(projects: &Path, session_id: &str) -> bool {
    is_session_id(session_id) && fs::read_dir(projects).into_iter().flatten().flatten().any(|p| p.path().join(format!("{session_id}.jsonl")).is_file())
}

/// Claude's `projects` folder: `$CLAUDE_CONFIG_DIR/projects`, else `~/.claude/projects`.
pub fn projects_root() -> Option<PathBuf> {
    match std::env::var_os("CLAUDE_CONFIG_DIR") {
        Some(dir) if !dir.is_empty() => Some(Path::new(&dir).join("projects")),
        _ => Some(Path::new(&std::env::var_os("HOME")?).join(".claude/projects")),
    }
}

/// A session id as `launch` makes them (a UUID); anything else never reaches a path.
fn is_session_id(id: &str) -> bool {
    id.len() == 36 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

/// A session's transcript files under `project`: `<id>.jsonl` and its subagents' files.
fn files_in(project: &Path, session_id: &str) -> Vec<PathBuf> {
    let mut files = vec![];
    let main = project.join(format!("{session_id}.jsonl"));
    if main.is_file() {
        files.push(main);
    }
    for entry in fs::read_dir(project.join(session_id).join("subagents")).into_iter().flatten().flatten() {
        if entry.path().extension().is_some_and(|e| e == "jsonl") {
            files.push(entry.path());
        }
    }
    files
}

type Usage = (BTreeMap<String, Tokens>, Option<u64>);

/// What a live session's transcripts said last time: the project folders they are in, each
/// file's length and mtime, and the result. A poll with unchanged files reads nothing.
struct Cached {
    projects: Vec<PathBuf>,
    stamps: Vec<(PathBuf, u64, Option<SystemTime>)>,
    usage: Usage,
}

/// Keyed by the projects folder too, so two roots (tests in parallel) never share an entry.
static LIVE: LazyLock<Mutex<HashMap<(PathBuf, String), Cached>>> = LazyLock::new(Default::default);

fn stamps(files: &[PathBuf]) -> Vec<(PathBuf, u64, Option<SystemTime>)> {
    files.iter().map(|f| {
        let meta = fs::metadata(f).ok();
        (f.clone(), meta.as_ref().map_or(0, |m| m.len()), meta.and_then(|m| m.modified().ok()))
    }).collect()
}

/// What a session's transcripts say: tokens per model and when the last line was written.
/// `None` when there is no transcript (yet, or any more). A `live` session's result is cached.
fn transcript_usage(projects: &Path, session_id: &str, live: bool) -> Option<Usage> {
    if !is_session_id(session_id) {
        return None;
    }
    let key = (projects.to_path_buf(), session_id.to_string());
    let mut cache = LIVE.lock().unwrap_or_else(|e| e.into_inner());
    if !live {
        cache.remove(&key);
    } else if let Some(cached) = cache.get(&key) {
        let files: Vec<PathBuf> = cached.projects.iter().flat_map(|p| files_in(p, session_id)).collect();
        if stamps(&files) == cached.stamps {
            return Some(cached.usage.clone());
        }
    }
    let mut found = vec![];
    let mut files = vec![];
    for project in fs::read_dir(projects).ok()?.flatten() {
        let own = files_in(&project.path(), session_id);
        if !own.is_empty() {
            found.push(project.path());
            files.extend(own);
        }
    }
    if files.is_empty() {
        return None;
    }
    let stamps = stamps(&files);
    let usage = parse(&files);
    if live {
        cache.insert(key, Cached { projects: found, stamps, usage: usage.clone() });
    }
    Some(usage)
}

fn parse(files: &[PathBuf]) -> Usage {
    let mut seen = HashSet::new();
    let mut models: BTreeMap<String, Tokens> = BTreeMap::new();
    let mut ended = None;
    for file in files {
        let modified = fs::metadata(file).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs());
        ended = ended.max(modified);
        let text = fs::read_to_string(file).unwrap_or_default();
        for line in text.lines() {
            let Ok(value) = serde_json::from_str::<Value>(line) else { continue };
            let message = &value["message"];
            let (Some(id), Some(model), true) = (message["id"].as_str(), message["model"].as_str(), message["usage"].is_object()) else { continue };
            if model.starts_with('<') || !seen.insert(id.to_string()) {
                continue;
            }
            models.entry(model.to_string()).or_default().add(&tokens_of(&message["usage"]));
        }
    }
    (models, ended)
}

fn tokens_of(usage: &Value) -> Tokens {
    let n = |v: &Value| v.as_u64().unwrap_or(0);
    let created = n(&usage["cache_creation_input_tokens"]);
    let split = &usage["cache_creation"];
    let (w5, w1) = if split.is_object() { (n(&split["ephemeral_5m_input_tokens"]), n(&split["ephemeral_1h_input_tokens"])) } else { (created, 0) };
    Tokens { input: n(&usage["input_tokens"]), output: n(&usage["output_tokens"]), cache_write_5m: w5, cache_write_1h: w1, cache_read: n(&usage["cache_read_input_tokens"]) }
}

#[derive(Serialize, Debug, PartialEq)]
pub struct ModelUsage {
    pub model: String,
    #[serde(flatten)]
    pub tokens: Tokens,
    /// USD; absent for a model without a price.
    pub cost: Option<f64>,
}

#[derive(Serialize, Debug, Default, PartialEq)]
pub struct Total {
    #[serde(flatten)]
    pub tokens: Tokens,
    /// USD over the models that have a price.
    pub cost: f64,
    /// Some model has no price, so `cost` is a lower bound.
    pub unpriced: bool,
}

impl Total {
    fn add(&mut self, models: &[ModelUsage]) {
        for m in models {
            self.tokens.add(&m.tokens);
            match m.cost {
                Some(cost) => self.cost += cost,
                None => self.unpriced = true,
            }
        }
    }
}

#[derive(Serialize, Debug)]
pub struct Run {
    pub session_id: String,
    pub started: u64,
    pub ended: Option<u64>,
    pub stage: String,
    pub live: bool,
    pub models: Vec<ModelUsage>,
    pub total: Total,
}

#[derive(Serialize, Debug)]
pub struct Report {
    /// Newest first.
    pub runs: Vec<Run>,
    pub total: Total,
}

/// The runs of an item, newest first. `records` are the item's lines and `live` is the session
/// id of the run whose session is running, looked up after `records` were read: a session is
/// tagged with its run before the run is appended or reopened, so a run that is not live then is
/// over. A run that is over and has no totals yet gets them from its transcript (none when it has
/// no transcript any more), which are then stored in its line.
pub fn report(item_dir: &Path, records: Vec<Record>, live: Option<&str>, projects: Option<&Path>, prices: &BTreeMap<String, Price>) -> Report {
    let mut frozen = vec![];
    let mut runs = vec![];
    for record in records {
        let live = live == Some(record.session_id.as_str());
        let (usage, ended) = match (&record.usage, projects) {
            (Some(usage), _) => (usage.clone(), record.ended),
            (None, None) => Default::default(),
            (None, Some(projects)) => {
                let found = transcript_usage(projects, &record.session_id, live).unwrap_or_default();
                if !live {
                    frozen.push(Record { usage: Some(found.0.clone()), ended: found.1, ..record.clone() });
                }
                found
            }
        };
        runs.push(run(&record, live, usage, ended, prices));
    }
    if !frozen.is_empty() {
        store(item_dir, &frozen);
    }
    runs.reverse();
    let mut total = Total::default();
    for r in &runs {
        total.tokens.add(&r.total.tokens);
        total.cost += r.total.cost;
        total.unpriced |= r.total.unpriced;
    }
    Report { runs, total }
}

fn run(record: &Record, live: bool, usage: BTreeMap<String, Tokens>, ended: Option<u64>, prices: &BTreeMap<String, Price>) -> Run {
    let models: Vec<ModelUsage> = usage.into_iter().map(|(model, tokens)| {
        let cost = price_of(&model, prices).map(|p| tokens.cost(&p));
        ModelUsage { model, tokens, cost }
    }).collect();
    let mut total = Total::default();
    total.add(&models);
    Run { session_id: record.session_id.clone(), started: record.started, ended: if live { None } else { ended }, stage: record.stage.clone(), live, models, total }
}

/// Stores the totals of `frozen` runs in their lines: rereads the file under the write lock,
/// so a run appended since the caller's read stays, then rewrites it atomically.
fn store(item_dir: &Path, frozen: &[Record]) {
    let _lock = WRITE.lock().unwrap_or_else(|e| e.into_inner());
    let records: Vec<Record> = read(item_dir).into_iter().map(|r| match frozen.iter().find(|f| f.session_id == r.session_id) {
        Some(f) if r.usage.is_none() => f.clone(),
        _ => r,
    }).collect();
    write(item_dir, &records);
}

/// Rewrites the file atomically; the caller holds `WRITE`.
fn write(item_dir: &Path, records: &[Record]) {
    let text: String = records.iter().map(|r| serde_json::to_string(r).expect("a record serializes") + "\n").collect();
    let temp = item_dir.join(format!("{FILE}.{}.tmp", std::process::id()));
    if fs::write(&temp, text).is_err() || fs::rename(&temp, item_dir.join(FILE)).is_err() {
        let _ = fs::remove_file(&temp);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const S1: &str = "11111111-1111-4111-8111-111111111111";
    const S2: &str = "22222222-2222-4222-8222-222222222222";

    fn assistant(id: &str, model: &str, usage: &str) -> String {
        format!(r#"{{"type":"assistant","message":{{"id":"{id}","model":"{model}","usage":{usage}}}}}"#)
    }

    fn record(id: &str) -> Record {
        Record { session_id: id.into(), started: 100, stage: "in_development".into(), model: None, cwd: "/x".into(), usage: None, ended: None }
    }

    /// `<projects>/p/<id>.jsonl` with `lines`, and an item folder with a record of that session.
    fn fixture(lines: &[String]) -> (tempfile::TempDir, PathBuf, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let projects = dir.path().join("projects");
        fs::create_dir_all(projects.join("p")).unwrap();
        fs::write(projects.join(format!("p/{S1}.jsonl")), lines.join("\n")).unwrap();
        let item = dir.path().join("item");
        fs::create_dir_all(&item).unwrap();
        append(&item, &record(S1)).unwrap();
        (dir, projects, item)
    }

    #[test]
    fn a_message_spread_over_lines_counts_once_and_cache_writes_are_split() {
        let usage = r#"{"input_tokens":10,"output_tokens":20,"cache_creation_input_tokens":300,"cache_creation":{"ephemeral_5m_input_tokens":100,"ephemeral_1h_input_tokens":200},"cache_read_input_tokens":1000}"#;
        let (_dir, projects, item) = fixture(&[assistant("m1", "claude-opus-5-5", usage), assistant("m1", "claude-opus-5-5", usage)]);
        let report = report(&item, read(&item), None, Some(&projects), &BTreeMap::new());
        let tokens = report.runs[0].total.tokens;
        assert_eq!(tokens, Tokens { input: 10, output: 20, cache_write_5m: 100, cache_write_1h: 200, cache_read: 1000 });
        // 10*4 + 20*20 + 100*5 + 200*8 + 1000*0.2 per million.
        let expected = (40.0 + 400.0 + 500.0 + 1600.0 + 200.0) / 1_000_000.0;
        assert!((report.total.cost - expected).abs() < 1e-12);
    }

    #[test]
    fn subagent_transcripts_belong_to_the_run() {
        let usage = r#"{"input_tokens":1,"output_tokens":2}"#;
        let (dir, projects, item) = fixture(&[assistant("m1", "claude-opus-5-5", usage)]);
        fs::create_dir_all(projects.join(format!("p/{S1}/subagents"))).unwrap();
        fs::write(projects.join(format!("p/{S1}/subagents/agent-a.jsonl")), assistant("m2", "claude-haiku-5-5", usage)).unwrap();
        let report = report(&item, read(&item), None, Some(&projects), &BTreeMap::new());
        assert_eq!(report.runs[0].models.len(), 2);
        assert_eq!(report.total.tokens.input, 2);
        drop(dir);
    }

    #[test]
    fn an_unknown_model_has_tokens_and_no_cost() {
        let (_dir, projects, item) = fixture(&[assistant("m1", "gpt-x", r#"{"input_tokens":5,"output_tokens":5}"#)]);
        let report = report(&item, read(&item), None, Some(&projects), &BTreeMap::new());
        assert_eq!(report.runs[0].models[0].cost, None);
        assert!(report.total.unpriced);
        assert_eq!(report.total.tokens.output, 5);
    }

    #[test]
    fn a_config_price_beats_the_bundled_one() {
        let own = Price { input: 1.0, output: 1.0, cache_write_5m: 1.0, cache_write_1h: 1.0, cache_read: 1.0 };
        let overrides = BTreeMap::from([("claude-opus-5-5".to_string(), own)]);
        assert_eq!(price_of("claude-opus-5-5", &overrides), Some(own));
        assert_eq!(price_of("claude-opus-5-5", &BTreeMap::new()).unwrap().input, 4.0);
        // The longest prefix wins in the bundled table too.
        assert_eq!(price_of("claude-sonnet-5-5", &BTreeMap::new()).unwrap().cache_read, 0.1);
        assert_eq!(price_of("claude-sonnet-5", &BTreeMap::new()).unwrap().cache_read, 0.2);
    }

    #[test]
    fn a_finished_run_is_frozen_once_and_then_read_without_its_transcript() {
        let (_dir, projects, item) = fixture(&[assistant("m1", "claude-opus-5-5", r#"{"input_tokens":7,"output_tokens":3}"#)]);
        assert!(report(&item, read(&item), None, Some(&projects), &BTreeMap::new()).runs[0].ended.is_some());
        assert!(fs::read_to_string(item.join(FILE)).unwrap().contains("\"usage\""));
        fs::remove_dir_all(&projects).unwrap();
        let again = report(&item, read(&item), None, Some(&projects), &BTreeMap::new());
        assert_eq!(again.runs[0].total.tokens.input, 7);
    }

    #[test]
    fn a_live_run_is_computed_fresh_and_not_frozen() {
        let (_dir, projects, item) = fixture(&[assistant("m1", "claude-opus-5-5", r#"{"input_tokens":7}"#)]);
        let report = report(&item, read(&item), Some(S1), Some(&projects), &BTreeMap::new());
        assert!(report.runs[0].live);
        assert_eq!(report.runs[0].ended, None);
        assert!(!fs::read_to_string(item.join(FILE)).unwrap().contains("\"usage\""));
    }

    #[test]
    fn a_live_run_without_a_transcript_yet_stays_open() {
        let dir = tempfile::tempdir().unwrap();
        append(dir.path(), &record(S1)).unwrap();
        let report = report(dir.path(), read(dir.path()), Some(S1), Some(&dir.path().join("none")), &BTreeMap::new());
        assert!(report.runs[0].live);
        assert!(!fs::read_to_string(dir.path().join(FILE)).unwrap().contains("\"usage\""));
    }

    #[test]
    fn an_over_run_without_a_transcript_is_closed_with_no_tokens() {
        let dir = tempfile::tempdir().unwrap();
        append(dir.path(), &record(S1)).unwrap();
        let report = report(dir.path(), read(dir.path()), None, Some(&dir.path().join("none")), &BTreeMap::new());
        assert!(report.runs[0].models.is_empty());
        assert!(fs::read_to_string(dir.path().join(FILE)).unwrap().contains("\"usage\":{}"));
    }

    #[test]
    fn only_the_run_whose_id_the_session_carries_is_live() {
        let (_dir, projects, item) = fixture(&[assistant("m1", "claude-opus-5-5", r#"{"input_tokens":7}"#)]);
        append(&item, &record(S2)).unwrap();
        let report = report(&item, read(&item), Some(S1), Some(&projects), &BTreeMap::new());
        assert_eq!(report.runs.iter().map(|r| (r.session_id.as_str(), r.live)).collect::<Vec<_>>(), [(S2, false), (S1, true)]);
    }

    #[test]
    fn storing_totals_keeps_a_run_appended_after_the_read() {
        let dir = tempfile::tempdir().unwrap();
        append(dir.path(), &record(S1)).unwrap();
        let frozen = Record { usage: Some(BTreeMap::new()), ..read(dir.path()).remove(0) };
        append(dir.path(), &record(S2)).unwrap();
        store(dir.path(), &[frozen]);
        let records = read(dir.path());
        assert_eq!(records.len(), 2);
        assert!(records[0].usage.is_some() && records[1].usage.is_none());
    }

    #[test]
    fn last_is_the_newest_line_and_reopen_clears_only_its_totals() {
        let dir = tempfile::tempdir().unwrap();
        let done = |id| Record { usage: Some(BTreeMap::new()), ended: Some(200), ..record(id) };
        append(dir.path(), &done(S1)).unwrap();
        append(dir.path(), &done(S2)).unwrap();
        assert_eq!(last(dir.path()).unwrap().session_id, S2);
        reopen(dir.path(), S2);
        let records = read(dir.path());
        assert_eq!(records.len(), 2);
        assert!(records[0].usage.is_some() && records[0].ended.is_some());
        assert!(records[1].usage.is_none() && records[1].ended.is_none());
        assert!(last(&dir.path().join("none")).is_none());
    }

    #[test]
    fn a_transcript_is_found_in_any_project_and_never_by_a_non_uuid() {
        let (_dir, projects, _item) = fixture(&[]);
        assert!(transcript_exists(&projects, S1));
        assert!(!transcript_exists(&projects, S2));
        assert!(!transcript_exists(&projects, "../p/x"));
    }

    #[test]
    fn a_session_id_that_is_not_a_uuid_reaches_no_path() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("projects/p")).unwrap();
        fs::write(dir.path().join("secret.jsonl"), assistant("m1", "claude-opus-5-5", r#"{"input_tokens":7}"#)).unwrap();
        assert!(transcript_usage(&dir.path().join("projects"), "../../secret", false).is_none());
    }

    #[test]
    fn a_live_transcript_is_reread_when_it_grows() {
        let (_dir, projects, _item) = fixture(&[assistant("m1", "claude-opus-5-5", r#"{"input_tokens":7}"#)]);
        assert_eq!(transcript_usage(&projects, S1, true).unwrap().0["claude-opus-5-5"].input, 7);
        let path = projects.join(format!("p/{S1}.jsonl"));
        let grown = fs::read_to_string(&path).unwrap() + "\n" + &assistant("m2", "claude-opus-5-5", r#"{"input_tokens":3}"#);
        fs::write(&path, grown).unwrap();
        assert_eq!(transcript_usage(&projects, S1, true).unwrap().0["claude-opus-5-5"].input, 10);
    }
}
