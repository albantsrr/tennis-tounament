CREATE TABLE IF NOT EXISTS players (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL UNIQUE,
    stake      INTEGER NOT NULL DEFAULT 10,
    photo      TEXT,
    created_at TEXT    DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS draws (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS matchups (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    draw_id    INTEGER NOT NULL REFERENCES draws(id),
    player1_id INTEGER NOT NULL REFERENCES players(id),
    player2_id INTEGER NOT NULL REFERENCES players(id),
    status     TEXT NOT NULL DEFAULT 'pending'
);

CREATE TABLE IF NOT EXISTS scores (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    matchup_id INTEGER NOT NULL UNIQUE REFERENCES matchups(id),
    winner_id  INTEGER NOT NULL REFERENCES players(id),
    score_p1   TEXT,
    score_p2   TEXT,
    played_at  TEXT DEFAULT (datetime('now'))
);
