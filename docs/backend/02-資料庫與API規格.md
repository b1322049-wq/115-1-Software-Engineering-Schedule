# 時監：資料庫與 API 規格

版本：0.4｜日期：2026-12-08｜狀態：JSON API、v1 schema 與第 6 節前端對接已實作。/schedule 使用真實資料，靜態 index.html 保留 mock；見 [整合驗證](06-前端整合操作與驗證.md)。

責任與差異見 [後端整合規格](01-後端整合規格.md)，驗收見 [測試文件](03-測試與驗收文件.md)。本文件採用 P01～P10 基線；與既有預約規格不同之處需共同對齊。

## 1. 架構與共同約定

```text
排程 UI／各功能模組
  -> JSON API 路由：登入、CSRF、格式驗證
  -> 使用者／行程／好友群組／預約服務：權限、業務規則、交易
  -> SQLite：主鍵、外鍵、唯一限制、版本化 schema
```

- 單一 Flask app／資料庫；既有 HTML 路由與新 API 共用服務。不得用 HTTP 再呼叫自己來存取資料。
- 所有 SQL 使用參數綁定；密碼只保存現有 Werkzeug 雜湊，不出現在 API、記錄或截圖。
- 每個資料庫連線開啟 `PRAGMA foreign_keys=ON`；交易範圍由服務控制。
- 新安裝建立最新版 schema；舊 DB 先備份，用 `PRAGMA user_version` 逐版遷移。`CREATE TABLE IF NOT EXISTS` 本身不能增加既有欄位或約束。
- 啟動前可由 `SHIJIAN_DATA` 指定資料目錄；測試、展示、平常開發不得共用 DB。不在 Git 保存 DB／key。
- 對外 JSON 的 ID 一律字串。users 使用原 `SJ-...`；群組／預約／行程的整數主鍵在 API 序列化為字串。服務端驗證整數 ID，不接受示範 `g-se-team`。
- 輸入事件時間為帶時區的 ISO 8601（可用 `+08:00` 或 UTC `Z`），統一轉 UTC 後儲存，輸出採 UTC `Z`，精度固定毫秒。台灣日曆／slots 使用 `Asia/Taipei`（UTC+08:00）解讀；不得用伺服器當地時區猜測。支援輸入年份 1900～9998，超界回 400，避免日期換算溢位。
- 時間區間採 `[startAt,endAt)`；相鄰不重疊；交集判斷為 `a.start < b.end AND b.start < a.end`。
- events 起訖必須同為半小時邊界、秒為零、`startAt < endAt`，且在同一台灣日曆日 08:00～隔日 00:00 範圍；跨日拆成多筆。午夜結束以隔日 00:00 表示。
- slots 是台灣日曆日 `YYYY-MM-DD`＋`HH:00/HH:30`，僅 08:00～23:30；一格 30 分鐘。驗證真實日期，不僅檢查正則。
- 建議提案限制：title 1～100、contact 1～200、note 0～2000、displayName 1～40、群組名 1～60 字；slots 1～896 個（4 週），允許跨日、跨週與不連續，排序去重後保存。
- 限制為後端提案，前端也應同步提示；不能把前端驗證當成唯一防線。

## 2. D01 類別到實體表對照

| PDF 類別 | 實體表 | 處理 |
| --- | --- | --- |
| User | users | 沿用現有欄位，新增可空唯一 account_subject；現有 password 是雜湊 |
| CalendarEvent | calendar_events | 新增，owner 對應 users |
| Friendship | friends | 沿用 a/b 固定排序與複合主鍵 |
| Group | teams | 沿用群組名與 owner |
| GroupMember | members | 沿用 team/user 複合主鍵 |
| Appointment | bookings + booking_slots | 保留既有 Booking DTO；以 slots 支援不連續時段 |
| AppointmentParticipant | booking_responses | 每位收件參與者一筆回覆 |
| 邀請流程的輔助實體 | invites | 沿用既有好友／入群邀請，與預約通知分開 |

七個概念類別不等於只能有七張實體表。`invites` 與 `booking_slots` 是目前流程需要的擴充。

```mermaid
erDiagram
    users ||--o{ calendar_events : owns
    users ||--o{ friends : endpoint_a
    users ||--o{ friends : endpoint_b
    users ||--o{ teams : owns
    teams ||--|{ members : contains
    users ||--o{ members : joins
    users ||--o{ bookings : initiates
    bookings ||--|{ booking_slots : occupies
    bookings ||--|{ booking_responses : requests
    users ||--o{ booking_responses : replies
    users ||--o{ invites : sends
    users ||--o{ invites : receives
    teams o|--o{ invites : concerns
```

