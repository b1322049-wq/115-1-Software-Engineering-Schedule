/* 【蔡勁宏｜後端新增】整份為正式資料 adapter：只有 /schedule 載入。
 * 用途：Session／CSRF、JSON 契約、真實名單、週次資料與行程管理；原 mock 入口不載入本檔。 */
(function () {
  'use strict';
  // 【蔡勁宏｜後端整合】按週快取事件／忙碌資料，generation 排除刷新前的過期回應；寫入後一律重查。
  const weeks = new Map();
  const loading = new Map();
  let generation = 0;
  let csrf = '';
  let refreshQueue = Promise.resolve();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  // 【蔡勁宏｜後端整合】以 UTC 中午做日曆加減，避免夏令時間／瀏覽器時區把日期推到前後一天。
  function addDays(iso, days) {
    const value = new Date(`${iso}T12:00:00Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
  }
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  const monday = addDays(today, -((weekday + 6) % 7));
  const live = window.ShijianBackend = { today, monday, user: null, friends: [], groups: [], activeOffset: 0 };

  // 【蔡勁宏｜後端整合】初始化失敗顯示重試與登入入口；不讓正式畫面退回假帳號。
  function showError(message) {
    const status = document.getElementById('liveStatus');
    if (status) {
      status.hidden = false; status.textContent = message;
      const retry = document.createElement('a'); retry.href = '/schedule'; retry.textContent = '重新整理';
      const login = document.createElement('a'); login.href = '/auth'; login.textContent = '前往登入';
      status.append(' ', retry, ' ｜ ', login);
    }
  }
  live.fail = showError;
  // 【蔡勁宏｜後端整合】集中帶 cookie／CSRF 並解包 data；網路中斷不保證寫入結果，禁止自動重送建立請求。
  live.request = async function (method, path, body) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (!['GET', 'HEAD'].includes(method)) headers['X-CSRF-Token'] = csrf;
    let response;
    try {
      response = await fetch(`/api${path}`, { method, credentials: 'same-origin', headers,
        body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (_) {
      throw new Error(method === 'GET' ? '無法連線到伺服器，請確認服務已啟動後重試。' : '無法確認操作結果，請重新整理檢查後再決定是否重試。');
    }
    let json;
    try { json = await response.json(); } catch (_) { throw new Error('伺服器回應格式錯誤，請重新登入。'); }
    if (!response.ok) {
      if (response.status === 401) {
        document.documentElement.removeAttribute('data-ready');
        showError('登入已失效，請回帳號頁面重新登入。');
      }
      throw new Error(json.error?.message || `操作失敗（HTTP ${response.status}）`);
    }
    return json.data;
  };
  // 【蔡勁宏｜後端整合】所有查詢使用台灣週一到下週一、左含右不含，與行事曆日期一致。
  live.range = function (offset) {
    const from = addDays(monday, offset * 7);
    return { from, to: addDays(from, 7) };
  };
  live.hasWeek = (offset) => weeks.has(offset);
  live.week = (offset) => weeks.get(offset);
  // 【蔡勁宏｜後端整合】只查需要的週次與已授權對象，合併同週 in-flight 請求；不在 UI 內散寫 fetch。
  live.loadWeek = function (offset) {
    if (weeks.has(offset)) return Promise.resolve(weeks.get(offset));
    if (loading.has(offset)) return loading.get(offset);
    const version = generation;
    const { from, to } = live.range(offset);
    const targets = [{ type: 'user', id: live.user.id }, ...live.friends.map(f => ({ type: 'user', id: f.id })),
      ...live.groups.map(g => ({ type: 'group', id: g.id }))];
    const query = new URLSearchParams({ from: `${from}T00:00:00+08:00`, to: `${to}T00:00:00+08:00` });
    const promise = Promise.all([
      live.request('GET', `/events?${query}`),
      Promise.all(targets.map(async target => {
        const query = new URLSearchParams({ targetType: target.type, targetId: target.id, from, to });
        return [target.id, await live.request('GET', `/availability?${query}`)];
      }))
    ]).then(([events, availability]) => {
      const result = { events, availability: new Map(availability) };
      if (version === generation) weeks.set(offset, result);
      return result;
    }).finally(() => { if (version === generation) loading.delete(offset); });
    loading.set(offset, promise);
    return promise;
  };
  // 【蔡勁宏｜後端整合】刷新序列化：先取得最新好友／成員，再清快取重讀當週，避免舊回應覆蓋新資料。
  live.refresh = function (offset = live.activeOffset) {
    const run = async () => {
      const [friends, groups] = await Promise.all([live.request('GET', '/friends'), live.request('GET', '/groups')]);
      live.friends = friends; live.groups = groups;
      generation += 1; weeks.clear(); loading.clear();
      await live.loadWeek(offset);
    };
    refreshQueue = refreshQueue.catch(() => {}).then(run);
    return refreshQueue;
  };
  // 【蔡勁宏｜後端整合】將授權忙碌區間轉成原 UI 的 available／partial／busy；只提供時間，不洩漏他人私人標題。
  live.slotInfo = function (targetId, day, clock, offset) {
    const id = targetId === 'self' ? live.user.id : targetId;
    const available = weeks.get(offset)?.availability.get(id);
    if (!available) throw new Error('該週資料尚未載入。');
    const start = new Date(`${day}T${clock}:00+08:00`).getTime();
    const end = start + 30 * 60000;
    const unavailableIds = available.members.filter(member => member.busy.some(range =>
      new Date(range.startAt).getTime() < end && new Date(range.endAt).getTime() > start)).map(m => m.userId);
    const group = live.groups.find(g => g.id === targetId);
    const members = group?.members || [live.user, ...live.friends];
    if (unavailableIds.length === 0) return { state: 'available', label: group ? '全員可約' : '目前有空' };
    if (group && unavailableIds.length < available.members.length) return {
      state: 'partial', unavailable: unavailableIds.map(id => members.find(m => m.id === id) || { id, name: id, avatarClass: '' })
    };
    return { state: 'busy', label: targetId === 'self' ? '個人忙碌' : '忙碌時段' };
  };
  // 【蔡勁宏｜後端整合】在原表單內顯示失敗原因，不用關閉表單或清掉使用者輸入。
  live.feedback = function (form, message) {
    let field = form.querySelector('.live-error');
    if (!field) { field = document.createElement('p'); field.className = 'live-error'; field.setAttribute('role', 'alert'); form.appendChild(field); }
    field.textContent = message;
  };
  // 【蔡勁宏｜後端整合】鎖定送出中的表單、恢復按鈕並顯示錯誤，降低重複送出；不取代後端驗證。
  live.formAction = async function (form, action) {
    if (form.dataset.saving === 'true') return;
    form.dataset.saving = 'true'; live.feedback(form, '');
    const buttons = [...form.querySelectorAll('[type="submit"]')];
    buttons.forEach(button => { button.disabled = true; });
    try { await action(); }
    catch (error) { live.feedback(form, error.message); }
    finally { delete form.dataset.saving; buttons.forEach(button => { button.disabled = false; }); }
  };
  // 【蔡勁宏｜後端整合】登入、資料及首次通知同步完成後才顯示正式 UI，避免示範卡片閃現。
  live.markReady = function () {
    document.documentElement.dataset.ready = 'true';
    document.getElementById('liveStatus').hidden = true;
  };

  // 【蔡勁宏｜後端整合】正式模式增設行程 CRUD／帳號入口；以獨立 dialog 接 API，不改原 index.html 與切版 CSS。
  live.mount = function (refreshUI) {
    const actions = document.querySelector('.app-header__actions');
    const manager = document.createElement('button'); manager.type = 'button'; manager.className = 'btn btn-secondary';
    manager.id = 'manageEventsBtn'; manager.textContent = '管理行程';
    const account = document.createElement('a'); account.href = '/'; account.className = 'btn btn-secondary'; account.textContent = '帳號／登出';
    actions.prepend(manager, account);
    const dialog = document.createElement('dialog'); dialog.id = 'eventManager'; dialog.className = 'live-dialog';
    dialog.setAttribute('aria-labelledby', 'eventManagerTitle');
    dialog.innerHTML = `<h2 id="eventManagerTitle">我的行程</h2>
      <p>僅顯示目前週次的行程；可新增、修改或刪除。已成立預約請在通知中查看。</p>
      <form id="eventEditor"><input type="hidden" name="id">
        <label for="eventTitle">行程名稱</label><input id="eventTitle" name="title" required maxlength="100">
        <label for="eventStart">開始時間（台灣時間）</label><input id="eventStart" name="start" type="datetime-local" step="1800" required>
        <label for="eventEnd">結束時間（台灣時間）</label><input id="eventEnd" name="end" type="datetime-local" step="1800" required>
        <div class="live-actions"><button class="btn btn-primary" type="submit">儲存行程</button><button class="btn btn-secondary" type="button" id="clearEventEditor">新增另一筆</button></div>
      </form><div id="eventList"></div><button type="button" class="btn btn-secondary" id="closeEventManager">關閉</button>`;
    document.body.appendChild(dialog);
    const form = dialog.querySelector('form');
    function resetEditor() {
      form.reset(); live.feedback(form, '');
      const day = live.range(live.activeOffset).from;
      form.elements.start.value = `${day}T14:00`; form.elements.end.value = `${day}T14:30`;
    }
    // 【蔡勁宏｜後端整合】datetime-local 沒有時區，回填時顯式轉台灣時間，送出時補 +08:00。
    function localTime(iso) { return new Date(new Date(iso).getTime() + 8 * 3600000).toISOString().slice(0, 16); }
    // 【蔡勁宏｜後端整合】只列出目前週次的本人事件；名稱用 textContent，修改／刪除後再載入真實資料。
    function draw() {
      const list = dialog.querySelector('#eventList'); list.replaceChildren();
      const events = live.week(live.activeOffset)?.events || [];
      if (!events.length) { const empty = document.createElement('p'); empty.textContent = '本週尚無個人行程。'; list.appendChild(empty); }
      events.forEach(event => {
        const row = document.createElement('div'); row.className = 'live-event'; row.dataset.eventId = event.id;
        const summary = document.createElement('p'); summary.textContent = `${event.title}｜${localTime(event.startAt).replace('T', ' ')} ～ ${localTime(event.endAt).replace('T', ' ')}`;
        const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'btn btn-secondary'; edit.textContent = '修改';
        edit.addEventListener('click', () => {
          form.elements.id.value = event.id; form.elements.title.value = event.title;
          form.elements.start.value = localTime(event.startAt); form.elements.end.value = localTime(event.endAt); form.elements.title.focus();
        });
        const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn btn-reject'; remove.textContent = '刪除';
        remove.addEventListener('click', async () => {
          remove.disabled = true;
          try { await live.request('DELETE', `/events/${encodeURIComponent(event.id)}`); await refreshUI(); resetEditor(); draw(); }
          catch (error) { live.feedback(form, error.message); remove.disabled = false; }
        });
        row.append(summary, edit, ' ', remove); list.appendChild(row);
      });
    }
    manager.addEventListener('click', async () => { resetEditor(); draw(); dialog.showModal(); });
    dialog.querySelector('#closeEventManager').addEventListener('click', () => dialog.close());
    dialog.querySelector('#clearEventEditor').addEventListener('click', resetEditor);
    form.addEventListener('submit', event => {
      event.preventDefault();
      live.formAction(form, async () => {
        const id = form.elements.id.value;
        const body = { title: form.elements.title.value, startAt: `${form.elements.start.value}:00+08:00`, endAt: `${form.elements.end.value}:00+08:00` };
        await live.request(id ? 'PATCH' : 'POST', id ? `/events/${encodeURIComponent(id)}` : '/events', body);
        await refreshUI(); resetEditor(); draw();
      });
    });
  };
  // 【蔡勁宏｜後端整合】bootstrap 先驗證 Session，取得旋轉後 CSRF 與本人資料，再讓原 UI 初始化。
  live.ready = (async () => {
    const session = await live.request('GET', '/session');
    if (!session.authenticated) { window.location.assign('/auth'); throw new Error('請先登入。'); }
    csrf = session.csrfToken; live.user = session.user;
    await live.refresh(0);
  })();
  // 【蔡勁宏｜後端整合】連線可能在下一個 defer 腳本載入前就失敗，立即註冊 catch 避免 unhandled rejection；原 Promise 仍拒絕，UI 不會假裝成功。
  live.ready.catch(error => showError(`載入失敗：${error.message}`));
})();
