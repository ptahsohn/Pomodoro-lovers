//! Local SQLite database. Schema changes are numbered migrations tracked with
//! SQLite's `user_version`, so each runs exactly once per database file.

use rusqlite::{params, Connection};
use serde::Serialize;
use std::path::Path;

use crate::timer::engine::SessionRecord;

/// Each entry moves the schema up by one version. Never edit a shipped entry;
/// add a new one instead.
const MIGRATIONS: &[&str] = &[
    // 1: one row per focus or break phase that was started.
    "CREATE TABLE sessions (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        phase         TEXT    NOT NULL,
        round         INTEGER NOT NULL,
        started_at_ms INTEGER NOT NULL,
        ended_at_ms   INTEGER NOT NULL,
        planned_secs  INTEGER NOT NULL,
        actual_secs   INTEGER NOT NULL,
        outcome       TEXT    NOT NULL
    );
    CREATE INDEX sessions_started_at ON sessions (started_at_ms);",
    // 2: time added with the extender, and the history of completed tasks.
    "ALTER TABLE sessions ADD COLUMN extended_secs INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE completed_tasks (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        card_id         TEXT    NOT NULL,
        list_title      TEXT    NOT NULL,
        text            TEXT    NOT NULL,
        description     TEXT    NOT NULL DEFAULT '',
        completed_at_ms INTEGER NOT NULL
    );
    CREATE INDEX completed_tasks_at ON completed_tasks (completed_at_ms);
    CREATE INDEX completed_tasks_card ON completed_tasks (card_id);",
    // 3: what the session was for, how it went, and time lost to distractions.
    "ALTER TABLE sessions ADD COLUMN intention TEXT NOT NULL DEFAULT '';
    ALTER TABLE sessions ADD COLUMN distracted_secs INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE sessions ADD COLUMN rating INTEGER;",
];

pub struct Db {
    conn: Connection,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredSession {
    pub id: i64,
    pub phase: String,
    pub round: i64,
    pub started_at_ms: i64,
    pub ended_at_ms: i64,
    pub planned_secs: i64,
    pub actual_secs: i64,
    pub extended_secs: i64,
    pub outcome: String,
    pub intention: String,
    pub distracted_secs: i64,
    /// 1 (rough) to 4 (great), if the person rated it.
    pub rating: Option<i64>,
}

/// A task card as it was when it was marked done.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewCompletedTask {
    pub card_id: String,
    pub list_title: String,
    pub text: String,
    #[serde(default)]
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompletedTask {
    pub id: i64,
    pub card_id: String,
    pub list_title: String,
    pub text: String,
    pub description: String,
    pub completed_at_ms: i64,
}

impl Db {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        Self::init(Connection::open(path)?)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> rusqlite::Result<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(conn: Connection) -> rusqlite::Result<Self> {
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        let mut db = Self { conn };
        db.migrate()?;
        Ok(db)
    }

    pub fn schema_version(&self) -> rusqlite::Result<i64> {
        self.conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
    }

    fn migrate(&mut self) -> rusqlite::Result<()> {
        let current = self.schema_version()? as usize;
        for (index, sql) in MIGRATIONS.iter().enumerate().skip(current) {
            let tx = self.conn.transaction()?;
            tx.execute_batch(sql)?;
            tx.pragma_update(None, "user_version", (index + 1) as i64)?;
            tx.commit()?;
        }
        Ok(())
    }

    pub fn insert_session(&self, record: &SessionRecord) -> rusqlite::Result<i64> {
        self.conn.execute(
            "INSERT INTO sessions
               (phase, round, started_at_ms, ended_at_ms, planned_secs, actual_secs, outcome,
                extended_secs, distracted_secs, intention)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                record.phase.as_str(),
                record.round,
                record.started_at_ms,
                record.ended_at_ms,
                record.planned_secs,
                record.actual_secs,
                record.outcome.as_str(),
                record.extended_secs,
                record.distracted_secs,
                record.intention,
            ],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    /// Sessions that started at or after `since_ms`, oldest first.
    pub fn sessions_since(&self, since_ms: i64) -> rusqlite::Result<Vec<StoredSession>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, phase, round, started_at_ms, ended_at_ms, planned_secs, actual_secs, outcome, extended_secs,
                    intention, distracted_secs, rating
               FROM sessions WHERE started_at_ms >= ?1 ORDER BY started_at_ms, id",
        )?;
        let rows = stmt.query_map(params![since_ms], |row| {
            Ok(StoredSession {
                id: row.get(0)?,
                phase: row.get(1)?,
                round: row.get(2)?,
                started_at_ms: row.get(3)?,
                ended_at_ms: row.get(4)?,
                planned_secs: row.get(5)?,
                actual_secs: row.get(6)?,
                outcome: row.get(7)?,
                extended_secs: row.get(8)?,
                intention: row.get(9)?,
                distracted_secs: row.get(10)?,
                rating: row.get(11)?,
            })
        })?;
        rows.collect()
    }

    /// Rates a finished session, 1 (rough) to 4 (great).
    pub fn rate_session(&self, id: i64, rating: i64) -> rusqlite::Result<usize> {
        self.conn.execute(
            "UPDATE sessions SET rating = ?2 WHERE id = ?1",
            params![id, rating.clamp(1, 4)],
        )
    }