## 3. 資料字典與約束

以下是 v1 schema 的資料規則。新表使用欄位約束；既有 users/friends/teams/members/invites 不重建，缺少的必填／合法值／名稱長度限制透過 BEFORE INSERT/UPDATE triggers 執行，並在遷移前檢查舊資料。SQLite table_info 的舊欄位 notnull 標記因此不會改變，但非法寫入會被拒絕。擁有者必須在 members 的跨表規則由服務維持並於遷移前檢查。

| 表 | 欄位與鍵 | 限制與用途 |
| --- | --- | --- |
| users | id TEXT PK；name TEXT NOT NULL；email TEXT UNIQUE NOT NULL；password TEXT NOT NULL；account_subject TEXT NULL UNIQUE | email trim／小寫；name 1～40；subject 只由已驗證的 Google 流程設定，不能由一般 profile API 指定 |
| friends | a TEXT NOT NULL FK users；b TEXT NOT NULL FK users；PK(a,b) | CHECK(a < b)，禁止自己與自己；按 ID 字典順序儲存；刪帳本次不開放 |
| teams | id INTEGER PK；name TEXT NOT NULL；owner TEXT NOT NULL FK users | name 1～60；建立時同交易寫入 owner 的 members 紀錄 |
| members | team INTEGER NOT NULL FK teams ON DELETE CASCADE；user TEXT NOT NULL FK users；PK(team,user) | 擁有者必須保留成員身分，由服務禁止移除；僅接受邀請才能加入 |
| invites | id INTEGER PK；sender/receiver TEXT NOT NULL FK users；team INTEGER NULL FK teams ON DELETE CASCADE；status TEXT NOT NULL DEFAULT pending | CHECK(sender <> receiver)、狀態限 pending/accepted/rejected；team NULL 為好友邀請 |
| calendar_events | id INTEGER PK；owner TEXT NOT NULL FK users；title TEXT NOT NULL；start_at/end_at TEXT NOT NULL；created_at/updated_at TEXT NOT NULL | UTC 定長格式；CHECK(start_at < end_at)；時間與格式由服務驗證；index(owner,start_at,end_at) |
| bookings | id INTEGER PK；sender TEXT NOT NULL FK users；target_type TEXT NOT NULL；target_user TEXT NULL FK users；target_team INTEGER NULL FK teams ON DELETE SET NULL；target_name TEXT NOT NULL；title/contact/note TEXT NOT NULL；status TEXT NOT NULL；created_at/updated_at TEXT NOT NULL | type user/group；status pending/accepted/rejected；保存目標名稱快照；index(sender,created_at) |
| booking_slots | booking_id INTEGER NOT NULL FK bookings ON DELETE CASCADE；date/time TEXT NOT NULL；PK(booking_id,date,time) | date/time 固定格式；服務驗證日期及半小時；index(date,time,booking_id) |
| booking_responses | booking_id INTEGER NOT NULL FK bookings ON DELETE CASCADE；user_id TEXT NOT NULL FK users；response TEXT NOT NULL DEFAULT pending；responded_at TEXT NULL；PK(booking_id,user_id) | response pending/accepted/rejected；index(user_id,booking_id)；記錄建立時的收件參與者快照 |

補充限制：

- invites 沿用「無向好友對、pending 唯一」及「群組＋收件者、pending 唯一」的現有 partial unique indexes。
- bookings 的 user 型必須 `target_user IS NOT NULL AND target_team IS NULL`；group 型必須 `target_user IS NULL`。group 新增時 target_team 必須存在；刪組後允許 NULL，因此由服務驗證新增與刪除流程，不能只靠 CHECK。
- 不使用沒有 FK 的通用 target_id 保存兩種表的 ID。API 仍回傳 target.id：有效目標取對應欄位，群組刪除後為 null，並回傳 `target.deleted: true`。
- bookings 不另外保存一組可能與 slots 矛盾的 start/end；PDF 中外框可由最早 slot 開始與最晚 slot 結束推導。衝突與忙碌計算必須使用各 slot，不能填滿中間空格。
- 建議所有寫入時間以服務統一生成；先查再新增仍必須有 DB 唯一限制處理競爭。

### 3.1 刪除與遷移策略

