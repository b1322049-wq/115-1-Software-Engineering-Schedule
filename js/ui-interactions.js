/**
 * ui-interactions.js — 前端介面輕量互動腳本
 *
 * 說明：
 * - 提供基本的畫面狀態切換（亮暗主題、左側對象切換、多選時段與浮動操作列、彈窗／抽屜開關）
 * - 所有標註 [組員對接點] 的區塊皆預留給負責各功能模組的組員替換為真實業務邏輯與後端 API
 */
(function () {
  'use strict';

  const htmlEl = document.documentElement;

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
     2. 類 Discord 左側欄：我的時間表 / 個人好友 / 群組切換
     [組員對接點 - 組員 3：ID / 個人與群組]
     ------------------------------------------------------------------------ */
  const sidebarItems = document.querySelectorAll('.sidebar-item');
  const activeTargetName = document.getElementById('activeTargetName');
  const activeTargetMeta = document.getElementById('activeTargetMeta');
  const groupMembersBar = document.getElementById('groupMembersBar');
  const selectionConfirmBtn = document.getElementById('openBookingFromBarBtn');

  sidebarItems.forEach((item) => {
    item.addEventListener('click', () => {
      sidebarItems.forEach((btn) => {
        btn.classList.remove('is-active');
        btn.removeAttribute('aria-current');
      });

      item.classList.add('is-active');
      item.setAttribute('aria-current', 'page');

      const viewType = item.dataset.viewType;
      const nameEl = item.querySelector('.sidebar-item__name');
      const targetName = nameEl ? nameEl.textContent.trim() : '';

      if (activeTargetName) activeTargetName.textContent = targetName;

      if (viewType === 'group') {
        if (activeTargetMeta) activeTargetMeta.textContent = '群組時間表 · 參考所有成員空檔';
        if (groupMembersBar) groupMembersBar.style.display = 'flex';
        if (selectionConfirmBtn) selectionConfirmBtn.textContent = '確認預約';
      } else if (viewType === 'self') {
        if (activeTargetMeta) activeTargetMeta.textContent = '個人時間管理 · 選取時段以調整有空或忙碌';
        if (groupMembersBar) groupMembersBar.style.display = 'none';
        if (selectionConfirmBtn) selectionConfirmBtn.textContent = '更新空檔狀態';
      } else {
        if (activeTargetMeta) activeTargetMeta.textContent = '個人可預約時間表';
        if (groupMembersBar) groupMembersBar.style.display = 'none';
        if (selectionConfirmBtn) selectionConfirmBtn.textContent = '確認預約';
      }

      // TODO [組員 3 / 組員 5]：依 item.dataset.targetId 向後端取得對應對象的時段資料並重繪 #calendarGrid
    });
  });

  /* ------------------------------------------------------------------------
     3. 行事曆時段多選與浮動操作列連動
     [組員對接點 - 組員 4：多選功能]
     ------------------------------------------------------------------------ */
  const calendarGrid = document.getElementById('calendarGrid');
  const selectionBar = document.getElementById('selectionBar');
  const selectedCountEl = document.getElementById('selectedCount');
  const selectedSummaryEl = document.getElementById('selectedSummary');
  const clearSelectionBtn = document.getElementById('clearSelectionBtn');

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
          .map((el) => `${el.dataset.date.slice(5)} ${el.dataset.time}`)
          .join('、');
        selectedSummaryEl.textContent = count > 2 ? `${preview} 等 ${count} 個時段` : preview;
      }
    }

    if (selectionBar) {
      selectionBar.classList.toggle('is-open', count > 0);
    }
  }

  if (calendarGrid) {
    calendarGrid.addEventListener('click', (event) => {
      const slot = event.target.closest('.calendar__slot');
      if (!slot) return;

      // 忙碌時段或已預約事項不可選取
      if (slot.classList.contains('slot-busy') || slot.classList.contains('slot-booked')) {
        return;
      }

      const willSelect = !slot.classList.contains('is-selected');
      slot.classList.toggle('is-selected', willSelect);
      slot.setAttribute('aria-pressed', String(willSelect));
      updateSelectionBar();
    });
  }

  if (clearSelectionBtn) {
    clearSelectionBtn.addEventListener('click', () => {
      getSelectedSlots().forEach((slot) => {
        slot.classList.remove('is-selected');
        slot.setAttribute('aria-pressed', 'false');
      });
      updateSelectionBar();
    });
  }

  // 初始化浮動操作列狀態（配合 HTML 預設選中展示格）
  updateSelectionBar();

  /* ------------------------------------------------------------------------
     4. 預約彈窗與通知抽屜開關鉤子
     [組員對接點 - 組員 2：預約 / 通知功能]
     ------------------------------------------------------------------------ */
  const bookingModal = document.getElementById('bookingModal');
  const closeModalBtn = document.getElementById('closeModalBtn');
  const openDrawerBtn = document.getElementById('openDrawerBtn');
  const closeDrawerBtn = document.getElementById('closeDrawerBtn');
  const notificationDrawer = document.getElementById('notificationDrawer');

  function toggleModal(open) {
    if (!bookingModal) return;
    bookingModal.classList.toggle('is-open', open);
    bookingModal.setAttribute('aria-hidden', String(!open));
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
      // TODO [組員 2 / 組員 4]：將 getSelectedSlots() 的 data-date / data-time 寫入預約彈窗表單清單
      toggleModal(true);
    });
  }

  if (closeModalBtn) {
    closeModalBtn.addEventListener('click', () => toggleModal(false));
  }

  if (bookingModal) {
    bookingModal.addEventListener('click', (event) => {
      if (event.target.hasAttribute('data-modal-close')) {
        toggleModal(false);
      }
    });
  }

  if (openDrawerBtn) {
    openDrawerBtn.addEventListener('click', () => {
      const isOpen = notificationDrawer && notificationDrawer.classList.contains('is-open');
      toggleDrawer(!isOpen);
    });
  }

  if (closeDrawerBtn) {
    closeDrawerBtn.addEventListener('click', () => toggleDrawer(false));
  }
})();
