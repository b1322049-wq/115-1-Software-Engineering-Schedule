"""時監：本機帳號、好友與群組原型。"""
import os, secrets, sqlite3, re
from pathlib import Path
from flask import Flask, g, request, session, redirect, render_template, flash, abort
from werkzeug.security import generate_password_hash, check_password_hash

SCHEMA = '''
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS friends(a TEXT REFERENCES users(id), b TEXT REFERENCES users(id), PRIMARY KEY(a,b), CHECK(a<b));
CREATE TABLE IF NOT EXISTS teams(id INTEGER PRIMARY KEY, name TEXT NOT NULL, owner TEXT REFERENCES users(id));
CREATE TABLE IF NOT EXISTS members(team INTEGER REFERENCES teams(id) ON DELETE CASCADE, user TEXT REFERENCES users(id), PRIMARY KEY(team,user));
CREATE TABLE IF NOT EXISTS invites(id INTEGER PRIMARY KEY, sender TEXT REFERENCES users(id), receiver TEXT REFERENCES users(id), team INTEGER REFERENCES teams(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','rejected')));
CREATE UNIQUE INDEX IF NOT EXISTS pending_friend ON invites(min(sender,receiver),max(sender,receiver)) WHERE team IS NULL AND status='pending';
CREATE UNIQUE INDEX IF NOT EXISTS pending_team ON invites(team,receiver) WHERE team IS NOT NULL AND status='pending';
'''

