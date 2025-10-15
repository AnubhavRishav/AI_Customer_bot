import Database from "better-sqlite3";
import fs from "fs";
import path from "path";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "app.db");

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const db = new Database(DB_PATH);

db.pragma("journal_mode = WAL");

// Schema initialization
db.exec(`
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user','assistant','system')),
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (session_id) REFERENCES sessions(id)
);

CREATE TABLE IF NOT EXISTS faqs (
  id INTEGER PRIMARY KEY,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  tags TEXT
);

-- FTS for FAQ search
CREATE VIRTUAL TABLE IF NOT EXISTS faqs_fts USING fts5(
  question,
  answer,
  content='faqs',
  content_rowid='id'
);

-- Triggers to sync FTS
CREATE TRIGGER IF NOT EXISTS faqs_ai AFTER INSERT ON faqs BEGIN
  INSERT INTO faqs_fts(rowid, question, answer) VALUES (new.id, new.question, new.answer);
END;
CREATE TRIGGER IF NOT EXISTS faqs_ad AFTER DELETE ON faqs BEGIN
  INSERT INTO faqs_fts(faqs_fts, rowid, question, answer) VALUES('delete', old.id, old.question, old.answer);
END;
CREATE TRIGGER IF NOT EXISTS faqs_au AFTER UPDATE ON faqs BEGIN
  INSERT INTO faqs_fts(faqs_fts, rowid, question, answer) VALUES('delete', old.id, old.question, old.answer);
  INSERT INTO faqs_fts(rowid, question, answer) VALUES (new.id, new.question, new.answer);
END;
`);

export type Message = {
  id: string;
  session_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  created_at: string;
};

export type Session = {
  id: string;
  status: "open" | "escalated" | "closed";
  created_at: string;
  updated_at: string;
};

export type Faq = {
  id?: number;
  question: string;
  answer: string;
  tags?: string | null;
};

export function upsertFaqs(faqs: Faq[]): number {
  const insert = db.prepare(
    `INSERT INTO faqs(question, answer, tags) VALUES (@question, @answer, @tags)`
  );
  const tx = db.transaction((items: Faq[]) => {
    let count = 0;
    for (const item of items) {
      insert.run({
        question: item.question,
        answer: item.answer,
        tags: item.tags ?? null,
      });
      count++;
    }
    return count;
  });
  return tx(faqs);
}

export function searchFaqs(query: string, limit = 5): Array<{
  id: number;
  question: string;
  answer: string;
  rank: number;
}> {
  try {
    const stmt = db.prepare(
      `SELECT f.id, f.question, f.answer, bm25(fts) AS rank
       FROM faqs_fts fts JOIN faqs f ON f.id = fts.rowid
       WHERE fts MATCH ?
       ORDER BY rank ASC
       LIMIT ?`
    );
    return stmt.all(query, limit) as any;
  } catch (e) {
    // Fallback if FTS5/bm25 is unavailable: simple LIKE search
    const like = `%${query.replace(/[%_]/g, "")}%`;
    const stmt = db.prepare(
      `SELECT id, question, answer, 0.0 AS rank
       FROM faqs
       WHERE question LIKE ? OR answer LIKE ?
       LIMIT ?`
    );
    return stmt.all(like, like, limit) as any;
  }
}

export function createSession(id: string): void {
  db.prepare(
    `INSERT INTO sessions(id, status) VALUES (?, 'open')`
  ).run(id);
}

export function getSession(id: string): Session | undefined {
  const row = db.prepare(`SELECT * FROM sessions WHERE id=?`).get(id);
  return row as Session | undefined;
}

export function setSessionStatus(id: string, status: Session["status"]): void {
  db.prepare(
    `UPDATE sessions SET status=?, updated_at=datetime('now') WHERE id=?`
  ).run(status, id);
}

export function insertMessage(message: Omit<Message, "created_at">): void {
  db.prepare(
    `INSERT INTO messages(id, session_id, role, content) VALUES (@id, @session_id, @role, @content)`
  ).run(message);
}

export function listMessages(sessionId: string, limit = 50): Message[] {
  const rows = db
    .prepare(
      `SELECT * FROM messages WHERE session_id=? ORDER BY datetime(created_at) ASC LIMIT ?`
    )
    .all(sessionId, limit);
  return rows as Message[];
}

export function recentConversation(sessionId: string, maxMessages = 20): Message[] {
  const rows = db
    .prepare(
      `SELECT * FROM messages WHERE session_id=? ORDER BY datetime(created_at) DESC LIMIT ?`
    )
    .all(sessionId, maxMessages) as Message[];
  return rows.reverse();
}