- 刪行程只刪該行程；不提供刪除使用者 API，users 的被引用紀錄維持 RESTRICT。
- 刪組時，同交易：將該組 pending 預約轉 rejected、保留回覆原紀錄與參與者、將 target_team 設 NULL，再刪組；members／該組 invites cascade。
- 群組刪除是生命週期取消例外，應以回應 `resolutionReason: group_deleted` 區別參與者拒絕；為保存此原因，bookings 另加可空 `resolution_reason TEXT`（值僅 group_deleted）。已 accepted/rejected 的歷史預約不重算，名稱快照保留。
- 移除群組成員、解除好友不回溯刪除既有預約；舊預約依固定參與者授權，新預約按最新好友／成員驗證。
- 有既有使用者的 v0 DB 在遷移前以 SQLite backup API 建立 `原檔名.before-v1-隨機值.bak`；保留備份、勿提交。檢查無效外鍵、必填／合法值、owner 不在 members 等問題，有問題停止，不靜默丟資料。新表、triggers、subject 欄位與版本號在同一交易加入；既有 Email 的唯一性沿用原 unique constraint。
- 不提供刪預約 API；不從 localStorage 自動匯入 mock 假帳號。展示資料用真實註冊帳號建立。

## 4. 身分、CSRF 與 JSON 契約（D02／D06）

所有 `/api` 回 JSON，不 redirect 到 HTML。登入 cookie 沿用 Flask Session 的 uid；伺服器依 uid 查 users。寫入擁有者／sender 一律由 Session 決定，body 帶 ownerId/senderId 則 400，不採信。

成功範例：`{"data":{"id":"17"}}`；清單：`{"data":[]}`。

錯誤範例：`{"error":{"code":"VALIDATION_ERROR","message":"結束時間必須晚於開始時間"}}`。

| HTTP | code | 使用時機 |
| --- | --- | --- |
| 400 | VALIDATION_ERROR | 格式、空值、非法 action、無效日期／時間 |
| 401 | UNAUTHENTICATED | 未登入、Session 對應使用者不存在 |
| 403 | FORBIDDEN / CSRF_INVALID | 無權操作／CSRF 不符 |
| 404 | NOT_FOUND | 資源不存在 |
| 409 | DUPLICATE / STATE_CONFLICT / SLOT_CONFLICT | 重複、回覆終態、時間衝突 |
| 413 | PAYLOAD_TOO_LARGE | 請求超過設定上限 |
| 415 | UNSUPPORTED_MEDIA_TYPE | 寫入 API 未使用 JSON |
| 503 | DATABASE_UNAVAILABLE | DB 連線失敗或鎖定逾時 |
| 500 | INTERNAL_ERROR | 未預期錯誤；回滾、記錄原因，回應不暴露 SQL／連線／key |

- `GET /api/session` 可匿名取得 CSRF；登入／註冊後 Session 清空並旋轉 token，前端須重新讀取。
- POST/PATCH/DELETE 全部要求 `X-CSRF-Token`，含登入／註冊；GET 不變更業務資料。既有表單繼續用 form.csrf，不可因改 JSON 就關掉整體 CSRF。
- 現有 guard 必須區分 `/api` 和 HTML；未授權、CSRF、404、413、500 等 API 錯誤都維持 JSON 格式。
- 既有 body 上限 16384 bytes 未必容納 896 slots；提案 API 調整為 128 KiB，保留 slots 數量限制，實作時以最大 payload 驗收。
- 同源 fetch 使用 `credentials:'same-origin'`；頁面須先取得 session，再載入真實使用者，之後才啟動行事曆與通知輪詢。

## 5. API 清單與資料形狀

以下路徑均為提案新增；既有 HTML 路由保留。除 session、register、login、health 外皆需登入；所有寫入皆需 CSRF。

### 5.1 基礎與使用者

| 方法／路徑 | 請求 | 成功結果與規則 |
| --- | --- | --- |
| GET /api/health | 無 | 200 data `{status:"ok",database:"ok"}`；執行 DB read probe，失敗 503，不揭露路徑 |
| GET /api/session | 無 | 200 data `{authenticated:false,user:null,csrfToken:"..."}` 或登入者 User；匿名也建立 CSRF Session |
| POST /api/auth/register | `{name,email,password}` | 201 data User；建立帳號並登入；Email 重複 409；沿用密碼 8～128 字；ID 由後端生成，碰撞有限重試不覆蓋 |
| POST /api/auth/login | `{email,password}` | 200 data User；錯誤帳密 401 同一訊息；輪換 Session／CSRF |
| POST /api/auth/logout | `{}` | 200 data `{loggedOut:true}`；清空 Session |
| GET /api/users/me | 無 | 200 data User，含本人 email |
| PATCH /api/users/me | `{name}` | 200 data User；僅改本人顯示名稱，不改 ID／email／subject |
| GET /api/users/{id} | 無 | 200 data 公開 User（不含 email），不存在 404；用於精確 ID 邀請搜尋，不提供全站帳號列表 |

