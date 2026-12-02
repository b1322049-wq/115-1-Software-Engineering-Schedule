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
     2. 類 Discord 左側欄：我的時間表 / 個人好友 / 群組切換與行動端抽屜開關
     [組員對接點 - 組員 3：ID / 個人與群組]
     ------------------------------------------------------------------------ */
  const appSidebar = document.getElementById('appSidebar');
  const openSidebarBtn = document.getElementById('openSidebarBtn');
  const closeSidebarBtn = document.getElementById('closeSidebarBtn');
  const sidebarBackdrop = document.getElementById('sidebarBackdrop');
  const sidebarItems = document.querySelectorAll('.sidebar-item');
  const activeTargetName = document.getElementById('activeTargetName');
  const activeTargetMeta = document.getElementById('activeTargetMeta');
  const groupMembersBar = document.getElementById('groupMembersBar');
  const selectionConfirmBtn = document.getElementById('openBookingFromBarBtn');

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

  if (closeSidebarBtn) {
    closeSidebarBtn.addEventListener('click', () => toggleSidebar(false));
  }

  if (sidebarBackdrop) {
    sidebarBackdrop.addEventListener('click', () => toggleSidebar(false));
  }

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

      // 行動端點選對象後自動收合左側欄
      toggleSidebar(false);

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
     4. 預約彈窗、多選時段帶入與表單驗證、通知抽屜開關鉤子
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
        chip.textContent = `${slot.dataset.date} ${slot.dataset.time}`;
        bookingSlotsList.appendChild(chip);
      });
    }
    clearFormValidation();
  }

  function toggleModal(open) {
    if (!bookingModal) return;
    if (open) {
      populateBookingModal();
    }
    bookingModal.classList.toggle('is-open', open);
    bookingModal.setAttribute('aria-hidden', String(!open));
    if (open && bookingTitleInput) {
      bookingTitleInput.focus();
    }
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

  if (closeModalBtn) {
    closeModalBtn.addEventListener('click', () => toggleModal(false));
  }

  if (cancelBookingBtn) {
    cancelBookingBtn.addEventListener('click', () => toggleModal(false));
  }

  if (bookingModal) {
    bookingModal.addEventListener('click', (event) => {
      if (event.target.hasAttribute('data-modal-close')) {
        toggleModal(false);
      }
    });
  }

  // 輸入時即時清除單一欄位的 .is-invalid 狀態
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

      // TODO [組員 2 / 組員 5]：改為呼叫後端 API 送出預約資料（包含對象、多選時段、主題、聯絡方式、備註）
      if (bookingFormFeedback) {
        bookingFormFeedback.textContent = '已送出預約邀請（前端展示模式，待串接後端 API）';
        bookingFormFeedback.classList.add('is-success');
      }
    });
  }

  // 按 Escape 鍵關閉彈窗、通知抽屜或行動端側邊欄
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (bookingModal && bookingModal.classList.contains('is-open')) {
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

  if (closeDrawerBtn) {
    closeDrawerBtn.addEventListener('click', () => toggleDrawer(false));
  }

  /* ------------------------------------------------------------------------
     5. 通知抽屜雙頁籤切換與審核卡片（接受 / 拒絕）互動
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

      // TODO [組員 2 / 組員 5]：依 card.dataset.requestId 與 action 呼叫後端 API 更新審核狀態並同步行事曆
      updatePendingBadges();
    });
  }
})();
