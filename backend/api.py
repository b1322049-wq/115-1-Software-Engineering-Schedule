"""JSON API on the existing Flask app, users, Session and SQLite connection.

Google authentication is intentionally left to the account module. This module
never accepts a browser-supplied owner, sender or OAuth subject as identity.
"""
import re
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, date, time, timedelta, timezone

from flask import Blueprint, g, jsonify, request, session
from werkzeug.exceptions import HTTPException
from werkzeug.security import check_password_hash, generate_password_hash

UTC = timezone.utc
TAIPEI = timezone(timedelta(hours=8))


class APIError(Exception):
    def __init__(self, status, code, message):
        self.status, self.code, self.message = status, code, message


def fail(status, code, message):
    raise APIError(status, code, message)


def stamp(value=None):
    return (value or datetime.now(UTC)).astimezone(UTC).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def text_field(value, name, maximum, minimum=1):
    if not isinstance(value, str) or not minimum <= len(value.strip()) <= maximum:
        fail(400, 'VALIDATION_ERROR', f'{name}需 {minimum}～{maximum} 字。')
    return value.strip()


def payload(required=(), optional=()):
    if not request.is_json:
        fail(415, 'UNSUPPORTED_MEDIA_TYPE', '請使用 application/json。')
    value = request.get_json()
    if not isinstance(value, dict) or set(value) - set(required) - set(optional) or set(required) - set(value):
        fail(400, 'VALIDATION_ERROR', '請求欄位不完整或包含不允許的欄位。')
    return value


def parse_time(value):
    if not isinstance(value, str):
        fail(400, 'VALIDATION_ERROR', '時間需為含時區的 ISO 8601 格式。')
    try:
        result = datetime.fromisoformat(value.replace('Z', '+00:00'))
        if result.tzinfo is None or not 1900 <= result.year <= 9998:
            raise ValueError()
        return result.astimezone(UTC)
    except (ValueError, OverflowError):
        fail(400, 'VALIDATION_ERROR', '時間需為含時區的 ISO 8601 格式。')