User：`{id,name,handle,avatarClass}`，handle 由 id 生成，avatarClass 暫為空字串。只有本人回應另含 email；不回傳 password 或 account_subject。

D02 的 Google subject 重送沿用同一 user 是帳號模組後續 Google 登入服務的規則；目前 register 的重複 Email 不能直接當成同一人登入，必須驗證密碼。使用者已同意本階段保留而不開發 Google；U03 記錄為外部整合保留，不能假稱已驗證。

### 5.2 個人行程（D03）

Event：`{id,ownerId,title,startAt,endAt,createdAt,updatedAt}`。

| 方法／路徑 | 請求／查詢 | 成功結果 |
| --- | --- | --- |
| POST /api/events | `{title,startAt,endAt}` | 201 data Event；owner=登入者 |
| GET /api/events?from=...&to=... | 帶 offset 的 ISO 時間；from<to，查詢範圍最多 28 日 | 200 data Event[]；只查本人，回傳與區間有交集的紀錄，startAt/id 排序 |
| GET /api/events/{id} | 無 | 200 data Event；他人紀錄 403，不存在 404 |
| PATCH /api/events/{id} | title/startAt/endAt 至少一個 | 200 data Event；以合併後完整資料驗證，不接受未知欄位 |
| DELETE /api/events/{id} | 無 body | 200 data `{id,deleted:true}` |

新增範例：

```json
{"title":"專題討論","startAt":"2026-12-09T14:00:00+08:00","endAt":"2026-12-09T15:00:00+08:00"}
```

個人行程彼此可重疊，查詢以聯集計算忙碌；新增／修改若與本人已 accepted 的預約重疊則 409。新增行程與預約確認需採相同寫入交易策略，避免競爭後產生衝突。新增忙碌可能使既有 pending 預約無法接受，回覆時再次驗證。

#### 拖曳多格儲存：PATCH /api/events/slots

這是支援原有「我的時間表」拖曳忙碌／空閒的整合擴充，不取代上述 CRUD。需登入與 X-CSRF-Token。

```json
{"states":[{"date":"2026-12-09","time":"14:00","busy":true},{"date":"2026-12-09","time":"14:30","busy":false}]}
```

- 接受 1～896 筆 date/time/布林 busy，同一格重複時採最後一筆；時間限制同 booking slots。
- 同一 BEGIN IMMEDIATE 交易先檢查所有 busy=true 是否撞本人 accepted 預約；衝突 409、整批不變更。
- busy=true 新增本人半小時「個人忙碌」；已被本人行程覆蓋則不重複新增。
- busy=false 只移除該半小時覆蓋的本人行程，保留原本其餘區間、標題與建立時間，必要時拆成兩筆；不會刪除其他人或預約資料。
- 回 200 `data: {updatedSlots: 去重後格數}`；任何失敗全交易回滾。拖曳於 mouseup 送出，鍵盤切換則即時送出；失敗重新載入資料顯示錯誤。

主分支右鍵個人事項整合擴充：body 可另帶 `title`（去空白後 1～100 字），例如 `{"states":[{"date":"2026-12-09","time":"14:00","busy":true}],"title":"讀書"}`。帶 title 時所有去重後格子必須 busy=true，否則 400；同交易替換指定格的個人行程與標題，保留外側片段與原標題。不連續選取不會填滿中間空格，失敗整批回滾。未帶 title 的拖曳契約不變。尚無個人行程備註欄位，正式右鍵表單停用備註；靜態 Demo 的備註仍存 localStorage，不宣稱已存 DB。

### 5.3 好友、群組與邀請（D04）

