# 【蔡勁宏｜驗收與整合新增】新增 API／資料庫驗收，不把張耘睿的原 5 項測試列為新增成果；使用暫存 DB。
"""Real HTTP-contract, persistence, authorization and transaction tests.

All data is isolated in temporary databases. No server or project instance
directory is created, and no Google credentials are needed.
"""
import sqlite3
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

from werkzeug.security import check_password_hash, generate_password_hash

from backend.accounts import ACCOUNT_MODULE, account_module
from backend.app import create_app

SCHEMA = account_module().SCHEMA


class BackendTests(unittest.TestCase):
    # 【蔡勁宏｜驗收新增】共用測試密碼雜湊以縮短執行時間，不改正式密碼儲存規則。
    @classmethod
    def setUpClass(cls):
        cls.password_hash = generate_password_hash('testing123')

    # 【蔡勁宏｜驗收新增】每個案例新建暫存 DB 與四個獨立 client，不使用真實帳號或資料庫。
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.database = str(Path(self.tmp.name) / 'test.db')
        self.config = {'TESTING': True, 'DATABASE': self.database, 'SECRET_KEY': 'test-only'}
        self.app = create_app(self.config)
        self.ids = ['SJ-0000000' + name for name in 'ABCD']
        with closing(sqlite3.connect(self.database)) as connection:
            connection.executemany('INSERT INTO users(id,name,email,password) VALUES(?,?,?,?)',
                [(user_id, name, name.lower() + '@example.test', self.password_hash)
                 for user_id, name in zip(self.ids, 'ABCD')])
            connection.commit()
        self.clients = [self.client(user_id) for user_id in self.ids]
        self.a, self.b, self.c, self.d = self.clients

    def client(self, user_id):
        client = self.app.test_client()
        with client.session_transaction() as session:
            session.update(uid=user_id, csrf='test-csrf')
        return client

    # 【蔡勁宏｜驗收新增】所有 JSON 請求附目前 client 的 CSRF，並同時檢查 HTTP 狀態與 data／error 契約。
    def call(self, client, method, path, value=None, status=200):
        with client.session_transaction() as session:
            token = session.get('csrf')
        response = client.open(path, method=method, json=value,
                               headers={'X-CSRF-Token': token or ''})
        self.assertEqual(response.status_code, status, response.get_data(as_text=True))
        self.assertTrue(response.is_json, response.get_data(as_text=True))
        data = response.get_json()
        self.assertIn('data' if status < 400 else 'error', data)
        return data.get('data') if status < 400 else data['error']

    # 【蔡勁宏｜驗收新增】獨立連線比對實際資料、開外鍵並明確 close，不只檢查畫面文字。
    def sql(self, statement, args=()):
        with closing(sqlite3.connect(self.database)) as connection:
            connection.execute('PRAGMA foreign_keys=ON')
            result = connection.execute(statement, args).fetchall()
            connection.commit()
            return result

    # 【蔡勁宏｜驗收新增】B 系列：比對暫存 DB 的業務表，確認失敗不改資料；不存取正式 DB 或真實憑證。
    def data_snapshot(self):
        tables = ('users', 'friends', 'teams', 'members', 'invites',
                  'calendar_events', 'bookings', 'booking_slots', 'booking_responses')
        with closing(sqlite3.connect(self.database)) as connection:
            return {table: connection.execute(f'SELECT * FROM {table} ORDER BY rowid').fetchall()
                    for table in tables}

    # 【蔡勁宏｜驗收新增】B06/B07：檢查 HTTP 公開欄位與實際行程欄位對應，連同建立／更新時間一起比對。
    def assert_event_stored(self, event):
        self.assertEqual(self.sql('''SELECT id,owner,title,start_at,end_at,created_at,updated_at
            FROM calendar_events WHERE id=?''', (event['id'],)),
            [(int(event['id']), event['ownerId'], event['title'], event['startAt'],
              event['endAt'], event['createdAt'], event['updatedAt'])])

    def friend(self, client, target_client, target_id):
        invitation = self.call(client, 'POST', '/api/invitations', {'targetId': target_id}, 201)
        self.call(target_client, 'PATCH', '/api/invitations/' + invitation['id'], {'action': 'accept'})

    def group(self):
        group = self.call(self.a, 'POST', '/api/groups', {'name': '專題組'}, 201)
        for target_client, user_id in ((self.b, self.ids[1]), (self.c, self.ids[2])):
            self.friend(self.a, target_client, user_id)
            inv = self.call(self.a, 'POST', '/api/invitations', {'targetId': user_id, 'groupId': group['id']}, 201)
            self.call(target_client, 'PATCH', '/api/invitations/' + inv['id'], {'action': 'accept'})
        return group['id']

    def booking(self, target_type='user', target_id=None, slots=None):
        return {'targetType': target_type, 'targetId': target_id or self.ids[1],
                'title': 'API 對接', 'contact': 'line: example', 'note': '',
                'slots': slots if slots is not None else [{'date': '2026-12-09', 'time': '14:00'}]}

    def event(self, start='2026-12-09T14:00:00+08:00', end='2026-12-09T15:00:00+08:00'):
        return {'title': '私人行程', 'startAt': start, 'endAt': end}

    # 【蔡勁宏｜驗收新增】B01/B02、U01：同一 JSON 註冊帳號逐一對照 me、公開查詢及 DB，直接驗證雜湊而非只看登入成功。
    def test_b_registration_contract_and_password_storage(self):
        client = self.app.test_client()
        self.call(client, 'GET', '/api/session')
        registered = self.call(client, 'POST', '/api/auth/register',
            {'name': '資料核對', 'email': ' CONTRACT@EXAMPLE.TEST ', 'password': 'testing123'}, 201)
        self.assertRegex(registered['id'], r'^SJ-[0-9A-F]{8}$')
        self.assertEqual(set(registered), {'id', 'name', 'handle', 'avatarClass', 'email'})
        self.assertEqual(self.call(client, 'GET', '/api/users/me'), registered)
        expected_public = {key: value for key, value in registered.items() if key != 'email'}
        self.assertEqual(self.call(self.b, 'GET', '/api/users/' + registered['id']), expected_public)
        session_info = self.call(client, 'GET', '/api/session')
        self.assertTrue(session_info['authenticated'])
        self.assertEqual(session_info['user'], registered)
        stored = self.sql('SELECT id,name,email,password,account_subject FROM users WHERE email=?',
                          ('contract@example.test',))
        self.assertEqual(len(stored), 1)
        user_id, name, email, password_hash, subject = stored[0]
        self.assertEqual((user_id, name, email), (registered['id'], registered['name'], registered['email']))
        self.assertIsNone(subject)
        self.assertNotEqual(password_hash, 'testing123')
        self.assertTrue(check_password_hash(password_hash, 'testing123'))
        self.assertFalse(check_password_hash(password_hash, 'wrong-password'))
        self.assertNotIn(password_hash, str(registered) + str(expected_public) + str(session_info))
        # 欄位為空時也不能忽略序列化洩漏：放入假 subject 後仍只能取公開白名單。
        self.sql('UPDATE users SET account_subject=? WHERE id=?', ('reserved-test-subject', user_id))
        self.assertEqual(self.call(client, 'GET', '/api/users/me'), registered)
        self.assertEqual(self.call(self.b, 'GET', '/api/users/' + user_id), expected_public)

    # 【蔡勁宏｜驗收新增】B02/B08、U02/U04：各次拒絕後比對全部業務表，避免只驗 HTTP 錯誤卻漏掉帳號／雜湊被改寫。
    def test_b_registration_and_auth_rejections_preserve_data(self):
        before = self.data_snapshot()
        attempts = [({'email': 'a@example.test'}, 409), ({'email': 'bad'}, 400),
                    ({'password': 'short'}, 400), ({'password': []}, 400), ({'name': ''}, 400)]
        for update, status in attempts:
            with self.subTest(update=update):
                value = {'name': '不可覆寫', 'email': 'new@example.test', 'password': 'testing123'}
                value.update(update)
                self.call(self.a, 'POST', '/api/auth/register', value, status)
                self.assertEqual(self.data_snapshot(), before)
        anonymous = self.app.test_client()
        self.call(anonymous, 'GET', '/api/session')
        self.call(anonymous, 'POST', '/api/auth/login',
                  {'email': 'a@example.test', 'password': 'wrong'}, 401)
        self.call(anonymous, 'GET', '/api/users/me', status=401)
        self.call(self.a, 'GET', '/api/users/not-found', status=404)
        self.assertEqual(self.data_snapshot(), before)

    # 【蔡勁宏｜驗收新增】B03、U05：合法更名只改自己；他人 ID／subject／密碼各自測試，拒絕時連同 name 都不能部分保存。
    def test_b_profile_forbidden_fields_preserve_all_users(self):
        before = self.data_snapshot()
        renamed = self.call(self.a, 'PATCH', '/api/users/me', {'name': '本人新姓名'})
        self.assertEqual(renamed['name'], '本人新姓名')
        after = self.data_snapshot()
        expected_users = [tuple('本人新姓名' if index == 1 and row[0] == self.ids[0] else item
                                for index, item in enumerate(row)) for row in before['users']]
        self.assertEqual(after, {**before, 'users': expected_users})
        for forbidden in ({'id': self.ids[1]}, {'account_subject': 'forged'}, {'password': 'changed123'}):
            with self.subTest(field=next(iter(forbidden))):
                self.call(self.a, 'PATCH', '/api/users/me', {'name': '不應保存', **forbidden}, 400)
                self.assertEqual(self.data_snapshot(), after)
        self.assertEqual(self.call(self.a, 'GET', '/api/users/me'), renamed)

    # 【蔡勁宏｜驗收新增】B04、U06：使用正常登入／登出流程取得 token，明確測舊 token 不能寫入；不模擬伺服器撤銷複製 cookie。
    def test_b_login_logout_csrf_lifecycle(self):
        client = self.app.test_client()
        anonymous = self.call(client, 'GET', '/api/session')
        self.assertFalse(anonymous['authenticated'])
        self.call(client, 'POST', '/api/auth/login', {'email': 'a@example.test', 'password': 'testing123'})
        first = self.call(client, 'GET', '/api/session')
        self.assertTrue(first['authenticated'])
        self.assertNotEqual(first['csrfToken'], anonymous['csrfToken'])
        before = self.data_snapshot()
        response = client.post('/api/events', json=self.event(), headers={'X-CSRF-Token': anonymous['csrfToken']})
        self.assertEqual((response.status_code, response.json['error']['code']), (403, 'CSRF_INVALID'))
        self.assertEqual(self.data_snapshot(), before)
        self.call(client, 'POST', '/api/auth/logout', {})
        self.call(client, 'GET', '/api/users/me', status=401)
        logged_out = self.call(client, 'GET', '/api/session')
        self.assertFalse(logged_out['authenticated'])
        self.assertIsNone(logged_out['user'])
        self.assertNotEqual(logged_out['csrfToken'], first['csrfToken'])
        response = client.post('/api/events', json=self.event(), headers={'X-CSRF-Token': first['csrfToken']})
        self.assertEqual((response.status_code, response.json['error']['code']), (401, 'UNAUTHENTICATED'))
        self.assertEqual(self.data_snapshot(), before)
        self.call(client, 'POST', '/api/auth/login', {'email': 'a@example.test', 'password': 'testing123'})
        second = self.call(client, 'GET', '/api/session')
        self.assertEqual(second['user']['id'], first['user']['id'])
        self.assertEqual(len({anonymous['csrfToken'], first['csrfToken'], logged_out['csrfToken'], second['csrfToken']}), 4)
        for token in (first['csrfToken'], logged_out['csrfToken']):
            response = client.post('/api/events', json=self.event(), headers={'X-CSRF-Token': token})
            self.assertEqual((response.status_code, response.json['error']['code']), (403, 'CSRF_INVALID'))
            self.assertEqual(self.data_snapshot(), before)
        created = self.call(client, 'POST', '/api/events', self.event(), 201)
        self.assertEqual(created['ownerId'], self.ids[0])
        self.assert_event_stored(created)

    # 【蔡勁宏｜驗收新增】B05、U06：使用同一暫存 DB／key 重建應用並正常登入，不注入 uid 來冒充持久化。
    def test_b_renamed_identity_survives_app_recreation(self):
        self.call(self.a, 'PATCH', '/api/users/me', {'name': '重新登入仍在'})
        before = self.data_snapshot()
        restarted = create_app(self.config).test_client()
        anonymous = self.call(restarted, 'GET', '/api/session')
        self.assertFalse(anonymous['authenticated'])
        logged = self.call(restarted, 'POST', '/api/auth/login', {'email': 'a@example.test', 'password': 'testing123'})
        self.assertEqual((logged['id'], logged['name']), (self.ids[0], '重新登入仍在'))
        self.assertEqual(self.call(restarted, 'GET', '/api/users/me'), logged)
        current = self.call(restarted, 'GET', '/api/session')
        self.assertNotEqual(current['csrfToken'], anonymous['csrfToken'])
        self.assertEqual(self.data_snapshot(), before)

    # 【蔡勁宏｜驗收新增】B06/B07、E01/E03/E04：新增、改名稱與日期時間、查詢、刪除皆比對 DB，包含 UTC 起訖及舊範圍移除。
    def test_b_event_time_crud_matches_database(self):
        created = self.call(self.a, 'POST', '/api/events', self.event(), 201)
        self.assertEqual((created['ownerId'], created['startAt'], created['endAt']),
                         (self.ids[0], '2026-12-09T06:00:00.000Z', '2026-12-09T07:00:00.000Z'))
        self.assert_event_stored(created)
        path = '/api/events/' + created['id']
        query = '/api/events?from=2026-12-09T00:00:00%2B08:00&to=2026-12-10T00:00:00%2B08:00'
        self.assertEqual(self.call(self.a, 'GET', path), created)
        self.assertEqual(self.call(self.a, 'GET', query), [created])
        updated = self.call(self.a, 'PATCH', path, {'title': '隔日的新時間',
            'startAt': '2026-12-10T16:30:00+08:00', 'endAt': '2026-12-10T17:30:00+08:00'})
        self.assertEqual((updated['id'], updated['ownerId'], updated['title'], updated['startAt'], updated['endAt']),
                         (created['id'], self.ids[0], '隔日的新時間', '2026-12-10T08:30:00.000Z', '2026-12-10T09:30:00.000Z'))
        self.assertEqual(updated['createdAt'], created['createdAt'])
        self.assert_event_stored(updated)
        self.assertEqual(self.call(self.a, 'GET', path), updated)
        self.assertEqual(self.call(self.a, 'GET', query), [])
        new_query = '/api/events?from=2026-12-10T00:00:00%2B08:00&to=2026-12-11T00:00:00%2B08:00'
        self.assertEqual(self.call(self.a, 'GET', new_query), [updated])
        before = self.data_snapshot()
        self.call(self.a, 'PATCH', path, {'endAt': '2026-12-10T16:00:00+08:00'}, 400)
        self.assertEqual(self.data_snapshot(), before)
        self.assertEqual(self.call(self.a, 'DELETE', path), {'id': created['id'], 'deleted': True})
        self.call(self.a, 'GET', path, status=404)
        self.assertEqual(self.call(self.a, 'GET', new_query), [])
        self.assertEqual(self.sql('SELECT * FROM calendar_events WHERE id=?', (created['id'],)), [])

    # 【蔡勁宏｜驗收新增】B08、E05/E06：越權或與 accepted 衝突時全表快照不變，連合法行程的時間戳亦不可受影響。
    def test_b_event_unauthorized_and_conflict_rejections_are_atomic(self):
        self.friend(self.a, self.b, self.ids[1])
        booking = self.call(self.a, 'POST', '/api/bookings', self.booking(), 201)
        self.call(self.b, 'PATCH', '/api/bookings/' + booking['id'], {'action': 'accept'})
        # 已成立預約 14:00～14:30；相鄰行程 14:30 起允許，再加一筆重疊行程。
        event = self.call(self.a, 'POST', '/api/events', self.event('2026-12-09T14:30:00+08:00', '2026-12-09T15:30:00+08:00'), 201)
        self.call(self.a, 'POST', '/api/events', self.event('2026-12-09T15:00:00+08:00', '2026-12-09T16:00:00+08:00'), 201)
        before = self.data_snapshot()
        path = '/api/events/' + event['id']
        for method, value in [('GET', None), ('PATCH', {'title': '越權'}), ('DELETE', None)]:
            with self.subTest(method=method):
                self.call(self.b, method, path, value, 403)
                self.assertEqual(self.data_snapshot(), before)
        query = '/api/events?from=2026-12-09T00:00:00%2B08:00&to=2026-12-10T00:00:00%2B08:00'
        self.assertEqual(self.call(self.b, 'GET', query), [])
        self.call(self.a, 'POST', '/api/events', self.event(), 409)
        self.assertEqual(self.data_snapshot(), before)
        self.call(self.a, 'PATCH', path, {'startAt': '2026-12-09T14:00:00+08:00'}, 409)
        self.assertEqual(self.data_snapshot(), before)
        restarted = create_app(self.config).test_client()
        self.call(restarted, 'GET', '/api/session')
        self.call(restarted, 'POST', '/api/auth/login', {'email': 'a@example.test', 'password': 'testing123'})
        self.assertEqual(self.call(restarted, 'GET', path), event)
        availability = self.call(restarted, 'GET', '/api/availability?targetType=user&targetId=' + self.ids[0] + '&from=2026-12-09&to=2026-12-10')
        self.assertEqual(availability['members'][0]['busy'],
                         [{'startAt': '2026-12-09T06:00:00.000Z', 'endAt': '2026-12-09T08:00:00.000Z'}])
        self.assertEqual(self.data_snapshot(), before)

    # 【蔡勁宏｜驗收新增】C01、G01/G02：接受前雙方無好友、反向重送唯一、接受後固定排序一筆，重送不改寫任何表。
    def test_c_friend_invitation_relationship_and_replays(self):
        invitation = self.call(self.b, 'POST', '/api/invitations', {'targetId': self.ids[0]}, 201)
        path = '/api/invitations/' + invitation['id']
        for client in (self.a, self.b):
            self.assertEqual(self.call(client, 'GET', '/api/friends'), [])
        self.assertEqual(self.sql('SELECT sender,receiver,status FROM invites'),
                         [(self.ids[1], self.ids[0], 'pending')])
        before = self.data_snapshot()
        self.call(self.a, 'POST', '/api/invitations', {'targetId': self.ids[1]}, 409)
        self.assertEqual(self.data_snapshot(), before)
        accepted = self.call(self.a, 'PATCH', path, {'action': 'accept'})
        self.assertEqual(accepted['status'], 'accepted')
        self.assertEqual(self.sql('SELECT a,b FROM friends'), [tuple(sorted(self.ids[:2]))])
        for client, expected in ((self.a, self.ids[1]), (self.b, self.ids[0])):
            self.assertEqual([u['id'] for u in self.call(client, 'GET', '/api/friends')], [expected])
        before = self.data_snapshot()
        self.assertEqual(self.call(self.a, 'PATCH', path, {'action': 'accept'}), accepted)
        self.assertEqual(self.data_snapshot(), before)
        for client, target in ((self.a, self.ids[1]), (self.b, self.ids[0])):
            self.call(client, 'POST', '/api/invitations', {'targetId': target}, 409)
            self.assertEqual(self.data_snapshot(), before)

    # 【蔡勁宏｜驗收新增】C02、G03/G04：逐步比對 owner/B/C 的 API 與 DB 名單，入群重送與移除 owner 均不得產生副作用。
    def test_c_group_membership_replays_and_removal(self):
        group = self.call(self.a, 'POST', '/api/groups', {'name': '成員驗收組'}, 201)
        group_id = group['id']
        path = '/api/groups/' + group_id

        def assert_members(expected):
            value = self.call(self.a, 'GET', path)
            self.assertEqual(value['ownerId'], self.ids[0])
            self.assertEqual(value['memberCount'], len(expected))
            self.assertEqual([u['id'] for u in value['members']], sorted(expected))
            self.assertEqual(self.sql('SELECT user FROM members WHERE team=? ORDER BY user', (group_id,)),
                             [(user_id,) for user_id in sorted(expected)])

        assert_members(self.ids[:1])
        for index, client in ((1, self.b), (2, self.c)):
            self.friend(self.a, client, self.ids[index])
            invitation = self.call(self.a, 'POST', '/api/invitations',
                {'targetId': self.ids[index], 'groupId': group_id}, 201)
            assert_members(self.ids[:index])
            self.call(client, 'GET', path, status=403)
            reply_path = '/api/invitations/' + invitation['id']
            accepted = self.call(client, 'PATCH', reply_path, {'action': 'accept'})
            assert_members(self.ids[:index + 1])
            before = self.data_snapshot()
            self.assertEqual(self.call(client, 'PATCH', reply_path, {'action': 'accept'}), accepted)
            self.assertEqual(self.data_snapshot(), before)
            self.call(self.a, 'POST', '/api/invitations',
                {'targetId': self.ids[index], 'groupId': group_id}, 409)
            self.assertEqual(self.data_snapshot(), before)
        before = self.data_snapshot()
        self.call(self.a, 'DELETE', path + '/members/' + self.ids[0], status=409)
        self.assertEqual(self.data_snapshot(), before)
        self.call(self.a, 'DELETE', path + '/members/' + self.ids[1])
        assert_members([self.ids[0], self.ids[2]])
        before = self.data_snapshot()
        self.call(self.b, 'GET', path, status=403)
        self.assertEqual(self.data_snapshot(), before)
        self.assertEqual(self.sql('PRAGMA foreign_key_check'), [])

    # 【蔡勁宏｜驗收新增】C03、G05：專測 JSON 路由非 owner 的四種寫入與非收件者代回覆，不以 HTML 權限測試替代。
    def test_c_group_non_owner_and_invitation_permissions_are_atomic(self):
        group_id = self.group()
        path = '/api/groups/' + group_id
        invitation = self.call(self.c, 'POST', '/api/invitations', {'targetId': self.ids[1]}, 201)
        before = self.data_snapshot()
        attempts = [(self.b, 'POST', '/api/invitations', {'targetId': self.ids[3], 'groupId': group_id}),
                    (self.b, 'PATCH', path, {'name': '越權改名'}),
                    (self.b, 'DELETE', path, None),
                    (self.b, 'DELETE', path + '/members/' + self.ids[2], None),
                    (self.d, 'PATCH', '/api/invitations/' + invitation['id'], {'action': 'accept'})]
        for client, method, route, value in attempts:
            with self.subTest(method=method, route=route):
                self.call(client, method, route, value, 403)
                self.assertEqual(self.data_snapshot(), before)

    # 【蔡勁宏｜驗收新增】C04、G06：好友／群組的接受及拒絕終態、非法 action，並逐帳號比對 sent/received 與 DB 範圍。
    def test_c_invitation_terminal_actions_and_list_isolation(self):
        def process(client, target, action, group_id=None):
            value = {'targetId': target}
            if group_id is not None:
                value['groupId'] = group_id
            invitation = self.call(self.a, 'POST', '/api/invitations', value, 201)
            path = '/api/invitations/' + invitation['id']
            before = self.data_snapshot()
            for invalid in ('accepted', '', None, [], {'action': 'accept'}):
                self.call(client, 'PATCH', path, {'action': invalid}, 400)
                self.assertEqual(self.data_snapshot(), before)
            replied = self.call(client, 'PATCH', path, {'action': action})
            self.assertEqual(replied['status'], 'accepted' if action == 'accept' else 'rejected')
            before = self.data_snapshot()
            self.assertEqual(self.call(client, 'PATCH', path, {'action': action}), replied)
            self.assertEqual(self.data_snapshot(), before)
            self.call(client, 'PATCH', path, {'action': 'reject' if action == 'accept' else 'accept'}, 409)
            self.assertEqual(self.data_snapshot(), before)

        process(self.b, self.ids[1], 'accept')
        process(self.c, self.ids[2], 'reject')
        self.friend(self.a, self.c, self.ids[2])
        group_id = self.call(self.a, 'POST', '/api/groups', {'name': '回覆驗收組'}, 201)['id']
        process(self.b, self.ids[1], 'accept', group_id)
        process(self.c, self.ids[2], 'reject', group_id)
        before = self.data_snapshot()
        for client, user_id in zip(self.clients, self.ids):
            for box, column in (('sent', 'sender'), ('received', 'receiver')):
                listed = self.call(client, 'GET', '/api/invitations?box=' + box)
                expected = self.sql(f'SELECT id FROM invites WHERE {column}=? ORDER BY id DESC', (user_id,))
                self.assertEqual([i['id'] for i in listed], [str(row[0]) for row in expected])
                for invitation in listed:
                    self.assertEqual(invitation[column]['id'], user_id)
                    for field in ('sender', 'receiver'):
                        self.assertEqual(set(invitation[field]), {'id', 'name', 'handle', 'avatarClass'})
        for suffix in ('', '?box=all', '?box=sender'):
            self.call(self.a, 'GET', '/api/invitations' + suffix, status=400)
        self.assertEqual(self.data_snapshot(), before)

    # 【蔡勁宏｜驗收新增】C05、G08：解除好友後重驗入群資格，邀請維持 pending 且不留下半筆成員／回覆。
    def test_c_removed_friend_invalidates_group_invitation_atomically(self):
        self.friend(self.a, self.b, self.ids[1])
        group_id = self.call(self.a, 'POST', '/api/groups', {'name': '失效邀請組'}, 201)['id']
        invitation = self.call(self.a, 'POST', '/api/invitations',
            {'targetId': self.ids[1], 'groupId': group_id}, 201)
        self.call(self.a, 'DELETE', '/api/friends/' + self.ids[1])
        for client in (self.a, self.b):
            self.assertEqual(self.call(client, 'GET', '/api/friends'), [])
        before = self.data_snapshot()
        self.call(self.b, 'PATCH', '/api/invitations/' + invitation['id'], {'action': 'accept'}, 409)
        self.assertEqual(self.data_snapshot(), before)
        self.assertEqual(self.sql('SELECT status FROM invites WHERE id=?', (invitation['id'],)), [('pending',)])
        self.assertEqual(self.sql('SELECT user FROM members WHERE team=?', (group_id,)), [(self.ids[0],)])
        self.call(self.a, 'POST', '/api/invitations', {'targetId': self.ids[1], 'groupId': group_id}, 403)
        self.assertEqual(self.data_snapshot(), before)

    # 【蔡勁宏｜驗收新增】C07：清除 Google 相關環境後建立應用，本機帳號可完成好友／群組／行程／預約；subject 不是登入憑證。
    @patch.dict('os.environ', {}, clear=True)
    def test_c_local_workflow_without_google_and_subject_forgery(self):
        app = create_app(self.config)
        clients = [app.test_client(), app.test_client()]
        users = []
        for index, client in enumerate(clients):
            self.call(client, 'GET', '/api/session')
            users.append(self.call(client, 'POST', '/api/auth/register',
                {'name': f'本機{index}', 'email': f'local{index}@example.test', 'password': 'testing123'}, 201))
        local_a, local_b = clients
        self.friend(local_a, local_b, users[1]['id'])
        group_id = self.call(local_a, 'POST', '/api/groups', {'name': '不依賴Google'}, 201)['id']
        invitation = self.call(local_a, 'POST', '/api/invitations',
            {'targetId': users[1]['id'], 'groupId': group_id}, 201)
        self.call(local_b, 'PATCH', '/api/invitations/' + invitation['id'], {'action': 'accept'})
        self.call(local_a, 'POST', '/api/events', self.event('2026-12-09T16:00:00+08:00', '2026-12-09T17:00:00+08:00'), 201)
        booking = self.call(local_a, 'POST', '/api/bookings', self.booking('group', group_id), 201)
        self.assertEqual(self.call(local_b, 'PATCH', '/api/bookings/' + booking['id'], {'action': 'accept'})['status'], 'accepted')
        self.assertEqual(self.sql('SELECT account_subject FROM users WHERE id IN (?,?) ORDER BY id',
                                 tuple(u['id'] for u in users)), [(None,), (None,)])
        self.sql('UPDATE users SET account_subject=? WHERE id=?', ('victim-subject', self.ids[0]))
        anonymous = app.test_client()
        self.call(anonymous, 'GET', '/api/session')
        before = self.data_snapshot()
        attempts = [('/api/auth/login', {'account_subject': 'victim-subject'}),
                    ('/api/auth/login', {'email': 'a@example.test', 'password': 'wrong', 'account_subject': 'victim-subject'}),
                    ('/api/auth/register', {'name': '冒名', 'email': 'fake@example.test', 'password': 'testing123', 'account_subject': 'victim-subject'})]
        for path, value in attempts:
            self.call(anonymous, 'POST', path, value, 400)
            self.assertFalse(self.call(anonymous, 'GET', '/api/session')['authenticated'])
            self.assertEqual(self.data_snapshot(), before)
        self.call(anonymous, 'GET', '/api/users/me', status=401)
        self.assertEqual(self.sql('PRAGMA foreign_key_check'), [])

    # 【蔡勁宏｜驗收新增】C06/C07 交接：實測原 HTML 與 JSON 兩項業務差異，不把「共用 DB」誤報為「全部規則一致」。
    # 這是現況對照，不是新的產品需求；若組員統一規則，須同步更新 05 的差異表及此測試。
    def test_c_html_json_invitation_rule_differences_for_handoff(self):
        def form(client, path, **value):
            with client.session_transaction() as session:
                value['csrf'] = session['csrf']
            response = client.post(path, data=value)
            self.assertEqual(response.status_code, 302)

        group_id = self.call(self.a, 'POST', '/api/groups', {'name': '入口差異對照組'}, 201)['id']
        before = self.data_snapshot()
        self.call(self.a, 'POST', '/api/invitations', {'targetId': self.ids[3], 'groupId': group_id}, 403)
        self.assertEqual(self.data_snapshot(), before)
        form(self.a, '/invite', target=self.ids[3], team=group_id)
        self.assertEqual(self.sql('SELECT status FROM invites WHERE team=? AND receiver=?',
                                 (group_id, self.ids[3])), [('pending',)])
        # 同一筆邀請先經 JSON 拒絕非法 action，再以 HTML 操作，實測其目前將非 accept 當 reject 的行為。
        invitation_id = self.sql('SELECT id FROM invites WHERE team=? AND receiver=?', (group_id, self.ids[3]))[0][0]
        before = self.data_snapshot()
        self.call(self.d, 'PATCH', f'/api/invitations/{invitation_id}', {'action': 'typo'}, 400)
        self.assertEqual(self.data_snapshot(), before)
        form(self.d, f'/respond/{invitation_id}', answer='typo')
        self.assertEqual(self.sql('SELECT status FROM invites WHERE id=?', (invitation_id,)), [('rejected',)])
        self.assertEqual(self.sql('SELECT user FROM members WHERE team=?', (group_id,)), [(self.ids[0],)])
        self.friend(self.a, self.b, self.ids[1])
        invitation = self.call(self.a, 'POST', '/api/invitations', {'targetId': self.ids[1], 'groupId': group_id}, 201)
        self.call(self.a, 'DELETE', '/api/friends/' + self.ids[1])
        before = self.data_snapshot()
        self.call(self.b, 'PATCH', '/api/invitations/' + invitation['id'], {'action': 'accept'}, 409)
        self.assertEqual(self.data_snapshot(), before)
        form(self.b, '/respond/' + invitation['id'], answer='accept')
        self.assertEqual(self.sql('SELECT user FROM members WHERE team=? ORDER BY user', (group_id,)),
                         [(self.ids[0],), (self.ids[1],)])
        self.assertEqual(self.sql('SELECT status FROM invites WHERE id=?', (invitation['id'],)), [('accepted',)])
        self.assertEqual(self.sql('PRAGMA foreign_key_check'), [])

    # 【蔡勁宏｜驗收新增】U01/U04/U05/U06：驗證本機註冊登入、JSON／HTML 共用 Session、登出與公開欄位。
    def test_auth_register_login_logout_and_html_session(self):
        client = self.app.test_client()
        session = self.call(client, 'GET', '/api/session')
        self.assertFalse(session['authenticated'])
        registered = self.call(client, 'POST', '/api/auth/register',
            {'name': '新帳號', 'email': ' NEW@EXAMPLE.TEST ', 'password': 'testing123'}, 201)
        self.assertEqual(registered['email'], 'new@example.test')
        self.assertNotIn('password', registered)
        self.assertEqual(client.get('/').status_code, 200)
        self.assertNotEqual(session['csrfToken'], self.call(client, 'GET', '/api/session')['csrfToken'])
        self.call(client, 'POST', '/api/auth/logout', {})
        self.call(client, 'GET', '/api/users/me', status=401)
        self.call(client, 'GET', '/api/session')
        self.call(client, 'POST', '/api/auth/login', {'email': 'new@example.test', 'password': 'wrong'}, 401)
        logged = self.call(client, 'POST', '/api/auth/login', {'email': 'new@example.test', 'password': 'testing123'})
        self.assertEqual(logged['id'], registered['id'])
        self.call(client, 'POST', '/api/auth/register',
            {'name': '重複', 'email': 'new@example.test', 'password': 'testing123'}, 409)
        own = self.call(client, 'PATCH', '/api/users/me', {'name': '已更名'})
        self.assertEqual(own['name'], '已更名')
        public = self.call(self.a, 'GET', '/api/users/' + registered['id'])
        self.assertNotIn('email', public)
        self.call(client, 'PATCH', '/api/users/me', {'name': '注入', 'account_subject': 'fake'}, 400)

    # 【蔡勁宏｜驗收新增】I03/I04：驗證匿名、錯 CSRF、錯 JSON／型別／超大 body，以及 DB 不可用的安全回應。
    def test_guards_errors_and_limits(self):
        anonymous = self.app.test_client()
        self.call(anonymous, 'GET', '/api/users/me', status=401)
        for method, path in [('POST', '/api/events'), ('PATCH', '/api/events/1'), ('DELETE', '/api/events/1')]:
            response = self.a.open(path, method=method, json={}, headers={'X-CSRF-Token': 'wrong'})
            self.assertEqual(response.status_code, 403)
            self.assertEqual(response.json['error']['code'], 'CSRF_INVALID')
        self.call(self.a, 'GET', '/api/missing', status=404)
        self.call(self.a, 'PUT', '/api/users/me', {}, 405)
        response = self.a.post('/api/events', data='{', content_type='application/json', headers={'X-CSRF-Token': 'test-csrf'})
        self.assertEqual(response.status_code, 400)
        self.assertTrue(response.is_json)
        response = self.a.post('/api/events', data='not json', headers={'X-CSRF-Token': 'test-csrf'})
        self.assertEqual(response.status_code, 415)
        self.call(self.a, 'POST', '/api/events', {'title': 'x' * 140000}, 413)
        self.call(self.a, 'GET', '/api/health')
        response = self.a.post('/api/events', json={}, headers={'X-CSRF-Token': '非ASCII'})
        self.assertEqual(response.status_code, 403)
        with patch(ACCOUNT_MODULE + '.sqlite3.connect', side_effect=sqlite3.OperationalError('sensitive/path')):
            response = self.a.get('/api/health')
            self.assertEqual(response.status_code, 503)
            self.assertNotIn('sensitive', response.get_data(as_text=True))

    # 【蔡勁宏｜驗收新增】U02：非法資料、重複 ID／subject 受限制；subject 欄位測試不代表 Google 登入已完成。
    def test_registration_validation_and_subject_unique(self):
        for update in ({'password': 'short'}, {'password': []}, {'email': 'bad'}, {'name': ''}):
            value = {'name': '甲', 'email': 'new@example.test', 'password': 'testing123'}
            value.update(update)
            self.call(self.a, 'POST', '/api/auth/register', value, 400)
        self.sql('UPDATE users SET account_subject=? WHERE id=?', ('reserved-subject', self.ids[0]))
        with self.assertRaises(sqlite3.IntegrityError):
            self.sql('UPDATE users SET account_subject=? WHERE id=?', ('reserved-subject', self.ids[1]))
        self.call(self.a, 'GET', '/api/users/not-found', status=404)
        with self.assertRaises(sqlite3.IntegrityError):
            self.sql('INSERT INTO users(id,name,email,password) VALUES(?,?,?,?)',
                     (self.ids[0], '重複 ID', 'duplicate@example.test', 'hash'))

    # 【蔡勁宏｜驗收新增】E01/E04/E05：本人 CRUD、他人越權被拒、重建 app 後行程仍保留。
    def test_events_crud_privacy_and_persistence(self):
        event = self.call(self.a, 'POST', '/api/events', self.event(), 201)
        self.assertEqual(event['ownerId'], self.ids[0])
        self.assertEqual(event['startAt'], '2026-12-09T06:00:00.000Z')
        path = '/api/events/' + event['id']
        for method, value in [('GET', None), ('PATCH', {'title': '越權'}), ('DELETE', None)]:
            self.call(self.b, method, path, value, 403)
        self.assertEqual(self.call(self.a, 'PATCH', path, {'title': '修改後'})['title'], '修改後')
        query = '/api/events?from=2026-12-09T00:00:00%2B08:00&to=2026-12-10T00:00:00%2B08:00'
        self.assertEqual(len(self.call(self.a, 'GET', query)), 1)
        self.assertEqual(self.call(self.b, 'GET', query), [])
        restarted = create_app(self.config).test_client()
        restarted.get('/api/session')
        self.call(restarted, 'POST', '/api/auth/login', {'email': 'a@example.test', 'password': 'testing123'})
        self.assertEqual(self.call(restarted, 'GET', path)['title'], '修改後')
        self.call(self.a, 'DELETE', path)
        self.call(self.a, 'GET', path, status=404)
        self.assertEqual(self.sql('SELECT count(*) FROM calendar_events')[0][0], 0)

    # 【蔡勁宏｜驗收新增】E02/E03：檢查先後時間、半小時、時區、非法日期、午夜及外鍵。
    def test_event_validation_and_midnight(self):
        # 【蔡勁宏｜驗收新增】B08：每個拒絕都要核對 DB 無副作用，而非只檢查 400。
        before = self.data_snapshot()
        for start, end in [
            ('2026-12-09T14:00:00+08:00', '2026-12-09T13:00:00+08:00'),
            ('2026-12-09T14:00:00+08:00', '2026-12-09T14:00:00+08:00'),
            ('2026-12-09T14:15:00+08:00', '2026-12-09T15:00:00+08:00'),
            ('2026-12-09T07:30:00+08:00', '2026-12-09T08:30:00+08:00'),
            ('2026-12-09T14:00:00', '2026-12-09T15:00:00+08:00'),
            ('2026-12-09T23:00:00+08:00', '2026-12-10T08:00:00+08:00'),
            ('2026-02-30T14:00:00+08:00', '2026-02-30T15:00:00+08:00')]:
            with self.subTest(start=start, end=end):
                self.call(self.a, 'POST', '/api/events', self.event(start, end), 400)
                self.assertEqual(self.data_snapshot(), before)
        bad = self.event()
        bad['ownerId'] = self.ids[1]
        self.call(self.a, 'POST', '/api/events', bad, 400)
        self.assertEqual(self.data_snapshot(), before)
        event = self.call(self.a, 'POST', '/api/events', self.event(), 201)
        before = self.data_snapshot()
        self.call(self.a, 'PATCH', '/api/events/' + event['id'], {'endAt': '2026-12-09T12:00:00+08:00'}, 400)
        self.assertEqual(self.data_snapshot(), before)
        self.call(self.a, 'PATCH', '/api/events/' + event['id'], {'ownerId': self.ids[1]}, 400)
        self.assertEqual(self.data_snapshot(), before)
        self.call(self.a, 'PATCH', '/api/events/' + event['id'], {}, 400)
        self.assertEqual(self.data_snapshot(), before)
        self.call(self.a, 'POST', '/api/events', self.event('2026-12-09T23:30:00+08:00', '2026-12-10T00:00:00+08:00'), 201)
        before = self.data_snapshot()
        self.call(self.a, 'GET', '/api/events?from=2026-12-10T00:00:00Z&to=2026-12-09T00:00:00Z', status=400)
        self.assertEqual(self.data_snapshot(), before)
        self.call(self.a, 'POST', '/api/events', self.event('9999-12-31T14:00:00+08:00', '9999-12-31T15:00:00+08:00'), 400)
        self.assertEqual(self.data_snapshot(), before)
        with self.assertRaises(sqlite3.IntegrityError):
            self.sql("INSERT INTO calendar_events(owner,title,start_at,end_at,created_at,updated_at) VALUES('missing','x','a','b','a','a')")
        self.assertEqual(self.data_snapshot(), before)

    # 【蔡勁宏｜衝突整合驗收】右鍵個人事項沿用批次 API：只替換指定格、保留外側標題，不碰其他人的行程。
    def test_merge_named_slots_preserve_fragments_and_privacy(self):
        self.call(self.a, 'POST', '/api/events', self.event('2026-12-09T14:00:00+08:00', '2026-12-09T16:00:00+08:00'), 201)
        self.call(self.b, 'POST', '/api/events', self.event(), 201)
        others = self.sql('SELECT * FROM calendar_events WHERE owner=?', (self.ids[1],))
        states = [{'date': '2026-12-09', 'time': time, 'busy': True} for time in ('14:30', '15:30')]
        self.assertEqual(self.call(self.a, 'PATCH', '/api/events/slots', {'states': states, 'title': '右鍵新事項'}), {'updatedSlots': 2})
        self.assertEqual(self.sql('SELECT title,start_at,end_at FROM calendar_events WHERE owner=? ORDER BY start_at', (self.ids[0],)),
            [('私人行程', '2026-12-09T06:00:00.000Z', '2026-12-09T06:30:00.000Z'),
             ('右鍵新事項', '2026-12-09T06:30:00.000Z', '2026-12-09T07:00:00.000Z'),
             ('私人行程', '2026-12-09T07:00:00.000Z', '2026-12-09T07:30:00.000Z'),
             ('右鍵新事項', '2026-12-09T07:30:00.000Z', '2026-12-09T08:00:00.000Z')])
        self.assertEqual(self.sql('SELECT * FROM calendar_events WHERE owner=?', (self.ids[1],)), others)
        before = self.data_snapshot()
        for value in ({'states': states, 'title': ''}, {'states': states, 'title': 'x' * 101},
                      {'states': [{**states[0], 'busy': False}], 'title': '不應保存'}):
            self.call(self.a, 'PATCH', '/api/events/slots', value, 400)
            self.assertEqual(self.data_snapshot(), before)

    # 【蔡勁宏｜衝突整合驗收】批次事項任一格撞 accepted 或寫第二格失敗時，連前面的替換與清除也必須回滾。
    def test_merge_named_slots_rollback_on_conflict_and_write_failure(self):
        self.friend(self.a, self.b, self.ids[1])
        booking = self.call(self.a, 'POST', '/api/bookings', self.booking(), 201)
        self.call(self.b, 'PATCH', '/api/bookings/' + booking['id'], {'action': 'accept'})
        self.call(self.a, 'POST', '/api/events', self.event('2026-12-09T15:00:00+08:00', '2026-12-09T16:00:00+08:00'), 201)
        before = self.data_snapshot()
        states = [{'date': '2026-12-09', 'time': time, 'busy': True} for time in ('15:00', '14:00')]
        self.call(self.a, 'PATCH', '/api/events/slots', {'states': states, 'title': '不得部分成功'}, 409)
        self.assertEqual(self.data_snapshot(), before)
        self.sql("""CREATE TRIGGER fail_second_named_slot BEFORE INSERT ON calendar_events
            WHEN NEW.title='故障測試' AND NEW.start_at='2026-12-09T07:30:00.000Z'
            BEGIN SELECT RAISE(ABORT,'injected'); END""")
        states = [{'date': '2026-12-09', 'time': time, 'busy': True} for time in ('15:00', '15:30')]
        self.call(self.a, 'PATCH', '/api/events/slots', {'states': states, 'title': '故障測試'}, 500)
        self.assertEqual(self.data_snapshot(), before)

    # 【蔡勁宏｜驗收新增】G01/G03/G04/G05/G06：驗證原關係表的 JSON 操作、owner 權限及回覆重送。
    def test_friend_and_group_permissions_and_replays(self):
        inv = self.call(self.a, 'POST', '/api/invitations', {'targetId': self.ids[1]}, 201)
        path = '/api/invitations/' + inv['id']
        self.call(self.b, 'POST', '/api/invitations', {'targetId': self.ids[0]}, 409)
        self.call(self.d, 'PATCH', path, {'action': 'accept'}, 403)
        self.call(self.b, 'PATCH', path, {'action': 'accept'})
        self.call(self.b, 'PATCH', path, {'action': 'accept'})
        self.call(self.b, 'PATCH', path, {'action': 'reject'}, 409)
        self.assertEqual(len(self.call(self.a, 'GET', '/api/friends')), 1)
        group = self.call(self.a, 'POST', '/api/groups', {'name': '組'}, 201)
        group_path = '/api/groups/' + group['id']
        self.call(self.b, 'GET', group_path, status=403)
        inv = self.call(self.a, 'POST', '/api/invitations', {'targetId': self.ids[1], 'groupId': group['id']}, 201)
        self.call(self.b, 'PATCH', '/api/invitations/' + inv['id'], {'action': 'accept'})
        self.call(self.b, 'PATCH', group_path, {'name': '越權'}, 403)
        self.call(self.b, 'DELETE', group_path, status=403)
        self.call(self.a, 'DELETE', group_path + '/members/' + self.ids[0], status=409)
        self.call(self.a, 'PATCH', group_path, {'name': '新組名'})
        self.call(self.a, 'DELETE', group_path + '/members/' + self.ids[1])
        self.call(self.b, 'GET', group_path, status=403)
        self.call(self.a, 'DELETE', '/api/friends/' + self.ids[1])
        self.assertEqual(self.call(self.a, 'GET', '/api/friends'), [])

    # 【蔡勁宏｜驗收新增】G02/G08：邀請未接受前解除好友，必須重新驗證，不能讓失效入群邀請繼續加人。
    def test_group_invitation_invalidated_by_friend_removal(self):
        self.friend(self.a, self.b, self.ids[1])
        group = self.call(self.a, 'POST', '/api/groups', {'name': '組'}, 201)
        inv = self.call(self.a, 'POST', '/api/invitations', {'targetId': self.ids[1], 'groupId': group['id']}, 201)
        self.call(self.a, 'DELETE', '/api/friends/' + self.ids[1])
        self.call(self.b, 'PATCH', '/api/invitations/' + inv['id'], {'action': 'accept'}, 409)
        self.assertEqual(self.call(self.a, 'GET', '/api/groups/' + group['id'])['memberCount'], 1)
        self.call(self.a, 'POST', '/api/invitations', {'targetId': self.ids[0]}, 400)
        self.call(self.a, 'POST', '/api/invitations', {'targetId': 'missing'}, 404)
        self.call(self.a, 'POST', '/api/invitations', {'targetId': self.ids[2], 'groupId': group['id']}, 403)

    # 【蔡勁宏｜驗收新增】B05/B07/B08：全員接受才成立、本人回覆重送不重寫、發起者與非參與者不可代回覆。
    def test_group_booking_aggregation_replay_and_unauthorized(self):
        group_id = self.group()
        created = self.call(self.a, 'POST', '/api/bookings', self.booking('group', group_id), 201)
        path = '/api/bookings/' + created['id']
        self.assertEqual(len(created['participants']), 2)
        self.call(self.a, 'PATCH', path, {'action': 'accept'}, 403)
        self.call(self.d, 'PATCH', path, {'action': 'accept'}, 403)
        partial = self.call(self.b, 'PATCH', path, {'action': 'accept'})
        self.assertEqual(partial['status'], 'pending')
        self.assertFalse(partial['canRespond'])
        accepted = self.call(self.c, 'PATCH', path, {'action': 'accept'})
        self.assertEqual(accepted['status'], 'accepted')
        self.assertEqual(self.call(self.b, 'PATCH', path, {'action': 'accept'})['updatedAt'], accepted['updatedAt'])
        self.call(self.b, 'PATCH', path, {'action': 'reject'}, 409)
        self.assertEqual(self.call(self.d, 'GET', '/api/bookings?box=received'), [])
        self.assertEqual(len(self.call(self.a, 'GET', '/api/bookings?box=sent')), 1)

    # 【蔡勁宏｜驗收新增】B06/B08：一人拒絕即終態；他人未回覆也不能再把整筆改成接受。
    def test_rejected_terminal_with_pending_other_member(self):
        created = self.call(self.a, 'POST', '/api/bookings', self.booking('group', self.group()), 201)
        path = '/api/bookings/' + created['id']
        rejected = self.call(self.b, 'PATCH', path, {'action': 'reject'})
        self.assertEqual(rejected['status'], 'rejected')
        self.call(self.b, 'PATCH', path, {'action': 'reject'})
        self.call(self.c, 'PATCH', path, {'action': 'accept'}, 409)
        self.call(self.b, 'PATCH', path, {'action': 'accept'}, 409)

    # 【蔡勁宏｜驗收新增】B02：建立時固定參與者，退組保留舊參與資格，新成員不自動取得舊預約。
    def test_snapshot_membership_survives_removal(self):
        group_id = self.group()
        created = self.call(self.a, 'POST', '/api/bookings', self.booking('group', group_id), 201)
        self.call(self.a, 'DELETE', '/api/groups/' + group_id + '/members/' + self.ids[2])
        self.friend(self.a, self.d, self.ids[3])
        inv = self.call(self.a, 'POST', '/api/invitations', {'targetId': self.ids[3], 'groupId': group_id}, 201)
        self.call(self.d, 'PATCH', '/api/invitations/' + inv['id'], {'action': 'accept'})
        self.assertEqual(self.call(self.d, 'GET', '/api/bookings?box=received'), [])
        self.assertEqual(self.call(self.c, 'GET', '/api/bookings?box=received')[0]['id'], created['id'])
        self.call(self.c, 'PATCH', '/api/bookings/' + created['id'], {'action': 'accept'})

    # 【蔡勁宏｜驗收新增】B01/B04/I09：驗證跨週去重、非法時段及最大 896 slots；不是只測連續時間外框。
    def test_slot_validation_deduplication_and_cross_week(self):
        self.friend(self.a, self.b, self.ids[1])
        slots = [{'date': '2026-12-16', 'time': '23:30'}, {'date': '2026-12-09', 'time': '14:00'}]
        created = self.call(self.a, 'POST', '/api/bookings', self.booking(slots=slots + slots), 201)
        self.assertEqual(created['slots'], list(reversed(slots)))
        for bad in ([], [{'date': '2026-02-30', 'time': '14:00'}], [{'date': '2026-12-09', 'time': '24:00'}],
                    [{'date': '2026-12-09', 'time': '14:15'}], [{'date': '2026-12-09'}], ['bad']):
            self.call(self.a, 'POST', '/api/bookings', self.booking(slots=bad), 400)
        self.call(self.a, 'POST', '/api/bookings', self.booking(target_id=self.ids[3]), 403)
        group_id = self.call(self.a, 'POST', '/api/groups', {'name': '只有自己'}, 201)['id']
        self.call(self.a, 'POST', '/api/bookings', self.booking('group', group_id), 400)
        slots = [{'date': (date(2026, 12, 1) + timedelta(days=day)).isoformat(), 'time': f'{hour:02}:{minute:02}'}
                 for day in range(28) for hour in range(8, 24) for minute in (0, 30)]
        self.assertEqual(len(self.call(self.a, 'POST', '/api/bookings', self.booking(slots=slots), 201)['slots']), 896)

    # 【蔡勁宏｜驗收新增】B03：在參與者寫入注入 DB 失敗，確認主表／slots／responses 全數回滾。
    def test_creation_rolls_back_all_rows(self):
        group_id = self.group()
        self.sql(f"""CREATE TRIGGER fail_participant BEFORE INSERT ON booking_responses
            WHEN NEW.user_id='{self.ids[2]}' BEGIN SELECT RAISE(ABORT,'injected'); END""")
        self.call(self.a, 'POST', '/api/bookings', self.booking('group', group_id), 500)
        for table in ('bookings', 'booking_slots', 'booking_responses'):
            self.assertEqual(self.sql('SELECT count(*) FROM ' + table)[0][0], 0)

    # 【蔡勁宏｜驗收新增】B12：在主狀態更新注入失敗，確認個人回覆不會先被保存。
    def test_reply_rolls_back_response_and_status(self):
        self.friend(self.a, self.b, self.ids[1])
        created = self.call(self.a, 'POST', '/api/bookings', self.booking(), 201)
        self.sql("""CREATE TRIGGER fail_status BEFORE UPDATE ON bookings
            BEGIN SELECT RAISE(ABORT,'injected'); END""")
        self.call(self.b, 'PATCH', '/api/bookings/' + created['id'], {'action': 'accept'}, 500)
        self.assertEqual(self.sql('SELECT response FROM booking_responses')[0][0], 'pending')
        self.assertEqual(self.sql('SELECT status FROM bookings')[0][0], 'pending')

    # 【蔡勁宏｜驗收新增】B09/B10：建立與接受都重查衝突；pending 可以重疊但不能同時成立。
    def test_conflicts_on_creation_and_confirmation(self):
        self.friend(self.a, self.b, self.ids[1])
        first = self.call(self.a, 'POST', '/api/bookings', self.booking(), 201)
        second = self.call(self.a, 'POST', '/api/bookings', self.booking(), 201)
        self.call(self.b, 'PATCH', '/api/bookings/' + first['id'], {'action': 'accept'})
        self.call(self.b, 'PATCH', '/api/bookings/' + second['id'], {'action': 'accept'}, 409)
        self.call(self.a, 'POST', '/api/bookings', self.booking(), 409)
        self.call(self.a, 'POST', '/api/events', self.event(), 409)
        self.call(self.a, 'POST', '/api/events', self.event('2026-12-09T14:30:00+08:00', '2026-12-09T15:00:00+08:00'), 201)
        self.call(self.a, 'POST', '/api/bookings', self.booking(slots=[{'date': '2026-12-09', 'time': '14:30'}]), 409)

    # 【蔡勁宏｜驗收新增】B09/I06：不連續格中間仍可用、午夜正確換算，忙碌來源採真實 slots。
    def test_non_contiguous_slots_leave_gap_free_and_midnight(self):
        self.friend(self.a, self.b, self.ids[1])
        slots = [{'date': '2026-12-09', 'time': '14:00'}, {'date': '2026-12-09', 'time': '15:00'},
                 {'date': '2026-12-09', 'time': '23:30'}]
        created = self.call(self.a, 'POST', '/api/bookings', self.booking(slots=slots), 201)
        self.call(self.b, 'PATCH', '/api/bookings/' + created['id'], {'action': 'accept'})
        self.call(self.a, 'POST', '/api/events', self.event('2026-12-09T14:30:00+08:00', '2026-12-09T15:00:00+08:00'), 201)
        available = self.call(self.a, 'GET', f'/api/availability?targetType=user&targetId={self.ids[1]}&from=2026-12-09&to=2026-12-10')
        self.assertEqual(len(available['members'][0]['busy']), 3)
        self.assertEqual(available['members'][0]['busy'][-1]['endAt'], '2026-12-09T16:00:00.000Z')

    # 【蔡勁宏｜驗收新增】B11：兩個不同 client／連線同時確認撞時段預約，最多一筆成立。
    def test_concurrent_overlapping_confirmations(self):
        self.friend(self.a, self.b, self.ids[1])
        ids = [self.call(self.a, 'POST', '/api/bookings', self.booking(), 201)['id'] for _ in range(2)]
        barrier = threading.Barrier(2)

        def reply(booking_id):
            client = self.client(self.ids[1])
            barrier.wait(timeout=10)
            return client.patch('/api/bookings/' + booking_id, json={'action': 'accept'}, headers={'X-CSRF-Token': 'test-csrf'}).status_code

        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(reply, ids))
        self.assertEqual(sorted(results), [200, 409])
        self.assertEqual(self.sql("SELECT count(*) FROM bookings WHERE status='accepted'")[0][0], 1)

    # 【蔡勁宏｜驗收新增】B11：兩位參與者同時接受，回覆與整體 accepted 必須一致。
    def test_concurrent_group_replies_keep_aggregate_consistent(self):
        created = self.call(self.a, 'POST', '/api/bookings', self.booking('group', self.group()), 201)
        barrier = threading.Barrier(2)

        def reply(user_id):
            client = self.client(user_id)
            barrier.wait(timeout=10)
            return client.patch('/api/bookings/' + created['id'], json={'action': 'accept'}, headers={'X-CSRF-Token': 'test-csrf'}).status_code

        with ThreadPoolExecutor(max_workers=2) as executor:
            self.assertEqual(list(executor.map(reply, self.ids[1:3])), [200, 200])
        self.assertEqual(self.sql('SELECT status FROM bookings')[0][0], 'accepted')
        self.assertEqual(self.sql("SELECT count(*) FROM booking_responses WHERE response='accepted'")[0][0], 2)

    # 【蔡勁宏｜驗收新增】G07：刪組保留帳號／歷史預約、結束 pending，且 foreign_key_check 無錯。
    def test_group_deletion_preserves_history_and_cleans_pending(self):
        group_id = self.group()
        # 【蔡勁宏｜驗收新增】C05：刪組前另留一筆待處理入群邀請，明確驗證 JSON 刪除的 cascade，不借用 HTML 測試。
        self.friend(self.a, self.d, self.ids[3])
        self.call(self.a, 'POST', '/api/invitations', {'targetId': self.ids[3], 'groupId': group_id}, 201)
        first = self.call(self.a, 'POST', '/api/bookings', self.booking('group', group_id), 201)
        for client in (self.b, self.c):
            self.call(client, 'PATCH', '/api/bookings/' + first['id'], {'action': 'accept'})
        self.call(self.a, 'POST', '/api/bookings', self.booking('group', group_id,
            [{'date': '2026-12-09', 'time': '15:00'}]), 201)
        before = self.data_snapshot()
        unrelated_invites = self.sql('SELECT * FROM invites WHERE team IS NULL ORDER BY id')
        history_fields = 'id,sender,target_type,target_user,target_name,title,contact,note,status,resolution_reason,created_at,updated_at'
        accepted_history = self.sql(f'SELECT {history_fields} FROM bookings WHERE id=?', (first['id'],))
        self.call(self.a, 'DELETE', '/api/groups/' + group_id)
        self.assertEqual(self.sql('SELECT * FROM teams WHERE id=?', (group_id,)), [])
        self.assertEqual(self.sql('SELECT * FROM members WHERE team=?', (group_id,)), [])
        self.assertEqual(self.sql('SELECT * FROM invites WHERE team=?', (group_id,)), [])
        self.assertEqual(self.sql('SELECT * FROM invites WHERE team IS NULL ORDER BY id'), unrelated_invites)
        after = self.data_snapshot()
        for table in ('users', 'friends', 'calendar_events', 'booking_slots', 'booking_responses'):
            self.assertEqual(after[table], before[table])
        self.assertEqual(self.sql(f'SELECT {history_fields} FROM bookings WHERE id=?', (first['id'],)), accepted_history)
        self.assertEqual(self.sql('SELECT target_team FROM bookings'), [(None,), (None,)])
        received = self.call(self.b, 'GET', '/api/bookings?box=received')
        self.assertEqual({b['status'] for b in received}, {'accepted', 'rejected'})
        self.assertTrue(all(b['target']['deleted'] and b['target']['name'] == '專題組' for b in received))
        self.assertEqual(next(b for b in received if b['status'] == 'rejected')['resolutionReason'], 'group_deleted')
        self.assertEqual(self.sql('PRAGMA foreign_key_check'), [])
        self.assertEqual(self.sql('SELECT count(*) FROM users')[0][0], 4)

    # 【蔡勁宏｜驗收新增】I06/I08：忙碌聯集與授權正確，不含他人的行程標題。
    def test_availability_privacy_union_and_authorization(self):
        self.friend(self.a, self.b, self.ids[1])
        self.call(self.a, 'POST', '/api/events', self.event(), 201)
        self.call(self.a, 'POST', '/api/events', self.event('2026-12-09T14:30:00+08:00', '2026-12-09T15:30:00+08:00'), 201)
        query = f'/api/availability?targetType=user&targetId={self.ids[0]}&from=2026-12-09&to=2026-12-10'
        data = self.call(self.b, 'GET', query)
        self.assertEqual(len(data['members'][0]['busy']), 1)
        self.assertNotIn('title', str(data))
        self.assertEqual(data['members'][0]['busy'][0]['endAt'], '2026-12-09T07:30:00.000Z')
        self.call(self.d, 'GET', query, status=403)
        self.call(self.a, 'GET', query.replace('2026-12-10', '2027-12-10'), status=400)

    # 【蔡勁宏｜驗收新增】T1-1/T3-1：沿用原表後補約束，直接 SQL 也不能寫入缺欄位、自加好友或重複關係。
    def test_database_constraints_apply_to_legacy_tables(self):
        for statement, args in [
            ('INSERT INTO friends(a,b) VALUES(?,?)', (self.ids[0], self.ids[0])),
            ('INSERT INTO friends(a,b) VALUES(?,NULL)', (self.ids[0],)),
            ('INSERT INTO teams(name,owner) VALUES(?,NULL)', ('組',)),
            ('INSERT INTO members(team,user) VALUES(NULL,?)', (self.ids[0],)),
            ('UPDATE users SET name=NULL WHERE id=?', (self.ids[0],)),
            ('INSERT INTO invites(sender,receiver) VALUES(?,?)', (self.ids[0], self.ids[0])),
        ]:
            with self.subTest(sql=statement), self.assertRaises(sqlite3.IntegrityError):
                self.sql(statement, args)
        self.friend(self.a, self.b, self.ids[1])
        with self.assertRaises(sqlite3.IntegrityError):
            self.sql('INSERT INTO friends(a,b) VALUES(?,?)', tuple(sorted(self.ids[:2])))
        group_id = self.call(self.a, 'POST', '/api/groups', {'name': '約束測試組'}, 201)['id']
        with self.assertRaises(sqlite3.IntegrityError):
            self.sql('INSERT INTO members(team,user) VALUES(?,?)', (group_id, self.ids[0]))

    # 【蔡勁宏｜驗收新增】I05：正式入口需登入、adapter 先載入、只公開指定資產；靜態原檔不被改成 live。
    def test_schedule_serves_only_allowed_assets_and_keeps_mock_entry(self):
        anonymous = self.app.test_client()
        self.assertEqual(anonymous.get('/schedule').status_code, 302)
        response = self.a.get('/schedule')
        self.assertEqual(response.status_code, 200)
        self.assertIn('data-mode="live"', response.text)
        self.assertLess(response.text.index('/backend-assets/client.js'), response.text.index('./js/booking-api.js'))
        self.assertIn('href="/schedule"', self.a.get('/').text)
        for path in ('/css/variables.css', '/js/booking-api.js', '/backend-assets/client.js', '/backend-assets/integration.css'):
            self.assertEqual(self.a.get(path).status_code, 200)
        for path in ('/backend-assets/database.py', '/backend-assets/../database.py', '/css/../backend/database.py'):
            self.assertEqual(self.a.get(path).status_code, 404)
        root = Path(__file__).resolve().parents[2]
        self.assertNotIn('data-mode="live"', (root / 'index.html').read_text(encoding='utf-8'))

    # 【蔡勁宏｜驗收新增】E04/I06：批次清除中間格保留本人前後片段，不改其他人的資料。
    def test_drag_slots_preserve_fragments_and_other_users(self):
        self.call(self.a, 'POST', '/api/events', self.event('2026-12-09T14:00:00+08:00', '2026-12-09T16:00:00+08:00'), 201)
        self.call(self.b, 'POST', '/api/events', self.event('2026-12-09T14:00:00+08:00', '2026-12-09T16:00:00+08:00'), 201)
        result = self.call(self.a, 'PATCH', '/api/events/slots', {'states': [
            {'date': '2026-12-09', 'time': '14:30', 'busy': False},
            {'date': '2026-12-09', 'time': '15:00', 'busy': False},
            {'date': '2026-12-09', 'time': '17:00', 'busy': True}]})
        self.assertEqual(result['updatedSlots'], 3)
        fragments = self.sql('SELECT start_at,end_at FROM calendar_events WHERE owner=? ORDER BY start_at', (self.ids[0],))
        self.assertEqual(fragments, [('2026-12-09T06:00:00.000Z', '2026-12-09T06:30:00.000Z'),
            ('2026-12-09T07:30:00.000Z', '2026-12-09T08:00:00.000Z'),
            ('2026-12-09T09:00:00.000Z', '2026-12-09T09:30:00.000Z')])
        self.assertEqual(self.sql('SELECT count(*) FROM calendar_events WHERE owner=?', (self.ids[1],))[0][0], 1)
        self.call(self.a, 'PATCH', '/api/events/slots', {'states': [{'date': '2026-12-09', 'time': '14:00', 'busy': 'true'}]}, 400)

    # 【蔡勁宏｜驗收新增】E06/I06：批次中任一 busy 格撞成立預約，整批連刪除也一起取消。
    def test_drag_batch_conflict_rolls_back_cleared_events(self):
        self.friend(self.a, self.b, self.ids[1])
        booking = self.call(self.a, 'POST', '/api/bookings', self.booking(), 201)
        self.call(self.b, 'PATCH', '/api/bookings/' + booking['id'], {'action': 'accept'})
        event = self.call(self.a, 'POST', '/api/events', self.event('2026-12-09T15:00:00+08:00', '2026-12-09T16:00:00+08:00'), 201)
        self.call(self.a, 'PATCH', '/api/events/slots', {'states': [
            {'date': '2026-12-09', 'time': '15:00', 'busy': False},
            {'date': '2026-12-09', 'time': '14:00', 'busy': True}]}, 409)
        self.assertEqual(self.call(self.a, 'GET', '/api/events/' + event['id'])['title'], '私人行程')


