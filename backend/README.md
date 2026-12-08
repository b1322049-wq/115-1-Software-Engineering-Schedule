# 時監共用後端

主要負責：蔡勁宏。這個目錄包含資料庫擴充、JSON API、跨模組整合與測試；帳號／好友／群組原模組仍由張耘睿維護。

## 目錄分工

```text
backend/
├── __main__.py                 # python -m backend 啟動入口
├── app.py                      # 組裝既有帳號 app、遷移及 API
├── accounts.py                 # 帳號模組對接 adapter，集中來源與接口
├── api.py                      # JSON API、權限與交易操作
├── database.py                 # schema v1、資料約束、遷移備份
├── frontend.py                 # 同源 /schedule 與指定靜態資產
├── static/                     # 正式模式的 client.js、integration.css
├── requirements.txt            # 引用帳號模組的 Flask 依賴
└── tests/
    ├── __main__.py             # 執行後端及原帳號測試
    ├── test_api.py             # 41 項 API、遷移與前端入口測試（含主分支相容性驗證）
    └── test_accounts_boundary.py # 2 項獨立運作／共用登入測試
```

## 啟動與驗證

從 repository 根目錄執行，Python 需為 3.11 以上；本機已有 `.venv-backend`：

```powershell
.\.venv-backend\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv-backend\Scripts\python.exe -m backend
```

開啟 `http://127.0.0.1:5000` 使用原帳號頁面，登入後點「開啟我的排程」進入 `/schedule`。JSON API 在 `/api`，只啟動這一個服務即可共用資料庫、cookie 與 Session。直接開啟 index.html 仍是原本的 mock 展示。

目前全部 48 項測試（後端 43 項，含邊界 2 項；原帳號 5 項）：

```powershell
.\.venv-backend\Scripts\python.exe -m backend.tests
```

不啟動伺服器、不建立專案 instance；測試資料都放在暫存 DB。分開執行的命令見 [執行與進度](../docs/backend/04-後端執行與進度.md)。

## 與帳號模組的關係

- `app.py` 呼叫 `accounts.py`，由張耘睿現有 factory 建立 Flask app，再在同一個 app 上註冊後端 API。
- 帳號模組透過 `app.extensions['shijian_accounts']` 提供 `get_db`、`get_current_user`；後端不複製其連線或登入狀態。
- 只有整合入口設定 `EXTERNAL_AUTH_PREFIXES=('/api',)`，把該前綴的驗證交給後端；帳號模組獨立啟動時仍套用原有 HTML guard，也不載入後端 migration/API。
- 整合模式 body 上限為 128 KiB，帳號獨立模式維持原 16 KiB。
- 預設仍沿用原帳號模組的 instance，避免結構整理造成原有資料突然消失；沒有搬移、複製或建立第二份 DB。需要不同資料目錄可在啟動前設定 `SHIJIAN_DATA`。
- 原帳號模組獨立啟動只供該組員開發；全專案應使用 `python -m backend`，不能把獨立入口誤認為含有全部 API。

## 分工與 Google 保留接口

詳見 [分工與登入對接](../docs/backend/05-分工與登入對接.md)。Google 登入尚未實作；沒有 Google 憑證時，本機登入與現有功能可正常運作。Google 的憑證驗證與登入流程仍由帳號組員負責。

蔡勁宏新增與修改的功能區塊已加 `【蔡勁宏｜…】` 作者／用途註解；原模組不改掛新增作者。個人 10 項任務的完成範圍與收尾清單見 [個人階段驗收](../docs/backend/07-蔡勁宏個人階段驗收.md)。

最新個人收尾進度：A、B、C 系列已完成，補驗未修改功能程式；逐項勾選及證據見 [08 工作拆解](../docs/backend/08-個人剩餘工作拆解與驗收.md)與 [03 驗收證據](../docs/backend/03-測試與驗收文件.md)。原 HTML 與 JSON 的三項已重現規則差異見 [05 第 8 節](../docs/backend/05-分工與登入對接.md#8-c-系列交接htmljson-的已重現規則差異)，仍待組員共同確認；06／07 的 32 項結果是先前輪次紀錄。

`/schedule` 已接真實 ID、好友／群組、行程與預約；瀏覽器三帳號驗證與操作方式見 [整合操作與驗證](../docs/backend/06-前端整合操作與驗證.md)。Google 尚未啟用，側欄排序與好友備註不在此批實作範圍。

最新 main 整合已重跑 48 項 Python 與 7 組瀏覽器流程：正式右鍵個人事項的標題／時段會存 DB；備註僅靜態 Demo 支援，正式頁停用。Demo 身分切換只在靜態入口可用，不能切換正式 Session。詳見 06 末節。