| 方法／路徑 | 請求 | 成功結果與權限 |
| --- | --- | --- |
| GET /api/friends | 無 | 200 data User[]，僅本人好友，按 id 排序 |
| DELETE /api/friends/{userId} | 無 body | 200 data `{id,deleted:true}`；只移除本人關係，不存在 404 |
| GET /api/groups | 無 | 200 data Group[]，僅本人加入群組，按 id 排序 |
| POST /api/groups | `{name}` | 201 data Group；同交易加入建立者 |
| GET /api/groups/{id} | 無 | 200 data Group，含 members 公開 User[]；僅現任成員可查 |
| PATCH /api/groups/{id} | `{name}` | 200 data Group；僅 owner，群組更名不同於個人好友備註 |
| DELETE /api/groups/{id} | 無 body | 200 data `{id,deleted:true}`；僅 owner，依刪除策略處理預約 |
| DELETE /api/groups/{id}/members/{userId} | 無 body | 200 data `{id:userId,deleted:true}`；僅 owner，移除 owner 回 409，不存在成員 404 |
| GET /api/invitations?box=received或sent | 無 | 200 data Invitation[]，本人送出／收到，id 由新到舊，包含已回覆狀態 |
| POST /api/invitations | `{targetId,groupId:null或群組ID}` | 201 data Invitation；好友邀請可由本人送出；群組邀請僅 owner，對象須是 owner 的好友 |
| PATCH /api/invitations/{id} | `{action:"accept"或"reject"}` | 200 data Invitation；僅 receiver；接受與新增 friends/members 同交易 |

Group：`{id,name,ownerId,members:[User...]}`；列表可省 members，提供 `memberCount`。

Invitation：`{id,type:"friend"或"group",sender:User,receiver:User,group:null或{id,name},status}`。

禁止邀請自己、重複 pending、已是好友／成員（409；自己為 400）；目標不存在 404。相同回覆重送 200，不同回覆 409。接受群組邀請時再次驗證 sender 仍為 owner 且 receiver 仍為 sender 好友；不是則 409、不加成員。建立／邀請／接受／移除的驗證與寫入放在同一交易，防止檢查後成員狀態改變。

PDF 的新增群組成員透過「邀請＋接受」達成，不提供任何人直接把他人塞進群組的 endpoint。

### 5.4 預約（D05）

維持現有三條路徑與 BookingAPI 方法名稱；成功／錯誤 envelope 改由資料層 adapter 解包。

| 方法／路徑 | 請求 | 成功結果與權限 |
| --- | --- | --- |
| GET /api/bookings?box=received或sent | 無 | 200 data Booking[]；received 以 booking_responses.user_id=本人查詢，sent 以 sender=本人查詢；createdAt/id 由新到舊 |
| POST /api/bookings | 下方 JSON | 201 data Booking；user 目標須為好友；group 目標須為自己所屬且仍存在的群組 |
| PATCH /api/bookings/{id} | `{action:"accept"或"reject"}` | 200 data Booking；僅快照中的收件參與者可回覆，不允許發起者代回覆 |

```json
{
  "targetType":"group",
  "targetId":"1",
  "title":"期末彩排",
  "contact":"line: example",
  "note":"請準時",
  "slots":[
    {"date":"2026-12-09","time":"14:00"},
    {"date":"2026-12-09","time":"14:30"},
    {"date":"2026-12-10","time":"10:00"}
  ]
}
```

Booking 回應：

```json
{
  "data":{
    "id":"17",
    "sender":{"id":"SJ-AAAA0001","name":"甲","handle":"@SJ-AAAA0001","avatarClass":""},
    "target":{"type":"group","id":"1","name":"專題組","avatarClass":"","deleted":false},
    "title":"期末彩排","contact":"line: example","note":"請準時",
    "slots":[{"date":"2026-12-09","time":"14:00"},{"date":"2026-12-09","time":"14:30"},{"date":"2026-12-10","time":"10:00"}],
    "status":"pending",
    "participants":[{"userId":"SJ-BBBB0002","name":"乙","response":"accepted","respondedAt":"2026-12-08T06:00:00Z"},{"userId":"SJ-CCCC0003","name":"丙","response":"pending","respondedAt":null}],
    "myResponse":"accepted",
    "canRespond":false,
    "resolutionReason":null,
    "createdAt":"2026-12-08T05:00:00Z","updatedAt":"2026-12-08T06:00:00Z"
  }
}
```

此回應為建立後 B 已接受、C 尚未回覆，由 B 查詢的示例；剛建立時每位收件者都應是 pending。必須完整回傳去重排序後的所有 slots。`myResponse` 對 sender 為 null；`canRespond` 僅本人尚 pending 且預約未終態時為 true。

建立與回覆規則：

