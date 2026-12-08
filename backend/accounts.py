# 【蔡勁宏｜後端新增】集中帳號模組來源與公開接口；此 adapter 是整合新增，帳號驗證本身仍屬張耘睿模組。
"""帳號模組的單一對接位置，不複製其 factory、資料表或 HTML。

帳號組員調整資料夾或公開接口時，在此更新 adapter；API 不需知道
帳號程式的檔案位置。Google 登入仍由帳號模組驗證並建立相同 Session。
"""
from importlib import import_module

ACCOUNT_MODULE = 'id功能個人與群組b1443211.app'


# 【蔡勁宏｜後端新增】以完整模組名稱引用原資料夾，不複製 app.py 或污染全域 app 模組名稱。
def account_module():
    return import_module(ACCOUNT_MODULE)


# 【蔡勁宏｜後端新增】轉交原 factory 建立 app，確保模板、Session 與資料庫設定保持同源。
def create_account_app(config):
    return account_module().create_app(config)


# 【蔡勁宏｜後端新增】啟動時檢查雙方約定的 accessor，接口不符即明確停止，避免靜默建立另一套資料存取。
def shared_accessors(app):
    accessors = app.extensions.get('shijian_accounts', {})
    if not all(callable(accessors.get(key)) for key in ('get_db', 'get_current_user')):
        raise RuntimeError('帳號模組需提供 shijian_accounts 的資料庫與登入者對接接口。')
    return accessors['get_db'], accessors['get_current_user']