def create_app(test_config=None):
    app=Flask(__name__)
    data=Path(os.environ.get('SHIJIAN_DATA', str(Path(__file__).parent/'instance')))
    # 【蔡勁宏｜後端整合】先套用測試 DB／金鑰設定，再決定是否建立 instance；原帳號功能與 schema 由張耘睿維護。
    app.config.update(DATABASE=str(data/'shijian.db'),SESSION_COOKIE_HTTPONLY=True,SESSION_COOKIE_SAMESITE='Lax',MAX_CONTENT_LENGTH=16384)
    if test_config: app.config.update(test_config)
    # 【蔡勁宏｜後端整合】測試提供 SECRET_KEY 時不建立專案 secret.key，避免驗收污染真實資料。
    if not app.config.get('SECRET_KEY'):
        data.mkdir(parents=True,exist_ok=True)
        key=data/'secret.key'
        if not key.exists(): key.write_text(secrets.token_hex(32))
        app.config['SECRET_KEY']=key.read_text()
    def db():
        if 'db' not in g:
            g.db=sqlite3.connect(app.config['DATABASE']);g.db.row_factory=sqlite3.Row
            g.db.execute('PRAGMA foreign_keys=ON')
        return g.db
    def rows(sql,args=()): return db().execute(sql,args).fetchall()
    def one(sql,args=()): return db().execute(sql,args).fetchone()
    def me(): return one('SELECT * FROM users WHERE id=?',(session.get('uid'),))
    def owner(t):
        r=one('SELECT * FROM teams WHERE id=?',(t,))
        if not r: abort(404)
        if r['owner']!=session.get('uid'): abort(403)
        return r
    @app.teardown_appcontext
    def close(error):
        c=g.pop('db',None)
        if c: c.close()
    with app.app_context(): db().executescript(SCHEMA);db().commit()
    @app.before_request
    def guard():
        # 【蔡勁宏｜後端整合】只有共用入口設定的 /api 交給後端驗證；獨立啟動仍保留原 HTML guard。
        if any(request.path == prefix or request.path.startswith(prefix + '/')
               for prefix in app.config.get('EXTERNAL_AUTH_PREFIXES', ())):
            return None
        session.setdefault('csrf',secrets.token_hex(24))
        if request.method=='POST':
            if not secrets.compare_digest(session['csrf'],request.form.get('csrf','')): abort(400,'請重新整理頁面再試。')
        if request.endpoint not in ('auth','static') and not me(): return redirect('/auth')
    @app.after_request
    def headers(r):
        r.headers['X-Content-Type-Options']='nosniff';r.headers['X-Frame-Options']='DENY';r.headers['Cache-Control']='no-store'
        return r
    @app.errorhandler(403)
    @app.errorhandler(404)
    @app.errorhandler(400)
    def error(e): return render_template('error.html',message={403:'你沒有權限執行這個操作。',404:'找不到這筆資料。',400:'請求無效，請回首頁重新操作。'}[e.code]),e.code
    @app.route('/auth',methods=['GET','POST'])
    def auth():
        if request.method=='POST':
            email=request.form.get('email','').strip().lower();password=request.form.get('password','')
            if request.form.get('action')=='register':
                name=request.form.get('name','').strip()
                if not 1<=len(name)<=40 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',email) or len(email)>254 or not 8<=len(password)<=128:
                    flash('請填寫姓名、有效 Email，密碼需 8～128 字。');return redirect('/auth')
                try:
                    uid='SJ-'+secrets.token_hex(4).upper()
                    # 【蔡勁宏｜後端整合】明列原四欄，讓新增可空 account_subject 後，原 HTML 註冊仍可正常寫入。
                    db().execute('INSERT INTO users(id,name,email,password) VALUES(?,?,?,?)',(uid,name,email,generate_password_hash(password)));db().commit()
                except sqlite3.IntegrityError:
                    db().rollback();flash('這個 Email 已經註冊。');return redirect('/auth')
            else:
                u=one('SELECT * FROM users WHERE email=?',(email,))
                if not u or len(password)>128 or not check_password_hash(u['password'],password):
                    flash('Email 或密碼錯誤。');return redirect('/auth')
                uid=u['id']
            session.clear();session.update(uid=uid,csrf=secrets.token_hex(24));return redirect('/')
        return render_template('auth.html')
    @app.post('/logout')
    def logout(): session.clear();return redirect('/auth')
    @app.get('/')
    def home():
        uid=me()['id'];q=request.args.get('q','').strip().upper()
        found=one('SELECT id,name FROM users WHERE id=? AND id<>?',(q,uid)) if q else None
        friends=rows('SELECT u.id,u.name FROM friends f JOIN users u ON u.id=CASE WHEN f.a=? THEN f.b ELSE f.a END WHERE f.a=? OR f.b=?',(uid,uid,uid))
        invitations=rows("SELECT i.*,u.name sender_name,t.name team_name FROM invites i JOIN users u ON u.id=i.sender LEFT JOIN teams t ON t.id=i.team WHERE i.receiver=? AND i.status='pending'",(uid,))
        sent=rows("SELECT i.*,u.name receiver_name,t.name team_name FROM invites i JOIN users u ON u.id=i.receiver LEFT JOIN teams t ON t.id=i.team WHERE i.sender=? ORDER BY i.id DESC LIMIT 20",(uid,))
        teams=rows('SELECT t.* FROM teams t JOIN members m ON m.team=t.id WHERE m.user=?',(uid,))
        return render_template('home.html',user=me(),found=found,q=q,friends=friends,invitations=invitations,sent=sent,teams=teams)
    @app.post('/profile')
    def profile():
        name=request.form.get('name','').strip()
        if not 1<=len(name)<=40: flash('姓名需 1～40 字。')
        else: db().execute('UPDATE users SET name=? WHERE id=?',(name,me()['id']));db().commit();flash('個人資料已更新。')
        return redirect('/')
    @app.post('/invite')
    def invite():
        uid=me()['id'];target=request.form.get('target','').strip().upper();team=request.form.get('team') or None
        if team: owner(team)
        if target==uid or not one('SELECT id FROM users WHERE id=?',(target,)):
            flash('不能邀請自己，或找不到此 ID。');return redirect('/')
        if team:
            exists=one('SELECT 1 FROM members WHERE team=? AND user=?',(team,target))
        else:
            a,b=sorted((uid,target));exists=one('SELECT 1 FROM friends WHERE a=? AND b=?',(a,b))
        if exists: flash('對方已經是成員或好友。');return redirect('/')
        try:
            db().execute('INSERT INTO invites(sender,receiver,team) VALUES(?,?,?)',(uid,target,team));db().commit();flash('邀請已送出，等待對方回應。')
        except sqlite3.IntegrityError: db().rollback();flash('已有待處理邀請，請勿重複送出。')
        return redirect('/team/'+str(team) if team else '/')
    @app.post('/respond/<int:i>')
    def respond(i):
        accept=request.form.get('answer')=='accept';uid=me()['id']
        db().execute('BEGIN IMMEDIATE')
        inv=one('SELECT * FROM invites WHERE id=?',(i,))
        if not inv: abort(404)
        if inv['receiver']!=uid: abort(403)
        if inv['status']!='pending': flash('邀請已處理。');return redirect('/')
        if accept:
            if inv['team'] is not None: db().execute('INSERT OR IGNORE INTO members VALUES(?,?)',(inv['team'],uid))
            else: db().execute('INSERT OR IGNORE INTO friends VALUES(?,?)',tuple(sorted((uid,inv['sender']))))
        db().execute('UPDATE invites SET status=? WHERE id=?',('accepted' if accept else 'rejected',i));db().commit();flash('已接受邀請。' if accept else '已拒絕邀請。');return redirect('/')
    @app.post('/teams')
    def create_team():
        name=request.form.get('name','').strip();uid=me()['id']
        if not 1<=len(name)<=60: flash('群組名稱需 1～60 字。');return redirect('/')
        cur=db().execute('INSERT INTO teams(name,owner) VALUES(?,?)',(name,uid));t=cur.lastrowid
        db().execute('INSERT INTO members VALUES(?,?)',(t,uid));db().commit();return redirect('/team/'+str(t))
    @app.get('/team/<int:t>')
    def team(t):
        group=one('SELECT * FROM teams WHERE id=?',(t,))
        if not group: abort(404)
        if not one('SELECT 1 FROM members WHERE team=? AND user=?',(t,me()['id'])): abort(403)
        members=rows('SELECT u.id,u.name FROM members m JOIN users u ON u.id=m.user WHERE m.team=?',(t,))
        return render_template('team.html',user=me(),team=group,members=members)
    @app.post('/team/<int:t>/remove')
    def remove(t):
        group=owner(t);target=request.form.get('target')
        if target==group['owner']: abort(400)
        db().execute('DELETE FROM members WHERE team=? AND user=?',(t,target));db().commit();return redirect('/team/'+str(t))
    @app.post('/team/<int:t>/delete')
    def delete(t):
        owner(t)
        if request.form.get('confirm')!='delete': abort(400)
        db().execute('DELETE FROM teams WHERE id=?',(t,));db().commit();flash('群組已刪除，使用者帳號仍保留。');return redirect('/')
    # 【蔡勁宏｜後端整合】公開同一連線／登入者給 backend adapter；帳號模組不匯入 backend，仍能獨立運作。
    app.extensions['shijian_accounts'] = {'get_db': db, 'get_current_user': me}
    return app

if __name__=='__main__': create_app().run(host='127.0.0.1',port=5000,debug=False)
