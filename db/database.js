const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const dataDir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, 'drive-mini.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Tabel tunggal untuk file dan folder agar struktur folder mudah dipelihara.
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    parent_id INTEGER,
    name TEXT NOT NULL,
    stored_name TEXT,
    size INTEGER NOT NULL DEFAULT 0,
    mime_type TEXT,
    kind TEXT NOT NULL CHECK(kind IN ('file', 'folder')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(parent_id) REFERENCES files(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_files_owner_parent ON files(user_id, parent_id);
  CREATE INDEX IF NOT EXISTS idx_files_owner_name ON files(user_id, name);
`);

module.exports = db;
