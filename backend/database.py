# 【蔡勁宏｜後端新增】以新增式 v1 遷移擴充共用 DB；原 users／friends／teams／members／invites schema 來自帳號模組。
"""Additive migration for the shared database; never replace teammates' tables."""
import re
import sqlite3
from contextlib import closing
from uuid import uuid4

VERSION = 1

# Add constraints to legacy tables without rebuilding or renaming their data.
# These predicates also validate existing rows before installing the triggers.
# 【蔡勁宏｜資料庫新增】原表由帳號模組提供；以下只用 triggers 補必填／合法值，遷移前先檢查舊資料，不重建或清空原表。
CORE_RULES = {
    'users': "id IS NULL OR name IS NULL OR email IS NULL OR password IS NULL OR length(trim(name)) NOT BETWEEN 1 AND 40",
    'friends': 'a IS NULL OR b IS NULL OR NOT(a<b)',
    'teams': 'name IS NULL OR owner IS NULL OR length(trim(name)) NOT BETWEEN 1 AND 60',
    'members': 'team IS NULL OR user IS NULL',
    'invites': "sender IS NULL OR receiver IS NULL OR sender=receiver OR status IS NULL OR status NOT IN ('pending','accepted','rejected')",
}
# 【蔡勁宏｜資料庫新增】觸發器所用欄位只取程式白名單，不拼接使用者提供的 SQL 名稱。
CORE_COLUMNS = {
    'users': ('id', 'name', 'email', 'password'),
    'friends': ('a', 'b'), 'teams': ('name', 'owner'),
    'members': ('team', 'user'), 'invites': ('sender', 'receiver', 'status'),
}

# 【蔡勁宏｜資料庫新增】新增行程、預約、時段與參與者表；主外鍵／唯一限制維持關聯，slots 保留不連續的多選。
TABLES = [
    # 【蔡勁宏｜資料庫新增】行程屬於單一使用者；DB 檢查先後順序，完整日期／半小時／權限另由 API 驗證。
    """CREATE TABLE calendar_events (
        id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id),
        title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 100),
        start_at TEXT NOT NULL, end_at TEXT NOT NULL,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        CHECK(start_at < end_at))""",
    "CREATE INDEX events_owner_time ON calendar_events(owner,start_at,end_at)",
    # 【蔡勁宏｜資料庫新增】預約主表保存發起者、目標快照與整體狀態，user／group 分欄維持真正外鍵。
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
    # 【蔡勁宏｜資料庫新增】每一半小時格獨立保存，跨日／跨週也不把中間空格錯當成忙碌。
    """CREATE TABLE booking_slots (
        booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
        date TEXT NOT NULL, time TEXT NOT NULL,
        PRIMARY KEY(booking_id,date,time))""",
    "CREATE INDEX slots_time ON booking_slots(date,time,booking_id)",
    # 【蔡勁宏｜資料庫新增】每位收件參與者各一筆，避免第一個人接受就代表整個群組；複合主鍵防重複。
    """CREATE TABLE booking_responses (
        booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id),
        response TEXT NOT NULL DEFAULT 'pending'
            CHECK(response IN ('pending','accepted','rejected')),
        responded_at TEXT, PRIMARY KEY(booking_id,user_id))""",
    "CREATE INDEX responses_user ON booking_responses(user_id,booking_id)",
    # Keep HTML group deletion consistent with API deletion too.
    # 【蔡勁宏｜資料庫新增】刪組需同步結束 pending 預約並保留原因；trigger 讓原 HTML 與 JSON 刪組入口同樣適用。
    """CREATE TRIGGER group_booking_cleanup BEFORE DELETE ON teams BEGIN
        UPDATE bookings SET status='rejected', resolution_reason='group_deleted',
            updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE target_team=OLD.id AND status='pending';
    END""",
]


# 【蔡勁宏｜後端新增】先檢查版本與外鍵並備份有帳號的舊 DB，再同交易加入欄位、表、約束與版本，失敗保留原資料。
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
        # 【蔡勁宏｜資料庫新增】Google subject 只保留可空唯一欄位；不要求憑證、不實作 OAuth，原本機登入保持可用。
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