    pub fn insert_completed_task(
        &self,
        task: &NewCompletedTask,
        completed_at_ms: i64,
    ) -> rusqlite::Result<i64> {
        self.conn.execute(
            "INSERT INTO completed_tasks (card_id, list_title, text, description, completed_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![task.card_id, task.list_title, task.text, task.description, completed_at_ms],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    /// Takes back the latest "done" of a card that was marked not done again.
    pub fn undo_completed_task(&self, card_id: &str) -> rusqlite::Result<usize> {
        self.conn.execute(
            "DELETE FROM completed_tasks WHERE id = (
               SELECT id FROM completed_tasks WHERE card_id = ?1
               ORDER BY completed_at_ms DESC, id DESC LIMIT 1)",
            params![card_id],
        )
    }

    pub fn delete_completed_task(&self, id: i64) -> rusqlite::Result<usize> {
        self.conn
            .execute("DELETE FROM completed_tasks WHERE id = ?1", params![id])
    }

    /// Tasks completed at or after `since_ms`, newest first.
    pub fn completed_tasks_since(&self, since_ms: i64) -> rusqlite::Result<Vec<CompletedTask>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, card_id, list_title, text, description, completed_at_ms
               FROM completed_tasks WHERE completed_at_ms >= ?1
              ORDER BY completed_at_ms DESC, id DESC",
        )?;
        let rows = stmt.query_map(params![since_ms], |row| {
            Ok(CompletedTask {
                id: row.get(0)?,
                card_id: row.get(1)?,
                list_title: row.get(2)?,
                text: row.get(3)?,
                description: row.get(4)?,
                completed_at_ms: row.get(5)?,
            })
        })?;
        rows.collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::timer::engine::{Outcome, Phase};

    fn record(started: i64, outcome: Outcome) -> SessionRecord {
        SessionRecord {
            phase: Phase::StayFocus,
            round: 2,
            started_at_ms: started,
            ended_at_ms: started + 1_500_000,
            planned_secs: 1500,
            actual_secs: 1500,
            extended_secs: 0,
            distracted_secs: 30,
            intention: "Write".into(),
            outcome,
        }
    }

    #[test]
    fn migrates_a_new_database_to_the_latest_version() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(db.schema_version().unwrap(), MIGRATIONS.len() as i64);
    }

    #[test]
    fn migrating_twice_is_a_no_op() {
        let dir = std::env::temp_dir().join(format!("pl-db-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("test.db");
        let _ = std::fs::remove_file(&path);
        {
            let db = Db::open(&path).unwrap();
            db.insert_session(&record(1, Outcome::Completed)).unwrap();
        }
        let db = Db::open(&path).unwrap();
        assert_eq!(db.sessions_since(0).unwrap().len(), 1);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn stores_and_filters_sessions() {
        let db = Db::open_in_memory().unwrap();
        db.insert_session(&record(1_000, Outcome::Completed)).unwrap();
        db.insert_session(&record(5_000, Outcome::Skipped)).unwrap();
        let rows = db.sessions_since(2_000).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].phase, "STAY_FOCUS");
        assert_eq!(rows[0].outcome, "skipped");
        assert_eq!(rows[0].round, 2);
        assert_eq!(rows[0].intention, "Write");
        assert_eq!(rows[0].distracted_secs, 30);
        assert_eq!(rows[0].rating, None);
        db.rate_session(rows[0].id, 9).unwrap();
        assert_eq!(db.sessions_since(2_000).unwrap()[0].rating, Some(4));
    }

    fn task(card: &str, text: &str) -> NewCompletedTask {
        NewCompletedTask {
            card_id: card.into(),
            list_title: "Work".into(),
            text: text.into(),
            description: String::new(),
        }
    }

    #[test]
    fn saves_completed_tasks_newest_first() {
        let db = Db::open_in_memory().unwrap();
        db.insert_completed_task(&task("a", "Write intro"), 1_000).unwrap();
        db.insert_completed_task(&task("b", "Review"), 3_000).unwrap();
        let rows = db.completed_tasks_since(0).unwrap();
        assert_eq!(rows.iter().map(|t| t.text.as_str()).collect::<Vec<_>>(), ["Review", "Write intro"]);
        assert_eq!(db.completed_tasks_since(2_000).unwrap().len(), 1);
    }

    #[test]
    fn undo_removes_only_the_latest_done_of_that_card() {
        let db = Db::open_in_memory().unwrap();
        db.insert_completed_task(&task("a", "Write"), 1_000).unwrap();
        db.insert_completed_task(&task("a", "Write"), 2_000).unwrap();
        db.insert_completed_task(&task("b", "Other"), 3_000).unwrap();
        assert_eq!(db.undo_completed_task("a").unwrap(), 1);
        let rows = db.completed_tasks_since(0).unwrap();
        assert_eq!(rows.len(), 2);
        assert!(rows.iter().any(|t| t.card_id == "a" && t.completed_at_ms == 1_000));
        let id = rows[0].id;
        assert_eq!(db.delete_completed_task(id).unwrap(), 1);
        assert_eq!(db.completed_tasks_since(0).unwrap().len(), 1);
    }

    #[test]
    fn upgrades_a_version_1_database() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(MIGRATIONS[0]).unwrap();
        conn.pragma_update(None, "user_version", 1).unwrap();
        conn.execute(
            "INSERT INTO sessions (phase, round, started_at_ms, ended_at_ms, planned_secs, actual_secs, outcome)
             VALUES ('STAY_FOCUS', 1, 5, 6, 1500, 1500, 'completed')",
            [],
        )
        .unwrap();
        let db = Db::init(conn).unwrap();
        let rows = db.sessions_since(0).unwrap();
        assert_eq!(rows[0].extended_secs, 0);
        assert_eq!(db.schema_version().unwrap(), MIGRATIONS.len() as i64);
    }
}
