CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  diabetes_type TEXT NOT NULL CHECK (diabetes_type IN ('type1','type2')),
  timezone TEXT NOT NULL DEFAULT 'UTC',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS prescriptions (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  doctor_name TEXT,
  issued_on TEXT,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  stopped_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS medicines (
  id INTEGER PRIMARY KEY,
  prescription_id INTEGER NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  form TEXT NOT NULL CHECK (form IN ('tablet','capsule','insulin')),
  strength TEXT,
  dose_text TEXT,
  insulin_type TEXT CHECK (insulin_type IS NULL OR insulin_type IN ('rapid','long')),
  units REAL,
  times_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS doses (
  id INTEGER PRIMARY KEY,
  medicine_id INTEGER NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scheduled_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','taken','taken_late','skipped','snoozed','unconfirmed')),
  responded_at TEXT,
  skip_reason TEXT,
  confirmed_by_scan INTEGER NOT NULL DEFAULT 0,
  snoozed_until TEXT,
  reminder_sent INTEGER NOT NULL DEFAULT 0,
  followup_sent INTEGER NOT NULL DEFAULT 0,
  UNIQUE (medicine_id, scheduled_at)
);
CREATE INDEX IF NOT EXISTS doses_user_time ON doses(user_id, scheduled_at);
CREATE TABLE IF NOT EXISTS checkins (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  answers_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (user_id, date)
);
CREATE TABLE IF NOT EXISTS glucose_readings (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  measured_at TEXT NOT NULL,
  mg_dl INTEGER NOT NULL,
  context TEXT NOT NULL DEFAULT 'other'
    CHECK (context IN ('fasting','before_meal','after_meal','bedtime','other'))
);
CREATE INDEX IF NOT EXISTS glucose_user_time ON glucose_readings(user_id, measured_at);
CREATE TABLE IF NOT EXISTS micro_answers (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL,
  answer_json TEXT NOT NULL,
  asked_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  keys_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS predictions (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('dose','glucose')),
  dose_id INTEGER REFERENCES doses(id) ON DELETE CASCADE,
  made_at TEXT NOT NULL,
  horizon_end TEXT NOT NULL,
  prob_json TEXT,
  label TEXT,
  source TEXT NOT NULL,
  reasons_json TEXT NOT NULL DEFAULT '[]',
  outcome TEXT,
  feedback TEXT CHECK (feedback IS NULL OR feedback IN ('happened','did_not_happen'))
);
CREATE INDEX IF NOT EXISTS predictions_user ON predictions(user_id, kind, made_at);
CREATE TABLE IF NOT EXISTS pill_samples (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  medicine_id INTEGER NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  embedding_json TEXT NOT NULL,
  thumb TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS pill_samples_medicine ON pill_samples(medicine_id);