class MigrationTests(unittest.TestCase):
    # 【蔡勁宏｜驗收新增】I01/I02：舊帳號保留、備份可讀，重複啟動不重複遷移，不建立專案金鑰。
    def test_legacy_database_preserved_and_migration_idempotent(self):
        with tempfile.TemporaryDirectory() as directory:
            database = str(Path(directory) / 'legacy.db')
            with closing(sqlite3.connect(database)) as connection:
                connection.executescript(SCHEMA)
                connection.execute("INSERT INTO users VALUES('SJ-OLD','舊帳號','old@example.test','unused')")
                connection.commit()
            config = {'TESTING': True, 'DATABASE': database, 'SECRET_KEY': 'test'}
            with patch(ACCOUNT_MODULE + '.Path.mkdir') as mkdir:
                create_app(config)
                create_app(config)
                mkdir.assert_not_called()
            with closing(sqlite3.connect(database)) as connection:
                self.assertEqual(connection.execute('SELECT name FROM users').fetchone()[0], '舊帳號')
                self.assertEqual(connection.execute('PRAGMA user_version').fetchone()[0], 1)
                self.assertEqual(connection.execute('PRAGMA foreign_key_check').fetchall(), [])
            backups = list(Path(directory).glob('legacy.db.before-v1-*.bak'))
            self.assertEqual(len(backups), 1)
            with closing(sqlite3.connect(backups[0])) as connection:
                self.assertEqual(connection.execute('SELECT name FROM users').fetchone()[0], '舊帳號')

    # 【蔡勁宏｜驗收新增】I02：舊 DB 外鍵失效就停止，不能靜默丟棄資料或寫成新版。
    def test_invalid_foreign_keys_stop_migration(self):
        with tempfile.TemporaryDirectory() as directory:
            database = str(Path(directory) / 'invalid.db')
            with closing(sqlite3.connect(database)) as connection:
                connection.executescript(SCHEMA)
                connection.execute("INSERT INTO friends VALUES('missing-a','missing-b')")
                connection.commit()
            with self.assertRaisesRegex(RuntimeError, '外鍵'):
                create_app({'TESTING': True, 'DATABASE': database, 'SECRET_KEY': 'test'})
            with closing(sqlite3.connect(database)) as connection:
                self.assertEqual(connection.execute('PRAGMA user_version').fetchone()[0], 0)


if __name__ == '__main__':
    unittest.main()
