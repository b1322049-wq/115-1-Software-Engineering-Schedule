"""帳號模組的單一對接位置，不複製其 factory、資料表或 HTML。

帳號組員調整資料夾或公開接口時，在此更新 adapter；API 不需知道
帳號程式的檔案位置。Google 登入仍由帳號模組驗證並建立相同 Session。
"""
from importlib import import_module

ACCOUNT_MODULE = 'id功能個人與群組b1443211.app'


def account_module():
    return import_module(ACCOUNT_MODULE)


def create_account_app(config):
    return account_module().create_app(config)


def shared_accessors(app):
    accessors = app.extensions.get('shijian_accounts', {})
    if not all(callable(accessors.get(key)) for key in ('get_db', 'get_current_user')):
        raise RuntimeError('帳號模組需提供 shijian_accounts 的資料庫與登入者對接接口。')
    return accessors['get_db'], accessors['get_current_user']
