# 時監｜（115-1-Software-Engineering-Schedule）

團隊文件先看 [docs 總入口](docs/README.md)。本分支同時保留靜態 Demo 與正式後端；正式登入、資料庫及主分支相容性驗證見 [後端說明](backend/README.md)與 [操作／驗收](docs/backend/06-前端整合操作與驗證.md)。

115-1 軟體工程期末專題 — 一套讓使用者可依個人或群組空檔，直接在網頁上多選時段、發送預約邀請並即時同步審核結果的排程系統。

---

## 專題分工與目前進度

| 組別   | 負責模組                             | 目前進度與說明                                                                                                  |
| ------ | ------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| 組員 1 | 前端介面（HTML / CSS / 輕量互動 UI） | **已完成**：全站雙主題切版、行事曆網格、左右鍵互動、彈窗、通知抽屜、RWD、開發者 Demo 工具列與 DOM 對接契約      |
| 組員 2 | 預約／通知功能                       | **已整合 Mock 資料層**：`js/booking-api.js`（`localStorage` 持久化、衝突檢查、30 秒輪詢同步）與後端 API 規格書  |
| 組員 3 | ID 功能／個人與群組                  | **獨立原型已完成**：`id功能個人與群組b1443211/`（Python Flask + SQLite，含帳號登入、`SJ-` ID、好友與群組 CRUD） |
| 組員 4 | 多選功能                             | 跨時段／跨週多選資料整理與送出串接（前端已先實作拖曳多選、跨週保留與連續時段自動合併）                          |
| 組員 5 | 後端資料庫 | **本分支已整合**：共用 SQLite、行程／預約 API、Session／權限／交易與正式 /schedule；48 項 Python 與 7 組瀏覽器流程通過，D～I 收尾仍待逐項驗收 |

---

## 核心功能一覽

以下含靜態 Demo 功能；正式 `/schedule` 使用真實帳號及 DB，無 Demo 身分切換，個人事項目前保存主題與時段，備註僅 Demo 支援。

### 1. 主題與導覽體驗

- **預設暗色主題＋亮／暗雙主題切換**：預設以暗色模式（`data-theme="dark"`）呈現，可於右上角一鍵切換亮色／暗色。
- **左側導覽欄**：
  - 內建**快速搜尋框**（即時過濾好友與群組名稱／ID）、**我的時間表**、**個人好友（可動態新增與上下捲動）**、**群組時間表**與底部個人 ID 列。
  - **全裝置側邊欄開關**：電腦版可平滑收合／展開，手機與平板為滑入抽屜。
  - **右鍵選單與長按拖曳排序**：對好友或群組點擊右鍵可編輯名稱、刪除或邀請好友入群；長按可上下拖曳以「順序插入」調整排列。

### 2. 7 天 × 半小時多週行事曆（單一資料來源）

- **08:00 – 24:00 每 30 分鐘區間**（共 32 列），具雙向 Sticky 表頭、右側滑動檢視與**今日當前時間紅線**（每分鐘自動更新）。
- **多週切換**：日期區間置於 `<` `>` 雙箭頭中間，支援切換上週／本週／下週／下下週並保留跨週多選。
- **個人與群組排程即時一致**：群組時段由所有群組成員的實際時間表即時彙算——全員皆可顯示「全員可約」，部分不行時直接顯示**無法參與成員的迷你頭像**，全員皆忙則顯示「忙碌時段」，並提供**「一鍵凸顯全員可約」**篩選開關。
- **連續時段自動合併與懸浮詳情氣泡**：
  - 同日連續相同的共同預約與個人詳細事項會自動透過 CSS Grid 跨列合併成單一事件卡；連續選取的時段格亦會無縫融合並自動計算總時長。
  - 滑鼠懸浮於任一時間格會微幅放大並彈出詳細事項說明氣泡（含時段區間、狀態、備註或不行成員）。

### 3. 直覺左右鍵排程與預約操作

- **我的時間表（`self`）**：
  - **左鍵點擊／拖曳**：快速切換個人忙碌與空閒（已成立的共同預約自動鎖定不可誤刪）。
  - **右鍵點擊／拖曳框選**：放開右鍵自動開啟**個人事項彈窗（`#selfEventModal`）**，填寫事項主題與詳細細項／備註（支援跨列合併、群組不行頭像即時連動、一鍵設為空閒，並以 `localStorage` 持久化保存）。
