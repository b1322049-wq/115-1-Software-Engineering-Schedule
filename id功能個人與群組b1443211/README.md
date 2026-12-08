# 時監：使用者與群組模組

作者：張耘睿（GitHub：dex2006）
技術：Python、Flask、SQLite。
這是可獨立執行的期末專題第一版，負責帳號、好友與群組。

## Windows 執行

1. 安裝 Python 3.11 或更新版本（需包含 Python Launcher）。
2. 將 ZIP 完整解壓縮，進入 shijian 資料夾，雙擊 start.bat。
3. 第一次會從網路安裝 Flask。看到服務啟動後，用瀏覽器開啟 http://127.0.0.1:5000 。
4. 使用期間保留命令視窗；Ctrl+C 停止。重新啟動後資料仍保留。

若雙擊失敗，在此資料夾開啟命令提示字元，執行：

```bat
py -3 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python app.py
```

macOS / Linux：

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python app.py
```

## 示範流程

1. 註冊第一個帳號，可填張耘睿及自己的 Email，自訂本系統密碼，勿填 Google 密碼。
2. 首頁會顯示固定 SJ- 開頭的使用者 ID。
3. 用另一個瀏覽器或無痕視窗註冊第二個帳號，複製它的 ID。
4. 第一個帳號搜尋該 ID，送出好友邀請；第二個帳號重新整理並接受。
5. 第一個帳號建立群組，在群組頁用第二個帳號 ID 發出邀請。
6. 第二個帳號重新整理並接受，就能查看群組成員。
7. 切換兩個帳號比較權限：只有擁有者能邀請、移除成員及刪除群組。
8. 擁有者移除第二個帳號後，第二個帳號不能再進入該群組。刪除群組會保留帳號。

同一瀏覽器的一般分頁共用登入狀態，請用不同瀏覽器或一般／無痕視窗測試。
邀請不是即時推播，接收方需重新整理。

## 已完成

- 本機帳號註冊、登入、登出；密碼雜湊儲存。
- 固定使用者 ID、修改顯示姓名、依 ID 搜尋。
- 好友邀請、接受、拒絕、好友名單及送出邀請狀態。
- 群組建立、群組邀請、成員名單、移除成員、刪除群組。
- 伺服器權限檢查、CSRF 檢查、重複邀請防護。
- SQLite 儲存，關閉程式後不會遺失。

## 目前範圍

Google 登入尚未實作，需要設定 OAuth 憑證與回呼網址。Email 在這版只是本機登入名稱，沒有驗證信或寄信功能。
蔡勁宏的個人行程、預約與參與者回覆、授權忙碌區間 JSON API 已拆到根目錄 [backend/](../backend/README.md)，本資料夾保留帳號／好友／群組模組。上面的 start.bat／app.py 是本模組獨立入口；全專案整合請在根目錄執行 `python -m backend`，登入後點「開啟我的排程」進入正式 /schedule。靜態 index.html 保留 mock，見 [整合操作與驗證](../docs/backend/06-前端整合操作與驗證.md)。
尚未實作忘記密碼、登入速率限制、轉移群組擁有者或正式部署；目前僅監聽本機位址，供開發展示。
沒有登入 GitHub，也沒有自動推送程式。

## 檔案與資料

- app.py：資料表與伺服器功能。
- templates/：網頁畫面。
- test_app.py：功能與權限測試。
- `../backend/`：蔡勁宏的獨立維護目錄，包含 API、migration、對接 adapter 與測試。
- requirements.txt：安裝套件清單。
- start.bat：Windows 啟動程式。
- instance/：首次執行自動產生，內含資料庫與登入簽章金鑰，勿上傳 GitHub。

.gitignore 已排除 instance、虛擬環境和暫存檔。刪除 instance 會清除所有本機資料與登入狀態，請勿隨意刪除。

## 測試

安裝套件後執行：

```bat
.venv\Scripts\python -m unittest -v
```

測試使用獨立的暫存資料庫，涵蓋邀請接受／拒絕、重複操作、權限、刪除關聯、登入持久化、CSRF 與 HTML 跳脫。

## 與組員整合

原有畫面繼續使用伺服器產生 HTML；本模組透過 app.extensions 提供 get_db／get_current_user，並支援整合入口指定 EXTERNAL_AUTH_PREFIXES。直接啟動本資料夾不會載入 `/api` 或後端 migration；由 `python -m backend` 組裝時才在同一 app、users 與 Session 上提供 JSON API 和 /schedule。預約三條路徑保留，前端 adapter 已處理 `data`、`error.code/message` 與 CSRF。詳見 [分工與登入對接](../docs/backend/05-分工與登入對接.md)。
Google 登入後續應驗證服務端回傳憑證，將 Google 的穩定帳號識別碼對應到本機使用者，不能只相信前端傳來的 Email。

Flask 文件：https://flask.palletsprojects.com/en/stable/quickstart/
