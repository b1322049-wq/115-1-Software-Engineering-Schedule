/* 【蔡勁宏｜驗收新增】三個隔離帳號經真實 UI 操作；只使用暫存服務，驗證 CRUD、跨週多選、多人回覆、手機與失敗狀態。 */
/* 可重現的三帳號 UI 驗收。需 Playwright 與 Edge；資料庫由暫存服務隔離。 */
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdir } = require('node:fs/promises');
const path = require('node:path');
const readline = require('node:readline');
const { chromium } = require('playwright');

(async () => {
  const root = path.resolve(__dirname, '../..');
  const python = process.env.SHIJIAN_PYTHON || path.join(root, '.venv-backend', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const artifacts = process.env.SHIJIAN_ARTIFACT_DIR || path.join(root, 'backend/test-artifacts');
  await mkdir(artifacts, { recursive: true });
  const server = spawn(python, ['-m', 'backend.tests.browser_server'], { cwd: root,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let serverLog = ''; server.stderr.on('data', data => { serverLog = (serverLog + data).slice(-15000); });
  const startup = new Promise((resolve, reject) => {
    readline.createInterface({ input: server.stdout }).once('line', line => {
      try { resolve(JSON.parse(line).url); } catch (error) { reject(error); }
    });
    server.once('error', reject); server.once('exit', code => reject(new Error(`測試服務啟動失敗：${code}\n${serverLog}`)));
  });
  let browser;
  const errors = [];
  try {
    const url = await startup;
    browser = await chromium.launch({ headless: true, channel: process.env.SHIJIAN_BROWSER_CHANNEL || 'msedge' });
    async function account(name) {
      const context = await browser.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', viewport: { width: 1280, height: 900 } });
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`${url}/auth`);
      const form = page.locator('form:has(input[value="register"])');
      await form.locator('[name="name"]').fill(name);
      await form.locator('[name="email"]').fill(`${name}@example.test`);
      await form.locator('[name="password"]').fill('testing123');
      await form.getByRole('button', { name: '註冊並登入' }).click();
      await page.getByRole('link', { name: '開啟我的排程' }).click();
      await page.locator('html[data-ready="true"]').waitFor();
      const id = await page.locator('#currentUserCard').getAttribute('data-user-id');
      assert.match(id, /^SJ-/);
      assert.equal(await page.evaluate(() => window.BookingAPI.USE_MOCK), false);
      return { context, page, id };
    }
    async function closeDrawer(page) {
      if (await page.locator('#notificationDrawer').getAttribute('aria-hidden') === 'false') await page.locator('#closeDrawerBtn').click();
    }
    async function refresh(page) {
      await closeDrawer(page);
      await page.locator('#openDrawerBtn').click();
      // 【蔡勁宏｜衝突整合驗收】main 新增待處理／已處理篩選，查待回覆時明確切到待處理。
      await page.locator('.drawer-filter-pill[data-filter-type="pending"]').click();
      // Opening notifications starts a fresh network sync; wait for it below by DOM condition.
    }
    async function addFriend(from, to) {
      await closeDrawer(from.page);
      await from.page.locator('#addFriendBtn').click();
      await from.page.locator('#friendIdInput').fill(to.id);
      await from.page.locator('#submitAddFriendBtn').click();
      await from.page.locator('#addFriendModal[aria-hidden="true"]').waitFor({ state: 'attached' });
      await refresh(to.page);
      const card = to.page.locator('#tabPanelReceived .request-card[data-request-type="friend-invite"]').filter({ hasText: from.id });
      await card.locator('[data-action="accept"]').click();
      await to.page.locator(`#friendList [data-target-id="${from.id}"]`).waitFor();
      await closeDrawer(to.page);
    }
    const a = await account('browser-a'); const b = await account('browser-b'); const c = await account('browser-c');
    console.log('PASS 三個真實帳號註冊、登入、排程 bootstrap');
    await addFriend(a, b); await addFriend(a, c);
    await refresh(a.page);
    await a.page.locator(`#friendList [data-target-id="${c.id}"]`).waitFor();
    await closeDrawer(a.page);
    await a.page.locator('#createGroupBtn').click();
    await a.page.locator('#groupNameInput').fill('整合驗收組');
    await a.page.locator(`#groupFriendPickerList input[value="${b.id}"]`).check();
    await a.page.locator(`#groupFriendPickerList input[value="${c.id}"]`).check();
    await a.page.locator('#submitGroupInviteBtn').click();
    await a.page.locator('#groupInviteModal[aria-hidden="true"]').waitFor({ state: 'attached' });
    for (const member of [b, c]) {
      await refresh(member.page);
      const invitation = member.page.locator('#tabPanelReceived .request-card[data-request-type="group-invite"]:not(.is-processed)');
      await invitation.locator('[data-action="accept"]').click();
      await member.page.locator('#groupList .sidebar-item').filter({ hasText: '整合驗收組' }).waitFor();
      await closeDrawer(member.page);
    }
    await refresh(a.page); await a.page.waitForFunction(() => window.ShijianBackend.groups[0]?.memberCount === 3);
    await closeDrawer(a.page);
    const group = a.page.locator('#groupList .sidebar-item').filter({ hasText: '整合驗收組' });
    const groupId = await group.getAttribute('data-target-id');
    const day = await a.page.evaluate(() => window.ShijianBackend.today);
    console.log('PASS 好友邀請、接受、建立群組、入群通知及三位真實成員');

    await a.page.locator('#manageEventsBtn').click();
    await a.page.locator('#eventTitle').fill('可修改的行程');
    await a.page.locator('#eventStart').fill(`${day}T14:00`);
    await a.page.locator('#eventEnd').fill(`${day}T14:30`);
    await a.page.locator('#eventEditor [type="submit"]').click();
    const event = a.page.locator('#eventList .live-event').filter({ hasText: '可修改的行程' });
    await event.waitFor(); await event.getByRole('button', { name: '修改', exact: true }).click();
    await a.page.locator('#eventTitle').fill('已修改的行程');
    await a.page.locator('#eventEditor [type="submit"]').click();
    const edited = a.page.locator('#eventList .live-event').filter({ hasText: '已修改的行程' });
    await edited.waitFor(); await edited.getByRole('button', { name: '刪除', exact: true }).click();
    await edited.waitFor({ state: 'detached' });
    await a.page.locator('#closeEventManager').click();
    const slot = (page, clock) => page.locator(`.calendar__slot[data-date="${day}"][data-time="${clock}"]`);
    async function dragPair(page) {
      await slot(page, '10:00').scrollIntoViewIfNeeded();
      const start = await slot(page, '10:00').boundingBox();
      const end = await slot(page, '10:30').boundingBox();
      await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
      await page.mouse.down();
      await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 5 });
      await page.mouse.up();
    }
    await dragPair(a.page);
    await a.page.waitForFunction(() => window.ShijianBackend.week(0)?.events.length === 2);
    await a.page.reload(); await a.page.locator('html[data-ready="true"]').waitFor();
    await slot(a.page, '10:00').locator('..').waitFor();
    assert.match(await slot(a.page, '10:00').getAttribute('class'), /slot-busy/);
    await dragPair(a.page);
    await a.page.waitForFunction(() => window.ShijianBackend.week(0)?.events.length === 0);
    console.log('PASS 行程新增、查詢、修改、刪除；拖曳標記與重新整理保存');

    // 【蔡勁宏｜衝突整合驗收】正式頁忽略 Demo 儲存、不提供假身分切換；右鍵個人事項確實經 API 保存與清除。
    assert.equal(await a.page.locator('#devModeToggleBtn').isVisible(), false);
    assert.equal(await a.page.evaluate(() => window.BookingAPI.demo), undefined);
    await a.page.evaluate(({ day }) => localStorage.setItem('shijian.userSchedules.v1', JSON.stringify({
      'u-a': { [`${day}|11:00`]: { state: 'busy', label: '不得混入正式資料', custom: true } }
    })), { day });
    await a.page.reload(); await a.page.locator('html[data-ready="true"]').waitFor();
    assert.equal(await slot(a.page, '11:00').evaluate(el => el.classList.contains('slot-busy')), false);
    const start = await slot(a.page, '11:00').boundingBox();
    const end = await slot(a.page, '11:30').boundingBox();
    await a.page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await a.page.mouse.down({ button: 'right' });
    await a.page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 5 });
    await a.page.mouse.up({ button: 'right' });
    await a.page.locator('#selfEventModal[aria-hidden="false"]').waitFor();
    assert.equal(await a.page.locator('#selfEventNoteInput').isDisabled(), true);
    await a.page.locator('#selfEventTitleInput').fill('整合右鍵行程');
    await a.page.locator('#selfEventForm [type="submit"]').click();
    await a.page.locator('#selfEventModal[aria-hidden="true"]').waitFor({ state: 'attached' });
    await a.page.reload(); await a.page.locator('html[data-ready="true"]').waitFor();
    assert.match(await slot(a.page, '11:00').textContent(), /整合右鍵行程/);
    assert.equal(await slot(a.page, '11:00').getAttribute('data-span'), '2');
    await slot(a.page, '11:00').click({ button: 'right' });
    await a.page.locator('#selfEventModal[aria-hidden="false"]').waitFor();
    assert.equal(await a.page.locator('#selfEventTitleInput').inputValue(), '整合右鍵行程');
    await a.page.locator('#selfEventTitleInput').fill('右鍵修改已保存');
    await a.page.locator('#selfEventForm [type="submit"]').click();
    await a.page.locator('#selfEventModal[aria-hidden="true"]').waitFor({ state: 'attached' });
    await a.page.waitForFunction(() => window.ShijianBackend.week(0).events.filter(e => e.title === '右鍵修改已保存').length === 2);
    await slot(a.page, '11:00').click({ button: 'right' });
    await a.page.locator('#selfEventModal[aria-hidden="false"]').waitFor();
    await a.page.locator('#clearSelfEventBtn').click();
    await a.page.locator('#selfEventModal[aria-hidden="true"]').waitFor({ state: 'attached' });
    await a.page.waitForFunction(() => window.ShijianBackend.week(0).events.length === 0);
    console.log('PASS 正式模式隔離 Demo 身分與資料；右鍵新增、修改、清除及重載持久化');

    async function book(clock, title, crossWeek = false) {
      await closeDrawer(a.page);
      await a.page.locator(`#groupList [data-target-id="${groupId}"]`).click();
      await slot(a.page, clock).click();
      if (crossWeek) {
        const futureDay = await a.page.evaluate(() => window.ShijianBackend.range(1).from);
        await a.page.locator('#nextWeekBtn').click();
        const future = a.page.locator(`.calendar__slot[data-date="${futureDay}"][data-time="${clock}"]`);
        await future.click();
        await a.page.locator('#todayBtn').click();
        await slot(a.page, clock).waitFor();
      }
      await a.page.locator('#openBookingFromBarBtn').click();
      await a.page.locator('#bookingTitle').fill(title);
      await a.page.locator('#bookingContact').fill('測試聯絡方式');
      await a.page.locator('#submitBookingBtn').click();
      await a.page.locator('#bookingModal[aria-hidden="true"]').waitFor({ state: 'attached' });
      return a.page.locator('#tabPanelSent .request-card[data-request-type="booking"]').filter({ hasText: title });
    }
    await book('15:00', '全員接受的預約', true);
    for (const member of [b, c]) {
      await refresh(member.page);
      const card = member.page.locator('#tabPanelReceived .request-card[data-request-type="booking"]').filter({ hasText: '全員接受的預約' });
      await card.waitFor(); assert.equal(await card.count(), 1, '預約卡片不得與邀請 ID 相撞而重複');
      await card.locator('[data-action="accept"]').click();
      if (member === b) {
        await card.locator('.request-card__badge').filter({ hasText: '等待其他成員' }).waitFor();
        assert.equal(await card.locator('[data-action="accept"]').isDisabled(), true);
        await member.page.screenshot({ path: path.join(artifacts, '01-等待其他成員.png'), fullPage: true });
      }
      await closeDrawer(member.page);
    }
    await refresh(a.page);
    const accepted = a.page.locator('#tabPanelSent .request-card').filter({ hasText: '全員接受的預約' });
    await a.page.locator('.drawer-tab[data-tab="sent"]').click();
    await a.page.locator('.drawer-filter-pill[data-filter-type="processed"]').click();
    await accepted.locator('.badge-accepted').waitFor();
    await closeDrawer(a.page);
    await a.page.waitForFunction(({ day }) => document.querySelector(`.calendar__slot[data-date="${day}"][data-time="15:00"]`)?.classList.contains('slot-booked'), { day });
    await a.page.screenshot({ path: path.join(artifacts, '02-共同預約成立.png'), fullPage: true });
    await book('16:00', '任一拒絕的預約');
    await refresh(b.page);
    const rejected = b.page.locator('#tabPanelReceived .request-card').filter({ hasText: '任一拒絕的預約' });
    await rejected.locator('[data-action="reject"]').click();
    await b.page.locator('.drawer-filter-pill[data-filter-type="processed"]').click();
    await rejected.locator('.badge-rejected').waitFor();
    console.log('PASS 多人預約：本人接受仍等待、全員接受成立、任一拒絕終止');

    await closeDrawer(b.page);
    await b.page.setViewportSize({ width: 375, height: 812 });
    await b.page.reload(); await b.page.locator('html[data-ready="true"]').waitFor();
    assert.equal(await b.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, '手機版有水平溢出');
    for (const selector of ['#openSidebarBtn', '#manageEventsBtn', '#openDrawerBtn']) {
      const box = await b.page.locator(selector).boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 376, `${selector} 手機版操作被截斷`);
    }
    await b.page.locator('#openSidebarBtn').click();
    await b.page.locator('#appSidebar.is-open').waitFor();
    await b.page.locator('#appSidebar [data-view-type="self"]').click();
    await b.page.locator('#appSidebar:not(.is-open)').waitFor({ state: 'attached' });
    await b.page.waitForFunction(() => document.getElementById('appSidebar').getBoundingClientRect().right <= 1);
    await b.page.screenshot({ path: path.join(artifacts, '03-手機時間表.png'), fullPage: true });
    await a.page.goto(`${url}/mock`);
    await a.page.waitForFunction(() => window.BookingAPI && document.querySelectorAll('.calendar__slot').length > 0);
    assert.equal(await a.page.evaluate(() => window.BookingAPI.USE_MOCK), true);
    // 【蔡勁宏｜衝突整合驗收】保留 main Demo 身分切換；右鍵預約取消只清除本次框選。
    await a.page.locator('#devModeToggleBtn').click();
    await a.page.locator('#currentUserCard').click();
    await a.page.locator('#devUserSwitcher .dev-user-switcher__item').filter({ hasText: '@user_b' }).click();
    await a.page.waitForFunction(() => window.BookingAPI.currentUser().id === 'u-b');
    assert.equal(await a.page.locator('#currentUserCard').getAttribute('data-user-id'), 'u-b');
    await a.page.locator('#friendList [data-target-id="u-a"]').click();
    const candidate = a.page.locator('.calendar__slot.slot-available:not(.is-selected)').first();
    await candidate.scrollIntoViewIfNeeded();
    await candidate.click({ button: 'right' });
    await a.page.locator('#bookingModal[aria-hidden="false"]').waitFor();
    await a.page.locator('#cancelBookingBtn').click();
    await a.page.locator('#bookingModal[aria-hidden="true"]').waitFor({ state: 'attached' });
    assert.equal(await candidate.evaluate(el => el.classList.contains('is-selected')), false);
    // 【蔡勁宏｜衝突整合驗收】靜態 Demo 的個人事項與備註仍按使用者保存，重新載入／切回 B 後可讀到。
    await a.page.locator('#appSidebar [data-view-type="self"]').click();
    const personal = a.page.locator('.calendar__slot.slot-available').first();
    const personalDate = await personal.getAttribute('data-date');
    const personalTime = await personal.getAttribute('data-time');
    await personal.click({ button: 'right' });
    await a.page.locator('#selfEventModal[aria-hidden="false"]').waitFor();
    await a.page.locator('#selfEventTitleInput').fill('B的Demo事項');
    await a.page.locator('#selfEventNoteInput').fill('備註應保留在B的示範資料');
    await a.page.locator('#selfEventForm [type="submit"]').click();
    await a.page.locator('#selfEventModal[aria-hidden="true"]').waitFor({ state: 'attached' });
    await a.page.reload();
    await a.page.locator('#devModeToggleBtn').click();
    await a.page.locator('#currentUserCard').click();
    await a.page.locator('#devUserSwitcher .dev-user-switcher__item').filter({ hasText: '@user_b' }).click();
    await a.page.locator('#appSidebar [data-view-type="self"]').click();
    const savedPersonal = a.page.locator(`.calendar__slot[data-date="${personalDate}"][data-time="${personalTime}"]`);
    await savedPersonal.click({ button: 'right' });
    await a.page.locator('#selfEventModal[aria-hidden="false"]').waitFor();
    assert.equal(await a.page.locator('#selfEventTitleInput').inputValue(), 'B的Demo事項');
    assert.equal(await a.page.locator('#selfEventNoteInput').inputValue(), '備註應保留在B的示範資料');
    await a.page.locator('#cancelSelfEventBtn').click();
    console.log('PASS 375px 版面及原靜態 mock 展示');
    await a.page.route('**/api/session', route => route.abort());
    await a.page.goto(`${url}/schedule`);
    await a.page.locator('#liveStatus').filter({ hasText: '載入失敗' }).waitFor();
    assert.equal(await a.page.locator('html').getAttribute('data-ready'), null);
    assert.equal(await a.page.evaluate(() => window.BookingAPI.USE_MOCK), false);
    assert.deepEqual(errors, [], '瀏覽器有未處理的 JavaScript 錯誤');
    console.log('PASS 連線失敗清楚顯示，不回退假資料；無未處理 JavaScript 錯誤');
    console.log(`瀏覽器驗收完成，截圖：${artifacts}`);
  } catch (error) {
    console.error(serverLog.split('\n').slice(-10).join('\n'));
    if (browser) { let index = 0; for (const context of browser.contexts()) for (const page of context.pages()) { await page.screenshot({ path: path.join(artifacts, `failure-${index++}.png`) }).catch(() => {}); console.error('Page:', page.url(), 'Status:', await page.locator('#liveStatus').textContent().catch(() => '')); } }
    throw error;
  } finally {
    if (browser) await browser.close();
    if (server.exitCode === null) { server.stdin.end('stop\n'); await once(server, 'exit'); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
