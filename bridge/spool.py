"""One pending, short-lived command. Separate Chrome and PhoneBox processes use SQLite locks."""
import os
import sqlite3
import time
from contextlib import closing
from pathlib import Path

MAX_TOKEN = 30000000 * 16384 + 11 * 1024 + 1023
TTL = 7


def token_valid(token):
    return (type(token) is int and 0 < token <= MAX_TOKEN and 1 <= token//16384 <= 30000000
            and 1 <= token%16384//1024 <= 11)


def connect():
    path = Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".local" / "state") / "PhoneBoxMusicDeck"
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    conn = sqlite3.connect(path / "commands.sqlite3", timeout=0.5)
    conn.execute("CREATE TABLE IF NOT EXISTS cmd (slot INTEGER PRIMARY KEY CHECK(slot=1), token INTEGER NOT NULL, expires REAL NOT NULL)")
    return conn


def submit(token):
    if not token_valid(token):
        return False
    with closing(connect()) as db, db:
        db.execute("DELETE FROM cmd WHERE expires <= ?", (time.time(),))
        return bool(db.execute("INSERT OR IGNORE INTO cmd VALUES(1,?,?)", (token, time.time()+TTL)).rowcount)


def take(active):
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        record = db.execute("SELECT token, expires FROM cmd WHERE slot=1").fetchone()
        if record:
            db.execute("DELETE FROM cmd")
    return record[0] if active and record and record[1]>time.time() and token_valid(record[0]) else None