1. user 目標只能有該一位收件者；group 目標在建立交易中取當下全部成員、排除 sender，至少一位，全部初始 pending。
2. 發起者視為已同意，保存於 bookings.sender，不另建 pending response；參與者不可由前端自選或偽造。
3. 建立時檢查 sender 及所有收件參與者的 calendar_events 與 accepted 預約，任一格衝突 409。與 pending 預約重疊可先建立。
4. `BEGIN IMMEDIATE` 後驗證目標／成員／時間，寫 bookings、slots、responses；任一步失敗 rollback，不留半筆資料。
5. 回覆同樣先取得寫入交易，重新載入本人回覆與主表；同回覆重送先回 200 原結果，不更新 updatedAt。原回覆不同且已非 pending，或主表終態，回 409。
6. accept 時重新檢查所有參與者與 sender 的現有行程／accepted 預約（排除自己這筆）；衝突則回滾，回覆維持 pending。
7. 寫本人回覆後，同交易計算：任一 rejected -> rejected；全部 accepted -> accepted；其餘 pending。accepted 是 PDF 的 Confirmed，不能另出現 confirmed API 值。
8. 終態不允許修改；相同已記錄回覆重送仍為 200。因他人拒絕而主表 rejected、本人仍 pending 時，新回覆回 409。
9. 不在建立 pending 時寫入個人行程。accepted 預約本身作為忙碌來源，避免行程與預約雙重寫入後不同步。

通知以 received/sent 清單衍生，暫無獨立已讀紀錄。群組入群通知使用 invitations API；不能拿預約 PATCH 去接受入群邀請。

### 5.5 共同時間所需資料（D06）

`GET /api/availability?targetType=user或group&targetId=...&from=2026-12-09&to=2026-12-16`

- from/to 為台灣日期，from 含、to 不含，最多 28 日。targetType=user 限本人或好友；group 限目前成員。查非授權對象回 403。
- data：`{targetType,targetId,timezone:"Asia/Taipei",from,to,members:[{userId,busy:[{startAt,endAt}]}]}`。
- busy 是各成員個人行程與 accepted 預約 slots 的聯集，合併重疊／相鄰區間並排序，裁切到查詢範圍。只回時間，不回他人行程標題、contact、note。
- 此 endpoint 僅提供授權資料，不代表組員 4 的共同空閒演算法或 UI 已完成；後端不新增另一套共同時間計算。

## 6. 已實作的前端資料層對接

`backend/frontend.py` 僅在 /schedule 注入 backend/static/client.js；以下對接由該 adapter 與原 JS 的 live 分支處理，沒有重寫原 HTML／CSS。直接開 index.html 不載入 adapter，維持原 mock。

1. fetch `/api/session`，未登入顯示登入入口；取得 token 與 User，替換固定 CURRENT_USER。
2. `request()` 加 X-CSRF-Token，成功讀 json.data，失敗讀 json.error.message；401 引導登入、403 顯示原因，不吞掉錯誤。
3. list/create/review 方法維持回傳 Booking 或 Booking[]，讓既有 UI 不承擔 envelope 轉換；currentUser 保持同步讀快取，初始載入必須先 await bootstrap。
4. 群組「本人已接受但整體 pending」要顯示本人已回覆／等待其他成員，依 canRespond 停用按鈕；不能繼續讓按鈕看起來可用。
   現有 `upsertBookingCard()` 只更新整體狀態，須一起更新個別回覆；`rebuildAcceptedBookingSlots()` 的 parties 目前只有 sender／target，須加入 participants.userId，才能在群組成員個人檢視標出共同預約。
5. 好友／群組列表與成員、ID、日期改用 API 與真實當週；行程寫入透過 events API；mock 日曆資料不能混入正式忙碌結果。
6. 入群通知另接 invitations API。側欄刪好友與刪群組依 endpoint 權限顯示，不能只刪 DOM。
7. USE_MOCK 由是否存在 ShijianBackend adapter 決定：/schedule 為 false，靜態展示為 true；正式連線錯誤不退回假資料。已有三帳號瀏覽器驗證。

## 7. 待落實與風險

- Google 身分驗證仍未實作，依使用者確認保留給帳號模組；新增可空 account_subject 不等於完成 OAuth。
- schema 遷移、群組刪除例外、CSRF 及 API body 上限已納入實作及自動化測試；仍需與組員介面共同驗收。
- 多筆建立預約 POST 的重送目前會產生不同 pending 預約；回覆冪等不等於建立冪等。前端需送出期間停用按鈕；若要保證網路重試不重複，另加 Idempotency-Key 設計及測試，不能宣稱目前具備。
- 現有頁面長按排序、好友備註等展示功能未在此加入資料表；保留時必須說明是否持久化。
