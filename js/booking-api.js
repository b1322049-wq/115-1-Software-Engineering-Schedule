/* ==========================================================================
   時監｜預約／通知資料層（組員 2：黃禾翊）
   --------------------------------------------------------------------------
   畫面（ui-interactions.js）只透過 window.BookingAPI 存取預約資料，
   不直接碰資料庫或 fetch。

   ● 靜態 index.html 使用 USE_MOCK = true：資料存在瀏覽器 localStorage，重新整理後仍保留，
     不需要後端就能完整操作「送出預約 → 對方接受／拒絕 → 行事曆標成共同預約」。
   ● /schedule 由組員 5 的 ShijianBackend adapter 啟用正式資料，處理 Session、CSRF、
     data/error 格式與真實登入者；三條預約路徑保留。無需手動切換 mock 開關。
     整合差異與驗收見 docs/backend/02-資料庫與API規格.md、06-前端整合操作與驗證.md。

   所有函式都回傳 Promise，失敗時 reject 一個 Error（message 為可顯示的中文訊息）。
   ========================================================================== */
// 【蔡勁宏｜後端整合】修改範圍：正式／mock 模式切換、請求轉交與登入者讀取；原預約方法與 mock 實作由黃禾翊維護。
(function () {
  'use strict';

  // /schedule 由後端注入 adapter；直接開啟 index.html 維持原 mock。
  // 【蔡勁宏｜後端整合】只有後端 /schedule 注入 adapter 時才使用真實 API；靜態展示不受影響。
  const USE_MOCK = !window.ShijianBackend;
  const API_BASE = '/api';

  // 靜態展示的登入者（支援開發者模式切換）；正式模式 currentUser() 從 adapter 取得，不把此 ID 傳給後端。
  let currentUserObj = { id: 'u-a', name: 'A', handle: '@user_a', avatarClass: '' };
  const DEFAULT_USER = { id: 'u-a', name: 'A', handle: '@user_a', avatarClass: '' };

  /* ------------------------------------------------------------------------
     共用工具
     ------------------------------------------------------------------------ */
  const STATUS = ['pending', 'accepted', 'rejected'];

  function isValidSlot(slot) {
    return (
      slot &&
      /^\d{4}-\d{2}-\d{2}$/.test(slot.date) &&
      /^\d{2}:(00|30)$/.test(slot.time)
    );
  }

  function validateCreatePayload(payload) {
    if (!payload || typeof payload !== 'object') return '預約資料格式錯誤';
    if (payload.targetType !== 'user' && payload.targetType !== 'group') return '預約對象類型錯誤';
    if (!payload.targetId) return '缺少預約對象';
    if (!payload.title || !String(payload.title).trim()) return '請輸入預約主題';
    if (!payload.contact || !String(payload.contact).trim()) return '請輸入聯絡方式';
    if (!Array.isArray(payload.slots) || payload.slots.length === 0) return '請至少選擇一個時段';
    if (!payload.slots.every(isValidSlot)) return '時段格式錯誤（需為 YYYY-MM-DD 與 HH:00／HH:30）';
    return '';
  }

  function slotKey(slot) {
    return `${slot.date}|${slot.time}`;
  }

  function uniqueSortedSlots(slots) {
    const map = new Map();
    slots.forEach((s) => map.set(slotKey(s), { date: s.date, time: s.time }));
    return Array.from(map.keys()).sort().map((k) => map.get(k));
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  /* ------------------------------------------------------------------------
     Mock 實作（localStorage 模擬後端資料庫）
     ------------------------------------------------------------------------ */
  const STORAGE_KEY = 'shijian.bookings.v1';

  function minutesAgo(min) {
    return new Date(Date.now() - min * 60000).toISOString();
  }

  // 與 index.html 內示範卡片（req-101～req-203）一致的初始資料
  function seedBookings() {
    const A = DEFAULT_USER;
    const B = { id: 'u-b', name: 'B', handle: '@user_b', avatarClass: 'avatar--teal' };
    const C = { id: 'u-c', name: 'C', handle: '@user_c', avatarClass: 'avatar--amber' };
    const D = { id: 'u-d', name: 'D', handle: '@user_d', avatarClass: 'avatar--rose' };
    const me = A;
    const meAsTarget = { type: 'user', id: me.id, name: me.name, avatarClass: me.avatarClass };
    const asTarget = (u) => ({ type: 'user', id: u.id, name: u.name, avatarClass: u.avatarClass });
    const range = (date, start, count) => {
      const out = [];
      let [h, m] = start.split(':').map(Number);
      for (let i = 0; i < count; i += 1) {
        out.push({ date, time: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` });
        m += 30;
        if (m === 60) { h += 1; m = 0; }
      }
      return out;
    };
    return [
      { id: 'req-101', sender: B, target: meAsTarget, title: '軟體工程期末專題 API 對接討論', contact: 'line: user_b', note: '想先確認前端行事曆的時段格式與後端資料庫欄位對應方式。', slots: range('2026-12-03', '10:00', 4), status: 'pending', createdAt: minutesAgo(10), updatedAt: minutesAgo(10) },
      { id: 'req-102', sender: C, target: meAsTarget, title: '群組權限與 ID 登入流程確認', contact: 'user_c@example.com', note: '確認登入後如何把使用者 ID 與群組清單帶入左側欄。', slots: range('2026-12-04', '14:00', 1), status: 'pending', createdAt: minutesAgo(60), updatedAt: minutesAgo(60) },
      { id: 'req-103', sender: D, target: meAsTarget, title: 'UI 走查會議', contact: 'user_d@example.com', note: '確認 768px 與 375px 手機版斷點沒有跑版。', slots: range('2026-12-04', '16:00', 1), status: 'accepted', createdAt: minutesAgo(1440), updatedAt: minutesAgo(1400) },
      { id: 'req-201', sender: me, target: { type: 'group', id: 'g-se-team', name: '專題五人組', avatarClass: 'avatar--group' }, title: '期末簡報分工與彩排', contact: 'line: user_a', note: '等待其他組員確認本週六下午是否全員可參與。', slots: range('2026-12-05', '14:00', 1), status: 'pending', createdAt: minutesAgo(30), updatedAt: minutesAgo(30) },
      { id: 'req-202', sender: me, target: asTarget(B), title: '專題進度開會', contact: 'line: user_a', note: '對方已接受預約並同步顯示於雙方行事曆。', slots: range('2026-11-30', '10:00', 4), status: 'accepted', createdAt: minutesAgo(1440), updatedAt: minutesAgo(1300) },
      { id: 'req-203', sender: me, target: asTarget(C), title: '臨時加開討論', contact: 'line: user_a', note: '該時段臨時有課，改約其他空檔。', slots: range('2026-12-01', '11:00', 1), status: 'rejected', createdAt: minutesAgo(2880), updatedAt: minutesAgo(2800) }
    ];
  }

  let memoryStore = null;

  function loadStore() {
    if (memoryStore) return memoryStore;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      memoryStore = raw ? JSON.parse(raw) : seedBookings();
    } catch (err) {
      memoryStore = seedBookings();
    }
    return memoryStore;
  }

  function saveStore() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryStore));
    } catch (err) {
      /* 無痕模式等情況存不了就只留在記憶體 */
    }
  }

  function isParty(booking, userId) {
    return booking.sender.id === userId || booking.target.id === userId;
  }

  // 模擬網路延遲，讓畫面的「送出中」狀態也能被測到
  function delay(value, ms = 250) {
    return new Promise((resolve) => setTimeout(() => resolve(value), ms));
  }

  function fail(message, ms = 250) {
    return new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms));
  }

  const mock = {
    listBookings(box) {
      if (box !== 'received' && box !== 'sent') return fail('box 參數需為 received 或 sent');
      const me = currentUserObj.id;
      const list = loadStore()
        .filter((b) =>
          box === 'sent'
            ? b.sender.id === me
            : b.sender.id !== me && (b.target.id === me || b.target.type === 'group')
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return delay(clone(list), 120);
    },

    createBooking(payload) {
      const error = validateCreatePayload(payload);
      if (error) return fail(error);

      const slots = uniqueSortedSlots(payload.slots);
      const store = loadStore();
      const wanted = new Set(slots.map(slotKey));

      // 衝突檢查：自己或對象在同一時段已有成立（accepted）的預約就拒絕
      const conflict = store.find(
        (b) =>
          b.status === 'accepted' &&
          (isParty(b, currentUserObj.id) || isParty(b, payload.targetId)) &&
          b.slots.some((s) => wanted.has(slotKey(s)))
      );
      if (conflict) {
        return fail(`所選時段與已成立的預約「${conflict.title}」衝突，請改選其他時段`);
      }

      const now = new Date().toISOString();
      const booking = {
        id: `bk-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        sender: clone(currentUserObj),
        target: {
          type: payload.targetType,
          id: payload.targetId,
          name: payload.targetName || payload.targetId,
          avatarClass: payload.targetAvatarClass || (payload.targetType === 'group' ? 'avatar--group' : '')
        },
        title: String(payload.title).trim(),
        contact: String(payload.contact).trim(),
        note: String(payload.note || '').trim(),
        slots,
        status: 'pending',
        createdAt: now,
        updatedAt: now
      };
      store.push(booking);
      saveStore();
      return delay(clone(booking));
    },

    reviewBooking(id, action) {
      if (action !== 'accept' && action !== 'reject') return fail('action 需為 accept 或 reject');
      const booking = loadStore().find((b) => b.id === id);
      if (!booking) return fail('找不到這筆預約，可能已被刪除');
      if (booking.sender.id === currentUserObj.id) return fail('不能審核自己發出的預約');
      if (booking.status !== 'pending') return fail('這筆預約已經處理過了');
      booking.status = action === 'accept' ? 'accepted' : 'rejected';
      booking.updatedAt = new Date().toISOString();
      saveStore();
      return delay(clone(booking));
    }
  };

  // Demo／測試用：在瀏覽器 Console 或開發者模式模擬「另一個人」的操作（串接後端後不需要）
  const demo = {
    // 切換目前模擬登入者（開發者模式演示用）
    setCurrentUser(user) {
      if (!user || !user.id) return false;
      currentUserObj = {
        id: user.id,
        name: user.name || user.id,
        handle: user.handle || `@${user.id}`,
        avatarClass: user.avatarClass || ''
      };
      return true;
    },
    // 模擬對方回覆你發出的預約：BookingAPI.demo.simulateReply('bk-xxx', 'accept')
    simulateReply(id, action) {
      const booking = loadStore().find((b) => b.id === id);
      if (!booking || booking.status !== 'pending') return false;
      booking.status = action === 'accept' ? 'accepted' : 'rejected';
      booking.updatedAt = new Date().toISOString();
      saveStore();
      return true;
    },
    // 模擬有人預約你：BookingAPI.demo.simulateIncoming()
    simulateIncoming({ title = '臨時討論', date = '2026-12-04', time = '19:00', sender } = {}) {
      const now = new Date().toISOString();
      const defaultSender =
        currentUserObj.id === 'u-b'
          ? { id: 'u-a', name: 'A', handle: '@user_a', avatarClass: '' }
          : { id: 'u-b', name: 'B', handle: '@user_b', avatarClass: 'avatar--teal' };
      const chosenSender = sender || defaultSender;
      const booking = {
        id: `bk-in-${Date.now().toString(36)}`,
        sender: chosenSender,
        target: {
          type: 'user',
          id: currentUserObj.id,
          name: currentUserObj.name,
          avatarClass: currentUserObj.avatarClass
        },
        title,
        contact: `line: ${chosenSender.handle.replace(/^@/, '')}`,
        note: '（開發者模式模擬的預約邀請）',
        slots: [{ date, time }],
        status: 'pending',
        createdAt: now,
        updatedAt: now
      };
      loadStore().push(booking);
      saveStore();
      return booking.id;
    },
    // 清掉 localStorage，回到初始示範資料
    reset() {
      memoryStore = seedBookings();
      saveStore();
    }
  };

  /* ------------------------------------------------------------------------
     真實 API 實作（組員 5 後端完成後啟用：USE_MOCK = false）
     ------------------------------------------------------------------------ */
  async function request(method, path, body) {
    // 【蔡勁宏｜後端整合】由獨立 client.js 統一加 Session／CSRF、解包 data 及顯示 error.message，避免改動三條預約路徑。
    if (window.ShijianBackend) return window.ShijianBackend.request(method, path, body);
    let res;
    try {
      res = await fetch(`${API_BASE}${path}`, {
        method,
        credentials: 'same-origin',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined
      });
    } catch (err) {
      throw new Error('無法連線到伺服器，請稍後再試');
    }
    let data = null;
    try {
      data = await res.json();
    } catch (err) {
      data = null;
    }
    if (!res.ok) {
      throw new Error((data && data.error) || `伺服器錯誤（HTTP ${res.status}）`);
    }
    return data;
  }

  const remote = {
    listBookings(box) {
      return request('GET', `/bookings?box=${encodeURIComponent(box)}`);
    },
    createBooking(payload) {
      const error = validateCreatePayload(payload);
      if (error) return Promise.reject(new Error(error));
      return request('POST', '/bookings', {
        targetType: payload.targetType,
        targetId: payload.targetId,
        title: String(payload.title).trim(),
        contact: String(payload.contact).trim(),
        note: String(payload.note || '').trim(),
        slots: uniqueSortedSlots(payload.slots)
      });
    },
    reviewBooking(id, action) {
      return request('PATCH', `/bookings/${encodeURIComponent(id)}`, { action });
    }
  };

  const impl = USE_MOCK ? mock : remote;

  window.BookingAPI = {
    USE_MOCK,
    STATUS,
    // 【蔡勁宏｜後端整合】正式登入者由 bootstrap 載入；靜態模式回傳目前模擬登入者（支援開發者模式切換）。
    currentUser: () => clone(window.ShijianBackend ? window.ShijianBackend.user : currentUserObj),
    /** 取得預約清單；box：'received'（別人約我）或 'sent'（我約別人） */
    listBookings: (box) => impl.listBookings(box),
    /** 送出預約；payload 見 API 規格 */
    createBooking: (payload) => impl.createBooking(payload),
    /** 審核收到的預約；action：'accept' 或 'reject' */
    reviewBooking: (id, action) => impl.reviewBooking(id, action),
    demo: USE_MOCK ? demo : undefined
  };
})();

/* ==========================================================================
   API 規格（給組員 5 實作後端用）
   --------------------------------------------------------------------------
   Booking 物件：
   {
     id: "bk-123",
     sender: { id, name, handle, avatarClass },
     target: { type: "user" | "group", id, name, avatarClass },
     title: "專題進度討論", contact: "line: xxx", note: "",
     slots: [ { date: "2026-12-03", time: "10:00" }, ... ],   // 每格 30 分鐘
     status: "pending" | "accepted" | "rejected",
     createdAt: ISO 8601, updatedAt: ISO 8601
   }

   GET   /api/bookings?box=received|sent   → 200 [Booking...]（新的在前）
   POST  /api/bookings                     → 201 Booking
         body: { targetType, targetId, title, contact, note, slots }
         400 欄位錯誤；409 與已成立預約衝突
   PATCH /api/bookings/:id                 → 200 Booking
         body: { action: "accept" | "reject" }
         403 不是收件人；404 找不到；409 已處理過
   錯誤回應一律為 { "error": "可直接顯示給使用者的中文訊息" }
   ========================================================================== */
