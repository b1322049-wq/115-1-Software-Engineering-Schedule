import unittest, tempfile, sqlite3
# 【蔡勁宏｜後端整合】測試相容修正：原案例由張耘睿維護，只補連線明確關閉，避免 Windows 鎖住暫存 DB。
from contextlib import closing
from pathlib import Path
from app import create_app

class AppTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.db=str(Path(self.tmp.name)/'test.db')
        self.app=create_app({'TESTING':True,'DATABASE':self.db,'SECRET_KEY':'test-only'})
        self.a,self.b,self.c=[self.app.test_client() for _ in range(3)]
        self.ids=[]
        for i,c in enumerate((self.a,self.b,self.c)):
            c.get('/auth')
            self.post(c,'/auth',action='register',name=f'User{i}',email=f'u{i}@example.test',password='testing123')
            with c.session_transaction() as s: self.ids.append(s['uid'])
    def tearDown(self): self.tmp.cleanup()
    def post(self,c,path,**data):
        with c.session_transaction() as s: data['csrf']=s['csrf']
        return c.post(path,data=data)
    def scalar(self,sql):
        # 【蔡勁宏｜後端整合】sqlite3 的 with 只處理交易，不會 close；closing 確保 tearDown 能刪除暫存檔。
        with closing(sqlite3.connect(self.db)) as db: return db.execute(sql).fetchone()[0]
    def test_friend_accept_and_duplicate(self):
        self.post(self.a,'/invite',target=self.ids[1])
        self.post(self.b,'/invite',target=self.ids[0])
        self.assertEqual(self.scalar('SELECT count(*) FROM invites'),1)
        self.assertEqual(self.post(self.c,'/respond/1',answer='accept').status_code,403)
        self.post(self.b,'/respond/1',answer='accept')
        self.post(self.b,'/respond/1',answer='accept')
        self.assertEqual(self.scalar('SELECT count(*) FROM friends'),1)
        self.assertIn(self.ids[0],self.b.get('/').get_data(as_text=True))
    def test_reject_and_self(self):
        self.post(self.a,'/invite',target=self.ids[0])
        self.assertEqual(self.scalar('SELECT count(*) FROM invites'),0)
        self.post(self.a,'/invite',target=self.ids[1])
        self.post(self.b,'/respond/1',answer='reject')
        self.assertEqual(self.scalar('SELECT count(*) FROM friends'),0)
        self.assertEqual(self.scalar('SELECT status FROM invites'),'rejected')
    def test_group_permissions_and_delete(self):
        self.post(self.a,'/teams',name='專題小組')
        self.assertEqual(self.b.get('/team/1').status_code,403)
        for _ in range(2): self.post(self.a,'/invite',target=self.ids[1],team='1')
        self.assertEqual(self.scalar('SELECT count(*) FROM invites'),1)
        self.assertEqual(self.b.get('/team/1').status_code,403)
        self.post(self.b,'/respond/1',answer='accept')
        self.assertEqual(self.b.get('/team/1').status_code,200)
        self.assertEqual(self.post(self.b,'/team/1/delete',confirm='delete').status_code,403)
        self.assertEqual(self.post(self.b,'/team/1/remove',target=self.ids[0]).status_code,403)
        self.assertEqual(self.post(self.b,'/invite',target=self.ids[2],team='1').status_code,403)
        self.assertEqual(self.post(self.a,'/team/1/remove',target=self.ids[0]).status_code,400)
        self.post(self.a,'/team/1/remove',target=self.ids[1])
        self.assertEqual(self.b.get('/team/1').status_code,403)
        self.assertEqual(self.post(self.a,'/team/1/delete').status_code,400)
        self.post(self.a,'/team/1/delete',confirm='delete')
        for table in ('teams','members','invites'): self.assertEqual(self.scalar(f'SELECT count(*) FROM {table}'),0)
        self.assertEqual(self.scalar('SELECT count(*) FROM users'),3)
    def test_login_persistence_csrf_and_escaping(self):
        self.assertEqual(self.a.post('/teams',data={'name':'bad'}).status_code,400)
        self.post(self.a,'/profile',name='<script>alert(1)</script>')
        self.assertNotIn('<script>alert(1)</script>',self.a.get('/').get_data(as_text=True))
        self.post(self.a,'/logout')
        self.assertEqual(self.a.get('/').status_code,302)
        self.a.get('/auth')
        self.post(self.a,'/auth',action='login',email='u0@example.test',password='wrong')
        with self.a.session_transaction() as s: self.assertNotIn('uid',s)
        app=create_app({'TESTING':True,'DATABASE':self.db,'SECRET_KEY':'test-only'})
        c=app.test_client();c.get('/auth')
        self.post(c,'/auth',action='login',email='u0@example.test',password='testing123')
        with c.session_transaction() as s: self.assertEqual(s['uid'],self.ids[0])
    def test_invalid_input_duplicate_email(self):
        self.post(self.a,'/teams',name='  ')
        self.assertEqual(self.scalar('SELECT count(*) FROM teams'),0)
        c=self.app.test_client();c.get('/auth')
        self.post(c,'/auth',action='register',name='Duplicate',email='u0@example.test',password='testing123')
        self.assertEqual(self.scalar('SELECT count(*) FROM users'),3)

if __name__=='__main__': unittest.main()
