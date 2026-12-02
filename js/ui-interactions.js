/**
 * ui-interactions.js — 前端介面輕量互動腳本
 *
 * 功能涵蓋：
 * 1. 亮／暗色主題切換（html[data-theme]）
 * 2. 08:00–24:00 每 30 分鐘區間行事曆動態渲染（32 區間 × 7 天）＋各對象獨立預設資料
 * 3. 滑鼠按住拖曳多選（Drag-to-Select）與點擊單選＋多選浮動操作列連動
 * 4. 類 Discord 左側欄對象切換、行動端抽屜開關與點擊「＋」動態新增好友
 * 5. 預約彈窗資料帶入與表單驗證、雙頁籤通知抽屜與審核按鈕互動
 *
 * 所有標註 [組員對接點] 的區塊皆預留給各功能組員替換為真實業務邏輯與後端 API
 */
(function () {
  'use strict';

  const htmlEl = document.documentElement;

  /* ------------------------------------------------------------------------
     0. 時間軸常數與各對象獨立預設資料（08:00 ～ 24:00，每 30 分鐘一格）
     [組員對接點 - 組員 3 / 組員 5：未來改為向後端 API 取得該對象的真實時段]
     ------------------------------------------------------------------------ */
  const DAYS = [
    { date: '2026-11-30', week: '週一', num: '30', today: false },
    { date: '2026-12-01', week: '週二', num: '1', today: false },
    { date: '2026-12-02', week: '週三 · 今日', num: '2', today: true },
    { date: '2026-12-03', week: '週四', num: '3', today: false },
    { date: '2026-12-04', week: '週五', num: '4', today: false },
    { date: '2026-12-05', week: '週六', num: '5', today: false },
    { date: '2026-12-06', week: '週日', num: '6', today: false }
  ];

  // 產生 08:00, 08:30, ..., 23:30（共 32 個半小時區間，最後一格為 23:30–24:00）
  const TIME_SLOTS = [];
  for (let hour = 8; hour < 24; hour++) {
    const hh = String(hour).padStart(2, '0');
    TIME_SLOTS.push(`${hh}:00`);
    TIME_SLOTS.push(`${hh}:30`);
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

  // 依對象類型與排程規則產生明顯不同的行事曆格位資料
  const MOCK_SCHEDULES = {
    // 專題五人組（群組 5 人交集）
    'g-se-team': {
      mode: 'group',
      memberCount: 5,
      defaultSelected: ['2026-12-02|14:00', '2026-12-02|14:30'],
      getSlot(dayIdx, timeStr) {
        const mins = toMinutes(timeStr);
        if (dayIdx === 0 && mins >= 600 && mins < 720) return { state: 'booked', label: '專題進度開會', sub: '共同預約 · 5人' };
        if (dayIdx === 3 && mins >= 780 && mins < 900) return { state: 'booked', label: 'API 規格對接', sub: '共同預約 · 3人' };
        if (dayIdx === 4 && mins >= 960 && mins < 1050) return { state: 'booked', label: 'UI 走查會議', sub: '共同預約 · 4人' };
        if (mins >= 720 && mins < 780 && dayIdx < 5) return { state: 'busy', label: '忙碌時段' };
        if (mins < 540 || mins >= 1320) return { state: 'busy', label: '忙碌時段' };
        if ((dayIdx + Math.floor(mins / 60)) % 4 === 0) return { state: 'partial', label: '3/5 人有空' };
        if ((dayIdx * 2 + Math.floor(mins / 30)) % 7 === 0) return { state: 'partial', label: '4/5 人有空' };
        if ((dayIdx === 0 && mins >= 540 && mins < 600) || (dayIdx === 4 && mins >= 900 && mins < 960)) {
          return { state: 'busy', label: '忙碌時段' };
        }
        return { state: 'available', label: '可預約', sub: '5/5 有空' };
      }
    },

    // 演算法讀書會（群組 3 人交集，主要晚間與週末有空）
    'g-study': {
      mode: 'group',
      memberCount: 3,
      defaultSelected: [],
      getSlot(dayIdx, timeStr) {
        const mins = toMinutes(timeStr);
        if (dayIdx === 2 && mins >= 1140 && mins < 1260) return { state: 'booked', label: '演算法刷題', sub: '共同預約 · 3人' };
        if (dayIdx === 5 && mins >= 600 && mins < 720) return { state: 'booked', label: '週六讀書會', sub: '共同預約 · 3人' };
        if (dayIdx < 5 && mins < 1080) {
          return (dayIdx + Math.floor(mins / 60)) % 3 === 0
            ? { state: 'partial', label: '2/3 人有空' }
            : { state: 'busy', label: '忙碌時段' };
        }
        if (mins >= 1380) return { state: 'busy', label: '忙碌時段' };
        return { state: 'available', label: '可預約', sub: '3/3 有空' };
      }
    },

    // 我的時間表（A 自己）
    self: {
      mode: 'self',
      defaultSelected: [],
      getSlot(dayIdx, timeStr) {
        const mins = toMinutes(timeStr);
        if (dayIdx === 0 && mins >= 600 && mins < 720) return { state: 'booked', label: '專題進度開會', sub: '與 B、C、D、E' };
        if (dayIdx === 2 && mins >= 1140 && mins < 1260) return { state: 'booked', label: '演算法刷題', sub: '讀書會' };
        if (dayIdx === 3 && mins >= 780 && mins < 900) return { state: 'booked', label: 'API 規格對接', sub: '與 B、C' };
        if (mins < 510 || mins >= 1380) return { state: 'busy', label: '個人忙碌' };
        if (dayIdx < 5 && mins >= 720 && mins < 780) return { state: 'busy', label: '午休時間' };
        if (dayIdx === 1 && mins >= 540 && mins < 720) return { state: 'busy', label: '必修課程' };
        if (dayIdx === 4 && mins >= 540 && mins < 660) return { state: 'busy', label: '實驗室值班' };
        return { state: 'available', label: '目前有空' };
      }
    },

    // 好友 B：上午多為忙碌，下午 13:00–18:00 與晚間 20:00–22:30 空檔多
    'u-b': {
      mode: 'person',
      defaultSelected: [],
      getSlot(dayIdx, timeStr) {
        const mins = toMinutes(timeStr);
        if (dayIdx === 0 && mins >= 600 && mins < 720) return { state: 'booked', label: '專題進度開會', sub: '共同預約' };
        if (dayIdx === 3 && mins >= 780 && mins < 900) return { state: 'booked', label: 'API 規格對接', sub: '共同預約' };
        if (dayIdx < 5 && mins < 780) return { state: 'busy', label: '忙碌時段' };
        if (mins >= 1080 && mins < 1200) return { state: 'busy', label: '忙碌時段' };
        if (mins >= 1350) return { state: 'busy', label: '忙碌時段' };
        return { state: 'available', label: '可預約' };
      }
    },

    // 好友 C：週一、三、五上午 08:30–12:00 有空；週二、四下午忙碌
    'u-c': {
      mode: 'person',
      defaultSelected: [],
      getSlot(dayIdx, timeStr) {
        const mins = toMinutes(timeStr);
        if (dayIdx === 2 && mins >= 840 && mins < 930) return { state: 'booked', label: 'ID 登入流程討論', sub: '共同預約' };
        if (dayIdx === 0 && mins >= 600 && mins < 720) return { state: 'booked', label: '專題進度開會', sub: '共同預約' };
        if ((dayIdx === 1 || dayIdx === 3) && mins >= 780 && mins < 1140) return { state: 'busy', label: '忙碌時段' };
        if ((dayIdx === 0 || dayIdx === 2 || dayIdx === 4) && mins >= 510 && mins < 720) return { state: 'available', label: '可預約' };
        if (dayIdx >= 5 && mins >= 600 && mins < 1200) return { state: 'available', label: '可預約' };
        if (mins >= 1200 && mins < 1320) return { state: 'available', label: '可預約' };
        return { state: 'busy', label: '忙碌時段' };
      }
    },

    // 好友 D：白天（08:00–18:30）大多忙碌，晚間 19:00–23:00 與週日空檔集中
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

  // 為動態新增的好友自動產生專屬的不同預設排程
  function createDynamicFriendSchedule(seedNum) {
    return {
      mode: 'person',
      defaultSelected: [],
      getSlot(dayIdx, timeStr) {
        const mins = toMinutes(timeStr);
        if (mins < 510 || mins >= 1380) return { state: 'busy', label: '忙碌時段' };
        const block = Math.floor(mins / 90);
        const hash = (dayIdx * 5 + block * 3 + seedNum * 7) % 5;
        return hash < 2 ? { state: 'busy', label: '忙碌時段' } : { state: 'available', label: '可預約' };
      }
    };
  }

  let currentTargetId = 'g-se-team';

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
     2. 行事曆動態渲染引擎（08:00 ～ 24:00，30 分鐘區間）與滑鼠按住拖曳多選
     [組員對接點 - 組員 4：多選功能]
     ------------------------------------------------------------------------ */
  const calendarGrid = document.getElementById('calendarGrid');
  const selectionBar = document.getElementById('selectionBar');
  const selectedCountEl = document.getElementById('selectedCount');
  const selectedSummaryEl = document.getElementById('selectedSummary');
  const clearSelectionBtn = document.getElementById('clearSelectionBtn');
  const selectionConfirmBtn = document.getElementById('openBookingFromBarBtn');

  function getSelectedSlots() {
    return Array.from(document.querySelectorAll('.calendar__slot.is-selected'));
  }

  function updateSelectionBar() {
    const selected = getSelectedSlots();
    const count = selected.length;

    if (selectedCountEl) selectedCountEl.textContent = String(count);

    if (selectedSummaryEl) {
      if (count === 0) {
        selectedSummaryEl.textContent = '尚未選取時段';
      } else {
        const preview = selected
          .slice(0, 2)
          .map((el) => `${el.dataset.date.slice(5)} ${el.dataset.time}–${formatEndTime(el.dataset.time)}`)
          .join('、');
        selectedSummaryEl.textContent = count > 2 ? `${preview} 等 ${count} 個時段` : preview;
      }
    }

    if (selectionBar) {
      selectionBar.classList.toggle('is-open', count > 0);
    }
  }

  function isSlotSelectable(slot) {
    return (
      slot &&
      !slot.classList.contains('slot-busy') &&
      !slot.classList.contains('slot-booked')
    );
  }

  function setSlotSelected(slot, selected) {
    if (!isSlotSelectable(slot)) return;
    slot.classList.toggle('is-selected', selected);
    slot.setAttribute('aria-pressed', String(selected));
  }

  function renderCalendar(targetId) {
    if (!calendarGrid) return;
    const schedule = MOCK_SCHEDULES[targetId] || MOCK_SCHEDULES['u-b'];
    const defaultSet = new Set(schedule.defaultSelected || []);
    const fragment = document.createDocumentFragment();

    // 左上角表頭
    const corner = document.createElement('div');
    corner.className = 'calendar__corner';
    corner.setAttribute('role', 'columnheader');
    corner.textContent = '時間';
    fragment.appendChild(corner);

    // 7 日表頭
    DAYS.forEach((day) => {
      const header = document.createElement('div');
      header.className = `calendar__day-header${day.today ? ' calendar__day-header--today' : ''}`;
      header.setAttribute('role', 'columnheader');
      header.dataset.date = day.date;

      const weekSpan = document.createElement('span');
      weekSpan.className = 'calendar__day-week';
      weekSpan.textContent = day.week;

      const dateSpan = document.createElement('span');
      dateSpan.className = 'calendar__day-date';
      dateSpan.textContent = day.num;

      header.append(weekSpan, dateSpan);
      fragment.appendChild(header);
    });

    // 32 個半小時列（08:00 ～ 23:30，每格代表 30 分鐘至 24:00）
    TIME_SLOTS.forEach((timeStr) => {
      const isHalf = timeStr.endsWith(':30');
      const timeCell = document.createElement('div');
      timeCell.className = `calendar__time${isHalf ? ' calendar__time--half' : ''}`;
      timeCell.setAttribute('role', 'rowheader');
      timeCell.textContent = timeStr;
      fragment.appendChild(timeCell);

      DAYS.forEach((day, dayIdx) => {
        const info = schedule.getSlot(dayIdx, timeStr);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.date = day.date;
        btn.dataset.time = timeStr;

        const key = `${day.date}|${timeStr}`;
        const preSelected = defaultSet.has(key) && (info.state === 'available' || info.state === 'partial');
        btn.className = `calendar__slot slot-${info.state}${preSelected ? ' is-selected' : ''}`;

        if (info.state === 'busy' || info.state === 'booked') {
          btn.setAttribute('aria-disabled', 'true');
        } else {
          btn.setAttribute('aria-pressed', String(preSelected));
        }

        const labelSpan = document.createElement('span');
        labelSpan.className = 'calendar__slot-label';
        labelSpan.textContent = info.label;
        btn.appendChild(labelSpan);

        if (info.sub) {
          const subSpan = document.createElement('span');
          subSpan.className = 'calendar__slot-sub';
          subSpan.textContent = info.sub;
          btn.appendChild(subSpan);
        }

        fragment.appendChild(btn);
      });
    });

    calendarGrid.innerHTML = '';
    calendarGrid.appendChild(fragment);
    updateSelectionBar();
  }

  // 滑鼠按住拖曳多選狀態機（mousedown 決定選取或取消模式，mouseover 連續套用）
  let isDraggingSlots = false;
  let dragTargetState = true;

  if (calendarGrid) {
    calendarGrid.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return;
      const slot = event.target.closest('.calendar__slot');
      if (!isSlotSelectable(slot)) return;

      event.preventDefault();
      isDraggingSlots = true;
      dragTargetState = !slot.classList.contains('is-selected');
      setSlotSelected(slot, dragTargetState);
      updateSelectionBar();
    });

    calendarGrid.addEventListener('mouseover', (event) => {
      if (!isDraggingSlots) return;
      const slot = event.target.closest('.calendar__slot');
      if (!isSlotSelectable(slot)) return;

      setSlotSelected(slot, dragTargetState);
      updateSelectionBar();
    });

    // 保留鍵盤 Enter / Space 操作無障礙支援
    calendarGrid.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const slot = event.target.closest('.calendar__slot');
      if (!isSlotSelectable(slot)) return;

      event.preventDefault();
      setSlotSelected(slot, !slot.classList.contains('is-selected'));
      updateSelectionBar();
    });
  }

  window.addEventListener('mouseup', () => {
    isDraggingSlots = false;
  });

  if (clearSelectionBtn) {
    clearSelectionBtn.addEventListener('click', () => {
      getSelectedSlots().forEach((slot) => setSlotSelected(slot, false));
      updateSelectionBar();
    });
  }

  /* ------------------------------------------------------------------------
     3. 類 Discord 左側欄：對象切換（支援動態新增好友）與行動端抽屜開關
     [組員對接點 - 組員 3：ID / 個人與群組]
     ------------------------------------------------------------------------ */
  const appSidebar = document.getElementById('appSidebar');
  const openSidebarBtn = document.getElementById('openSidebarBtn');
  const closeSidebarBtn = document.getElementById('closeSidebarBtn');
  const sidebarBackdrop = document.getElementById('sidebarBackdrop');
  const activeTargetName = document.getElementById('activeTargetName');
  const activeTargetMeta = document.getElementById('activeTargetMeta');
  const groupMembersBar = document.getElementById('groupMembersBar');

  function toggleSidebar(open) {
    if (!appSidebar) return;
    appSidebar.classList.toggle('is-open', open);
    if (sidebarBackdrop) sidebarBackdrop.classList.toggle('is-open', open);
    if (openSidebarBtn) openSidebarBtn.setAttribute('aria-expanded', String(open));
  }

  if (openSidebarBtn) {
    openSidebarBtn.addEventListener('click', () => {
      const isOpen = appSidebar && appSidebar.classList.contains('is-open');
      toggleSidebar(!isOpen);
    });
  }

  if (closeSidebarBtn) closeSidebarBtn.addEventListener('click', () => toggleSidebar(false));
  if (sidebarBackdrop) sidebarBackdrop.addEventListener('click', () => toggleSidebar(false));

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
    if (activeTargetName) activeTargetName.textContent = targetName;

    if (viewType === 'group') {
      if (activeTargetMeta) activeTargetMeta.textContent = '群組時間表 · 參考所有成員空檔';
      if (groupMembersBar) groupMembersBar.style.display = 'flex';
      if (selectionConfirmBtn) selectionConfirmBtn.textContent = '確認預約';
    } else if (viewType === 'self') {
      if (activeTargetMeta) activeTargetMeta.textContent = '個人時間管理 · 拖曳選取時段以調整有空或忙碌';
      if (groupMembersBar) groupMembersBar.style.display = 'none';
      if (selectionConfirmBtn) selectionConfirmBtn.textContent = '更新空檔狀態';
    } else {
      if (activeTargetMeta) activeTargetMeta.textContent = '個人可預約時間表';
      if (groupMembersBar) groupMembersBar.style.display = 'none';
      if (selectionConfirmBtn) selectionConfirmBtn.textContent = '確認預約';
    }

    renderCalendar(currentTargetId);
    toggleSidebar(false);
  }

  // 事件委派：新加入的好友不需額外綁定即可直接點擊切換
  if (appSidebar) {
    appSidebar.addEventListener('click', (event) => {
      const item = event.target.closest('.sidebar-item');
      if (!item) return;
      activateSidebarItem(item);
    });
  }

  /* ------------------------------------------------------------------------
     4. 點擊好友「＋」加入好友彈窗與清單動態新增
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
    if (open && friendNameInput) friendNameInput.focus();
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

      // 建立該好友的專屬排程假資料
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

      // 自動捲動好友清單到底部讓新好友立即可見
      friendList.scrollTop = friendList.scrollHeight;
      toggleAddFriendModal(false);
    });
  }

  /* ------------------------------------------------------------------------
     5. 預約彈窗、多選時段帶入與表單驗證、通知抽屜開關鉤子
     [組員對接點 - 組員 2：預約 / 通知功能]
     ------------------------------------------------------------------------ */
  const bookingModal = document.getElementById('bookingModal');
  const bookingForm = document.getElementById('bookingForm');
  const bookingTargetDisplay = document.getElementById('bookingTargetDisplay');
  const bookingSlotsList = document.getElementById('bookingSlotsList');
  const bookingTitleInput = document.getElementById('bookingTitle');
  const bookingContactInput = document.getElementById('bookingContact');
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
      bookingFormFeedback.classList.remove('is-success');
    }
  }

  function populateBookingModal() {
    if (bookingTargetDisplay && activeTargetName) {
      bookingTargetDisplay.textContent = activeTargetName.textContent.trim();
    }
    if (bookingSlotsList) {
      bookingSlotsList.innerHTML = '';
      getSelectedSlots().forEach((slot) => {
        const chip = document.createElement('span');
        chip.className = 'slot-chip';
        chip.textContent = `${slot.dataset.date} ${slot.dataset.time}–${formatEndTime(slot.dataset.time)}`;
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
      if (getSelectedSlots().length === 0) return;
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

      // TODO [組員 2 / 組員 5]：改為呼叫後端 API 送出預約資料
      if (bookingFormFeedback) {
        bookingFormFeedback.textContent = '已送出預約邀請（前端展示模式，待串接後端 API）';
        bookingFormFeedback.classList.add('is-success');
      }
    });
  }

  // 按 Escape 鍵依層級關閉彈窗、通知抽屜或行動端側邊欄
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (addFriendModal && addFriendModal.classList.contains('is-open')) {
      toggleAddFriendModal(false);
    } else if (bookingModal && bookingModal.classList.contains('is-open')) {
      toggleModal(false);
    } else if (notificationDrawer && notificationDrawer.classList.contains('is-open')) {
      toggleDrawer(false);
    } else if (appSidebar && appSidebar.classList.contains('is-open')) {
      toggleSidebar(false);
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
     6. 通知抽屜雙頁籤切換與審核卡片（接受 / 拒絕）互動
     [組員對接點 - 組員 2：預約 / 通知功能]
     ------------------------------------------------------------------------ */
  const drawerTabs = document.querySelectorAll('.drawer-tab');
  const drawerPanels = document.querySelectorAll('.drawer-panel');
  const tabPanelReceived = document.getElementById('tabPanelReceived');
  const headerPendingBadge = document.getElementById('headerPendingBadge');
  const receivedPendingCount = document.getElementById('receivedPendingCount');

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
    });
  });

  if (tabPanelReceived) {
    tabPanelReceived.addEventListener('click', (event) => {
      const actionBtn = event.target.closest('[data-action]');
      if (!actionBtn) return;

      const card = actionBtn.closest('.request-card');
      if (!card || card.classList.contains('is-processed')) return;

      const action = actionBtn.dataset.action;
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

      // TODO [組員 2 / 組員 5]：依 card.dataset.requestId 與 action 呼叫後端 API 更新審核狀態
      updatePendingBadges();
    });
  }

  // 初次載入：渲染預設選中對象（專題五人組）的 08:00–24:00 行事曆
  renderCalendar(currentTargetId);
})();
