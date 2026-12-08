"""Additive migration for the shared database; never replace teammates' tables."""
import re
import sqlite3
from contextlib import closing
from uuid import uuid4

VERSION = 1

# Add constraints to legacy tables without rebuilding or renaming their data.
# These predicates also validate existing rows before installing the triggers.
CORE_RULES = {
    'users': "id IS NULL OR name IS NULL OR email IS NULL OR password IS NULL OR length(trim(name)) NOT BETWEEN 1 AND 40",
    'friends': 'a IS NULL OR b IS NULL OR NOT(a<b)',
    'teams': 'name IS NULL OR owner IS NULL OR length(trim(name)) NOT BETWEEN 1 AND 60',
    'members': 'team IS NULL OR user IS NULL',
    'invites': "sender IS NULL OR receiver IS NULL OR sender=receiver OR status IS NULL OR status NOT IN ('pending','accepted','rejected')",
}
CORE_COLUMNS = {
    'users': ('id', 'name', 'email', 'password'),
    'friends': ('a', 'b'), 'teams': ('name', 'owner'),
    'members': ('team', 'user'), 'invites': ('sender', 'receiver', 'status'),
}

TABLES = [
    """CREATE TABLE calendar_events (
        id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id),
        title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 100),
        start_at TEXT NOT NULL, end_at TEXT NOT NULL,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        CHECK(start_at < end_at))""",
    "CREATE INDEX events_owner_time ON calendar_events(owner,start_at,end_at)",
    """CREATE TABLE bookings (
        id INTEGER PRIMARY KEY, sender TEXT NOT NULL REFERENCES users(id),
        target_type TEXT NOT NULL CHECK(target_type IN ('user','group')),
        target_user TEXT REFERENCES users(id),
        target_team INTEGER REFERENCES teams(id) ON DELETE SET NULL,
        target_name TEXT NOT NULL, title TEXT NOT NULL, contact TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending'
            CHECK(status IN ('pending','accepted','rejected')),
        resolution_reason TEXT CHECK(resolution_reason IS NULL OR resolution_reason='group_deleted'),
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        CHECK((target_type='user' AND target_user IS NOT NULL AND target_team IS NULL)
           OR (target_type='group' AND target_user IS NULL)))""",
    "CREATE INDEX bookings_sender ON bookings(sender,created_at)",
    """CREATE TABLE booking_slots (
        booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
        date TEXT NOT NULL, time TEXT NOT NULL,
        PRIMARY KEY(booking_id,date,time))""",
    "CREATE INDEX slots_time ON booking_slots(date,time,booking_id)",
    """CREATE TABLE booking_responses (
        booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id),
        response TEXT NOT NULL DEFAULT 'pending'
            CHECK(response IN ('pending','accepted','rejected')),
        responded_at TEXT, PRIMARY KEY(booking_id,user_id))""",
    "CREATE INDEX responses_user ON booking_responses(user_id,booking_id)",
    # Keep HTML group deletion consistent with API deletion too.
    """CREATE TRIGGER group_booking_cleanup BEFORE DELETE ON teams BEGIN
        UPDATE bookings SET status='rejected', resolution_reason='group_deleted',
            updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE target_team=OLD.id AND status='pending';
    END""",
]


def migrate(connection):
    version = connection.execute('PRAGMA user_version').fetchone()[0]
    if version > VERSION:
        raise RuntimeError('資料庫版本較新，請使用相符的程式版本。')
    if connection.execute('PRAGMA foreign_key_check').fetchone():
        raise RuntimeError('資料庫存在無效外鍵，請先備份並修復資料。')
    if version == VERSION:
        return
    # SQLite's backup API captures committed data, unlike copying an open file.
    filename = connection.execute('PRAGMA database_list').fetchone()[2]
    if filename and connection.execute('SELECT 1 FROM users LIMIT 1').fetchone():
        backup = f'{filename}.before-v{VERSION}-{uuid4().hex}.bak'
        with closing(sqlite3.connect(backup)) as destination:
            connection.backup(destination)
    try:
        connection.execute('BEGIN IMMEDIATE')
        # Another process may have migrated while this connection waited.
        if connection.execute('PRAGMA user_version').fetchone()[0] == VERSION:
            connection.commit()
            return
        if connection.execute('''SELECT t.id FROM teams t LEFT JOIN members m
                ON m.team=t.id AND m.user=t.owner WHERE m.user IS NULL''').fetchone():
            raise RuntimeError('群組擁有者缺少成員紀錄，請先備份並修復資料。')
        for table, invalid in CORE_RULES.items():
            if connection.execute(f'SELECT 1 FROM {table} WHERE {invalid}').fetchone():
                raise RuntimeError(f'{table} 存在不合法舊資料，請先備份並修復。')
            predicate = invalid
            # Replace only whole identifiers; SQL comes entirely from constants.
            for column in CORE_COLUMNS[table]:
                predicate = re.sub(r'\b' + column + r'\b', 'NEW.' + column, predicate)
            for operation in ('INSERT', 'UPDATE'):
                connection.execute(f'''CREATE TRIGGER validate_{table}_{operation.lower()}
                    BEFORE {operation} ON {table} WHEN {predicate}
                    BEGIN SELECT RAISE(ABORT,'invalid {table} row'); END''')
        columns = {row[1] for row in connection.execute('PRAGMA table_info(users)')}
        if 'account_subject' not in columns:
            connection.execute('ALTER TABLE users ADD COLUMN account_subject TEXT')
        connection.execute('CREATE UNIQUE INDEX IF NOT EXISTS users_subject ON users(account_subject)')
        for statement in TABLES:
            connection.execute(statement)
        connection.execute(f'PRAGMA user_version={VERSION}')
        connection.commit()
    except Exception:
        connection.rollback()
        raise
