# 【蔡勁宏｜後端新增】統一啟動與組裝入口；沿用張耘睿的帳號 app，掛入自己的 migration、API 與正式排程頁。
"""共同啟動入口：組裝帳號模組與後端，不建立第二個 Flask 服務。"""
from .accounts import create_account_app, shared_accessors
from .api import register_backend
from .database import migrate
from .frontend import register_frontend


# 【蔡勁宏｜後端新增】取得原帳號的連線與登入者 accessor，在同一個 app 註冊後端功能；只有整合模式接管 /api。
def create_app(config=None):
    settings = dict(config or {})
    # The account guard hands this namespace to backend.api's auth/CSRF guard.
    settings['EXTERNAL_AUTH_PREFIXES'] = ('/api',)
    settings.setdefault('MAX_CONTENT_LENGTH', 131072)
    app = create_account_app(settings)
    get_db, get_current_user = shared_accessors(app)
    with app.app_context():
        migrate(get_db())
    register_backend(app, get_db, get_current_user)
    register_frontend(app)
    return app