- **預約好友／群組**：
  - **左鍵點擊／拖曳多選** → 點擊底部浮動操作列「確認預約」開啟預約彈窗。
  - **右鍵點擊／拖曳框選** → 放開右鍵**直接開啟預約確認彈窗（`#bookingModal`）**；若取消彈窗，本次右鍵框選的時段會自動取消選取。

### 4. 預約／通知審核抽屜與資料層

- **雙頁籤＋狀態分類**：區分「收到的預約」與「發出的預約」，上方分類膠囊預設為 **「待處理」**，並提供 **「已處理」**（集中放置已同意／已拒絕請求）以及「預約申請」、「群組邀請」、「好友邀請」篩選。
- **點擊外部自動收合**：打開抽屜後點擊外部任意區域即自動收合，不遮擋最右側可選時段。
- **完整預約流程與衝突防呆**：
  - 送出預約時自動檢查是否與自己或對方已成立的預約撞期，衝突會在彈窗內顯示紅色錯誤訊息並擋下送出。
  - 接受預約後，雙方行事曆該時段自動標記為「共同預約」。
  - 每 30 秒自動輪詢同步一次，收到新預約或群組邀請時於右下角彈出 **Toast 輕提示通知**（附「立即查看」按鈕）。
- **跨裝置 RWD 適配**：相容桌機（1920px）、平板（768px）與手機（375px），無異常水平溢出。

---

## 開發者模式與現場 Demo 操作指南

為方便專題報告與功能展示，右上角亮暗開關旁內建 **「🛠 開發者模式」**（無需開啟瀏覽器 F12 Console）：

1. 點擊右上角 **「🛠 開發者模式」**，頂部即會展開 **DEV DEMO 工具列**，可一鍵觸發組員 2 的模擬指令：
   - **＋ 模擬收到新預約**：立即新增一筆待確認預約並觸發右下角 Toast 通知。
   - **✓ 模擬對方接受**／**✕ 模擬對方拒絕**：自動對最新待確認的發出預約模擬對方回覆，並同步更新行事曆與通知分類。
   - **↺ 重置 Demo**：一鍵回復初始示範資料。
2. 開啟開發者模式後，點擊**左下角個人卡片**可即時切換操作身分（`A` / `B` / `C` / `D` / `E`），並同步切換「我的時間表」、左側好友清單與通知抽屜收發紀錄——可直接現場演示 **「用 A 約 B → 左下角切到 B 打開通知按接受 → 切回 A 看雙方行事曆變成共同預約」** 完整閉環。

---

## 專案目錄結構

```text
115-1-Software-Engineering-Schedule/
├── README.md
├── index.html                        # 主頁入口（類 Discord 雙欄骨架、行事曆、各類彈窗、開發者工具列與通知抽屜）
├── css/
│   ├── reset.css                     # 基礎樣式重置
│   ├── variables.css                 # 亮／暗雙主題 CSS 變數、時段語意色與 z-index 層級
│   ├── layout.css                    # 雙欄外框、頂部導覽列、開發者 Demo 工具列、日期切換與 Toast 樣式
│   ├── sidebar.css                   # 左側導覽欄、快速搜尋、好友捲動清單、長按拖曳排序、右鍵選單與身分切換器
│   ├── calendar.css                  # 7 天 × 30 分鐘行事曆 Grid、雙向 Sticky、跨列合併、今日時間線、懸浮氣泡與多選列
│   ├── modal.css                     # 預約確認、個人事項、新增好友、更名與群組邀請彈窗樣式
│   ├── drawer.css                    # 雙頁籤通知抽屜、待處理／已處理篩選膠囊與審核卡片樣式
│   └── responsive.css                # 1024px / 768px / 480px（含 375px）響應式斷點適配
├── docs/
│   └── 預約通知API規格.md             # 組員 2 → 組員 5 的預約／通知 SQLite Schema 與 REST API 規格書
├── js/
│   ├── booking-api.js                # 組員 2：預約／通知資料層（靜態為 Mock；/schedule 自動使用正式 API）
│   └── ui-interactions.js            # 前端互動腳本（排程彙算、左右鍵框選、開發者模式、BookingAPI 串接與對接註解）
└── id功能個人與群組b1443211/          # 組員 3（張耘睿）獨立原型：Python Flask + SQLite 帳號／ID／好友／群組模組
    ├── README.md                     # 模組啟動方式與測試說明
    ├── app.py                        # Flask 主程式與 SQLite Schema
    ├── requirements.txt              # Flask 套件依賴
    ├── start.bat                     # Windows 一鍵啟動腳本（http://127.0.0.1:5000）
    ├── test_app.py                   # unittest 整合測試
    └── templates/                    # Jinja2 伺服器端渲染頁面
```

