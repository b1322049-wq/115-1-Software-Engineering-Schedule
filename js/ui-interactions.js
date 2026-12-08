/**
 * ui-interactions.js — 前端介面輕量互動腳本
 *
 * 功能涵蓋：
 * 1. 亮／暗色主題切換（html[data-theme]）
 * 2. 全裝置左上角側邊欄開關（電腦版平滑收合＋手機版滑入抽屜）
 * 3. 多週切換（上週／本週／下週／下下週，固定每週 7 天）＋跨週多選保留
 * 4. 08:00–24:00 每 30 分鐘區間動態渲染＋群組「不行成員頭像」顯示＋各對象獨立排程
 * 5. 滑鼠按住拖曳多選（Drag-to-Select）與多選浮動操作列連動
 * 6. 左側個人／群組點擊右鍵「編輯名稱 / 刪除聯絡人」＋點擊「＋」動態新增好友
 * 7. 預約彈窗資料帶入與表單驗證、雙頁籤通知抽屜與審核按鈕互動
 *
 * 所有標註 [組員對接點] 的區塊皆預留給各功能組員替換為真實業務邏輯與後端 API
 */
// 【蔡勁宏｜後端整合】原 UI 由前端／功能組員維護；標記處為蔡勁宏串接。改 async 等待登入，檔尾處理失敗。
(async function () {
  'use strict';

  // 蔡勁宏：只在 /schedule 啟用對接；先載入 Session，避免用示範身分送出資料。
  // 【蔡勁宏｜後端整合】adapter 只由 /schedule 注入；live 分支隔離正式資料，原切版與多選演算法沿用組員實作。
  const live = window.ShijianBackend;
  if (live) await live.ready;

  const htmlEl = document.documentElement;

  /* ------------------------------------------------------------------------
     0. 週次日期計算、時間軸常數與群組成員定義（08:00 ～ 24:00，30 分鐘區間）
     [組員對接點 - 組員 3 / 組員 5]
     ------------------------------------------------------------------------ */
  // 【蔡勁宏｜後端整合】正式畫面使用台灣當週／今日；mock 保留原固定日期。
  const BASE_MONDAY = live ? new Date(`${live.monday}T12:00:00`) : new Date(2026, 10, 30);
  const TODAY_STR = live ? live.today : '2026-12-02';
  const WEEK_NAMES = ['週一', '週二', '週三', '週四', '週五', '週六', '週日'];

  const MEMBERS = {
    A: { id: 'u-a', name: 'A', handle: '@user_a', avatarClass: '' },
    B: { id: 'u-b', name: 'B', handle: '@user_b', avatarClass: 'avatar--teal' },
    C: { id: 'u-c', name: 'C', handle: '@user_c', avatarClass: 'avatar--amber' },
    D: { id: 'u-d', name: 'D', handle: '@user_d', avatarClass: 'avatar--rose' },
    E: { id: 'u-e', name: 'E', handle: '@user_e', avatarClass: 'avatar--self' }
  };

  // 各群組成員狀態（供頂部頭像列、邀請好友與同意入群同步更新）
  const GROUP_MEMBERS = {
    'g-se-team': [
      { id: 'u-a', name: 'A', avatarClass: '' },
      { id: 'u-b', name: 'B', avatarClass: 'avatar--teal' },
      { id: 'u-c', name: 'C', avatarClass: 'avatar--amber' },
      { id: 'u-d', name: 'D', avatarClass: 'avatar--rose' },
      { id: 'u-e', name: 'E', avatarClass: 'avatar--self' }
    ],
    'g-study': [
      { id: 'u-a', name: 'A', avatarClass: '' },
      { id: 'u-b', name: 'B', avatarClass: 'avatar--teal' },
      { id: 'u-c', name: 'C', avatarClass: 'avatar--amber' }
    ]
  };

  // 產生 08:00, 08:30, ..., 23:30（共 32 個半小時區間，最後一格為 23:30–24:00）
  const TIME_SLOTS = [];
  for (let hour = 8; hour < 24; hour++) {
    const hh = String(hour).padStart(2, '0');
    TIME_SLOTS.push(`${hh}:00`);
    TIME_SLOTS.push(`${hh}:30`);
  }

  function formatDateISO(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getWeekDays(offset) {
    const days = [];
    for (let i = 0; i < 7; i++) {
      const dt = new Date(BASE_MONDAY);
      dt.setDate(BASE_MONDAY.getDate() + offset * 7 + i);
      const iso = formatDateISO(dt);
      const isToday = iso === TODAY_STR;
      days.push({
        date: iso,
        week: isToday ? `${WEEK_NAMES[i]} · 今日` : WEEK_NAMES[i],
        num: String(dt.getDate()),
        month: dt.getMonth() + 1,
        year: dt.getFullYear(),
        today: isToday
      });
    }
    return days;
  }

  function formatWeekRangeLabel(days, offset) {
    const first = days[0];
    const last = days[6];
    let tag = '';
    if (offset === 0) tag = '（本週）';
    else if (offset === 1) tag = '（下週）';
    else if (offset === 2) tag = '（下下週）';
    else if (offset === -1) tag = '（上週）';
    else if (offset > 2) tag = `（+${offset} 週）`;
    else tag = `（${offset} 週）`;
    return `${first.year} 年 ${first.month} 月 ${first.num} 日 – ${last.month} 月 ${last.num} 日 ${tag}`;
  }

  function formatEndTime(startTime) {
    const [h, m] = startTime.split(':').map(Number);
    const total = h * 60 + m + 30;
    const endH = String(Math.floor(total / 60)).padStart(2, '0');
    const endM = String(total % 60).padStart(2, '0');
    return `${endH}:${endM}`;
  }

  function toMinutes(timeStr) {
    const [h, m] = timeStr.split(':').map(Number);
    return h * 60 + m;
  }

  // 各對象獨立排程資料（群組部分不行時回傳 unavailable 成員陣列，直接顯示頭像）
  const MOCK_SCHEDULES = {
    'g-se-team': {
      mode: 'group',
      defaultSelected: ['2026-12-02|14:00', '2026-12-02|14:30'],
      getSlot(dayIdx, timeStr, weekOffset) {
        const mins = toMinutes(timeStr);
        const shift = Math.abs(weekOffset);
        if (weekOffset === 0 && dayIdx === 0 && mins >= 600 && mins < 720) {
          return { state: 'booked', label: '專題進度開會', sub: '共同預約 · 5人' };
        }
        if (weekOffset === 0 && dayIdx === 3 && mins >= 780 && mins < 900) {
          return { state: 'booked', label: 'API 規格對接', sub: '共同預約 · 3人' };
        }
        if (weekOffset === 1 && dayIdx === 2 && mins >= 840 && mins < 960) {
          return { state: 'booked', label: '下週整合驗收', sub: '共同預約 · 5人' };
        }
        if (mins >= 720 && mins < 780 && dayIdx < 5) return { state: 'busy', label: '忙碌時段' };
        if (mins < 540 || mins >= 1320) return { state: 'busy', label: '忙碌時段' };

        const pattern = (dayIdx * 3 + Math.floor(mins / 60) + shift * 2) % 7;
        if (pattern === 0) return { state: 'partial', unavailable: [MEMBERS.B, MEMBERS.D] };
        if (pattern === 2) return { state: 'partial', unavailable: [MEMBERS.C] };
        if (pattern === 4) return { state: 'partial', unavailable: [MEMBERS.E] };
        if (pattern === 5 && mins < 720) return { state: 'partial', unavailable: [MEMBERS.B, MEMBERS.C, MEMBERS.E] };
        if ((dayIdx === 0 && mins >= 540 && mins < 600) || (dayIdx === 4 && mins >= 900 && mins < 960)) {
          return { state: 'busy', label: '忙碌時段' };
        }
        return { state: 'available', label: '全員可約' };
      }
    },

    'g-study': {
      mode: 'group',
      defaultSelected: [],
      getSlot(dayIdx, timeStr, weekOffset) {
        const mins = toMinutes(timeStr);
        const shift = Math.abs(weekOffset);
        if (dayIdx === 2 && mins >= 1140 && mins < 1260) {
          return { state: 'booked', label: '演算法刷題', sub: '共同預約 · 3人' };
        }
        if (dayIdx === 5 && mins >= 600 && mins < 720 && weekOffset % 2 === 0) {
          return { state: 'booked', label: '週六讀書會', sub: '共同預約 · 3人' };
        }
        if (dayIdx < 5 && mins < 1080) {
          const p = (dayIdx + Math.floor(mins / 60) + shift) % 3;
          if (p === 0) return { state: 'partial', unavailable: [MEMBERS.C] };
          if (p === 1) return { state: 'partial', unavailable: [MEMBERS.B] };
          return { state: 'busy', label: '忙碌時段' };
        }
        if (mins >= 1380) return { state: 'busy', label: '忙碌時段' };
        return { state: 'available', label: '全員可約' };
      }
    },

    self: {
      mode: 'self',
      defaultSelected: [],
      getSlot(dayIdx, timeStr, weekOffset) {
        const mins = toMinutes(timeStr);
        if (weekOffset === 0 && dayIdx === 0 && mins >= 600 && mins < 720) {
          return { state: 'booked', label: '專題進度開會', sub: '與 B、C、D、E' };
        }
        if (dayIdx === 2 && mins >= 1140 && mins < 1260) {
          return { state: 'booked', label: '演算法刷題', sub: '讀書會' };
        }
        if (mins < 510 || mins >= 1380) return { state: 'busy', label: '個人忙碌' };
        if (dayIdx < 5 && mins >= 720 && mins < 780) return { state: 'busy', label: '午休時間' };
        if ((dayIdx + Math.abs(weekOffset)) % 5 === 1 && mins >= 540 && mins < 720) {
          return { state: 'busy', label: '必修課程' };
        }
        return { state: 'available', label: '目前有空' };
      }
    },

    'u-b': {
      mode: 'person',
      defaultSelected: [],
      getSlot(dayIdx, timeStr, weekOffset) {
        const mins = toMinutes(timeStr);
        if (weekOffset === 0 && dayIdx === 3 && mins >= 780 && mins < 900) {
          return { state: 'booked', label: 'API 規格對接', sub: '共同預約' };
        }
        if (dayIdx < 5 && mins < 780) return { state: 'busy', label: '忙碌時段' };
        if (mins >= 1080 && mins < 1200) return { state: 'busy', label: '忙碌時段' };
        if (mins >= 1350) return { state: 'busy', label: '忙碌時段' };
        if (weekOffset > 0 && dayIdx === (weekOffset % 5) && mins >= 840 && mins < 960) {
          return { state: 'busy', label: '忙碌時段' };
        }
        return { state: 'available', label: '可預約' };
      }
    },

    'u-c': {
      mode: 'person',
      defaultSelected: [],
      getSlot(dayIdx, timeStr, weekOffset) {
        const mins = toMinutes(timeStr);
        if (weekOffset === 0 && dayIdx === 2 && mins >= 840 && mins < 930) {
          return { state: 'booked', label: 'ID 登入流程討論', sub: '共同預約' };
        }
        if ((dayIdx === 1 || dayIdx === 3) && mins >= 780 && mins < 1140) return { state: 'busy', label: '忙碌時段' };
        if ((dayIdx === 0 || dayIdx === 2 || dayIdx === 4) && mins >= 510 && mins < 720) {
          return { state: 'available', label: '可預約' };
        }
        if (dayIdx >= 5 && mins >= 600 && mins < 1200) return { state: 'available', label: '可預約' };
        if (mins >= 1200 && mins < 1320) return { state: 'available', label: '可預約' };
        return { state: 'busy', label: '忙碌時段' };
      }
    },

    'u-d': {
      mode: 'person',
      defaultSelected: [],
      getSlot(dayIdx, timeStr) {
        const mins = toMinutes(timeStr);
        if (dayIdx === 4 && mins >= 960 && mins < 1050) return { state: 'booked', label: 'UI 走查會議', sub: '共同預約' };
        if (dayIdx === 6 && mins >= 600 && mins < 1320) return { state: 'available', label: '可預約' };
        if (mins >= 1140 && mins < 1380) return { state: 'available', label: '可預約' };
        if (dayIdx === 5 && mins >= 840 && mins < 1080) return { state: 'available', label: '可預約' };
        return { state: 'busy', label: '忙碌時段' };
      }
    }
  };

  function createDynamicFriendSchedule(seedNum) {
    return {
      mode: 'person',
      defaultSelected: [],
      getSlot(dayIdx, timeStr, weekOffset) {
        const mins = toMinutes(timeStr);
        if (mins < 510 || mins >= 1380) return { state: 'busy', label: '忙碌時段' };
        const block = Math.floor(mins / 90);
        const hash = (dayIdx * 5 + block * 3 + seedNum * 7 + Math.abs(weekOffset) * 2) % 5;
        return hash < 2 ? { state: 'busy', label: '忙碌時段' } : { state: 'available', label: '可預約' };
      }
    };
  }

  // 【蔡勁宏｜後端整合】正式模式預設本人，避免顯示不存在的示範群組。
  let currentTargetId = live ? 'self' : 'g-se-team';
  let currentWeekOffset = 0;
  let isFilterAllAvailable = false;
  // 以 "YYYY-MM-DD|HH:MM" 保存選取狀態，支援跨週（本週／下週／下下週）保留多選
  // 【蔡勁宏｜後端整合】正式載入不預選示範時段，保留原 Set 的跨週多選能力。
  const selectedSlotKeys = new Set(live ? [] : ['2026-12-02|14:00', '2026-12-02|14:30']);
  // 「我的時間表」手動拖曳覆寫的忙碌／空閒狀態："YYYY-MM-DD|HH:MM" -> 'busy' | 'available'
  const selfSlotOverrides = new Map();
  // 每個時間格 DOM 對應的詳細說明資料（供懸浮氣泡使用）
  const slotMetaMap = new WeakMap();
  // [組員 2] 已接受（accepted）預約的時段索引："YYYY-MM-DD|HH:MM" -> [{ label, parties, otherName }]
  // 由 syncBookings() 依 BookingAPI 資料重建，行事曆渲染時疊加為「共同預約」
  const acceptedBookingSlots = new Map();

  function getAcceptedBookingSlot(targetId, key) {
    const entries = acceptedBookingSlots.get(key);
    if (!entries) return null;
    const hit = entries.find((e) => targetId === 'self' || e.parties.includes(targetId));
    if (!hit) return null;
    return {
      state: 'booked',
      label: hit.label,
      sub: targetId === 'self' ? `與 ${hit.otherName}` : '共同預約'
    };
  }

  /* ------------------------------------------------------------------------
     1. 亮／暗色主題切換
     ------------------------------------------------------------------------ */
  const themeToggleBtn = document.getElementById('themeToggleBtn');

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      const isDark = htmlEl.getAttribute('data-theme') === 'dark';
      const nextTheme = isDark ? 'light' : 'dark';
      htmlEl.setAttribute('data-theme', nextTheme);
      themeToggleBtn.setAttribute('aria-pressed', String(nextTheme === 'dark'));
    });
  }

  /* ------------------------------------------------------------------------
     2. 行事曆動態渲染、多週切換與滑鼠按住拖曳多選
     [組員對接點 - 組員 4：多選功能]
     ------------------------------------------------------------------------ */
  const calendarGrid = document.getElementById('calendarGrid');
  const calendarScroll = document.getElementById('calendarScroll');
  const calendarRangeLabel = document.getElementById('calendarRangeLabel');
  const prevWeekBtn = document.getElementById('prevWeekBtn');
  const todayBtn = document.getElementById('todayBtn');
  const nextWeekBtn = document.getElementById('nextWeekBtn');
  const filterAllAvailableBtn = document.getElementById('filterAllAvailableBtn');
  const selfEditHint = document.getElementById('selfEditHint');
  const selectionBar = document.getElementById('selectionBar');
  const selectedCountEl = document.getElementById('selectedCount');
  const selectedSummaryEl = document.getElementById('selectedSummary');
  const clearSelectionBtn = document.getElementById('clearSelectionBtn');
  const selectionConfirmBtn = document.getElementById('openBookingFromBarBtn');
  const slotDetailTooltip = document.getElementById('slotDetailTooltip');
  const slotTooltipTime = document.getElementById('slotTooltipTime');
  const slotTooltipBadge = document.getElementById('slotTooltipBadge');
  const slotTooltipTitle = document.getElementById('slotTooltipTitle');
  const slotTooltipDesc = document.getElementById('slotTooltipDesc');
  const slotTooltipHint = document.getElementById('slotTooltipHint');
  const toastContainer = document.getElementById('toastContainer');

  /* ------------------------------------------------------------------------
     右下角 Toast 輕提示通知（收到邀請或送出申請時自動彈出）
     [組員對接點 - 組員 2 / 組員 5]
     ------------------------------------------------------------------------ */
  function showToast({ title = '新通知', message = '', actionText = '', onAction = null, duration = 4500 } = {}) {
    if (!toastContainer) return;

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.setAttribute('role', 'status');

    const icon = document.createElement('span');
    icon.className = 'toast__icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '🔔';

    const body = document.createElement('div');
    body.className = 'toast__body';

    const titleEl = document.createElement('p');
    titleEl.className = 'toast__title';
    titleEl.textContent = title;
    body.appendChild(titleEl);

    if (message) {
      const msgEl = document.createElement('p');
      msgEl.className = 'toast__message';
      msgEl.textContent = message;
      body.appendChild(msgEl);
    }

    let dismissTimer = null;
    function dismissToast() {
      if (dismissTimer !== null) {
        window.clearTimeout(dismissTimer);
        dismissTimer = null;
      }
      if (!toast.parentElement || toast.classList.contains('is-leaving')) return;
      toast.classList.add('is-leaving');
      window.setTimeout(() => {
        toast.remove();
      }, 180);
    }

    if (actionText && typeof onAction === 'function') {
      const actions = document.createElement('div');
      actions.className = 'toast__actions';
      const actionBtn = document.createElement('button');
      actionBtn.type = 'button';
      actionBtn.className = 'toast__action-btn';
      actionBtn.textContent = actionText;
      actionBtn.addEventListener('click', () => {
        onAction();
        dismissToast();
      });
      actions.appendChild(actionBtn);
      body.appendChild(actions);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'toast__close';
    closeBtn.setAttribute('aria-label', '關閉提示');
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', dismissToast);

    toast.append(icon, body, closeBtn);
    toastContainer.appendChild(toast);

    // 最多同時保留 3 則提示，避免堆疊過高
    while (toastContainer.children.length > 3) {
      toastContainer.firstElementChild.remove();
    }

    if (duration > 0) {
      dismissTimer = window.setTimeout(dismissToast, duration);
    }
  }

  function formatHoursText(slotCount) {
    const hrs = slotCount * 0.5;
    return `${Number.isInteger(hrs) ? hrs : hrs.toFixed(1)} 小時`;
  }

  function mergeConsecutiveSlots(sortedKeys) {
    const ranges = [];
    sortedKeys.forEach((key) => {
      const [date, start] = key.split('|');
      const end = formatEndTime(start);
      const prev = ranges[ranges.length - 1];
      if (prev && prev.date === date && prev.end === start) {
        prev.end = end;
        prev.count += 1;
        prev.hoursText = formatHoursText(prev.count);
      } else {
        ranges.push({
          date,
          start,
          end,
          count: 1,
          hoursText: formatHoursText(1)
        });
      }
    });
    return ranges;
  }

  function getSortedSelectedKeys() {
    return Array.from(selectedSlotKeys).sort();
  }

  function syncSelectedSlotGrouping() {
    if (!calendarGrid) return;
    const allSlots = calendarGrid.querySelectorAll('.calendar__slot');
    allSlots.forEach((slot) => {
      slot.classList.remove('is-selected-merge-top', 'is-selected-merge-mid', 'is-selected-merge-bottom');
    });

    const selectedByDate = new Map();
    calendarGrid.querySelectorAll('.calendar__slot.is-selected').forEach((slot) => {
      const date = slot.dataset.date;
      if (!date) return;
      if (!selectedByDate.has(date)) selectedByDate.set(date, []);
      selectedByDate.get(date).push(slot);
    });

    selectedByDate.forEach((slots) => {
      slots.sort((a, b) => toMinutes(a.dataset.time) - toMinutes(b.dataset.time));
      let i = 0;
      while (i < slots.length) {
        let j = i;
        while (
          j + 1 < slots.length &&
          formatEndTime(slots[j].dataset.time) === slots[j + 1].dataset.time
        ) {
          j += 1;
        }
        if (j > i) {
          slots[i].classList.add('is-selected-merge-top');
          for (let k = i + 1; k < j; k += 1) {
            slots[k].classList.add('is-selected-merge-mid');
          }
          slots[j].classList.add('is-selected-merge-bottom');
        }
        i = j + 1;
      }
    });
  }

  function updateSelectionBar() {
    syncSelectedSlotGrouping();

    if (currentTargetId === 'self') {
      if (selectionBar) selectionBar.classList.remove('is-open');
      return;
    }

    const keys = getSortedSelectedKeys();
    const count = keys.length;
    const mergedRanges = mergeConsecutiveSlots(keys);

    if (selectedCountEl) selectedCountEl.textContent = String(count);

    if (selectedSummaryEl) {
      if (count === 0) {
        selectedSummaryEl.textContent = '尚未選取時段';
      } else {
        const preview = mergedRanges
          .slice(0, 2)
          .map((r) => `${r.date.slice(5)} ${r.start}–${r.end}（${r.hoursText}）`)
          .join('、');
        selectedSummaryEl.textContent =
          mergedRanges.length > 2
            ? `${preview} 等 ${mergedRanges.length} 段（共 ${formatHoursText(count)}）`
            : preview;
      }
    }

    if (selectionBar) {
      selectionBar.classList.toggle('is-open', count > 0);
    }
  }

  /* ------------------------------------------------------------------------
     今日當前時間線（依目前時間精準定位於今日欄位之 30 分鐘格或跨列合併格內）
     ------------------------------------------------------------------------ */
  function updateCurrentTimeLine() {
    if (!calendarGrid) return;
    calendarGrid.querySelectorAll('.calendar__now-line').forEach((el) => el.remove());

    const now = new Date();
    // 【蔡勁宏｜後端整合】正式時間線使用台灣時區，避免瀏覽器時區影響格子位置；mock 沿原時鐘。
    const taipei = live ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now).split(':').map(Number) : null;
    const h = taipei ? taipei[0] : now.getHours();
    const m = taipei ? taipei[1] : now.getMinutes();
    if (h < 8 || h >= 24) return;

    const nowMins = h * 60 + m;
    const todaySlots = calendarGrid.querySelectorAll(`.calendar__slot[data-date="${TODAY_STR}"]`);
    let targetSlot = null;
    let startMins = 0;
    let endMins = 0;

    for (let i = 0; i < todaySlots.length; i += 1) {
      const slot = todaySlots[i];
      const s = toMinutes(slot.dataset.time);
      const e = slot.dataset.endTime ? toMinutes(slot.dataset.endTime) : s + 30;
      if (nowMins >= s && nowMins < e) {
        targetSlot = slot;
        startMins = s;
        endMins = e;
        break;
      }
    }
    if (!targetSlot || endMins <= startMins) return;

    const pct = ((nowMins - startMins) / (endMins - startMins)) * 100;
    const line = document.createElement('div');
    line.className = 'calendar__now-line';
    line.style.top = `${pct.toFixed(1)}%`;
    line.setAttribute('aria-hidden', 'true');

    const label = document.createElement('span');
    label.className = 'calendar__now-line__label';
    label.textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    line.appendChild(label);

    targetSlot.appendChild(line);
  }

  function setFilterAllAvailable(active) {
    isFilterAllAvailable = Boolean(active);
    if (filterAllAvailableBtn) {
      filterAllAvailableBtn.classList.toggle('is-active', isFilterAllAvailable);
      filterAllAvailableBtn.setAttribute('aria-pressed', String(isFilterAllAvailable));
    }
    if (calendarGrid) {
      calendarGrid.classList.toggle('is-filter-available', isFilterAllAvailable);
    }
  }

  if (filterAllAvailableBtn) {
    filterAllAvailableBtn.addEventListener('click', () => {
      setFilterAllAvailable(!isFilterAllAvailable);
    });
  }

  // 【蔡勁宏｜後端整合】live 先呈現已成立預約，再讀授權忙碌資料，不混入下面的原 mock 排程。
  function getEffectiveSlotInfo(targetId, dayIdx, timeStr, weekOffset, dateIso) {
    if (live) {
      const booking = getAcceptedBookingSlot(targetId, `${dateIso}|${timeStr}`);
      if (booking) return booking;
      return live.slotInfo(targetId, dateIso, timeStr, weekOffset);
    }
    const schedule = MOCK_SCHEDULES[targetId] || MOCK_SCHEDULES['u-b'];
    const base = schedule.getSlot(dayIdx, timeStr, weekOffset);
    const key = `${dateIso}|${timeStr}`;
    const selfOverride = selfSlotOverrides.get(key);

    // [組員 2] 已被接受的預約 → 顯示為共同預約（原本排程已是 booked 的格子不覆蓋）
    if (base.state !== 'booked') {
      const bookedByRequest = getAcceptedBookingSlot(targetId, key);
      if (bookedByRequest) return bookedByRequest;
    }

    if (targetId === 'self') {
      if (base.state !== 'booked' && selfOverride) {
        return selfOverride === 'busy'
          ? { state: 'busy', label: '個人忙碌', manualOverride: true }
          : { state: 'available', label: '目前有空', manualOverride: true };
      }
      return base;
    }

    // 群組視圖：即時連動使用者 A 在「我的時間表」手動標記的忙碌狀態
    if (schedule.mode === 'group' && selfOverride === 'busy' && base.state !== 'booked') {
      const members = GROUP_MEMBERS[targetId] || [];
      const includesSelf = members.some((m) => m.id === 'u-a');
      if (includesSelf) {
        if (base.state === 'available') {
          return { state: 'partial', unavailable: [MEMBERS.A] };
        }
        if (base.state === 'partial' && Array.isArray(base.unavailable)) {
          const alreadyListed = base.unavailable.some((m) => m.id === 'u-a');
          return {
            state: 'partial',
            unavailable: alreadyListed ? base.unavailable : [MEMBERS.A, ...base.unavailable]
          };
        }
      }
    }

    return base;
  }

  function buildSlotMeta(targetId, scheduleMode, day, timeStr, info, isSelected, customEndTime, spanCount) {
    const endTime = customEndTime || formatEndTime(timeStr);
    const span = spanCount || 1;
    const durationSuffix = span > 1 ? `（${formatHoursText(span)}）` : '';
    const timeRange = `${day.date}（${day.week.replace(' · 今日', '')}）${timeStr} – ${endTime}${durationSuffix}`;
    const state = isSelected ? 'selected' : info.state;

    if (info.state === 'booked') {
      const detailSub = info.sub ? `${info.sub}。` : '';
      return {
        timeRange,
        state: 'booked',
        badgeText: '共同預約',
        title: info.label || '已排定預約事項',
        desc: `${detailSub}此為已確認成立的共同行程，系統已自動鎖定避免重複預約。`,
        hint: scheduleMode === 'self' ? '已成立預約無法直接拖曳覆蓋' : '已鎖定時段'
      };
    }

    if (info.state === 'partial') {
      const unavailableList = Array.isArray(info.unavailable) ? info.unavailable : [];
      const names = unavailableList.map((m) => m.name).join('、');
      const totalCount = (GROUP_MEMBERS[targetId] || []).length || 5;
      const availableCount = Math.max(0, totalCount - unavailableList.length);
      return {
        timeRange,
        state,
        badgeText: isSelected ? '已選取' : '部分不行',
        title: `${names || '部分成員'} 此時段無法參與`,
        desc: `群組共 ${totalCount} 位成員中，目前有 ${availableCount} 位可參與（${names} 忙碌中）。`,
        hint: isSelected ? '已加入預約清單，點擊可取消選取' : '點擊或拖曳仍可選取此時段發送預約'
      };
    }

    if (info.state === 'busy') {
      if (scheduleMode === 'self') {
        const title = info.label || '個人忙碌';
        return {
          timeRange,
          state: 'busy',
          badgeText: '個人忙碌',
          title,
          desc: info.manualOverride
            ? '你已手動標記此時段為忙碌，所屬群組會同步顯示你的頭像為不行。'
            : `固定排程「${title}」，目前不對外開放預約。`,
          hint: '點擊或拖曳可立即切換回「目前有空」'
        };
      }
      return {
        timeRange,
        state: 'busy',
        badgeText: '忙碌時段',
        title: info.label || '忙碌時段',
        desc: '該對象此時段已有其他安排（依隱私設定不公開詳細內容），暫不開放預約。',
        hint: '此時段不可預約'
      };
    }

    // available
    if (scheduleMode === 'self') {
      return {
        timeRange,
        state: 'available',
        badgeText: '目前有空',
        title: '開放可預約時段',
        desc: '好友與群組目前皆可查看並向你發送此時段的預約邀請。',
        hint: '點擊或拖曳可標記為「個人忙碌」'
      };
    }

    if (scheduleMode === 'group') {
      const totalCount = (GROUP_MEMBERS[targetId] || []).length || 5;
      return {
        timeRange,
        state,
        badgeText: isSelected ? '已選取' : '全員可約',
        title: '群組全員皆有空檔',
        desc: `群組內所有 ${totalCount} 位成員在此半小時區間均無衝突，最適合安排共同會議。`,
        hint: isSelected ? '已加入預約清單，點擊可取消選取' : '點擊或拖曳選取以發送群組預約'
      };
    }

    return {
      timeRange,
      state,
      badgeText: isSelected ? '已選取' : '可預約',
      title: '對方此時段有空',
      desc: '此時段開放預約，送出申請後將通知對方審核確認。',
      hint: isSelected ? '已加入預約清單，點擊可取消選取' : '點擊或拖曳選取以發送預約邀請'
    };
  }

  function hideSlotTooltip() {
    if (!slotDetailTooltip) return;
    slotDetailTooltip.classList.remove('is-visible');
    slotDetailTooltip.setAttribute('aria-hidden', 'true');
  }

  function showSlotTooltip(slot) {
    if (!slotDetailTooltip || !slot || isDraggingSlots) return;
    const meta = slotMetaMap.get(slot);
    if (!meta) return;

    const isSelected = slot.classList.contains('is-selected');
    const badgeState = isSelected ? 'selected' : meta.state;
    const badgeText = isSelected ? '已選取' : meta.badgeText;

    if (slotTooltipTime) slotTooltipTime.textContent = meta.timeRange;
    if (slotTooltipBadge) {
      slotTooltipBadge.textContent = badgeText;
      slotTooltipBadge.className = `slot-tooltip__badge slot-tooltip__badge--${badgeState}`;
    }
    if (slotTooltipTitle) slotTooltipTitle.textContent = meta.title;
    if (slotTooltipDesc) slotTooltipDesc.textContent = meta.desc;
    if (slotTooltipHint) {
      slotTooltipHint.textContent = isSelected ? '已加入預約清單，點擊可取消選取' : meta.hint;
    }

    slotDetailTooltip.classList.add('is-visible');
    slotDetailTooltip.setAttribute('aria-hidden', 'false');

    const slotRect = slot.getBoundingClientRect();
    const tipRect = slotDetailTooltip.getBoundingClientRect();
    const gap = 10;

    let top = slotRect.top - tipRect.height - gap;
    if (top < 12) {
      top = slotRect.bottom + gap;
    }
    top = Math.min(top, window.innerHeight - tipRect.height - 12);

    let left = slotRect.left + (slotRect.width - tipRect.width) / 2;
    left = Math.max(12, Math.min(left, window.innerWidth - tipRect.width - 12));

    slotDetailTooltip.style.top = `${Math.max(12, top)}px`;
    slotDetailTooltip.style.left = `${left}px`;
  }

  function isSlotSelectable(slot) {
    return (
      slot &&
      !slot.classList.contains('slot-busy') &&
      !slot.classList.contains('slot-booked')
    );
  }

  function isSelfSlotEditable(slot) {
    return slot && !slot.classList.contains('slot-booked');
  }

  function applySelfSlotState(slot, nextState) {
    if (!isSelfSlotEditable(slot)) return;
    const dateIso = slot.dataset.date;
    const timeStr = slot.dataset.time;
    const key = `${dateIso}|${timeStr}`;
    selfSlotOverrides.set(key, nextState);

    slot.classList.remove('slot-available', 'slot-busy', 'is-selected');
    slot.classList.add(`slot-${nextState}`);
    slot.removeAttribute('aria-disabled');
    slot.setAttribute('aria-pressed', String(nextState === 'busy'));

    const labelSpan = slot.querySelector('.calendar__slot-label');
    if (labelSpan) {
      labelSpan.textContent = nextState === 'busy' ? '個人忙碌' : '目前有空';
    }

    const prevMeta = slotMetaMap.get(slot);
    const dayObj = {
      date: dateIso,
      week: prevMeta ? prevMeta.timeRange.match(/（([^）]+)）/)?.[1] || '' : ''
    };
    slotMetaMap.set(
      slot,
      buildSlotMeta(
        'self',
        'self',
        dayObj,
        timeStr,
        { state: nextState, label: nextState === 'busy' ? '個人忙碌' : '目前有空', manualOverride: true },
        false
      )
    );
  }

  function setSlotSelected(slot, selected) {
    if (!isSlotSelectable(slot)) return;
    const key = `${slot.dataset.date}|${slot.dataset.time}`;
    if (selected) selectedSlotKeys.add(key);
    else selectedSlotKeys.delete(key);
    slot.classList.toggle('is-selected', selected);
    slot.setAttribute('aria-pressed', String(selected));
  }

  // 【蔡勁宏｜後端整合】保留原網格渲染，只補正式週次載入：暫停舊格操作，過期回應不覆蓋目前週次。
  function renderCalendar(targetId, weekOffset) {
    if (!calendarGrid) return;
    if (live) {
      live.activeOffset = weekOffset;
      if (!live.hasWeek(weekOffset)) {
        calendarGrid.inert = true;
        if (calendarRangeLabel) calendarRangeLabel.textContent = '正在載入這週的時間表…';
        live.loadWeek(weekOffset).then(() => {
          if (currentWeekOffset === weekOffset) renderCalendar(currentTargetId, weekOffset);
        }).catch(error => {
          if (calendarRangeLabel) calendarRangeLabel.textContent = '載入失敗，請切換週次重試';
          showToast({ title: '載入失敗', message: error.message });
        }).finally(() => { if (currentWeekOffset === weekOffset) calendarGrid.inert = false; });
        return;
      }
    }
    const schedule = MOCK_SCHEDULES[targetId] || MOCK_SCHEDULES['u-b'];
    const days = getWeekDays(weekOffset);
    const fragment = document.createDocumentFragment();

    if (calendarRangeLabel) {
      calendarRangeLabel.textContent = formatWeekRangeLabel(days, weekOffset);
    }

    // 左上角表頭（明確指定 CSS Grid 座標，支援跨列合併已預約事項）
    const corner = document.createElement('div');
    corner.className = 'calendar__corner';
    corner.setAttribute('role', 'columnheader');
    corner.style.gridColumn = '1';
    corner.style.gridRow = '1';
    corner.textContent = '時間';
    fragment.appendChild(corner);

    // 7 日表頭（固定顯示 7 天）
    days.forEach((day, dayIdx) => {
      const header = document.createElement('div');
      header.className = `calendar__day-header${day.today ? ' calendar__day-header--today' : ''}`;
      header.setAttribute('role', 'columnheader');
      header.dataset.date = day.date;
      header.style.gridColumn = String(dayIdx + 2);
      header.style.gridRow = '1';

      const weekSpan = document.createElement('span');
      weekSpan.className = 'calendar__day-week';
      weekSpan.textContent = day.week;

      const dateSpan = document.createElement('span');
      dateSpan.className = 'calendar__day-date';
      dateSpan.textContent = day.num;

      header.append(weekSpan, dateSpan);
      fragment.appendChild(header);
    });

    // 左側 32 個半小時時間軸（08:00 ～ 23:30，涵蓋至 24:00）
    TIME_SLOTS.forEach((timeStr, rowIdx) => {
      const isHalf = timeStr.endsWith(':30');
      const timeCell = document.createElement('div');
      timeCell.className = `calendar__time${isHalf ? ' calendar__time--half' : ''}`;
      timeCell.setAttribute('role', 'rowheader');
      timeCell.style.gridColumn = '1';
      timeCell.style.gridRow = String(rowIdx + 2);
      timeCell.textContent = timeStr;
      fragment.appendChild(timeCell);
    });

    // 逐日渲染時間格：同一天連續且相同的已預約事項自動合併為單一跨列區塊
    days.forEach((day, dayIdx) => {
      const col = dayIdx + 2;
      const daySlots = TIME_SLOTS.map((timeStr) =>
        getEffectiveSlotInfo(targetId, dayIdx, timeStr, weekOffset, day.date)
      );

      let rowIdx = 0;
      while (rowIdx < TIME_SLOTS.length) {
        const timeStr = TIME_SLOTS[rowIdx];
        const info = daySlots[rowIdx];

        if (info.state === 'booked') {
          let span = 1;
          while (
            rowIdx + span < TIME_SLOTS.length &&
            daySlots[rowIdx + span].state === 'booked' &&
            daySlots[rowIdx + span].label === info.label &&
            (daySlots[rowIdx + span].sub || '') === (info.sub || '')
          ) {
            span += 1;
          }

          const endTime = formatEndTime(TIME_SLOTS[rowIdx + span - 1]);
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.dataset.date = day.date;
          btn.dataset.time = timeStr;
          btn.dataset.endTime = endTime;
          btn.dataset.span = String(span);
          btn.style.gridColumn = String(col);
          btn.style.gridRow = span > 1 ? `${rowIdx + 2} / span ${span}` : String(rowIdx + 2);
          btn.className = `calendar__slot slot-booked${span > 1 ? ' slot-booked--merged' : ''}`;
          btn.setAttribute('aria-disabled', 'true');

          slotMetaMap.set(
            btn,
            buildSlotMeta(targetId, schedule.mode, day, timeStr, info, false, endTime, span)
          );

          const labelSpan = document.createElement('span');
          labelSpan.className = 'calendar__slot-label';
          labelSpan.textContent = info.label || '';
          btn.appendChild(labelSpan);

          const subSpan = document.createElement('span');
          subSpan.className = 'calendar__slot-sub';
          subSpan.textContent =
            span > 1
              ? `${timeStr}–${endTime}${info.sub ? ` · ${info.sub}` : ''}`
              : info.sub || `${timeStr}–${endTime}`;
          btn.appendChild(subSpan);

          fragment.appendChild(btn);
          rowIdx += span;
          continue;
        }

        const endTime = formatEndTime(timeStr);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.date = day.date;
        btn.dataset.time = timeStr;
        btn.dataset.endTime = endTime;
        btn.dataset.span = '1';
        btn.style.gridColumn = String(col);
        btn.style.gridRow = String(rowIdx + 2);

        const key = `${day.date}|${timeStr}`;
        const isSelfMode = targetId === 'self';
        const selectable = isSelfMode
          ? info.state !== 'booked'
          : info.state === 'available' || info.state === 'partial';
        const isSelected = !isSelfMode && selectable && selectedSlotKeys.has(key);
        btn.className = `calendar__slot slot-${info.state}${isSelected ? ' is-selected' : ''}`;

        if (!selectable) {
          btn.setAttribute('aria-disabled', 'true');
        } else {
          btn.setAttribute('aria-pressed', String(isSelfMode ? info.state === 'busy' : isSelected));
        }

        // 寫入詳細說明資料供懸浮氣泡使用
        slotMetaMap.set(btn, buildSlotMeta(targetId, schedule.mode, day, timeStr, info, isSelected, endTime, 1));

        // 群組部分人不行：直接顯示「這段時間誰不行」的成員頭像
        if (info.state === 'partial' && Array.isArray(info.unavailable) && info.unavailable.length > 0) {
          const wrap = document.createElement('div');
          wrap.className = 'slot-unavailable';

          const avatarGroup = document.createElement('div');
          avatarGroup.className = 'slot-unavailable__avatars';
          info.unavailable.forEach((member) => {
            const av = document.createElement('span');
            av.className = `avatar slot-unavailable__avatar${member.avatarClass ? ` ${member.avatarClass}` : ''}`;
            av.textContent = member.name;
            avatarGroup.appendChild(av);
          });

          const tag = document.createElement('span');
          tag.className = 'slot-unavailable__tag';
          tag.textContent = '不行';

          wrap.append(avatarGroup, tag);
          btn.appendChild(wrap);
        } else {
          const labelSpan = document.createElement('span');
          labelSpan.className = 'calendar__slot-label';
          labelSpan.textContent = info.label || '';
          btn.appendChild(labelSpan);

          if (info.sub) {
            const subSpan = document.createElement('span');
            subSpan.className = 'calendar__slot-sub';
            subSpan.textContent = info.sub;
            btn.appendChild(subSpan);
          }
        }

        fragment.appendChild(btn);
        rowIdx += 1;
      }
    });

    calendarGrid.classList.toggle('is-self-mode', targetId === 'self');
    calendarGrid.classList.toggle('is-filter-available', isFilterAllAvailable && schedule.mode === 'group');
    calendarGrid.innerHTML = '';
    calendarGrid.appendChild(fragment);
    updateCurrentTimeLine();
    hideSlotTooltip();
    updateSelectionBar();
  }

  // 多週切換按鈕（上週 / 本週 / 下週 / 下下週...）
  if (prevWeekBtn) {
    prevWeekBtn.addEventListener('click', () => {
      currentWeekOffset -= 1;
      renderCalendar(currentTargetId, currentWeekOffset);
    });
  }

  if (todayBtn) {
    todayBtn.addEventListener('click', () => {
      currentWeekOffset = 0;
      renderCalendar(currentTargetId, currentWeekOffset);
    });
  }

  if (nextWeekBtn) {
    nextWeekBtn.addEventListener('click', () => {
      currentWeekOffset += 1;
      renderCalendar(currentTargetId, currentWeekOffset);
    });
  }

  // 滑鼠按住拖曳多選狀態機（「我的時間表」模式改為拖曳切換忙碌／空閒）
  let isDraggingSlots = false;
  let dragTargetState = true;
  let dragSelfState = 'busy';

  if (calendarGrid) {
    calendarGrid.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return;
      const slot = event.target.closest('.calendar__slot');
      if (!slot) return;

      if (currentTargetId === 'self') {
        if (!isSelfSlotEditable(slot)) return;
        event.preventDefault();
        isDraggingSlots = true;
        hideSlotTooltip();
        dragSelfState = slot.classList.contains('slot-busy') ? 'available' : 'busy';
        applySelfSlotState(slot, dragSelfState);
        return;
      }

      if (!isSlotSelectable(slot)) return;
      event.preventDefault();
      isDraggingSlots = true;
      hideSlotTooltip();
      dragTargetState = !slot.classList.contains('is-selected');
      setSlotSelected(slot, dragTargetState);
      updateSelectionBar();
    });

    calendarGrid.addEventListener('mouseover', (event) => {
      const slot = event.target.closest('.calendar__slot');
      if (!slot) {
        if (!isDraggingSlots) hideSlotTooltip();
        return;
      }

      if (isDraggingSlots) {
        if (currentTargetId === 'self') {
          if (isSelfSlotEditable(slot)) applySelfSlotState(slot, dragSelfState);
          return;
        }
        if (isSlotSelectable(slot)) {
          setSlotSelected(slot, dragTargetState);
          updateSelectionBar();
        }
        return;
      }

      showSlotTooltip(slot);
    });

    calendarGrid.addEventListener('mouseleave', () => {
      hideSlotTooltip();
    });

    calendarGrid.addEventListener('focusin', (event) => {
      const slot = event.target.closest('.calendar__slot');
      if (slot) showSlotTooltip(slot);
    });

    calendarGrid.addEventListener('focusout', (event) => {
      if (!calendarGrid.contains(event.relatedTarget)) {
        hideSlotTooltip();
      }
    });

    calendarGrid.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const slot = event.target.closest('.calendar__slot');
      if (!slot) return;

      if (currentTargetId === 'self') {
        if (!isSelfSlotEditable(slot)) return;
        event.preventDefault();
        const nextState = slot.classList.contains('slot-busy') ? 'available' : 'busy';
        applySelfSlotState(slot, nextState);
        // 【蔡勁宏｜後端整合】鍵盤切換後立即保存，與滑鼠操作共用同一批次儲存流程。
        if (live) persistSelfEdits();
        showSlotTooltip(slot);
        return;
      }

      if (!isSlotSelectable(slot)) return;
      event.preventDefault();
      setSlotSelected(slot, !slot.classList.contains('is-selected'));
      updateSelectionBar();
      showSlotTooltip(slot);
    });
  }

  if (calendarScroll) {
    calendarScroll.addEventListener('scroll', hideSlotTooltip, { passive: true });
  }

  window.addEventListener('mouseup', () => {
    isDraggingSlots = false;
    // 【蔡勁宏｜後端整合】滑鼠放開才提交本次拖曳全部格子，不在每次 mouseover 各自寫入。
    if (live) persistSelfEdits();
  });

  if (clearSelectionBtn) {
    clearSelectionBtn.addEventListener('click', () => {
      selectedSlotKeys.clear();
      document.querySelectorAll('.calendar__slot.is-selected').forEach((slot) => {
        slot.classList.remove('is-selected');
        slot.setAttribute('aria-pressed', 'false');
      });
      updateSelectionBar();
    });
  }

  /* ------------------------------------------------------------------------
     3. 全裝置左側欄開關與對象切換（電腦版平滑收合＋手機版抽屜）
     [組員對接點 - 組員 3：ID / 個人與群組]
     ------------------------------------------------------------------------ */
  const appShell = document.getElementById('appShell');
  const appSidebar = document.getElementById('appSidebar');
  const openSidebarBtn = document.getElementById('openSidebarBtn');
  const closeSidebarBtn = document.getElementById('closeSidebarBtn');
  const sidebarBackdrop = document.getElementById('sidebarBackdrop');
  const activeTargetName = document.getElementById('activeTargetName');
  const activeTargetMeta = document.getElementById('activeTargetMeta');
  const groupMembersBar = document.getElementById('groupMembersBar');
  const groupMembersStack = document.getElementById('groupMembersStack');
  const groupMembersCount = document.getElementById('groupMembersCount');
  const groupList = document.getElementById('groupList');
  const mobileMedia = window.matchMedia('(max-width: 1024px)');

  function renderGroupMembersBar(groupId) {
    if (!groupMembersStack || !groupMembersCount) return;
    const members = GROUP_MEMBERS[groupId] || [{ id: 'u-a', name: 'A', avatarClass: '' }];
    groupMembersStack.innerHTML = '';
    members.forEach((member) => {
      const av = document.createElement('span');
      av.className = `avatar${member.avatarClass ? ` ${member.avatarClass}` : ''} header-members__avatar`;
      av.title = member.name;
      av.textContent = member.name.charAt(0).toUpperCase();
      groupMembersStack.appendChild(av);
    });
    groupMembersCount.textContent = `${members.length} 人`;
  }

  function syncGroupSidebarMeta(groupId) {
    if (!groupList) return;
    const btn = groupList.querySelector(`.sidebar-item[data-target-id="${groupId}"]`);
    const members = GROUP_MEMBERS[groupId];
    if (!btn || !members) return;
    const metaEl = btn.querySelector('.sidebar-item__meta');
    if (metaEl) metaEl.textContent = `${members.length} 位成員 · 共同空檔`;
  }

  function toggleSidebarDrawer(open) {
    if (!appSidebar) return;
    appSidebar.classList.toggle('is-open', open);
    if (sidebarBackdrop) sidebarBackdrop.classList.toggle('is-open', open);
    if (openSidebarBtn) openSidebarBtn.setAttribute('aria-expanded', String(open));
  }

  if (openSidebarBtn) {
    openSidebarBtn.addEventListener('click', () => {
      if (mobileMedia.matches) {
        const isOpen = appSidebar && appSidebar.classList.contains('is-open');
        toggleSidebarDrawer(!isOpen);
      } else if (appShell) {
        const willCollapse = !appShell.classList.contains('is-sidebar-collapsed');
        appShell.classList.toggle('is-sidebar-collapsed', willCollapse);
        openSidebarBtn.setAttribute('aria-expanded', String(!willCollapse));
      }
    });
  }

  if (closeSidebarBtn) closeSidebarBtn.addEventListener('click', () => toggleSidebarDrawer(false));
  if (sidebarBackdrop) sidebarBackdrop.addEventListener('click', () => toggleSidebarDrawer(false));

  function activateSidebarItem(item) {
    if (!item || !appSidebar) return;
    appSidebar.querySelectorAll('.sidebar-item').forEach((btn) => {
      btn.classList.remove('is-active');
      btn.removeAttribute('aria-current');
    });

    item.classList.add('is-active');
    item.setAttribute('aria-current', 'page');

    const viewType = item.dataset.viewType;
    const targetId = item.dataset.targetId || 'u-b';
    const nameEl = item.querySelector('.sidebar-item__name');
    const targetName = nameEl ? nameEl.textContent.trim() : '';

    currentTargetId = targetId;
    // 【蔡勁宏｜後端整合】切換群組時依 owner 顯示邀請入口；伺服器仍會再次檢查權限。
    if (live && inviteToGroupBtn) {
      const group = live.groups.find(group => group.id === targetId);
      inviteToGroupBtn.hidden = !group || group.ownerId !== live.user.id;
    }
    // 切換對象時清空前一位的選取
    selectedSlotKeys.clear();

    if (activeTargetName) activeTargetName.textContent = targetName;

    if (viewType === 'group') {
      if (activeTargetMeta) activeTargetMeta.textContent = '群組時間表 · 頭像標示該時段無法參與的成員';
      if (groupMembersBar) groupMembersBar.style.display = 'flex';
      if (filterAllAvailableBtn) filterAllAvailableBtn.hidden = false;
      if (selfEditHint) selfEditHint.hidden = true;
      renderGroupMembersBar(targetId);
      if (selectionConfirmBtn) selectionConfirmBtn.textContent = '確認預約';
    } else if (viewType === 'self') {
      if (activeTargetMeta) activeTargetMeta.textContent = '個人時間管理 · 點擊或拖曳格子直接切換忙碌／空閒';
      if (groupMembersBar) groupMembersBar.style.display = 'none';
      if (filterAllAvailableBtn) filterAllAvailableBtn.hidden = true;
      if (selfEditHint) selfEditHint.hidden = false;
      setFilterAllAvailable(false);
    } else {
      if (activeTargetMeta) activeTargetMeta.textContent = '個人可預約時間表';
      if (groupMembersBar) groupMembersBar.style.display = 'none';
      if (filterAllAvailableBtn) filterAllAvailableBtn.hidden = true;
      if (selfEditHint) selfEditHint.hidden = true;
      setFilterAllAvailable(false);
      if (selectionConfirmBtn) selectionConfirmBtn.textContent = '確認預約';
    }

    renderCalendar(currentTargetId, currentWeekOffset);
    if (mobileMedia.matches) toggleSidebarDrawer(false);
  }

  let suppressNextSidebarClick = false;

  if (appSidebar) {
    appSidebar.addEventListener('click', (event) => {
      if (suppressNextSidebarClick) {
        suppressNextSidebarClick = false;
        return;
      }
      const item = event.target.closest('.sidebar-item');
      if (!item) return;
      activateSidebarItem(item);
    });
  }

  /* ------------------------------------------------------------------------
     3.5 左側好友／群組長按拖曳排序（順序插入，非兩者交換）
     [組員對接點 - 組員 3 / 組員 5]
     ------------------------------------------------------------------------ */
  const LONG_PRESS_DELAY = 250;
  const LONG_PRESS_MOVE_CANCEL = 8;

  function initLongPressReorder(listEl) {
    if (!listEl) return;

    let holdTimer = null;
    let isReordering = false;
    let draggingLi = null;
    let activePointerId = null;
    let startX = 0;
    let startY = 0;

    function clearHoldTimer() {
      if (holdTimer !== null) {
        window.clearTimeout(holdTimer);
        holdTimer = null;
      }
    }

    function finishReorder() {
      clearHoldTimer();
      if (isReordering && draggingLi) {
        draggingLi.classList.remove('is-dragging');
        listEl.classList.remove('is-reordering');
        suppressNextSidebarClick = true;
        window.setTimeout(() => {
          suppressNextSidebarClick = false;
        }, 80);
        // TODO [組員 3 / 組員 5]：將新的項目順序寫入後端 API
      }
      isReordering = false;
      draggingLi = null;
      activePointerId = null;
    }

    listEl.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      const li = event.target.closest('li');
      if (!li || li.parentElement !== listEl) return;

      clearHoldTimer();
      activePointerId = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      draggingLi = li;

      holdTimer = window.setTimeout(() => {
        if (!draggingLi) return;
        isReordering = true;
        draggingLi.classList.add('is-dragging');
        listEl.classList.add('is-reordering');
        closeContextMenu();
      }, LONG_PRESS_DELAY);
    });

    window.addEventListener('pointermove', (event) => {
      if (activePointerId === null || event.pointerId !== activePointerId) return;

      if (!isReordering) {
        const dx = Math.abs(event.clientX - startX);
        const dy = Math.abs(event.clientY - startY);
        if (dx > LONG_PRESS_MOVE_CANCEL || dy > LONG_PRESS_MOVE_CANCEL) {
          clearHoldTimer();
          draggingLi = null;
          activePointerId = null;
        }
        return;
      }

      if (!draggingLi) return;
      event.preventDefault();

      // 依指標 Y 座標找出插入目標，使用 insertBefore 讓其餘項目按順序順移（非兩者交換）
      const siblings = Array.from(listEl.children).filter(
        (child) => child.tagName === 'LI' && child !== draggingLi
      );
      let insertTarget = null;
      for (let i = 0; i < siblings.length; i += 1) {
        const rect = siblings[i].getBoundingClientRect();
        if (event.clientY < rect.top + rect.height / 2) {
          insertTarget = siblings[i];
          break;
        }
      }

      if (insertTarget) {
        if (draggingLi.nextElementSibling !== insertTarget) {
          listEl.insertBefore(draggingLi, insertTarget);
        }
      } else if (listEl.lastElementChild !== draggingLi) {
        listEl.appendChild(draggingLi);
      }

      // 若清單可捲動且靠近上下緣，自動微調捲軸
      const listRect = listEl.getBoundingClientRect();
      if (listEl.scrollHeight > listEl.clientHeight) {
        if (event.clientY < listRect.top + 24) listEl.scrollTop -= 8;
        else if (event.clientY > listRect.bottom - 24) listEl.scrollTop += 8;
      }
    });

    window.addEventListener('pointerup', (event) => {
      if (activePointerId !== null && event.pointerId === activePointerId) {
        finishReorder();
      }
    });

    window.addEventListener('pointercancel', (event) => {
      if (activePointerId !== null && event.pointerId === activePointerId) {
        finishReorder();
      }
    });
  }

  /* ------------------------------------------------------------------------
     4. 左側個人／群組右鍵選單（編輯名稱 / 刪除聯絡人）
     [組員對接點 - 組員 3 / 組員 5]
     ------------------------------------------------------------------------ */
  const sidebarContextMenu = document.getElementById('sidebarContextMenu');
  const ctxInviteGroupBtn = document.getElementById('ctxInviteGroupBtn');
  const ctxRenameBtn = document.getElementById('ctxRenameBtn');
  const ctxDeleteBtn = document.getElementById('ctxDeleteBtn');
  const renameTargetModal = document.getElementById('renameTargetModal');
  const renameTargetForm = document.getElementById('renameTargetForm');
  const renameNameInput = document.getElementById('renameTargetInput');
  const closeRenameBtn = document.getElementById('closeRenameBtn');
  const cancelRenameBtn = document.getElementById('cancelRenameBtn');

  let contextTargetItem = null;

  function closeContextMenu() {
    if (!sidebarContextMenu) return;
    sidebarContextMenu.classList.remove('is-open');
    sidebarContextMenu.setAttribute('aria-hidden', 'true');
  }

  function openContextMenu(item, clientX, clientY) {
    if (!sidebarContextMenu) return;
    contextTargetItem = item;
    const isGroup = item.dataset.viewType === 'group';
    // 【蔡勁宏｜後端整合】正式群組只有 owner 能改名／刪除／邀請；好友使用本人名稱，不提供未持久化的私人備註。
    const canManage = !live || !isGroup || live.groups.find(group => group.id === item.dataset.targetId)?.ownerId === live.user.id;
    if (ctxRenameBtn) ctxRenameBtn.hidden = live ? (!isGroup || !canManage) : false;
    if (ctxInviteGroupBtn) {
      ctxInviteGroupBtn.hidden = !isGroup || !canManage;
    }
    if (ctxDeleteBtn) {
      ctxDeleteBtn.hidden = !canManage;
      ctxDeleteBtn.textContent = isGroup ? '✕ 刪除群組' : '✕ 刪除聯絡人';
    }

    sidebarContextMenu.classList.add('is-open');
    sidebarContextMenu.setAttribute('aria-hidden', 'false');

    // 防止右鍵選單超出視窗右／下邊界
    const rect = sidebarContextMenu.getBoundingClientRect();
    const left = Math.min(clientX, window.innerWidth - rect.width - 8);
    const top = Math.min(clientY, window.innerHeight - rect.height - 8);
    sidebarContextMenu.style.left = `${Math.max(8, left)}px`;
    sidebarContextMenu.style.top = `${Math.max(8, top)}px`;
  }

  function toggleRenameModal(open) {
    if (!renameTargetModal) return;
    if (open && contextTargetItem && renameNameInput) {
      const nameEl = contextTargetItem.querySelector('.sidebar-item__name');
      renameNameInput.value = nameEl ? nameEl.textContent.trim() : '';
      renameNameInput.classList.remove('is-invalid');
      const field = renameNameInput.closest('.form-field');
      if (field) field.classList.remove('is-invalid');
    }
    renameTargetModal.classList.toggle('is-open', open);
    renameTargetModal.setAttribute('aria-hidden', String(!open));
    if (open && renameNameInput) {
      renameNameInput.focus();
      renameNameInput.select();
    }
  }

  if (appSidebar) {
    appSidebar.addEventListener('contextmenu', (event) => {
      const item = event.target.closest('.sidebar-item');
      if (!item) return;
      // 「我的時間表」不顯示刪除／更名右鍵選單
      if (item.dataset.viewType === 'self') return;

      event.preventDefault();
      openContextMenu(item, event.clientX, event.clientY);
    });
  }

  document.addEventListener('click', (event) => {
    if (sidebarContextMenu && !sidebarContextMenu.contains(event.target)) {
      closeContextMenu();
    }
  });

  if (ctxRenameBtn) {
    ctxRenameBtn.addEventListener('click', () => {
      closeContextMenu();
      if (!contextTargetItem) return;
      toggleRenameModal(true);
    });
  }

  if (ctxInviteGroupBtn) {
    ctxInviteGroupBtn.addEventListener('click', () => {
      closeContextMenu();
      if (!contextTargetItem || contextTargetItem.dataset.viewType !== 'group') return;
      const groupId = contextTargetItem.dataset.targetId;
      const nameEl = contextTargetItem.querySelector('.sidebar-item__name');
      const groupName = nameEl ? nameEl.textContent.trim() : '群組';
      openGroupInviteModal('invite', groupId, groupName);
    });
  }

  if (ctxDeleteBtn) {
    ctxDeleteBtn.addEventListener('click', () => {
      closeContextMenu();
      if (!contextTargetItem) return;

      // 【蔡勁宏｜後端整合】正式刪除先呼叫好友／群組 API，成功才重查資料；失敗保留畫面，不只刪 DOM。
      if (live) {
        const item = contextTargetItem;
        const resource = item.dataset.viewType === 'group' ? 'groups' : 'friends';
        ctxDeleteBtn.disabled = true;
        live.request('DELETE', `/${resource}/${encodeURIComponent(item.dataset.targetId)}`)
          .then(refreshLiveView)
          .catch(error => showToast({ title: '刪除失敗', message: error.message }))
          .finally(() => { ctxDeleteBtn.disabled = false; contextTargetItem = null; });
        return;
      }

      const wasActive = contextTargetItem.classList.contains('is-active');
      const targetId = contextTargetItem.dataset.targetId;
      const listItem = contextTargetItem.closest('li');
      if (listItem) listItem.remove();
      else contextTargetItem.remove();

      if (targetId && targetId.startsWith('u-custom-')) {
        delete MOCK_SCHEDULES[targetId];
      }
      contextTargetItem = null;

      // 若刪到當前正在檢視的項目，自動切回「我的時間表」
      if (wasActive && appSidebar) {
        const selfItem = appSidebar.querySelector('.sidebar-item[data-view-type="self"]');
        if (selfItem) activateSidebarItem(selfItem);
      }
      // TODO [組員 3 / 組員 5]：呼叫後端 API 刪除聯絡人／群組
    });
  }

  if (closeRenameBtn) closeRenameBtn.addEventListener('click', () => toggleRenameModal(false));
  if (cancelRenameBtn) cancelRenameBtn.addEventListener('click', () => toggleRenameModal(false));

  if (renameTargetModal) {
    renameTargetModal.addEventListener('click', (event) => {
      if (event.target.hasAttribute('data-rename-modal-close')) {
        toggleRenameModal(false);
      }
    });
  }

  if (renameNameInput) {
    renameNameInput.addEventListener('input', () => {
      renameNameInput.classList.remove('is-invalid');
      const field = renameNameInput.closest('.form-field');
      if (field) field.classList.remove('is-invalid');
    });
  }

  if (renameTargetForm) {
    renameTargetForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const newName = renameNameInput ? renameNameInput.value.trim() : '';
      if (!newName) {
        if (renameNameInput) {
          renameNameInput.classList.add('is-invalid');
          const field = renameNameInput.closest('.form-field');
          if (field) field.classList.add('is-invalid');
          renameNameInput.focus();
        }
        return;
      }

      // 【蔡勁宏｜後端整合】群組更名透過 API 保存；formAction 防重複送出並在原表單顯示錯誤。
      if (live) {
        const item = contextTargetItem;
        live.formAction(renameTargetForm, async () => {
          if (!item || item.dataset.viewType !== 'group') throw new Error('好友使用本人設定的名稱。');
          await live.request('PATCH', `/groups/${encodeURIComponent(item.dataset.targetId)}`, { name: newName });
          await refreshLiveView(); toggleRenameModal(false);
        });
        return;
      }

      if (contextTargetItem) {
        const nameEl = contextTargetItem.querySelector('.sidebar-item__name');
        const avatarEl = contextTargetItem.querySelector('.avatar');
        if (nameEl) nameEl.textContent = newName;
        if (avatarEl) avatarEl.textContent = newName.charAt(0).toUpperCase();
        if (contextTargetItem.classList.contains('is-active') && activeTargetName) {
          activeTargetName.textContent = newName;
        }
      }
      // TODO [組員 3 / 組員 5]：呼叫後端 API 更新聯絡人／群組備註名稱
      toggleRenameModal(false);
    });
  }

  /* ------------------------------------------------------------------------
     5. 點擊好友「＋」加入好友彈窗與清單動態新增
     [組員對接點 - 組員 3 / 組員 5]
     ------------------------------------------------------------------------ */
  const addFriendBtn = document.getElementById('addFriendBtn');
  const addFriendModal = document.getElementById('addFriendModal');
  const addFriendForm = document.getElementById('addFriendForm');
  const friendNameInput = document.getElementById('friendNameInput');
  const friendIdInput = document.getElementById('friendIdInput');
  const closeAddFriendBtn = document.getElementById('closeAddFriendBtn');
  const cancelAddFriendBtn = document.getElementById('cancelAddFriendBtn');
  const friendList = document.getElementById('friendList');

  const AVATAR_COLORS = ['avatar--teal', 'avatar--amber', 'avatar--rose', 'avatar--self', ''];
  let addedFriendSeq = 1;

  function toggleAddFriendModal(open) {
    if (!addFriendModal) return;
    if (open && addFriendForm) {
      addFriendForm.reset();
      addFriendForm.querySelectorAll('.is-invalid').forEach((el) => el.classList.remove('is-invalid'));
    }
    addFriendModal.classList.toggle('is-open', open);
    addFriendModal.setAttribute('aria-hidden', String(!open));
    // 【蔡勁宏｜後端整合】正式模式依真實 SJ-ID 邀請，焦點移至 ID；mock 保留姓名輸入。
    if (open && live && friendIdInput) friendIdInput.focus();
    else if (open && friendNameInput) friendNameInput.focus();
  }

  if (addFriendBtn) addFriendBtn.addEventListener('click', () => toggleAddFriendModal(true));
  if (closeAddFriendBtn) closeAddFriendBtn.addEventListener('click', () => toggleAddFriendModal(false));
  if (cancelAddFriendBtn) cancelAddFriendBtn.addEventListener('click', () => toggleAddFriendModal(false));

  if (addFriendModal) {
    addFriendModal.addEventListener('click', (event) => {
      if (event.target.hasAttribute('data-friend-modal-close')) {
        toggleAddFriendModal(false);
      }
    });
  }

  if (friendNameInput) {
    friendNameInput.addEventListener('input', () => {
      friendNameInput.classList.remove('is-invalid');
      const field = friendNameInput.closest('.form-field');
      if (field) field.classList.remove('is-invalid');
    });
  }

  if (addFriendForm && friendList) {
    addFriendForm.addEventListener('submit', (event) => {
      event.preventDefault();
      // 【蔡勁宏｜後端整合】好友新增改為送邀請，對方接受前不建關係，也不產生 u-custom 假帳號。
      if (live) {
        live.formAction(addFriendForm, async () => {
          const targetId = friendIdInput.value.trim().replace(/^@/, '').toUpperCase();
          if (!targetId) throw new Error('請輸入對方的 SJ- 使用者 ID。');
          await live.request('POST', '/invitations', { targetId });
          await refreshLiveView(); toggleAddFriendModal(false);
          showToast({ title: '好友邀請已送出', message: '對方接受後才會加入好友清單。' });
        });
        return;
      }
      const rawName = friendNameInput ? friendNameInput.value.trim() : '';
      if (!rawName) {
        if (friendNameInput) {
          friendNameInput.classList.add('is-invalid');
          const field = friendNameInput.closest('.form-field');
          if (field) field.classList.add('is-invalid');
          friendNameInput.focus();
        }
        return;
      }

      const rawId = friendIdInput ? friendIdInput.value.trim() : '';
      const handle = rawId ? (rawId.startsWith('@') ? rawId : `@${rawId}`) : `@user_new_${addedFriendSeq}`;
      const targetId = `u-custom-${addedFriendSeq}`;
      const avatarColor = AVATAR_COLORS[addedFriendSeq % AVATAR_COLORS.length];

      MOCK_SCHEDULES[targetId] = createDynamicFriendSchedule(addedFriendSeq + 3);
      addedFriendSeq += 1;

      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sidebar-item';
      btn.dataset.viewType = 'person';
      btn.dataset.targetId = targetId;

      const avatar = document.createElement('span');
      avatar.className = `avatar${avatarColor ? ` ${avatarColor}` : ''}`;
      avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = rawName.charAt(0).toUpperCase();

      const info = document.createElement('span');
      info.className = 'sidebar-item__info';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'sidebar-item__name';
      nameSpan.textContent = rawName;

      const metaSpan = document.createElement('span');
      metaSpan.className = 'sidebar-item__meta';
      metaSpan.textContent = handle;

      info.append(nameSpan, metaSpan);
      btn.append(avatar, info);
      li.appendChild(btn);
      friendList.appendChild(li);

      friendList.scrollTop = friendList.scrollHeight;
      toggleAddFriendModal(false);
    });
  }

  // 啟用左側「個人好友」與「群組時間表」長按拖曳排序（順序插入，非兩者交換）
  // 【蔡勁宏｜後端整合】正式模式停用尚無順序 API 的拖曳排序，避免誤以為已保存；mock 功能保留。
  if (!live) {
    initLongPressReorder(friendList);
    initLongPressReorder(groupList);
  }

  /* ------------------------------------------------------------------------
     5.2 左側欄快速搜尋（即時篩選好友與群組名稱／ID）
     ------------------------------------------------------------------------ */
  const sidebarSearchInput = document.getElementById('sidebarSearchInput');
  const sidebarSearchClearBtn = document.getElementById('sidebarSearchClearBtn');
  const sidebarSearchEmpty = document.getElementById('sidebarSearchEmpty');

  function applySidebarSearch() {
    if (!sidebarSearchInput) return;
    const keyword = sidebarSearchInput.value.trim().toLowerCase();
    if (sidebarSearchClearBtn) sidebarSearchClearBtn.hidden = keyword.length === 0;

    let totalVisible = 0;
    [friendList, groupList].forEach((listEl) => {
      if (!listEl) return;
      const items = listEl.querySelectorAll('li');
      items.forEach((li) => {
        const name = (li.querySelector('.sidebar-item__name')?.textContent || '').toLowerCase();
        const meta = (li.querySelector('.sidebar-item__meta')?.textContent || '').toLowerCase();
        const matched = !keyword || name.includes(keyword) || meta.includes(keyword);
        li.hidden = !matched;
        if (matched) totalVisible += 1;
      });
    });

    if (sidebarSearchEmpty) {
      sidebarSearchEmpty.hidden = !keyword || totalVisible > 0;
    }
  }

  if (sidebarSearchInput) {
    sidebarSearchInput.addEventListener('input', applySidebarSearch);
  }

  if (sidebarSearchClearBtn && sidebarSearchInput) {
    sidebarSearchClearBtn.addEventListener('click', () => {
      sidebarSearchInput.value = '';
      applySidebarSearch();
      sidebarSearchInput.focus();
    });
  }

  /* ------------------------------------------------------------------------
     5.5 群組挑選好友加入＋發送入群邀請通知（對方同意後即時加入群組）
     [組員對接點 - 組員 2 / 組員 3 / 組員 5]
     ------------------------------------------------------------------------ */
  const createGroupBtn = document.getElementById('createGroupBtn');
  const inviteToGroupBtn = document.getElementById('inviteToGroupBtn');
  const groupInviteModal = document.getElementById('groupInviteModal');
  const groupInviteModalTitle = document.getElementById('groupInviteModalTitle');
  const groupInviteForm = document.getElementById('groupInviteForm');
  const groupNameField = document.getElementById('groupNameField');
  const groupNameInput = document.getElementById('groupNameInput');
  const groupTargetSummaryField = document.getElementById('groupTargetSummaryField');
  const groupInviteTargetName = document.getElementById('groupInviteTargetName');
  const groupFriendPickerField = document.getElementById('groupFriendPickerField');
  const groupFriendPickerList = document.getElementById('groupFriendPickerList');
  const groupFriendPickerError = document.getElementById('groupFriendPickerError');
  const closeGroupInviteBtn = document.getElementById('closeGroupInviteBtn');
  const cancelGroupInviteBtn = document.getElementById('cancelGroupInviteBtn');
  const submitGroupInviteBtn = document.getElementById('submitGroupInviteBtn');

  let groupModalMode = 'invite'; // 'invite' | 'create'
  let groupModalTargetId = '';
  let groupModalTargetName = '';
  let createdGroupSeq = 1;
  let groupInviteSeq = 1;

  function getCurrentFriendsFromSidebar() {
    if (!friendList) return [];
    const items = friendList.querySelectorAll('.sidebar-item[data-view-type="person"]');
    return Array.from(items).map((btn) => {
      const id = btn.dataset.targetId || '';
      const nameEl = btn.querySelector('.sidebar-item__name');
      const metaEl = btn.querySelector('.sidebar-item__meta');
      const avatarEl = btn.querySelector('.avatar');
      let avatarClass = '';
      if (avatarEl) {
        const colorCls = Array.from(avatarEl.classList).find((c) => c.startsWith('avatar--'));
        if (colorCls) avatarClass = colorCls;
      }
      return {
        id,
        name: nameEl ? nameEl.textContent.trim() : id,
        handle: metaEl ? metaEl.textContent.trim() : '',
        avatarClass
      };
    });
  }

  function createDynamicGroupSchedule(groupId, seedNum) {
    return {
      mode: 'group',
      defaultSelected: [],
      getSlot(dayIdx, timeStr, weekOffset) {
        const mins = toMinutes(timeStr);
        if (mins < 540 || mins >= 1320) return { state: 'busy', label: '忙碌時段' };
        const members = GROUP_MEMBERS[groupId] || [];
        const otherMembers = members.filter((m) => m.id !== 'u-a');
        const hash = (dayIdx * 3 + Math.floor(mins / 60) + seedNum * 5 + Math.abs(weekOffset)) % 6;
        if (hash === 0 && otherMembers.length > 0) {
          return { state: 'partial', unavailable: [otherMembers[0]] };
        }
        if (hash === 2 && otherMembers.length > 1) {
          return { state: 'partial', unavailable: [otherMembers[1]] };
        }
        if (hash === 4) return { state: 'busy', label: '忙碌時段' };
        return { state: 'available', label: '全員可約' };
      }
    };
  }

  function renderFriendPickerOptions(existingMemberIds) {
    if (!groupFriendPickerList) return;
    const friends = getCurrentFriendsFromSidebar();
    groupFriendPickerList.innerHTML = '';

    if (friends.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'friend-picker__empty';
      empty.textContent = '目前尚無好友，請先點擊左側「個人好友 ＋」新增好友。';
      groupFriendPickerList.appendChild(empty);
      return;
    }

    friends.forEach((friend) => {
      const alreadyIn = existingMemberIds.has(friend.id);
      const label = document.createElement('label');
      label.className = `friend-picker__option${alreadyIn ? ' is-disabled' : ''}`;

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'friend-picker__checkbox';
      checkbox.name = 'inviteFriend';
      checkbox.value = friend.id;
      checkbox.dataset.friendName = friend.name;
      checkbox.dataset.friendHandle = friend.handle;
      checkbox.dataset.friendAvatarClass = friend.avatarClass;
      if (alreadyIn) {
        checkbox.checked = true;
        checkbox.disabled = true;
      }

      const av = document.createElement('span');
      av.className = `avatar${friend.avatarClass ? ` ${friend.avatarClass}` : ''}`;
      av.setAttribute('aria-hidden', 'true');
      av.textContent = friend.name.charAt(0).toUpperCase();

      const info = document.createElement('span');
      info.className = 'friend-picker__info';

      const nameEl = document.createElement('span');
      nameEl.className = 'friend-picker__name';
      nameEl.textContent = friend.name;

      const metaEl = document.createElement('span');
      metaEl.className = 'friend-picker__meta';
      metaEl.textContent = friend.handle || '個人好友';

      info.append(nameEl, metaEl);
      label.append(checkbox, av, info);

      if (alreadyIn) {
        const tag = document.createElement('span');
        tag.className = 'friend-picker__tag';
        tag.textContent = '已在群組';
        label.appendChild(tag);
      }

      groupFriendPickerList.appendChild(label);
    });
  }

  function toggleGroupInviteModal(open) {
    if (!groupInviteModal) return;
    groupInviteModal.classList.toggle('is-open', open);
    groupInviteModal.setAttribute('aria-hidden', String(!open));
    if (open) {
      if (groupModalMode === 'create' && groupNameInput) groupNameInput.focus();
    }
  }

  function openGroupInviteModal(mode, groupId, groupName) {
    if (!groupInviteModal) return;
    groupModalMode = mode;
    groupModalTargetId = groupId || '';
    groupModalTargetName = groupName || '';

    if (groupInviteForm) {
      groupInviteForm.reset();
      groupInviteForm.querySelectorAll('.is-invalid').forEach((el) => el.classList.remove('is-invalid'));
    }

    if (mode === 'create') {
      if (groupInviteModalTitle) groupInviteModalTitle.textContent = '建立群組並邀請好友';
      if (groupNameField) groupNameField.hidden = false;
      if (groupTargetSummaryField) groupTargetSummaryField.hidden = true;
      if (submitGroupInviteBtn) submitGroupInviteBtn.textContent = '建立並發送邀請';
      renderFriendPickerOptions(new Set());
    } else {
      if (groupInviteModalTitle) groupInviteModalTitle.textContent = '邀請好友加入群組';
      if (groupNameField) groupNameField.hidden = true;
      if (groupTargetSummaryField) groupTargetSummaryField.hidden = false;
      if (groupInviteTargetName) groupInviteTargetName.textContent = groupModalTargetName;
      if (submitGroupInviteBtn) submitGroupInviteBtn.textContent = '發送入群邀請';
      const existing = new Set((GROUP_MEMBERS[groupModalTargetId] || []).map((m) => m.id));
      renderFriendPickerOptions(existing);
    }

    toggleGroupInviteModal(true);
  }

  if (createGroupBtn) {
    createGroupBtn.addEventListener('click', () => {
      openGroupInviteModal('create', '', '');
    });
  }

  if (inviteToGroupBtn) {
    inviteToGroupBtn.addEventListener('click', () => {
      const activeGroupBtn = groupList
        ? groupList.querySelector(`.sidebar-item[data-target-id="${currentTargetId}"]`)
        : null;
      const nameEl = activeGroupBtn ? activeGroupBtn.querySelector('.sidebar-item__name') : null;
      const gName = nameEl ? nameEl.textContent.trim() : (activeTargetName ? activeTargetName.textContent.trim() : '群組');
      openGroupInviteModal('invite', currentTargetId, gName);
    });
  }

  if (closeGroupInviteBtn) closeGroupInviteBtn.addEventListener('click', () => toggleGroupInviteModal(false));
  if (cancelGroupInviteBtn) cancelGroupInviteBtn.addEventListener('click', () => toggleGroupInviteModal(false));

  if (groupInviteModal) {
    groupInviteModal.addEventListener('click', (event) => {
      if (event.target.hasAttribute('data-group-modal-close')) {
        toggleGroupInviteModal(false);
      }
    });
  }

  if (groupNameInput) {
    groupNameInput.addEventListener('input', () => {
      groupNameInput.classList.remove('is-invalid');
      if (groupNameField) groupNameField.classList.remove('is-invalid');
    });
  }

  if (groupFriendPickerList) {
    groupFriendPickerList.addEventListener('change', () => {
      if (groupFriendPickerField) groupFriendPickerField.classList.remove('is-invalid');
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function appendGroupInviteNotifications(groupId, groupName, friendsToInvite) {
    const tabSent = document.getElementById('tabPanelSent');
    const tabReceived = document.getElementById('tabPanelReceived');
    const safeGroupName = escapeHtml(groupName);
    const safeGroupInitial = escapeHtml(groupName.charAt(0).toUpperCase());

    friendsToInvite.forEach((friend) => {
      const reqId = `grp-inv-${groupInviteSeq}`;
      const sentId = `grp-sent-${groupInviteSeq}`;
      const safeFriendName = escapeHtml(friend.name);
      const safeFriendInitial = escapeHtml(friend.name.charAt(0).toUpperCase());
      groupInviteSeq += 1;

      // 1. 加入「發出的預約 / 通知」清單
      if (tabSent) {
        const sentCard = document.createElement('article');
        sentCard.className = 'request-card';
        sentCard.dataset.requestId = sentId;
        sentCard.dataset.requestType = 'group-invite';
        sentCard.innerHTML = `
          <div class="request-card__top">
            <div class="request-card__sender">
              <span class="avatar${friend.avatarClass ? ` ${friend.avatarClass}` : ''}" aria-hidden="true">${safeFriendInitial}</span>
              <div class="request-card__sender-info">
                <span class="request-card__name">${safeFriendName}</span>
                <span class="request-card__meta">群組邀請 · 剛剛</span>
              </div>
            </div>
            <span class="request-card__badge badge-pending">待確認</span>
          </div>
          <p class="request-card__subject">邀請加入群組「${safeGroupName}」</p>
          <p class="request-card__note">已發送入群邀請給 ${safeFriendName}，等待對方點擊同意後加入群組。</p>
        `;
        tabSent.prepend(sentCard);
      }

      // 2. 同步加入「收到的預約 / 通知」以便前端單機即時模擬對方同意入群
      if (tabReceived) {
        const recvCard = document.createElement('article');
        recvCard.className = 'request-card';
        recvCard.dataset.requestId = reqId;
        recvCard.dataset.requestType = 'group-invite';
        recvCard.dataset.groupId = groupId;
        recvCard.dataset.groupName = groupName;
        recvCard.dataset.memberId = friend.id;
        recvCard.dataset.memberName = friend.name;
        recvCard.dataset.memberAvatarClass = friend.avatarClass;
        recvCard.dataset.sentRequestId = sentId;
        recvCard.innerHTML = `
          <div class="request-card__top">
            <div class="request-card__sender">
              <span class="avatar avatar--group" aria-hidden="true">${safeGroupInitial}</span>
              <div class="request-card__sender-info">
                <span class="request-card__name">${safeGroupName}</span>
                <span class="request-card__meta">群組入群邀請（對象：${safeFriendName}）· 剛剛</span>
              </div>
            </div>
            <span class="request-card__badge badge-pending">待確認</span>
          </div>
          <p class="request-card__subject">邀請 ${safeFriendName} 加入「${safeGroupName}」</p>
          <p class="request-card__note">對方收到此通知後點擊「同意加入」，即會自動加入「${safeGroupName}」成員清單。</p>
          <div class="request-card__actions">
            <button type="button" class="btn btn-accept" data-action="accept">同意加入</button>
            <button type="button" class="btn btn-reject" data-action="reject">拒絕</button>
          </div>
        `;
        tabReceived.prepend(recvCard);
      }
    });

    updatePendingBadges();
    applyDrawerFilter();
    // 右下角彈出 Toast 輕提示，提醒有新的群組入群邀請通知
    const invitedNames = friendsToInvite.map((f) => f.name).join('、');
    showToast({
      title: '收到新的群組邀請通知',
      message: `已邀請 ${invitedNames} 加入「${groupName}」，可前往通知抽屜確認。`,
      actionText: '查看通知',
      onAction: () => {
        const receivedTab = document.querySelector('.drawer-tab[data-tab="received"]');
        if (receivedTab) receivedTab.click();
        toggleDrawer(true);
      }
    });
    // 自動切換至「收到的預約」頁籤並展開通知抽屜，方便立即確認與同意入群
    const receivedTab = document.querySelector('.drawer-tab[data-tab="received"]');
    if (receivedTab) receivedTab.click();
    toggleDrawer(true);
  }

  if (groupInviteForm) {
    groupInviteForm.addEventListener('submit', (event) => {
      event.preventDefault();
      // 【蔡勁宏｜後端整合】先建真實群組，再逐位發邀請；部分失敗保留 group ID 及未送出選項供重試。
      if (live) {
        live.formAction(groupInviteForm, async () => {
          let groupId = groupModalTargetId;
          if (groupModalMode === 'create') {
            const group = await live.request('POST', '/groups', { name: groupNameInput.value.trim() });
            groupId = group.id;
            // 建組成功後若部分邀請失敗，重試只補邀請，避免建立第二個群組。
            groupModalMode = 'invite'; groupModalTargetId = groupId; groupModalTargetName = group.name;
            groupNameField.hidden = true;
          }
          const selected = [...groupFriendPickerList.querySelectorAll('input[name="inviteFriend"]:checked:not(:disabled)')];
          for (const checkbox of selected) {
            await live.request('POST', '/invitations', { targetId: checkbox.value, groupId });
            checkbox.checked = false;
          }
          await refreshLiveView(); toggleGroupInviteModal(false);
          showToast({ title: '群組已更新', message: '受邀好友接受後會加入成員清單。' });
        });
        return;
      }
      let isValid = true;

      let targetGroupId = groupModalTargetId;
      let targetGroupName = groupModalTargetName;

      if (groupModalMode === 'create') {
        const rawGroupName = groupNameInput ? groupNameInput.value.trim() : '';
        if (!rawGroupName) {
          isValid = false;
          if (groupNameInput) groupNameInput.classList.add('is-invalid');
          if (groupNameField) groupNameField.classList.add('is-invalid');
          if (groupNameInput) groupNameInput.focus();
        } else {
          targetGroupName = rawGroupName;
        }
      }

      const checkedBoxes = groupFriendPickerList
        ? Array.from(groupFriendPickerList.querySelectorAll('input[name="inviteFriend"]:checked:not(:disabled)'))
        : [];

      if (checkedBoxes.length === 0) {
        isValid = false;
        if (groupFriendPickerError) {
          groupFriendPickerError.textContent =
            groupModalMode === 'invite' ? '請至少勾選一位尚未加入群組的好友' : '請至少勾選一位要邀請的好友';
        }
        if (groupFriendPickerField) groupFriendPickerField.classList.add('is-invalid');
      }

      if (!isValid) return;

      const selectedFriends = checkedBoxes.map((cb) => ({
        id: cb.value,
        name: cb.dataset.friendName || cb.value,
        handle: cb.dataset.friendHandle || '',
        avatarClass: cb.dataset.friendAvatarClass || ''
      }));

      if (groupModalMode === 'create' && groupList) {
        targetGroupId = `g-custom-${createdGroupSeq}`;
        GROUP_MEMBERS[targetGroupId] = [{ id: 'u-a', name: 'A', avatarClass: '' }];
        MOCK_SCHEDULES[targetGroupId] = createDynamicGroupSchedule(targetGroupId, createdGroupSeq + 2);
        createdGroupSeq += 1;

        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sidebar-item';
        btn.dataset.viewType = 'group';
        btn.dataset.targetId = targetGroupId;

        const avatar = document.createElement('span');
        avatar.className = 'avatar avatar--group';
        avatar.setAttribute('aria-hidden', 'true');
        avatar.textContent = targetGroupName.charAt(0).toUpperCase();

        const info = document.createElement('span');
        info.className = 'sidebar-item__info';

        const nameSpan = document.createElement('span');
        nameSpan.className = 'sidebar-item__name';
        nameSpan.textContent = targetGroupName;

        const metaSpan = document.createElement('span');
        metaSpan.className = 'sidebar-item__meta';
        metaSpan.textContent = '1 位成員 · 共同空檔';

        info.append(nameSpan, metaSpan);
        btn.append(avatar, info);
        li.appendChild(btn);
        groupList.appendChild(li);

        activateSidebarItem(btn);
      }

      // TODO [組員 2 / 組員 3 / 組員 5]：呼叫後端 API 送出群組邀請通知
      appendGroupInviteNotifications(targetGroupId, targetGroupName, selectedFriends);
      toggleGroupInviteModal(false);
    });
  }

  /* ------------------------------------------------------------------------
     6. 預約彈窗、多選時段帶入與表單驗證、通知抽屜開關鉤子
     [組員對接點 - 組員 2：預約 / 通知功能]
     ------------------------------------------------------------------------ */
  const bookingModal = document.getElementById('bookingModal');
  const bookingForm = document.getElementById('bookingForm');
  const bookingTargetDisplay = document.getElementById('bookingTargetDisplay');
  const bookingSlotsList = document.getElementById('bookingSlotsList');
  const bookingTitleInput = document.getElementById('bookingTitle');
  const bookingContactInput = document.getElementById('bookingContact');
  const bookingNoteInput = document.getElementById('bookingNote');
  const submitBookingBtn = document.getElementById('submitBookingBtn');
  const bookingFormFeedback = document.getElementById('bookingFormFeedback');
  const closeModalBtn = document.getElementById('closeModalBtn');
  const cancelBookingBtn = document.getElementById('cancelBookingBtn');
  const openDrawerBtn = document.getElementById('openDrawerBtn');
  const closeDrawerBtn = document.getElementById('closeDrawerBtn');
  const notificationDrawer = document.getElementById('notificationDrawer');

  function clearFormValidation() {
    if (!bookingForm) return;
    bookingForm.querySelectorAll('.is-invalid').forEach((el) => el.classList.remove('is-invalid'));
    if (bookingFormFeedback) {
      bookingFormFeedback.textContent = '';
      bookingFormFeedback.classList.remove('is-success', 'is-error');
    }
  }

  // [組員 2] 表單層級訊息：kind 為 'success' / 'error'，空字串則清除
  function setBookingFeedback(text, kind) {
    if (!bookingFormFeedback) return;
    bookingFormFeedback.textContent = text;
    bookingFormFeedback.classList.toggle('is-success', kind === 'success');
    bookingFormFeedback.classList.toggle('is-error', kind === 'error');
  }

  // [組員 2] 取得目前左側選中的預約對象（個人或群組）
  function getCurrentBookingTarget() {
    const item = appSidebar ? appSidebar.querySelector('.sidebar-item.is-active') : null;
    const avatarEl = item ? item.querySelector('.avatar') : null;
    const avatarClass = avatarEl
      ? Array.from(avatarEl.classList).filter((c) => c !== 'avatar').join(' ')
      : '';
    const isGroup = item ? item.dataset.viewType === 'group' : String(currentTargetId).startsWith('g-');
    return {
      type: isGroup ? 'group' : 'user',
      id: currentTargetId,
      name: activeTargetName ? activeTargetName.textContent.trim() : currentTargetId,
      avatarClass
    };
  }

  function populateBookingModal() {
    if (bookingTargetDisplay && activeTargetName) {
      bookingTargetDisplay.textContent = activeTargetName.textContent.trim();
    }
    if (bookingSlotsList) {
      bookingSlotsList.innerHTML = '';
      const mergedRanges = mergeConsecutiveSlots(getSortedSelectedKeys());
      mergedRanges.forEach((r) => {
        const chip = document.createElement('span');
        chip.className = 'slot-chip';
        chip.textContent = `${r.date} ${r.start}–${r.end}（${r.hoursText}）`;
        bookingSlotsList.appendChild(chip);
      });
    }
    clearFormValidation();
  }

  function toggleModal(open) {
    if (!bookingModal) return;
    if (open) populateBookingModal();
    bookingModal.classList.toggle('is-open', open);
    bookingModal.setAttribute('aria-hidden', String(!open));
    if (open && bookingTitleInput) bookingTitleInput.focus();
  }

  function toggleDrawer(open) {
    if (!notificationDrawer) return;
    notificationDrawer.classList.toggle('is-open', open);
    notificationDrawer.setAttribute('aria-hidden', String(!open));
    if (openDrawerBtn) openDrawerBtn.setAttribute('aria-expanded', String(open));
  }

  if (selectionConfirmBtn) {
    selectionConfirmBtn.addEventListener('click', () => {
      if (selectedSlotKeys.size === 0) return;
      toggleModal(true);
    });
  }

  if (closeModalBtn) closeModalBtn.addEventListener('click', () => toggleModal(false));
  if (cancelBookingBtn) cancelBookingBtn.addEventListener('click', () => toggleModal(false));

  if (bookingModal) {
    bookingModal.addEventListener('click', (event) => {
      if (event.target.hasAttribute('data-modal-close')) {
        toggleModal(false);
      }
    });
  }

  [bookingTitleInput, bookingContactInput].forEach((input) => {
    if (!input) return;
    input.addEventListener('input', () => {
      input.classList.remove('is-invalid');
      const field = input.closest('.form-field');
      if (field) field.classList.remove('is-invalid');
    });
  });

  if (bookingForm) {
    bookingForm.addEventListener('submit', (event) => {
      event.preventDefault();
      let isValid = true;

      [bookingTitleInput, bookingContactInput].forEach((input) => {
        if (!input) return;
        const field = input.closest('.form-field');
        const empty = input.value.trim() === '';
        input.classList.toggle('is-invalid', empty);
        if (field) field.classList.toggle('is-invalid', empty);
        if (empty) isValid = false;
      });

      if (!isValid) return;

      if (!window.BookingAPI) {
        setBookingFeedback('預約模組未載入（請確認 index.html 有引入 js/booking-api.js）', 'error');
        return;
      }

      // [組員 2] 送出預約：資料交給 BookingAPI（目前為 mock，串接後改打後端 API）
      const target = getCurrentBookingTarget();
      const payload = {
        targetType: target.type,
        targetId: target.id,
        targetName: target.name,
        targetAvatarClass: target.avatarClass,
        title: bookingTitleInput ? bookingTitleInput.value.trim() : '',
        contact: bookingContactInput ? bookingContactInput.value.trim() : '',
        note: bookingNoteInput ? bookingNoteInput.value.trim() : '',
        slots: getSortedSelectedKeys().map((key) => {
          const [date, time] = key.split('|');
          return { date, time };
        })
      };

      setBookingFeedback('', '');
      if (submitBookingBtn) {
        submitBookingBtn.disabled = true;
        submitBookingBtn.textContent = '送出中…';
      }

      window.BookingAPI.createBooking(payload)
        .then((booking) => {
          upsertBookingCard(booking, 'sent');
          applyDrawerFilter();
          bookingForm.reset();
          selectedSlotKeys.clear();
          toggleModal(false);
          renderCalendar(currentTargetId, currentWeekOffset);
          showToast({
            title: '已送出預約邀請',
            message: `「${booking.title}」已發送給 ${booking.target.name}，等待對方確認。`,
            actionText: '查看通知',
            onAction: () => {
              const sentTab = document.querySelector('.drawer-tab[data-tab="sent"]');
              if (sentTab) sentTab.click();
              toggleDrawer(true);
            }
          });
        })
        .catch((err) => {
          setBookingFeedback(err.message || '送出失敗，請稍後再試', 'error');
        })
        .finally(() => {
          if (submitBookingBtn) {
            submitBookingBtn.disabled = false;
            submitBookingBtn.textContent = '確認送出';
          }
        });
    });
  }

  // 按 Escape 鍵依層級關閉右鍵選單、彈窗、通知抽屜或行動端側邊欄
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (sidebarContextMenu && sidebarContextMenu.classList.contains('is-open')) {
      closeContextMenu();
    } else if (groupInviteModal && groupInviteModal.classList.contains('is-open')) {
      toggleGroupInviteModal(false);
    } else if (renameTargetModal && renameTargetModal.classList.contains('is-open')) {
      toggleRenameModal(false);
    } else if (addFriendModal && addFriendModal.classList.contains('is-open')) {
      toggleAddFriendModal(false);
    } else if (bookingModal && bookingModal.classList.contains('is-open')) {
      toggleModal(false);
    } else if (notificationDrawer && notificationDrawer.classList.contains('is-open')) {
      toggleDrawer(false);
    } else if (appSidebar && appSidebar.classList.contains('is-open')) {
      toggleSidebarDrawer(false);
    }
  });

  if (openDrawerBtn) {
    openDrawerBtn.addEventListener('click', () => {
      const isOpen = notificationDrawer && notificationDrawer.classList.contains('is-open');
      toggleDrawer(!isOpen);
    });
  }

  if (closeDrawerBtn) closeDrawerBtn.addEventListener('click', () => toggleDrawer(false));

  /* ------------------------------------------------------------------------
     7. 通知抽屜雙頁籤切換與審核卡片（接受 / 拒絕）互動
     [組員對接點 - 組員 2：預約 / 通知功能]
     ------------------------------------------------------------------------ */
  const drawerTabs = document.querySelectorAll('.drawer-tab');
  const drawerPanels = document.querySelectorAll('.drawer-panel');
  const drawerFilterPills = document.querySelectorAll('.drawer-filter-pill');
  const tabPanelReceived = document.getElementById('tabPanelReceived');
  const headerPendingBadge = document.getElementById('headerPendingBadge');
  const receivedPendingCount = document.getElementById('receivedPendingCount');

  let currentDrawerFilter = 'all';

  function applyDrawerFilter() {
    drawerPanels.forEach((panel) => {
      const cards = panel.querySelectorAll('.request-card');
      let visibleCount = 0;

      cards.forEach((card) => {
        const cardType = card.dataset.requestType || 'booking';
        const match = currentDrawerFilter === 'all' || cardType === currentDrawerFilter;
        card.hidden = !match;
        if (match) visibleCount += 1;
      });

      let emptyEl = panel.querySelector('.drawer-empty');
      if (visibleCount === 0) {
        if (!emptyEl) {
          emptyEl = document.createElement('p');
          emptyEl.className = 'drawer-empty';
          emptyEl.textContent = '此分類目前沒有通知';
          panel.appendChild(emptyEl);
        }
        emptyEl.hidden = false;
      } else if (emptyEl) {
        emptyEl.hidden = true;
      }
    });
  }

  drawerFilterPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      currentDrawerFilter = pill.dataset.filterType || 'all';
      drawerFilterPills.forEach((btn) => {
        const active = btn === pill;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      applyDrawerFilter();
    });
  });

  function updatePendingBadges() {
    if (!tabPanelReceived) return;
    const pendingCount = tabPanelReceived.querySelectorAll('.request-card:not(.is-processed) .badge-pending').length;
    if (headerPendingBadge) headerPendingBadge.textContent = String(pendingCount);
    if (receivedPendingCount) receivedPendingCount.textContent = String(pendingCount);
  }

  drawerTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const targetTab = tab.dataset.tab;
      drawerTabs.forEach((btn) => {
        const active = btn === tab;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', String(active));
      });
      drawerPanels.forEach((panel) => {
        panel.classList.toggle('is-active', panel.dataset.tabPanel === targetTab);
      });
      applyDrawerFilter();
    });
  });

  if (tabPanelReceived) {
    function applyReviewResult(card, action) {
    const badge = card.querySelector('.request-card__badge');

    if (badge) {
      badge.classList.remove('badge-pending', 'badge-accepted', 'badge-rejected');
      if (action === 'accept') {
        badge.classList.add('badge-accepted');
        badge.textContent = '已接受';
      } else if (action === 'reject') {
        badge.classList.add('badge-rejected');
        badge.textContent = '已拒絕';
      }
    }

    card.classList.add('is-processed');
    card.querySelectorAll('[data-action]').forEach((btn) => {
      btn.disabled = true;
    });

    // 若為群組入群邀請，點擊「同意加入」後將該好友正式加入對應群組並同步更新介面
    if (card.dataset.requestType === 'group-invite') {
      const groupId = card.dataset.groupId;
      const memberId = card.dataset.memberId;
      const memberName = card.dataset.memberName || memberId;
      const memberAvatarClass = card.dataset.memberAvatarClass || '';
      const sentRequestId = card.dataset.sentRequestId;

      if (action === 'accept' && groupId && memberId) {
        if (!GROUP_MEMBERS[groupId]) {
          GROUP_MEMBERS[groupId] = [{ id: 'u-a', name: 'A', avatarClass: '' }];
        }
        const exists = GROUP_MEMBERS[groupId].some((m) => m.id === memberId);
        if (!exists) {
          GROUP_MEMBERS[groupId].push({
            id: memberId,
            name: memberName,
            avatarClass: memberAvatarClass
          });
        }
        syncGroupSidebarMeta(groupId);
        if (currentTargetId === groupId) {
          renderGroupMembersBar(groupId);
          renderCalendar(currentTargetId, currentWeekOffset);
        }
      }

      // 同步更新「發出的預約 / 通知」對應卡片的狀態標籤
      if (sentRequestId) {
        const sentCard = document.querySelector(`#tabPanelSent .request-card[data-request-id="${sentRequestId}"]`);
        const sentBadge = sentCard ? sentCard.querySelector('.request-card__badge') : null;
        if (sentBadge) {
          sentBadge.classList.remove('badge-pending', 'badge-accepted', 'badge-rejected');
          if (action === 'accept') {
            sentBadge.classList.add('badge-accepted');
            sentBadge.textContent = '已接受';
          } else if (action === 'reject') {
            sentBadge.classList.add('badge-rejected');
            sentBadge.textContent = '已拒絕';
          }
        }
      }
    }
      updatePendingBadges();
    }

    tabPanelReceived.addEventListener('click', (event) => {
      const actionBtn = event.target.closest('[data-action]');
      if (!actionBtn) return;

      const card = actionBtn.closest('.request-card');
      if (!card || card.classList.contains('is-processed')) return;

      const action = actionBtn.dataset.action;

      // 【蔡勁宏｜後端整合】好友／入群邀請呼叫 invitations API，不讓原單機模擬代替對方加入。
      if (live && card.dataset.requestType !== 'booking') {
        if (card.dataset.pending === 'true') return;
        card.dataset.pending = 'true';
        card.querySelectorAll('[data-action]').forEach(button => { button.disabled = true; });
        live.request('PATCH', `/invitations/${encodeURIComponent(card.dataset.requestId)}`, { action })
          .then(refreshLiveView)
          .catch(error => {
            showToast({ title: '回覆失敗', message: error.message });
            card.querySelectorAll('[data-action]').forEach(button => { button.disabled = false; });
          }).finally(() => { delete card.dataset.pending; });
        return;
      }

      // [組員 2] 預約申請：先呼叫 API，成功後才更新卡片與行事曆；失敗則恢復按鈕
      if ((card.dataset.requestType || 'booking') === 'booking' && window.BookingAPI) {
        if (card.dataset.pending === 'true') return;
        card.dataset.pending = 'true';
        const buttons = card.querySelectorAll('[data-action]');
        buttons.forEach((btn) => { btn.disabled = true; });

        window.BookingAPI.reviewBooking(card.dataset.requestId, action)
          .then((booking) => {
            // 【蔡勁宏｜後端整合】審核採後端的本人回覆與整體狀態，不把一人接受直接當成群組成立。
            if (live) applyLiveBookingState(card, booking);
            else applyReviewResult(card, action);
            onBookingReviewed(booking);
          })
          .catch((err) => {
            buttons.forEach((btn) => { btn.disabled = false; });
            showToast({ title: '操作失敗', message: err.message || '請稍後再試' });
          })
          .finally(() => {
            delete card.dataset.pending;
          });
        return;
      }

      applyReviewResult(card, action);
    });
  }

  /* ------------------------------------------------------------------------
     7.5 預約資料同步：通知抽屜卡片、行事曆共同預約與新預約提醒
     [組員 2：預約 / 通知功能] 資料一律來自 window.BookingAPI（js/booking-api.js）
     ------------------------------------------------------------------------ */
  const BOOKING_BADGES = {
    pending: { cls: 'badge-pending', text: '待確認' },
    accepted: { cls: 'badge-accepted', text: '已接受' },
    rejected: { cls: 'badge-rejected', text: '已拒絕' }
  };
  const BOOKING_POLL_MS = 30000;

  function formatRelativeTime(isoStr) {
    const diffMin = Math.floor((Date.now() - new Date(isoStr).getTime()) / 60000);
    if (!Number.isFinite(diffMin) || diffMin < 1) return '剛剛';
    if (diffMin < 60) return `${diffMin} 分鐘前`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} 小時前`;
    const diffDay = Math.floor(diffHr / 24);
    return diffDay === 1 ? '昨天' : `${diffDay} 天前`;
  }

  function setCardStatus(card, status) {
    const badgeInfo = BOOKING_BADGES[status] || BOOKING_BADGES.pending;
    const badge = card.querySelector('.request-card__badge');
    if (badge) {
      badge.classList.remove('badge-pending', 'badge-accepted', 'badge-rejected');
      badge.classList.add(badgeInfo.cls);
      badge.textContent = badgeInfo.text;
    }
    if (status !== 'pending') {
      card.classList.add('is-processed');
      card.querySelectorAll('[data-action]').forEach((btn) => { btn.disabled = true; });
    }
  }

  function buildBookingCard(booking, box) {
    const isReceived = box === 'received';
    const who = isReceived ? booking.sender : booking.target;
    const whoName = who.name || who.id;
    const metaPrefix = isReceived
      ? (booking.sender.handle || '預約申請')
      : (booking.target.type === 'group' ? '群組預約' : '個人預約');
    const ranges = mergeConsecutiveSlots(booking.slots.map((s) => `${s.date}|${s.time}`).sort());
    const chips = ranges
      .map((r) => `<span class="slot-chip">${escapeHtml(`${r.date} ${r.start}–${r.end}（${r.hoursText}）`)}</span>`)
      .join('');
    const avatarCls = who.avatarClass ? ` ${escapeHtml(who.avatarClass)}` : '';

    const card = document.createElement('article');
    card.className = 'request-card';
    card.dataset.requestId = booking.id;
    card.dataset.requestType = 'booking';
    card.innerHTML = `
      <div class="request-card__top">
        <div class="request-card__sender">
          <span class="avatar${avatarCls}" aria-hidden="true">${escapeHtml(whoName.charAt(0).toUpperCase())}</span>
          <div class="request-card__sender-info">
            <span class="request-card__name">${escapeHtml(whoName)}</span>
            <span class="request-card__meta">${escapeHtml(metaPrefix)} · ${formatRelativeTime(booking.createdAt)}</span>
          </div>
        </div>
        <span class="request-card__badge badge-pending">待確認</span>
      </div>
      <p class="request-card__subject">${escapeHtml(booking.title)}</p>
      <div class="request-card__slots">${chips}</div>
      ${booking.note ? `<p class="request-card__note">${escapeHtml(booking.note)}</p>` : ''}
      ${isReceived && booking.contact ? `<p class="request-card__note">聯絡方式：${escapeHtml(booking.contact)}</p>` : ''}
      ${isReceived ? `
      <div class="request-card__actions">
        <button type="button" class="btn btn-accept" data-action="accept">接受</button>
        <button type="button" class="btn btn-reject" data-action="reject">拒絕</button>
      </div>` : ''}
    `;
    setCardStatus(card, booking.status);
    // 【蔡勁宏｜後端整合】新卡片補個別回覆、等待文字與按鈕狀態，原卡片版面繼續沿用。
    if (live) applyLiveBookingState(card, booking);
    return card;
  }

  // 卡片已存在就只同步狀態；不存在就新增到清單最上方。回傳 true 代表是新卡片
  function upsertBookingCard(booking, box) {
    const panel = document.getElementById(box === 'received' ? 'tabPanelReceived' : 'tabPanelSent');
    if (!panel) return false;
    // 【蔡勁宏｜後端整合】不同表的 ID 可能相同，需比較類型＋ID，避免邀請被誤替換成預約。
    const existing = Array.from(panel.querySelectorAll('.request-card'))
      .find((el) => (el.dataset.requestType || 'booking') === 'booking' && el.dataset.requestId === booking.id);
    if (existing) {
      // 【蔡勁宏｜後端整合】輪詢重建本人回覆與成員文字；送出中的卡片不替換，避免重複操作。
      if (live) {
        if (existing.dataset.pending !== 'true') existing.replaceWith(buildBookingCard(booking, box));
        return false;
      }
      if (existing.dataset.pending !== 'true') setCardStatus(existing, booking.status);
      return false;
    }
    panel.prepend(buildBookingCard(booking, box));
    return true;
  }

  // 依所有已接受的預約重建行事曆索引；有變動時回傳 true
  function rebuildAcceptedBookingSlots(bookings) {
    const me = window.BookingAPI ? window.BookingAPI.currentUser().id : 'u-a';
    const before = JSON.stringify(Array.from(acceptedBookingSlots.entries()));
    acceptedBookingSlots.clear();
    bookings
      .filter((b) => b.status === 'accepted')
      .forEach((b) => {
        const other = b.sender.id === me ? b.target : b.sender;
        const entry = {
          label: b.title,
          // 【蔡勁宏｜後端整合】共同預約索引包含參與者，群組預約也能出現在成員的個人時間表。
          parties: [b.sender.id, b.target.id, ...(b.participants || []).map(participant => participant.userId)],
          otherName: other.name || other.id
        };
        b.slots.forEach((s) => {
          const key = `${s.date}|${s.time}`;
          if (!acceptedBookingSlots.has(key)) acceptedBookingSlots.set(key, []);
          acceptedBookingSlots.get(key).push(entry);
        });
      });
    return before !== JSON.stringify(Array.from(acceptedBookingSlots.entries()));
  }

  let bookingSyncInFlight = null;

  function syncBookings({ notifyNew = false } = {}) {
    if (!window.BookingAPI) return Promise.resolve();
    if (bookingSyncInFlight) return bookingSyncInFlight;
    // 【蔡勁宏｜後端整合】正式同步同時查預約、好友群組、忙碌與邀請，共用 in-flight Promise 避免輪詢重疊。
    bookingSyncInFlight = Promise.all([
      window.BookingAPI.listBookings('received'),
      window.BookingAPI.listBookings('sent'),
      live ? live.refresh(currentWeekOffset) : Promise.resolve(),
      live ? Promise.all([live.request('GET', '/invitations?box=received'), live.request('GET', '/invitations?box=sent')]) : Promise.resolve(null)
    ])
      .then(([received, sent, _, invitations]) => {
        // 【蔡勁宏｜後端整合】用真實資料更新側欄與邀請，不保留原 HTML 的示範卡片。
        if (live) { syncLiveModel(); renderLiveInvitations(invitations); }
        const newIncoming = [];
        // 清單是新的在前；從舊到新 prepend，最新的才會在最上面
        received.slice().reverse().forEach((b) => {
          if (upsertBookingCard(b, 'received') && b.status === 'pending') newIncoming.push(b);
        });
        sent.slice().reverse().forEach((b) => upsertBookingCard(b, 'sent'));

        // 【蔡勁宏｜後端整合】正式模式即使預約未變，也要重畫最新個人行程與忙碌資料。
        if (rebuildAcceptedBookingSlots(received.concat(sent)) || live) {
          renderCalendar(currentTargetId, currentWeekOffset);
        }
        updatePendingBadges();
        applyDrawerFilter();

        if (notifyNew && window.ShijianUI) {
          newIncoming.forEach((b) => {
            window.ShijianUI.notifyInvite({
              sender: b.sender.name,
              subject: `想預約「${b.title}」`,
              type: 'booking'
            });
          });
        }
      })
      .catch((err) => {
        // 【蔡勁宏｜後端整合】顯示同步錯誤並保留拒絕狀態供呼叫端處理，不偷偷回退 mock。
        if (live) {
          showToast({ title: '同步失敗', message: err.message });
          throw err;
        }
        console.warn('[預約] 同步失敗：', err.message);
      })
      .finally(() => {
        bookingSyncInFlight = null;
      });
    return bookingSyncInFlight;
  }

  // 審核成功後：更新行事曆並提示
  // 【蔡勁宏｜後端整合】正式審核區分 pending／accepted／rejected，本人接受但他人未回覆時顯示等待。
  function onBookingReviewed(booking) {
    if (live) {
      refreshLiveView().catch(() => {});
      showToast({
        title: booking.status === 'pending' ? '已回覆，等待其他成員' : (booking.status === 'accepted' ? '預約已成立' : '預約已拒絕'),
        message: booking.status === 'pending' ? '全員接受後才會加入共同預約。' : `「${booking.title}」狀態已更新。`
      });
      return;
    }
    if (booking.status === 'accepted') {
      syncBookings();
      showToast({
        title: '已接受預約',
        message: `「${booking.title}」已加入雙方行事曆（共同預約）。`
      });
    } else {
      showToast({
        title: '已拒絕預約',
        message: `已通知 ${booking.sender.name} 此時段無法赴約。`
      });
    }
  }

  // 預留對外 UI 通知 API（供組員 2／5 收到即時邀請推播時呼叫右下角 Toast）
  window.ShijianUI = {
    showToast,
    notifyInvite({ sender = '好友', subject = '向你發送了一則新邀請', type = 'booking' } = {}) {
      const titleMap = {
        booking: '收到新的預約邀請',
        'group-invite': '收到新的群組邀請',
        'friend-invite': '收到新的好友邀請'
      };
      showToast({
        title: titleMap[type] || '收到新邀請',
        message: `${sender}：${subject}`,
        actionText: '立即查看',
        onAction: () => {
          const receivedTab = document.querySelector('.drawer-tab[data-tab="received"]');
          if (receivedTab) receivedTab.click();
          toggleDrawer(true);
        }
      });
    }
  };

  // 蔡勁宏：正式資料同步鉤子。資料請求與日期換算集中於 backend/static/client.js。
  // 【蔡勁宏｜後端整合】本函式到 renderLiveInvitations 結束均為新增對接輔助區；將真實名單轉成原 UI 資料形狀。
  function syncLiveModel() {
    if (!live) return;
    Object.keys(MOCK_SCHEDULES).forEach(key => delete MOCK_SCHEDULES[key]);
    Object.keys(GROUP_MEMBERS).forEach(key => delete GROUP_MEMBERS[key]);
    function schedule(id, mode) {
      MOCK_SCHEDULES[id] = { mode, defaultSelected: [], getSlot(day, clock, offset) {
        return live.slotInfo(id, getWeekDays(offset)[day].date, clock, offset);
      } };
    }
    schedule('self', 'self');
    live.friends.forEach(friend => schedule(friend.id, 'person'));
    live.groups.forEach(group => { GROUP_MEMBERS[group.id] = group.members; schedule(group.id, 'group'); });
    if (!MOCK_SCHEDULES[currentTargetId]) { currentTargetId = 'self'; selectedSlotKeys.clear(); }
    function fill(list, items, type) {
      list.replaceChildren();
      if (!items.length) {
        const empty = document.createElement('li'); empty.className = 'live-empty';
        empty.textContent = type === 'person' ? '尚無好友，請使用 ID 發送邀請。' : '尚未加入群組。';
        list.appendChild(empty);
      }
      items.forEach(item => {
        const li = document.createElement('li'); const button = document.createElement('button');
        button.type = 'button'; button.className = 'sidebar-item'; button.dataset.viewType = type; button.dataset.targetId = item.id;
        const avatar = document.createElement('span'); avatar.className = type === 'group' ? 'avatar avatar--group' : 'avatar';
        avatar.textContent = item.name.charAt(0); avatar.setAttribute('aria-hidden', 'true');
        const info = document.createElement('span'); info.className = 'sidebar-item__info';
        const name = document.createElement('span'); name.className = 'sidebar-item__name'; name.textContent = item.name;
        const meta = document.createElement('span'); meta.className = 'sidebar-item__meta';
        meta.textContent = type === 'group' ? `${item.memberCount} 位成員 · 共同空檔` : item.id;
        info.append(name, meta); button.append(avatar, info); li.appendChild(button); list.appendChild(li);
      });
    }
    fill(friendList, live.friends, 'person'); fill(groupList, live.groups, 'group');
    appSidebar.querySelectorAll('.sidebar-item').forEach(button => {
      const active = button.dataset.targetId === currentTargetId;
      button.classList.toggle('is-active', active);
      if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    });
    const current = appSidebar.querySelector('.sidebar-item.is-active');
    if (activeTargetName) activeTargetName.textContent = current?.querySelector('.sidebar-item__name')?.textContent || '我的時間表';
    const group = live.groups.find(item => item.id === currentTargetId);
    groupMembersBar.style.display = group ? 'flex' : 'none';
    filterAllAvailableBtn.hidden = !group; selfEditHint.hidden = currentTargetId !== 'self';
    if (group) renderGroupMembersBar(group.id);
    inviteToGroupBtn.hidden = !group || group.ownerId !== live.user.id;
    const userCard = document.getElementById('currentUserCard'); userCard.dataset.userId = live.user.id;
    userCard.querySelector('.sidebar-user__name').textContent = live.user.name;
    userCard.querySelector('.sidebar-user__id').textContent = live.user.id;
    userCard.querySelector('.avatar').textContent = live.user.name.charAt(0);
    friendNameInput.closest('.form-field').hidden = true; friendNameInput.required = false;
    document.querySelector('label[for="friendIdInput"]').textContent = '好友 ID（必填）';
    friendIdInput.placeholder = '例如：SJ-AB12CD34';
    document.getElementById('submitAddFriendBtn').textContent = '送出好友邀請';
    applySidebarSearch();
  }

  // 【蔡勁宏｜後端整合】寫入完成先等舊輪詢，再查一輪新資料，避免使用寫入前的快取。
  async function refreshLiveView() {
    // A mutation must not reuse an older poll started before it was saved.
    if (bookingSyncInFlight) { try { await bookingSyncInFlight; } catch (_) {} }
    return syncBookings();
  }

  // 【蔡勁宏｜後端整合】將本人格子送 events/slots，單一交易保存；失敗重查還原並提示。
  function persistSelfEdits() {
    if (!live || selfSlotOverrides.size === 0) return;
    const states = [...selfSlotOverrides].map(([key, state]) => {
      const [date, time] = key.split('|'); return { date, time, busy: state === 'busy' };
    });
    selfSlotOverrides.clear(); calendarGrid.inert = true;
    live.request('PATCH', '/events/slots', { states }).then(refreshLiveView).catch(async error => {
      showToast({ title: '時間表儲存失敗', message: error.message });
      try { await refreshLiveView(); } catch (_) {}
    }).finally(() => { calendarGrid.inert = false; });
  }

  // 【蔡勁宏｜後端整合】依 canRespond／myResponse 停用已回覆按鈕，分別呈現個人回覆與整筆狀態。
  function applyLiveBookingState(card, booking) {
    const status = BOOKING_BADGES[booking.status] || BOOKING_BADGES.pending;
    const badge = card.querySelector('.request-card__badge');
    if (badge) {
      badge.className = `request-card__badge ${status.cls}`;
      badge.textContent = booking.status === 'pending' && booking.myResponse === 'accepted' ? '已接受，等待其他成員' : status.text;
    }
    card.classList.toggle('is-processed', !booking.canRespond);
    card.querySelectorAll('[data-action]').forEach(button => { button.disabled = !booking.canRespond; });
    let summary = card.querySelector('.live-participants');
    if (!summary) { summary = document.createElement('p'); summary.className = 'live-participants'; card.appendChild(summary); }
    const labels = { pending: '待回覆', accepted: '已接受', rejected: '已拒絕' };
    summary.textContent = (booking.participants || []).map(p => `${p.name}：${labels[p.response]}`).join('；');
    if (booking.resolutionReason === 'group_deleted') summary.textContent += '（群組已刪除）';
  }

  // 【蔡勁宏｜後端整合】依 API 分開產生收到／發出的邀請；名稱跳脫，不在發送者畫面偽造對方通知。
  function renderLiveInvitations(boxes) {
    [tabPanelReceived, document.getElementById('tabPanelSent')].forEach((panel, index) => {
      panel.querySelectorAll('.request-card:not([data-request-type="booking"])').forEach(card => card.remove());
      boxes[index].slice().reverse().forEach(invitation => {
        const received = index === 0; const who = received ? invitation.sender : invitation.receiver;
        const card = document.createElement('article'); card.className = 'request-card';
        card.dataset.requestId = invitation.id; card.dataset.requestType = invitation.type === 'group' ? 'group-invite' : 'friend-invite';
        card.innerHTML = `<div class="request-card__top"><strong class="request-card__name">${escapeHtml(who.name)}</strong>
          <span class="request-card__badge badge-pending">待確認</span></div>
          <p class="request-card__subject">${invitation.type === 'group' ? `加入群組「${escapeHtml(invitation.group?.name || '')}」` : '好友邀請'}</p>
          <p class="request-card__note">${received ? '來自' : '邀請對象'}：${escapeHtml(who.id)}</p>
          ${received ? '<div class="request-card__actions"><button type="button" class="btn btn-accept" data-action="accept">接受</button><button type="button" class="btn btn-reject" data-action="reject">拒絕</button></div>' : ''}`;
        setCardStatus(card, invitation.status); panel.prepend(card);
      });
    });
  }

  // 每分鐘自動更新今日當前時間線位置
  window.setInterval(updateCurrentTimeLine, 60000);

  // 初次載入：渲染預設選中對象（專題五人組）成員頭像列與本週 7 天行事曆
  // 【蔡勁宏｜後端整合】正式初始化清示範卡片、載入本人與行程管理入口；else 保留原展示。
  if (live) {
    document.querySelectorAll('.request-card').forEach(card => card.remove());
    syncLiveModel();
    activateSidebarItem(appSidebar.querySelector('[data-view-type="self"]'));
    live.mount(refreshLiveView);
  } else {
    renderGroupMembersBar(currentTargetId);
    renderCalendar(currentTargetId, currentWeekOffset);
  }

  // [組員 2] 載入預約資料，之後每 30 秒同步一次（有人預約你時跳出右下角提醒）
  // 【蔡勁宏｜後端整合】首次同步完成才顯示正式 UI；同一函式繼續支援原 30 秒輪詢。
  await syncBookings();
  if (live) live.markReady();
  window.setInterval(() => syncBookings({ notifyNew: true }).catch(() => {}), BOOKING_POLL_MS);
  if (live) {
    // 【蔡勁宏｜後端整合】開通知或返回視窗時主動同步，多帳號不必等下一次定時輪詢。
    openDrawerBtn?.addEventListener('click', () => syncBookings().catch(() => {}));
    window.addEventListener('focus', () => syncBookings().catch(() => {}));
  }
// 【蔡勁宏｜後端整合】捕捉 bootstrap 失敗並提供重試；正式頁面維持未就緒，不呈現假帳號資料。
})().catch(error => {
  if (window.ShijianBackend) window.ShijianBackend.fail(`載入失敗：${error.message}`);
  else console.error(error);
});
