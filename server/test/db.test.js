import { describe, it, expect } from 'vitest';
import { openDb } from '../src/db.js';

describe('openDb', () => {
  it('creates all tables', () => {
    const db = openDb(':memory:');
    const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
    for (const t of ['users', 'prescriptions', 'medicines', 'doses', 'checkins', 'glucose_readings', 'micro_answers', 'push_subscriptions']) {
      expect(names).toContain(t);
    }
  });

  it('rejects an unknown diabetes type', () => {
    const db = openDb(':memory:');
    expect(() =>
      db.prepare("INSERT INTO users (email, password_hash, name, diabetes_type, timezone) VALUES ('a@b.c','x','A','type3','UTC')").run(),
    ).toThrow();
  });
});

import Database from 'better-sqlite3';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('openDb migrations', () => {
  it('adds stopped_at to a database created before it existed', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'db-')), 'old.db');
    const old = new Database(path);
    old.exec("CREATE TABLE prescriptions (id INTEGER PRIMARY KEY, user_id INTEGER, doctor_name TEXT, issued_on TEXT, start_date TEXT NOT NULL, end_date TEXT NOT NULL, created_at TEXT)");
    old.close();
    const db = openDb(path);
    const cols = db.prepare('PRAGMA table_info(prescriptions)').all().map((c) => c.name);
    expect(cols).toContain('stopped_at');
  });
});
