# 時監｜（115-1-Software-Engineering-Schedule）

115-1 軟體工程期末專題 — 一套讓使用者可依個人或群組空檔，直接在網頁上多選時段並發送預約邀請的排程系統。

---

## 專題分工

| 組別   | 負責模組                             | 說明                                                                      |
| ------ | ------------------------------------ | ------------------------------------------------------------------------- |
| 組員 1 | 前端介面（HTML / CSS / 輕量互動 UI） | 全站版面切版、亮／暗主題、行事曆網格、彈窗、通知抽屜、RWD 與 DOM 對接契約 |
| 組員 2 | 預約／通知功能                       | 預約送出、通知狀態流轉與審核邏輯串接                                      |
| 組員 3 | ID 功能／個人與群組                  | 使用者登入、ID 系統、好友與群組資料管理                                   |
| 組員 4 | 多選功能                             | 跨時段／跨週多選資料整理與送出串接                                        |
| 組員 5 | 後端資料庫                           | 使用者、好友、群組、時段與預約通知之資料儲存與 API                        |

---

## 前端介面功能一覽

- **預設暗色主題＋亮／暗雙主題切換**：預設以暗色模式（`data-theme="dark"`）呈現，可於右上角一鍵切換亮色／暗色。
- **左側導覽欄**：
  - 支援「我的時間表」、「個人好友（可動態新增與上下捲動）」、「群組時間表」切換與底部個人 ID 顯示。
  - **全裝置側邊欄開關**：電腦版可平滑收合／展開，手機與平板為滑入抽屜。
  - **右鍵選單**：對個人好友或群組點擊右鍵可「編輯名稱」、「刪除」或「邀請好友加入群組」。
  - **長按拖曳排序**：長按好友或群組項目可上下拖曳調整順序（順序插入排列，非兩項互換）。
- **多週 7 天 × 半小時行事曆網格**：
  - 涵蓋 `08:00 – 24:00` 每 30 分鐘區間（共 32 列），具雙向 Sticky 表頭與右側滑動檢視。
  - 頂部工具列將日期區間置於 `<` `>` 雙箭頭中間，支援切換上週／本週／下週／下下週並保留跨週多選。
  - 支援 **5 種時段狀態**（可預約、部分不行、共同預約、忙碌時段、已選取）；群組「部分不行」時段直接以**無法參與成員的頭像**標示。
  - 支援**滑鼠按住拖曳多選**（Drag-to-Select）並與底部多選浮動操作列即時連動。
- **群組邀請好友與入群通知流程**：
  - 可由左側群組「＋」建立群組，或由頂部成員列「＋ 邀請好友」／群組右鍵選單挑選現有好友發送入群邀請。
  - 對方收到通知後點擊「同意加入」，即會自動加入群組成員並更新頭像列與人數。
- **預約確認彈窗與雙頁籤通知抽屜**：
  - 預約彈窗自動帶入預約對象與已選多時段清單，含必填驗證與 Focus Ring。
  - 通知抽屜區分「收到的預約」與「發出的預約」，支援待確認／已接受／已拒絕狀態標籤與長文字換行防呆。
- **跨裝置 RWD 適配**：相容桌機（1920px）、平板（768px）與手機（375px），無異常水平溢出。

---

## 專案目錄結構

```text
115-1-Software-Engineering-Schedule/
├── README.md
├── index.html              # 主頁入口（類 Discord 雙欄骨架、行事曆、彈窗與通知抽屜）
├── backend/                # 蔡勁宏：共用後端入口、資料庫擴充、JSON API 與整合測試
├── id功能個人與群組b1443211/ # 張耘睿：帳號、好友與群組原模組，保留獨立入口
├── css/
│   ├── reset.css           # 基礎樣式重置
│   ├── variables.css       # 亮／暗雙主題 CSS 變數、時段語意色與 z-index 層級
│   ├── layout.css          # 雙欄外框、頂部導覽列、日期切換工具列與狀態圖例
│   ├── sidebar.css         # 左側導覽欄、好友捲動清單、長按拖曳排序與右鍵選單樣式
│   ├── calendar.css        # 7 天 × 30 分鐘行事曆 Grid、雙向 Sticky、群組不行頭像與多選列
│   ├── modal.css           # 預約確認、新增好友、更名與群組邀請彈窗樣式
│   ├── drawer.css          # 雙頁籤通知抽屜與審核卡片樣式
│   └── responsive.css      # 1024px / 768px / 480px（含 375px）響應式斷點適配
├── docs/
│   └── 預約通知API規格.md   # 組員 2 → 組員 5 的預約／通知 API 串接說明
└── js/
    ├── booking-api.js      # 組員 2：預約／通知資料層（目前 mock，可切換為後端 API）
    └── ui-interactions.js  # 前端展示互動腳本（內含各組員 API 對接註解）
```

---

## 快速預覽

整合分支已完成 SQLite 行程／多人預約 API 與正式 `/schedule` 對接。從根目錄執行 `.\.venv-backend\Scripts\python.exe -m backend`，開啟 `http://127.0.0.1:5000` 註冊／登入，再點「開啟我的排程」。32 項 Python 測試、三帳號瀏覽器驗證與操作說明見 [前端整合操作與驗證](docs/backend/06-前端整合操作與驗證.md)。以下是保留的前端 mock 預覽方式；直接開啟 index.html 不會連接後端。

本專案前端為純原生 HTML5 + CSS3 + Vanilla JS，無須安裝建置工具即可檢視：

1. 直接以瀏覽器開啟 `index.html`。
2. 或於專案目錄啟動本地靜態伺服器：

   ```bash
   python -m http.server 8000
   ```

   開啟瀏覽器前往 `http://localhost:8000`。

---

## 組員對接說明（DOM 契約速查）

`js/ui-interactions.js` 內已以 `// TODO [組員 X]` 標註各功能串接點，主要 DOM 鉤子如下：

| 模組         | 容器 / 元件                                  | 狀態 Class / 屬性                                                                              | 資料屬性                                                    |
| ------------ | -------------------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 全站主題     | `html`                                     | `data-theme="dark"` / `"light"`                                                            | `#themeToggleBtn`                                         |
| 左側導覽欄   | `#appSidebar` / `.sidebar-item`          | `.is-open` / `.is-active` / `.is-dragging`                                               | `data-view-type`、`data-target-id`                      |
| 行事曆時段   | `#calendarGrid` / `.calendar__slot`      | `.slot-available` / `.slot-partial` / `.slot-booked` / `.slot-busy` / `.is-selected` | `data-date="YYYY-MM-DD"`、`data-time="HH:MM"`           |
| 多選操作列   | `#selectionBar`                            | `.is-open`                                                                                   | `#selectedCount`、`#selectedSummary`                    |
| 預約彈窗     | `#bookingModal` / `#bookingForm`         | `.is-open` / `.is-invalid`                                                                 | `#bookingTargetDisplay`、`#bookingSlotsList`            |
| 群組邀請彈窗 | `#groupInviteModal` / `#groupInviteForm` | `.is-open` / `.is-invalid`                                                                 | `#groupFriendPickerList`                                  |
| 通知抽屜     | `#notificationDrawer` / `.request-card`  | `.is-open` / `.is-processed` / `.badge-*`                                                | `data-request-id`、`data-request-type`、`data-action` |
