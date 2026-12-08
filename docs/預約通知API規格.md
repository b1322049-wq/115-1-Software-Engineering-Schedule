# 預約／通知 API 規格（組員 2 → 組員 5 串接說明）

> 【蔡勁宏｜整合版本說明，2026-12-08】本檔保留黃禾翊的整合前規格，正文不改寫。正式 `/schedule` 目前的資料庫、`data/error` 回傳、CSRF 與群組全員回覆規則，請以 [02：資料庫與 API 規格](backend/02-資料庫與API規格.md) 為準；本文的「任一成員接受即成立」及直接切換 mock 等說明是原版本行為。文件閱讀順序見 [總入口](README.md)。

作者：黃禾翊（組員 2：預約／通知功能）
對象：蔡勁宏（組員 5：後端資料庫）

前端的預約功能已經完成，目前用 `js/booking-api.js` 裡的 **mock 資料**（存在瀏覽器 localStorage）運作。
後端只要照下面的規格做出 3 支 API，前端把 `js/booking-api.js` 第 17 行改成 `USE_MOCK = false` 就能串上，**畫面端程式不用改**。

---

## 1. 資料表（SQLite，與張耘睿的 `users` 表共用使用者 ID）

```sql
CREATE TABLE IF NOT EXISTS bookings(
  id          INTEGER PRIMARY KEY,
  sender      TEXT NOT NULL REFERENCES users(id),        -- 發出預約的人
  target_type TEXT NOT NULL CHECK(target_type IN ('user','group')),
  target_id   TEXT NOT NULL,                              -- users.id 或 teams.id
  title       TEXT NOT NULL,
  contact     TEXT NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'pending'
              CHECK(status IN ('pending','accepted','rejected')),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 一筆預約可以包含很多個 30 分鐘時段（可跨日、跨週）
CREATE TABLE IF NOT EXISTS booking_slots(
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  date       TEXT NOT NULL,   -- 'YYYY-MM-DD'
  time       TEXT NOT NULL,   -- 'HH:MM'，只會是 :00 或 :30
  PRIMARY KEY(booking_id, date, time)
);
```

> 「通知」不另外開表：收到的預約 = `target` 是我（或我所在群組）的預約，發出的預約 = `sender` 是我的預約，前端每 30 秒呼叫一次 `GET /api/bookings` 同步，有新的待確認預約就跳右下角提醒。

---

## 2. Booking 物件（API 回傳格式）

```json
{
  "id": "17",
  "sender": { "id": "SJ-AB12CD", "name": "黃禾翊", "handle": "@SJ-AB12CD", "avatarClass": "" },
  "target": { "type": "user", "id": "SJ-XY34ZW", "name": "蔡勁宏", "avatarClass": "" },
  "title": "專題進度討論",
  "contact": "line: xxx",
  "note": "請帶筆電",
  "slots": [
    { "date": "2026-12-10", "time": "14:00" },
    { "date": "2026-12-10", "time": "14:30" }
  ],
  "status": "pending",
  "createdAt": "2026-12-08T06:30:00Z",
  "updatedAt": "2026-12-08T06:30:00Z"
}
```

- `id` 用字串（前端放在 `data-request-id`）。
- `status`：`pending`（待確認）／`accepted`（已接受）／`rejected`（已拒絕）。
- `avatarClass` 可以先回空字串，前端會顯示預設顏色。
- 時間用 ISO 8601，前端會算「剛剛／10 分鐘前／昨天」。

---

## 3. API

登入者由 Flask session 判斷，前端不會傳自己的 ID。
錯誤一律回 `{ "error": "可以直接顯示給使用者看的中文訊息" }`，前端會把 `error` 顯示在彈窗或提示上。

### GET `/api/bookings?box=received|sent`

| box | 回傳內容 |
| --- | --- |
| `received` | 別人預約我的（`target` 是我，或 `target` 是我所在的群組、但 `sender` 不是我） |
| `sent` | 我發出的（`sender` 是我） |

回傳 `200`，Booking 陣列，**新的在前**（`created_at DESC`）。

### POST `/api/bookings`

送出預約。

```json
{
  "targetType": "user",
  "targetId": "SJ-XY34ZW",
  "title": "專題進度討論",
  "contact": "line: xxx",
  "note": "",
  "slots": [ { "date": "2026-12-10", "time": "14:00" } ]
}
```

| 狀況 | 回應 |
| --- | --- |
| 成功 | `201`，回傳新建立的 Booking（`status: "pending"`） |
| title／contact 空白、slots 空的、格式錯 | `400` |
| 預約對象不是好友／不是自己所在的群組 | `403` |
| 任一時段與「自己或對象」已成立（accepted）的預約重疊 | `409`，例如 `{"error":"所選時段與已成立的預約「API 規格對接」衝突，請改選其他時段"}` |

### PATCH `/api/bookings/<id>`

收件人接受或拒絕。

```json
{ "action": "accept" }
```

| 狀況 | 回應 |
| --- | --- |
| 成功 | `200`，回傳更新後的 Booking |
| action 不是 accept／reject | `400` |
| 我不是這筆預約的收件人（或是自己發的） | `403` |
| 找不到 | `404` |
| 已經處理過（status 不是 pending） | `409` |

> 接受時建議再檢查一次時段衝突（兩筆待確認的預約可能撞同一格），衝突就回 `409`。

---

## 4. 前端串接步驟

1. 後端與前端放在同一個網域（Flask 用 `static` 提供 `index.html`、`css/`、`js/`），這樣 `fetch('/api/...')` 會自動帶 session cookie。
2. `js/booking-api.js`：`USE_MOCK = false`；如果 API 不在 `/api`，改 `API_BASE`。
3. 張耘睿的 app 有 CSRF 檢查：如果 `/api/bookings` 也要檢查，告訴我 token 從哪裡拿，我在 `request()` 加上 header。

---

## 5. 前端目前做到的事（mock 模式可以直接 Demo）

- 選時段 → 確認預約 → 填主題／聯絡方式 → 送出，卡片出現在「發出的預約」。
- 收到的預約可以接受／拒絕；接受後雙方行事曆該時段顯示為「共同預約」。
- 送出時與已成立預約衝突，彈窗顯示紅色錯誤訊息，不會關閉。
- 每 30 秒同步一次，有新的預約會跳右下角提醒，狀態變化（對方接受／拒絕）會更新卡片標籤。
- 重新整理後資料仍保留（mock 存在 localStorage）。

Demo 時可以在瀏覽器 Console 模擬另一個人：

```js
BookingAPI.demo.simulateIncoming({ title: '臨時討論', date: '2026-12-04', time: '19:00' }) // 有人約你
BookingAPI.demo.simulateReply('bk-xxxx', 'accept')  // 對方接受你發的預約（id 看卡片的 data-request-id）
BookingAPI.demo.reset()                              // 回到初始示範資料
```

---

## 6. 尚未處理、需要討論的

- **群組入群邀請通知**（`ui-interactions.js` 中 `TODO [組員 2 / 組員 3 / 組員 5]`）：目前仍是前端模擬，要跟張耘睿確認由誰串接。
- **群組預約的審核規則**：目前設計是群組裡任何一位成員接受就成立；如果要「全員都接受才成立」，需要多一張 `booking_responses` 表。