---

## 快速預覽

### 正式後端整合入口

依 [backend/README.md](backend/README.md) 準備 Python 環境後，從根目錄執行：

```powershell
.\.venv-backend\Scripts\python.exe -m backend
```

開啟 `http://127.0.0.1:5000` 註冊／登入，再進入 `/schedule`。不用手動修改 `USE_MOCK`；每台電腦各自啟動時有各自 DB，共同操作必須使用同一後端網址。主文件入口為 [docs/README.md](docs/README.md)，API 契約以 [02](docs/backend/02-資料庫與API規格.md) 為準。

### 前端主介面（靜態 Demo）

本專案前端為純原生 HTML5 + CSS3 + Vanilla JS，無須安裝建置工具即可檢視：

1. 直接以瀏覽器開啟 `index.html`。
2. 或於專案目錄啟動本地靜態伺服器：

   ```bash
   python -m http.server 8000
   ```

   開啟瀏覽器前往 `http://localhost:8000`。

### 帳號／好友／群組原型（Flask）

進入 `id功能個人與群組b1443211/` 後雙擊 `start.bat`（或詳見該資料夾內 `README.md`），開啟 `http://127.0.0.1:5000`。

---

## 組員對接說明（DOM 與 API 契約速查）

`js/ui-interactions.js` 內已以 `// TODO [組員 X]` 標註各功能串接點，主要 DOM 鉤子與對外物件如下：

| 模組             | 容器 / 元件                              | 狀態 Class / 屬性                                                                                         | 資料屬性 / 對外介面                                                              |
| ---------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 全站主題         | `html`                                   | `data-theme="dark"` / `"light"`                                                                           | `#themeToggleBtn`                                                                |
| 開發者模式       | `#devModeToggleBtn` / `#devToolbar`      | `.is-active` / `hidden`                                                                                   | `#devUserSwitcher`、`#devSimIncomingBtn`、`#devSimAcceptBtn`、`#devResetDemoBtn` |
| 左側導覽欄       | `#appSidebar` / `.sidebar-item`          | `.is-open` / `.is-active` / `.is-dragging`                                                                | `#sidebarSearchInput`、`data-view-type`、`data-target-id`、`#currentUserCard`    |
| 行事曆時段       | `#calendarGrid` / `.calendar__slot`      | `.slot-available` / `.slot-partial` / `.slot-booked` / `.slot-busy` / `.slot-self-event` / `.is-selected` | `data-date="YYYY-MM-DD"`、`data-time="HH:MM"`、`data-span`                       |
| 多選操作列       | `#selectionBar`                          | `.is-open`                                                                                                | `#selectedCount`、`#selectedSummary`                                             |
| 預約／個人彈窗   | `#bookingModal` / `#selfEventModal`      | `.is-open` / `.is-invalid` / `.booking-form__feedback.is-error`                                           | `#bookingTargetDisplay`、`#bookingSlotsList`、`#selfEventSlotsList`              |
| 群組邀請彈窗     | `#groupInviteModal` / `#groupInviteForm` | `.is-open` / `.is-invalid`                                                                                | `#groupFriendPickerList`                                                         |
| 通知抽屜         | `#notificationDrawer` / `.request-card`  | `.is-open` / `.is-processed` / `.badge-pending` / `.badge-accepted` / `.badge-rejected`                   | `#drawerFilterBar`（`pending`/`processed`）、`data-request-id`、`data-action`    |
| 資料層與通知 API | `window.BookingAPI` / `window.ShijianUI` | `BookingAPI.USE_MOCK`（`true` 為 localStorage Mock，`false` 串接後端 `/api/bookings`）                    | `listBookings`、`createBooking`、`reviewBooking`、`ShijianUI.notifyInvite()`     |