def parse_day(value):
    try:
        if not isinstance(value, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
            raise ValueError()
        result = date.fromisoformat(value)
        if not 1900 <= result.year <= 9998:
            raise ValueError()
        return result
    except ValueError:
        fail(400, 'VALIDATION_ERROR', '日期格式必須為有效的 YYYY-MM-DD。')


def slot_interval(day, clock):
    day = parse_day(day)
    if not isinstance(clock, str) or not re.fullmatch(r'(?:0[89]|1\d|2[0-3]):(?:00|30)', clock):
        fail(400, 'VALIDATION_ERROR', '時段必須為 08:00～23:30 的半小時格。')
    start = datetime.combine(day, time.fromisoformat(clock), TAIPEI).astimezone(UTC)
    return stamp(start), stamp(start + timedelta(minutes=30))


def normalize_slots(value):
    if not isinstance(value, list) or not 1 <= len(value) <= 896:
        fail(400, 'VALIDATION_ERROR', '請選擇 1～896 個時段。')
    slots = set()
    for item in value:
        if not isinstance(item, dict) or set(item) != {'date', 'time'}:
            fail(400, 'VALIDATION_ERROR', '時段需包含 date 與 time。')
        slot_interval(item['date'], item['time'])
        slots.add((item['date'], item['time']))
    return sorted(slots)


def event_values(value):
    title = text_field(value['title'], '行程名稱', 100)
    start, end = parse_time(value['startAt']), parse_time(value['endAt'])
    local_start, local_end = start.astimezone(TAIPEI), end.astimezone(TAIPEI)
    midnight = datetime.combine(local_start.date() + timedelta(days=1), time(), TAIPEI)
    if (start >= end or local_start.hour < 8 or local_end > midnight
            or any(t.minute not in (0, 30) or t.second or t.microsecond for t in (start, end))):
        fail(400, 'VALIDATION_ERROR', '起訖需為當日 08:00～24:00 的半小時邊界，且開始早於結束。')
    return title, stamp(start), stamp(end)


def public_user(row, own=False):
    value = {'id': row['id'], 'name': row['name'], 'handle': '@' + row['id'], 'avatarClass': ''}
    if own:
        value['email'] = row['email']
    return value


def register_backend(app, db, me):
    api = Blueprint('backend', __name__, url_prefix='/api')

    def one(sql, args=()):
        return db().execute(sql, args).fetchone()

    def rows(sql, args=()):
        return db().execute(sql, args).fetchall()

    def ok(value, status=200):
        return jsonify(data=value), status

    def uid():
        return session['uid']

    @contextmanager
    def write():
        connection = db()
        try:
            connection.execute('BEGIN IMMEDIATE')
            yield connection
            connection.commit()
        except Exception:
            connection.rollback()
            raise

    def get_user(user_id):
        row = one('SELECT * FROM users WHERE id=?', (user_id,))
        if not row:
            fail(404, 'NOT_FOUND', '找不到使用者。')
        return row

    def get_group(group_id, owner_only=False):
        group = one('SELECT * FROM teams WHERE id=?', (group_id,))
        if not group:
            fail(404, 'NOT_FOUND', '找不到群組。')
        if owner_only:
            allowed = group['owner'] == uid()
        else:
            allowed = one('SELECT 1 FROM members WHERE team=? AND user=?', (group['id'], uid()))
        if not allowed:
            fail(403, 'FORBIDDEN', '你沒有權限存取這個群組。')
        return group

    def is_friend(a, b):
        return one('SELECT 1 FROM friends WHERE a=? AND b=?', tuple(sorted((a, b))))

    def group_json(group):
        members = rows('SELECT u.* FROM users u JOIN members m ON m.user=u.id WHERE m.team=? ORDER BY u.id', (group['id'],))
        return {'id': str(group['id']), 'name': group['name'], 'ownerId': group['owner'],
                'memberCount': len(members), 'members': [public_user(u) for u in members]}

    def event_json(row):
        return dict(id=str(row['id']), ownerId=row['owner'], title=row['title'],
                    startAt=row['start_at'], endAt=row['end_at'],
                    createdAt=row['created_at'], updatedAt=row['updated_at'])

    def get_event(event_id):
        event = one('SELECT * FROM calendar_events WHERE id=?', (event_id,))
        if not event:
            fail(404, 'NOT_FOUND', '找不到行程。')
        if event['owner'] != uid():
            fail(403, 'FORBIDDEN', '只能存取自己的行程。')
        return event

    def busy(user_id, exclude_booking=None, include_events=True):
        intervals = []
        if include_events:
            intervals.extend((r['start_at'], r['end_at']) for r in rows(
                'SELECT start_at,end_at FROM calendar_events WHERE owner=?', (user_id,)))
        accepted = rows('''SELECT s.date,s.time FROM booking_slots s JOIN bookings b ON b.id=s.booking_id
            WHERE b.status='accepted' AND b.id<>? AND (b.sender=? OR EXISTS
            (SELECT 1 FROM booking_responses r WHERE r.booking_id=b.id AND r.user_id=?))''',
            (exclude_booking or -1, user_id, user_id))
        intervals.extend(slot_interval(r['date'], r['time']) for r in accepted)
        return intervals

    def assert_free(user_ids, intervals, exclude_booking=None, include_events=True):
        for user_id in user_ids:
            if any(a < d and c < b for a, b in intervals
                   for c, d in busy(user_id, exclude_booking, include_events)):
                fail(409, 'SLOT_CONFLICT', '所選時間與行程或已成立預約衝突，請改選其他時段。')

    # Guard /api even when routing fails (404/405), without changing HTML forms.
    @app.before_request
    def api_guard():
        if not (request.path == '/api' or request.path.startswith('/api/')):
            return None
        session.setdefault('csrf', secrets.token_hex(24))
        public = {'backend.health', 'backend.session_info', 'backend.register', 'backend.login'}
        if request.endpoint not in public and not me():
            fail(401, 'UNAUTHENTICATED', '請先登入。')
        if request.method in ('POST', 'PATCH', 'DELETE', 'PUT'):
            token = request.headers.get('X-CSRF-Token', '')
            if not token.isascii() or not secrets.compare_digest(session['csrf'], token):
                fail(403, 'CSRF_INVALID', '驗證已失效，請重新整理後再試。')
        if request.method in ('GET', 'HEAD'):
            # A list and its nested rows must describe the same DB snapshot.
            db().execute('BEGIN')

    @app.errorhandler(APIError)
    def api_error(error):
        return jsonify(error={'code': error.code, 'message': error.message}), error.status

    # Existing 400/403/404 HTML handlers take precedence over HTTPException, so
    # wrap those as well and delegate non-API requests to their original handler.
    previous = {code: app.error_handler_spec.get(None, {}).get(code, {}).copy()
                for code in (400, 403, 404)}

    def http_error(error):
        if request.path == '/api' or request.path.startswith('/api/'):
            codes = {400: 'VALIDATION_ERROR', 401: 'UNAUTHENTICATED', 403: 'FORBIDDEN',
                     404: 'NOT_FOUND', 405: 'METHOD_NOT_ALLOWED', 413: 'PAYLOAD_TOO_LARGE',
                     415: 'UNSUPPORTED_MEDIA_TYPE'}
            messages = {400: 'JSON 格式無效。', 404: '找不到 API。', 405: '不支援這個 HTTP 方法。',
                        413: '請求資料過大。', 415: '請使用 application/json。'}
            response = error.get_response()
            response.set_data(app.json.dumps({'error': {'code': codes.get(error.code, 'HTTP_ERROR'),
                                                       'message': messages.get(error.code, '請求無法處理。')}}))
            response.content_type = 'application/json'
            return response
        for handler in previous.get(error.code, {}).values():
            return handler(error)
        return error

    app.register_error_handler(HTTPException, http_error)
    for code in (400, 403, 404):
        app.register_error_handler(code, http_error)

    @app.errorhandler(sqlite3.Error)
    def database_error(error):
        connection = g.get('db')
        if connection is not None:
            connection.rollback()
        if not (request.path == '/api' or request.path.startswith('/api/')):
            app.logger.exception('Database request failed')
            return '資料庫暫時無法使用。', 503
        app.logger.error('Database request failed: %s (%s)', type(error).__name__, getattr(error, 'sqlite_errorname', 'unknown'))
        if isinstance(error, sqlite3.IntegrityError) and getattr(error, 'sqlite_errorcode', None) in (
                sqlite3.SQLITE_CONSTRAINT_UNIQUE, sqlite3.SQLITE_CONSTRAINT_PRIMARYKEY):
            return jsonify(error={'code': 'DUPLICATE', 'message': '資料重複或關聯已變更。'}), 409
        if isinstance(error, sqlite3.IntegrityError):
            return jsonify(error={'code': 'INTERNAL_ERROR', 'message': '資料寫入失敗，已取消本次操作。'}), 500
        return jsonify(error={'code': 'DATABASE_UNAVAILABLE', 'message': '資料庫暫時無法使用，請稍後再試。'}), 503

    @app.errorhandler(Exception)
    def unexpected_error(error):
        if not (request.path == '/api' or request.path.startswith('/api/')):
            # Preserve development traceback behavior for the teammate's pages.
            if app.testing:
                raise error
            app.logger.exception('Page request failed')
            return '服務暫時無法使用。', 500
        app.logger.error('API request failed: %s', type(error).__name__)
        return jsonify(error={'code': 'INTERNAL_ERROR', 'message': '服務暫時無法使用，請稍後再試。'}), 500

    @api.get('/health')
    def health():
        one('SELECT count(*) FROM users')
        return ok({'status': 'ok', 'database': 'ok'})

    @api.get('/session')
    def session_info():
        user = me()
        return ok({'authenticated': user is not None, 'user': public_user(user, True) if user else None,
                   'csrfToken': session['csrf']})

    @api.post('/auth/register')
    def register():
        value = payload(('name', 'email', 'password'))
        name = text_field(value['name'], '姓名', 40)
        email = text_field(value['email'], 'Email', 254).lower()
        password = value['password']
        if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email) or not isinstance(password, str) or not 8 <= len(password) <= 128:
            fail(400, 'VALIDATION_ERROR', '請填有效 Email 與 8～128 字密碼。')
        password_hash = generate_password_hash(password)
        with write():
            if one('SELECT 1 FROM users WHERE email=?', (email,)):
                fail(409, 'DUPLICATE', '這個 Email 已經註冊。')
            for _ in range(5):
                user_id = 'SJ-' + secrets.token_hex(4).upper()
                if not one('SELECT 1 FROM users WHERE id=?', (user_id,)):
                    break
            else:
                fail(503, 'DATABASE_UNAVAILABLE', '暫時無法建立帳號，請重試。')
            db().execute('INSERT INTO users(id,name,email,password) VALUES(?,?,?,?)',
                         (user_id, name, email, password_hash))
        session.clear()
        session.update(uid=user_id, csrf=secrets.token_hex(24))
        return ok(public_user(get_user(user_id), True), 201)

    @api.post('/auth/login')
    def login():
        value = payload(('email', 'password'))
        email = text_field(value['email'], 'Email', 254).lower()
        password = value['password']
        user = one('SELECT * FROM users WHERE email=?', (email,))
        if not isinstance(password, str) or not 1 <= len(password) <= 128 or not user or not check_password_hash(user['password'], password):
            fail(401, 'UNAUTHENTICATED', 'Email 或密碼錯誤。')
        session.clear()
        session.update(uid=user['id'], csrf=secrets.token_hex(24))
        return ok(public_user(user, True))

    @api.post('/auth/logout')
    def logout():
        payload()
        session.clear()
        return ok({'loggedOut': True})

    @api.route('/users/me', methods=['GET', 'PATCH'])
    def current_user():
        if request.method == 'PATCH':
            value = payload(('name',))
            name = text_field(value['name'], '姓名', 40)
            with write():
                db().execute('UPDATE users SET name=? WHERE id=?', (name, uid()))
        return ok(public_user(me(), True))

    @api.get('/users/<user_id>')
    def user_by_id(user_id):
        return ok(public_user(get_user(user_id)))

    @api.route('/events', methods=['GET', 'POST'])
    def events():
        if request.method == 'GET':
            start, end = parse_time(request.args.get('from')), parse_time(request.args.get('to'))
            if not timedelta(0) < end - start <= timedelta(days=28):
                fail(400, 'VALIDATION_ERROR', '查詢範圍需大於零且不超過 28 日。')
            result = rows('SELECT * FROM calendar_events WHERE owner=? AND start_at<? AND end_at>? ORDER BY start_at,id',
                          (uid(), stamp(end), stamp(start)))
            return ok([event_json(r) for r in result])
        value = payload(('title', 'startAt', 'endAt'))
        title, start, end = event_values(value)
        with write():
            assert_free([uid()], [(start, end)], include_events=False)
            now = stamp()
            result = db().execute('INSERT INTO calendar_events(owner,title,start_at,end_at,created_at,updated_at) VALUES(?,?,?,?,?,?)',
                                  (uid(), title, start, end, now, now))
            event_id = result.lastrowid
        return ok(event_json(get_event(event_id)), 201)

    @api.patch('/events/slots')
    def edit_event_slots():
        """原有拖曳忙碌／空閒的一次性交易，保留未被清除的行程片段。"""
        value = payload(('states',))['states']
        if not isinstance(value, list) or not 1 <= len(value) <= 896:
            fail(400, 'VALIDATION_ERROR', '請提供 1～896 個時段狀態。')
        states = {}
        for item in value:
            if not isinstance(item, dict) or set(item) != {'date', 'time', 'busy'} or type(item['busy']) is not bool:
                fail(400, 'VALIDATION_ERROR', '時段需包含 date、time 與布林 busy。')
            states[slot_interval(item['date'], item['time'])] = item['busy']
        with write():
            # Validate every busy slot before clearing or splitting anything.
            assert_free([uid()], [interval for interval, busy_value in states.items() if busy_value], include_events=False)
            now = stamp()
            for (start, end), busy_value in sorted(states.items()):
                existing = rows('SELECT * FROM calendar_events WHERE owner=? AND start_at<? AND end_at>?', (uid(), end, start))
                if busy_value:
                    if not existing:
                        db().execute('INSERT INTO calendar_events(owner,title,start_at,end_at,created_at,updated_at) VALUES(?,?,?,?,?,?)',
                                     (uid(), '個人忙碌', start, end, now, now))
                else:
                    for event in existing:
                        db().execute('DELETE FROM calendar_events WHERE id=?', (event['id'],))
                        for left, right in ((event['start_at'], start), (end, event['end_at'])):
                            if left < right:
                                db().execute('INSERT INTO calendar_events(owner,title,start_at,end_at,created_at,updated_at) VALUES(?,?,?,?,?,?)',
                                             (uid(), event['title'], left, right, event['created_at'], now))
        return ok({'updatedSlots': len(states)})

    @api.route('/events/<int:event_id>', methods=['GET', 'PATCH', 'DELETE'])
    def event_by_id(event_id):
        if request.method == 'GET':
            return ok(event_json(get_event(event_id)))
        value = payload(optional=('title', 'startAt', 'endAt')) if request.method == 'PATCH' else None
        if value == {}:
            fail(400, 'VALIDATION_ERROR', '至少提供一個修改欄位。')
        with write():
            event = get_event(event_id)
            if request.method == 'DELETE':
                db().execute('DELETE FROM calendar_events WHERE id=?', (event_id,))
            else:
                merged = event_json(event)
                merged.update(value)
                title, start, end = event_values(merged)
                assert_free([uid()], [(start, end)], include_events=False)
                db().execute('UPDATE calendar_events SET title=?,start_at=?,end_at=?,updated_at=? WHERE id=?',
                             (title, start, end, stamp(), event_id))
        if request.method == 'DELETE':
            return ok({'id': str(event_id), 'deleted': True})
        return ok(event_json(get_event(event_id)))

    @api.get('/friends')
    def friends():
        result = rows('''SELECT u.* FROM users u JOIN friends f
            ON u.id=CASE WHEN f.a=? THEN f.b ELSE f.a END
            WHERE f.a=? OR f.b=? ORDER BY u.id''', (uid(), uid(), uid()))
        return ok([public_user(u) for u in result])

    @api.delete('/friends/<user_id>')
    def remove_friend(user_id):
        with write():
            if not is_friend(uid(), user_id):
                fail(404, 'NOT_FOUND', '找不到好友關係。')
            db().execute('DELETE FROM friends WHERE a=? AND b=?', tuple(sorted((uid(), user_id))))
        return ok({'id': user_id, 'deleted': True})

    @api.route('/groups', methods=['GET', 'POST'])
    def groups():
        if request.method == 'GET':
            result = rows('SELECT t.* FROM teams t JOIN members m ON m.team=t.id WHERE m.user=? ORDER BY t.id', (uid(),))
            return ok([group_json(g) for g in result])
        value = payload(('name',))
        name = text_field(value['name'], '群組名稱', 60)
        with write():
            group_id = db().execute('INSERT INTO teams(name,owner) VALUES(?,?)', (name, uid())).lastrowid
            db().execute('INSERT INTO members(team,user) VALUES(?,?)', (group_id, uid()))
        return ok(group_json(get_group(group_id)), 201)

    @api.route('/groups/<int:group_id>', methods=['GET', 'PATCH', 'DELETE'])
    def group_by_id(group_id):
        if request.method == 'GET':
            return ok(group_json(get_group(group_id)))
        name = text_field(payload(('name',))['name'], '群組名稱', 60) if request.method == 'PATCH' else None
        with write():
            get_group(group_id, owner_only=True)
            if request.method == 'DELETE':
                db().execute('DELETE FROM teams WHERE id=?', (group_id,))
            else:
                db().execute('UPDATE teams SET name=? WHERE id=?', (name, group_id))
        if request.method == 'DELETE':
            return ok({'id': str(group_id), 'deleted': True})
        return ok(group_json(get_group(group_id)))

    @api.delete('/groups/<int:group_id>/members/<user_id>')
    def remove_member(group_id, user_id):
        with write():
            group = get_group(group_id, owner_only=True)
            if user_id == group['owner']:
                fail(409, 'STATE_CONFLICT', '不能移除群組擁有者。')
            if not db().execute('DELETE FROM members WHERE team=? AND user=?', (group_id, user_id)).rowcount:
                fail(404, 'NOT_FOUND', '找不到群組成員。')
        return ok({'id': user_id, 'deleted': True})

    def invitation_json(inv):
        group = one('SELECT id,name FROM teams WHERE id=?', (inv['team'],))
        return {'id': str(inv['id']), 'type': 'group' if inv['team'] is not None else 'friend',
                'sender': public_user(get_user(inv['sender'])), 'receiver': public_user(get_user(inv['receiver'])),
                'group': {'id': str(group['id']), 'name': group['name']} if group else None, 'status': inv['status']}

    def box_arg():
        box = request.args.get('box')
        if box not in ('sent', 'received'):
            fail(400, 'VALIDATION_ERROR', 'box 必須是 received 或 sent。')
        return box

    @api.route('/invitations', methods=['GET', 'POST'])
    def invitations():
        if request.method == 'GET':
            column = 'sender' if box_arg() == 'sent' else 'receiver'
            result = rows(f'SELECT * FROM invites WHERE {column}=? ORDER BY id DESC', (uid(),))
            return ok([invitation_json(r) for r in result])
        value = payload(('targetId',), ('groupId',))
        target = text_field(value['targetId'], '使用者 ID', 100)
        group_id = value.get('groupId')
        if group_id is not None and (not isinstance(group_id, str) or not re.fullmatch(r'[1-9]\d*', group_id)):
            fail(400, 'VALIDATION_ERROR', 'groupId 必須為群組 ID 字串或 null。')
        with write():
            get_user(target)
            if target == uid():
                fail(400, 'VALIDATION_ERROR', '不能邀請自己。')
            if group_id is not None:
                get_group(group_id, owner_only=True)
                if not is_friend(uid(), target):
                    fail(403, 'FORBIDDEN', '只能邀請自己的好友入群。')
                exists = one('SELECT 1 FROM members WHERE team=? AND user=?', (group_id, target))
            else:
                exists = is_friend(uid(), target)
            if exists:
                fail(409, 'DUPLICATE', '對方已經是好友或成員。')
            invite_id = db().execute('INSERT INTO invites(sender,receiver,team) VALUES(?,?,?)',
                                     (uid(), target, group_id)).lastrowid
        return ok(invitation_json(one('SELECT * FROM invites WHERE id=?', (invite_id,))), 201)

    def action_value():
        value = payload(('action',))['action']
        if value not in ('accept', 'reject'):
            fail(400, 'VALIDATION_ERROR', 'action 必須為 accept 或 reject。')
        return 'accepted' if value == 'accept' else 'rejected'

    @api.patch('/invitations/<int:invite_id>')
    def reply_invitation(invite_id):
        response = action_value()
        with write():
            inv = one('SELECT * FROM invites WHERE id=?', (invite_id,))
            if not inv:
                fail(404, 'NOT_FOUND', '找不到邀請。')
            if inv['receiver'] != uid():
                fail(403, 'FORBIDDEN', '只能回覆自己的邀請。')
            if inv['status'] != 'pending':
                if inv['status'] != response:
                    fail(409, 'STATE_CONFLICT', '邀請已處理，不能變更回覆。')
            else:
                if response == 'accepted':
                    if inv['team'] is None:
                        db().execute('INSERT OR IGNORE INTO friends(a,b) VALUES(?,?)', tuple(sorted((inv['sender'], uid()))))
                    else:
                        group = one('SELECT * FROM teams WHERE id=?', (inv['team'],))
                        if not group or group['owner'] != inv['sender'] or not is_friend(uid(), inv['sender']):
                            fail(409, 'STATE_CONFLICT', '邀請已失效。')
                        db().execute('INSERT OR IGNORE INTO members(team,user) VALUES(?,?)', (inv['team'], uid()))
                db().execute('UPDATE invites SET status=? WHERE id=?', (response, invite_id))
        return ok(invitation_json(one('SELECT * FROM invites WHERE id=?', (invite_id,))))

    def booking_json(booking):
        responses = rows('''SELECT r.*,u.name FROM booking_responses r JOIN users u ON u.id=r.user_id
            WHERE booking_id=? ORDER BY user_id''', (booking['id'],))
        mine = next((r['response'] for r in responses if r['user_id'] == uid()), None)
        target_id = booking['target_user'] if booking['target_type'] == 'user' else booking['target_team']
        return {'id': str(booking['id']), 'sender': public_user(get_user(booking['sender'])),
                'target': {'type': booking['target_type'], 'id': str(target_id) if target_id is not None else None,
                           'name': booking['target_name'], 'avatarClass': '', 'deleted': target_id is None},
                'title': booking['title'], 'contact': booking['contact'], 'note': booking['note'],
                'slots': [dict(date=r['date'], time=r['time']) for r in rows(
                    'SELECT date,time FROM booking_slots WHERE booking_id=? ORDER BY date,time', (booking['id'],))],
                'participants': [dict(userId=r['user_id'], name=r['name'], response=r['response'], respondedAt=r['responded_at']) for r in responses],
                'myResponse': mine, 'canRespond': booking['status'] == 'pending' and mine == 'pending',
                'status': booking['status'], 'resolutionReason': booking['resolution_reason'],
                'createdAt': booking['created_at'], 'updatedAt': booking['updated_at']}

    @api.route('/bookings', methods=['GET', 'POST'])
    def bookings():
        if request.method == 'GET':
            condition = 'b.sender=?' if box_arg() == 'sent' else 'EXISTS(SELECT 1 FROM booking_responses r WHERE r.booking_id=b.id AND r.user_id=?)'
            result = rows(f'SELECT b.* FROM bookings b WHERE {condition} ORDER BY b.created_at DESC,b.id DESC', (uid(),))
            return ok([booking_json(b) for b in result])
        value = payload(('targetType', 'targetId', 'title', 'contact', 'slots'), ('note',))
        target_type = value['targetType']
        target_id = text_field(value['targetId'], '預約對象 ID', 100)
        title = text_field(value['title'], '預約主題', 100)
        contact = text_field(value['contact'], '聯絡方式', 200)
        note = text_field(value.get('note', ''), '備註', 2000, 0)
        slots = normalize_slots(value['slots'])
        with write():
            if target_type == 'user':
                target = get_user(target_id)
                if not is_friend(uid(), target_id):
                    fail(403, 'FORBIDDEN', '預約對象必須是好友。')
                recipients, name, target_user, target_team = [target_id], target['name'], target_id, None
            elif target_type == 'group':
                if not re.fullmatch(r'[1-9]\d*', target_id):
                    fail(400, 'VALIDATION_ERROR', '群組 ID 格式錯誤。')
                group = get_group(target_id)
                recipients = [r['user'] for r in rows('SELECT user FROM members WHERE team=? AND user<>? ORDER BY user', (group['id'], uid()))]
                if not recipients:
                    fail(400, 'VALIDATION_ERROR', '群組至少需要一位其他成員。')
                name, target_user, target_team = group['name'], None, group['id']
            else:
                fail(400, 'VALIDATION_ERROR', 'targetType 必須為 user 或 group。')
            assert_free([uid()] + recipients, [slot_interval(*s) for s in slots])
            now = stamp()
            booking_id = db().execute('''INSERT INTO bookings(sender,target_type,target_user,target_team,target_name,title,contact,note,created_at,updated_at)
                VALUES(?,?,?,?,?,?,?,?,?,?)''', (uid(), target_type, target_user, target_team, name, title, contact, note, now, now)).lastrowid
            db().executemany('INSERT INTO booking_slots(booking_id,date,time) VALUES(?,?,?)', [(booking_id, *s) for s in slots])
            db().executemany('INSERT INTO booking_responses(booking_id,user_id) VALUES(?,?)', [(booking_id, u) for u in recipients])
        return ok(booking_json(one('SELECT * FROM bookings WHERE id=?', (booking_id,))), 201)

    @api.patch('/bookings/<int:booking_id>')
    def review_booking(booking_id):
        response = action_value()
        with write():
            booking = one('SELECT * FROM bookings WHERE id=?', (booking_id,))
            if not booking:
                fail(404, 'NOT_FOUND', '找不到預約。')
            mine = one('SELECT * FROM booking_responses WHERE booking_id=? AND user_id=?', (booking_id, uid()))
            if not mine:
                fail(403, 'FORBIDDEN', '只有收件參與者能回覆自己的預約。')
            if mine['response'] == response:
                return ok(booking_json(booking))
            if mine['response'] != 'pending' or booking['status'] != 'pending':
                fail(409, 'STATE_CONFLICT', '預約或本人回覆已確定，不能變更。')
            recipients = [r['user_id'] for r in rows('SELECT user_id FROM booking_responses WHERE booking_id=?', (booking_id,))]
            if response == 'accepted':
                slots = rows('SELECT date,time FROM booking_slots WHERE booking_id=?', (booking_id,))
                assert_free([booking['sender']] + recipients,
                            [slot_interval(s['date'], s['time']) for s in slots], booking_id)
            now = stamp()
            db().execute('UPDATE booking_responses SET response=?,responded_at=? WHERE booking_id=? AND user_id=?', (response, now, booking_id, uid()))
            states = [r['response'] for r in rows('SELECT response FROM booking_responses WHERE booking_id=?', (booking_id,))]
            status = 'rejected' if 'rejected' in states else ('accepted' if all(s == 'accepted' for s in states) else 'pending')
            db().execute('UPDATE bookings SET status=?,updated_at=? WHERE id=?', (status, now, booking_id))
        return ok(booking_json(one('SELECT * FROM bookings WHERE id=?', (booking_id,))))

    @api.get('/availability')
    def availability():
        start_day, end_day = parse_day(request.args.get('from')), parse_day(request.args.get('to'))
        if not timedelta(0) < end_day - start_day <= timedelta(days=28):
            fail(400, 'VALIDATION_ERROR', '查詢範圍需大於零且不超過 28 日。')
        target_type, target_id = request.args.get('targetType'), request.args.get('targetId')
        if target_type == 'user':
            get_user(target_id)
            if target_id != uid() and not is_friend(uid(), target_id):
                fail(403, 'FORBIDDEN', '只能查詢本人或好友的忙碌時間。')
            users = [target_id]
        elif target_type == 'group':
            group = get_group(target_id)
            users = [r['user'] for r in rows('SELECT user FROM members WHERE team=? ORDER BY user', (group['id'],))]
        else:
            fail(400, 'VALIDATION_ERROR', 'targetType 必須為 user 或 group。')
        lower = stamp(datetime.combine(start_day, time(), TAIPEI))
        upper = stamp(datetime.combine(end_day, time(), TAIPEI))
        result = []
        for user_id in users:
            merged = []
            for start, end in sorted((max(a, lower), min(b, upper)) for a, b in busy(user_id) if a < upper and b > lower):
                if merged and start <= merged[-1]['endAt']:
                    merged[-1]['endAt'] = max(end, merged[-1]['endAt'])
                else:
                    merged.append({'startAt': start, 'endAt': end})
            result.append({'userId': user_id, 'busy': merged})
        return ok({'targetType': target_type, 'targetId': target_id, 'timezone': 'Asia/Taipei',
                   'from': start_day.isoformat(), 'to': end_day.isoformat(), 'members': result})

    app.register_blueprint(api)
