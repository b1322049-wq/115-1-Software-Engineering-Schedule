# 【蔡勁宏｜驗收與整合新增】新增兩項模組邊界驗證：帳號可獨立、整合仍共用原登入與資料。
"""帳號模組可獨立運作，整合後仍共用原資料與 Session。"""
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from backend.accounts import create_account_app
from backend.app import create_app


class AccountBoundaryTests(unittest.TestCase):
    def test_standalone_account_module_has_no_backend_dependency(self):
        with tempfile.TemporaryDirectory() as directory:
            database = str(Path(directory) / 'accounts.db')
            app = create_account_app({'TESTING': True, 'DATABASE': database, 'SECRET_KEY': 'test'})
            self.assertNotIn('backend', app.blueprints)
            self.assertNotIn('EXTERNAL_AUTH_PREFIXES', app.config)
            self.assertEqual(app.config['MAX_CONTENT_LENGTH'], 16384)
            client = app.test_client()
            self.assertEqual(client.get('/').status_code, 302)
            client.get('/auth')
            with client.session_transaction() as session:
                csrf = session['csrf']
            response = client.post('/auth', data={'csrf': csrf, 'action': 'register',
                'name': '獨立帳號', 'email': 'standalone@example.test', 'password': 'testing123'})
            self.assertEqual(response.status_code, 302)
            self.assertEqual(client.get('/').status_code, 200)
            # 【蔡勁宏｜驗收新增】C06：獨立入口須實際登出後重新登入，不能把註冊自動登入當作密碼登入已驗。
            with client.session_transaction() as session:
                user_id, token = session['uid'], session['csrf']
            self.assertEqual(client.post('/logout', data={'csrf': token}).status_code, 302)
            self.assertEqual(client.get('/').status_code, 302)
            client.get('/auth')
            with client.session_transaction() as session:
                token = session['csrf']
            self.assertEqual(client.post('/auth', data={'csrf': token, 'action': 'login',
                'email': 'standalone@example.test', 'password': 'testing123'}).status_code, 302)
            with client.session_transaction() as session:
                self.assertEqual(session['uid'], user_id)
                self.assertNotEqual(session['csrf'], token)
            self.assertEqual(client.get('/').status_code, 200)
            self.assertFalse(any(rule.rule.startswith('/api') for rule in app.url_map.iter_rules()))
            with closing(sqlite3.connect(database)) as connection:
                self.assertEqual(connection.execute('PRAGMA user_version').fetchone()[0], 0)
                self.assertNotIn('account_subject', {r[1] for r in connection.execute('PRAGMA table_info(users)')})
                self.assertIsNone(connection.execute("SELECT name FROM sqlite_master WHERE name='bookings'").fetchone())

    def test_integrated_factory_reuses_account_database_and_session(self):
        with tempfile.TemporaryDirectory() as directory:
            database = str(Path(directory) / 'shared.db')
            config = {'TESTING': True, 'DATABASE': database, 'SECRET_KEY': 'test'}
            app = create_app(config)
            self.assertEqual(app.config['MAX_CONTENT_LENGTH'], 131072)
            client = app.test_client()
            client.get('/auth')
            with client.session_transaction() as session:
                csrf = session['csrf']
            client.post('/auth', data={'csrf': csrf, 'action': 'register', 'name': '共用帳號',
                'email': 'shared@example.test', 'password': 'testing123'})
            # Registering through the untouched HTML flow authenticates the API.
            current = client.get('/api/session').json['data']
            self.assertTrue(current['authenticated'])
            self.assertEqual(current['user']['name'], '共用帳號')
            event = client.post('/api/events', json={'title': '跨模組測試',
                'startAt': '2026-12-09T14:00:00+08:00', 'endAt': '2026-12-09T14:30:00+08:00'},
                headers={'X-CSRF-Token': current['csrfToken']})
            self.assertEqual(event.status_code, 201)
            # 【蔡勁宏｜驗收新增】C06：JSON 登出／登入後原 HTML 也反映相同身分，驗證雙向 Session 共用。
            self.assertEqual(client.post('/api/auth/logout', json={},
                headers={'X-CSRF-Token': current['csrfToken']}).status_code, 200)
            self.assertEqual(client.get('/').status_code, 302)
            self.assertEqual(client.get('/api/users/me').status_code, 401)
            anonymous_token = client.get('/api/session').json['data']['csrfToken']
            logged = client.post('/api/auth/login', json={'email': 'shared@example.test', 'password': 'testing123'},
                headers={'X-CSRF-Token': anonymous_token})
            self.assertEqual(logged.status_code, 200)
            self.assertEqual(logged.json['data']['id'], current['user']['id'])
            self.assertEqual(client.get('/').status_code, 200)
            self.assertEqual(client.get('/api/events/' + event.json['data']['id']).json['data'], event.json['data'])
            with closing(sqlite3.connect(database)) as connection:
                self.assertEqual(connection.execute('SELECT count(*) FROM users').fetchone()[0], 1)
                self.assertEqual(connection.execute('SELECT owner FROM calendar_events').fetchone()[0], current['user']['id'])
            # Creating an integrated app must not change later standalone apps.
            standalone = create_account_app(config)
            self.assertNotIn('backend', standalone.blueprints)
            self.assertEqual(standalone.test_client().get('/').status_code, 302)
