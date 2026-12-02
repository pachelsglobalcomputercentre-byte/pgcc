/* =========================================================
   PGCC INSTITUTE — PRIVATE MESSAGES
   Shared by the student, tutor and admin portals. A page can hold
   more than one chat box (the admin page has Student Chat and
   Tutor Chat); each PGCC_CHAT.init() call makes its own.
   Messages are plain text (never inserted as HTML). While the
   Messages section is open, the open chat checks for new
   messages every 5 seconds; the unread badge every 30 seconds.
   ========================================================= */
const PGCC_CHAT = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FALLBACK = typeof FALLBACK_IMG !== 'undefined' ? FALLBACK_IMG : '';
  const avatar = p => (p ? resolveUploadUrl(p) : FALLBACK);
  // The school office has no photo — show the school logo.
  const LOGO = (/\/(student|instructor|admin)\//.test(location.pathname) ? '../' : '') + 'assets/img/logo.png';
  const personPic = w => (w?.role === 'admin' ? LOGO : avatar(w?.profileImage));
  const roleLabel = r => (r === 'admin' ? 'School office' : r === 'instructor' ? 'Tutor' : 'Student');
  function when(d) {
    if (!d) return '';
    const t = new Date(d), now = new Date();
    const sameDay = t.toDateString() === now.toDateString();
    return sameDay ? t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : t.toLocaleDateString([], { day: 'numeric', month: 'short' });
  }

  function createChat(options) {
  let cfg = null;           // { listHost, mainHost, sectionId, badgeEl, emptyText, contactLabel, scope }
  let conversations = [];
  let contacts = [];
  let activeId = null;
  let lastAt = null;        // createdAt of the newest message shown
  let pollTimer = null, badgeTimer = null;
  let searchText = '';

  // Admin chat boxes say which chats they show: ?scope=tutors (or students).
  const scopeQ = () => (cfg?.scope ? `?scope=${encodeURIComponent(cfg.scope)}` : '');
  const sectionOpen = () => document.getElementById(cfg.sectionId)?.classList.contains('active') && document.visibilityState === 'visible';

  async function refreshBadge() {
    if (!cfg?.badgeEl) return;
    try {
      const { unread } = await PGCC_AUTH.apiFetch('/messages/unread' + scopeQ());
      cfg.badgeEl.textContent = unread;
      cfg.badgeEl.style.display = unread ? '' : 'none';
    } catch (e) { /* offline — keep the old badge */ }
  }

  async function loadLists() {
    [conversations, contacts] = await Promise.all([
      PGCC_AUTH.apiFetch('/messages/conversations' + scopeQ()),
      PGCC_AUTH.apiFetch('/messages/contacts' + scopeQ())
    ]);
  }

  function renderList() {
    const q = searchText.trim().toLowerCase();
    const matches = (name, extra) => !q || String(name || '').toLowerCase().includes(q) || String(extra || '').toLowerCase().includes(q);
    const startable = contacts.filter(c => !conversations.some(v => v.with?.userId === c.userId) && matches(c.name, c.course));
    const convs = conversations.filter(c => matches(c.with?.name, c.course));
    const showSearch = conversations.length + contacts.length > 6;
    const hadFocus = cfg.listHost.contains(document.activeElement) && document.activeElement.matches('.pgcc-chat-search');
    cfg.listHost.innerHTML = `
      ${showSearch ? `<div class="chat-search"><input class="form-control pgcc-chat-search" type="search" placeholder="Search by name or course…" value="${esc(searchText)}"></div>` : ''}
      ${convs.map(c => `
        <div class="chat-item ${String(c._id) === String(activeId) ? 'active' : ''}" data-conv="${c._id}" role="button" tabindex="0">
          <img src="${esc(personPic(c.with))}" onerror="this.onerror=null;this.src='${FALLBACK}'" alt="">
          <div class="body"><b>${esc(c.with?.name || 'Unknown')}</b><span>${c.lastMessageText ? (c.lastSenderRole === cfg.role ? 'You: ' : '') + esc(c.lastMessageText) : '<i>No messages yet</i>'}</span></div>
          <div style="text-align:right;flex-shrink:0;"><div class="time">${when(c.lastMessageAt)}</div>${c.unread ? `<span class="pill pill-green" style="margin-top:4px;">${c.unread}</span>` : ''}</div>
        </div>`).join('')}
      ${startable.length ? `
        <div style="padding:12px 16px 6px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-soft);font-weight:700;">${esc(cfg.contactLabel)}</div>
        ${startable.map(c => `
          <div class="chat-item" data-start="${c.userId}" role="button" tabindex="0">
            <img src="${esc(personPic(c))}" onerror="this.onerror=null;this.src='${FALLBACK}'" alt="">
            <div class="body"><b>${esc(c.name)}</b><span>${c.role === 'admin' ? 'School office' : esc(c.course || (c.role === 'instructor' ? 'No course assigned' : ''))}</span></div>
            <i class="bi bi-chat-left-text" style="color:var(--green-700);align-self:center;"></i>
          </div>`).join('')}` : ''}
      ${!convs.length && !startable.length ? `<div class="empty-state" style="padding:40px 16px;"><div class="ic"><i class="bi bi-chat-dots"></i></div><p class="muted" style="font-size:13px;">${q ? 'No one matches your search.' : esc(cfg.emptyText)}</p></div>` : ''}`;
    const search = cfg.listHost.querySelector('.pgcc-chat-search');
    if (search) {
      search.addEventListener('input', () => { searchText = search.value; renderList(); });
      if (hadFocus) { search.focus(); search.setSelectionRange(search.value.length, search.value.length); }
    }
    cfg.listHost.querySelectorAll('[data-conv]').forEach(el => el.addEventListener('click', () => openConversation(el.dataset.conv)));
    cfg.listHost.querySelectorAll('[data-start]').forEach(el => el.addEventListener('click', () => openWith(el.dataset.start)));
  }

  function renderEmptyMain() {
    cfg.mainHost.innerHTML = `<div class="empty-state" style="margin:auto;"><div class="ic"><i class="bi bi-chat-square-text"></i></div><h4>Select a chat</h4><p class="muted">Pick someone on the left to start messaging.</p></div>`;
  }

  function msgHTML(m) {
    // Office replies show which admin wrote them.
    const who = m.senderRole === 'admin' && m.senderName ? `<div style="font-size:10.5px;font-weight:700;opacity:.8;margin-bottom:2px;">${esc(m.senderName)}${cfg.role !== 'admin' ? ' · School office' : ''}</div>` : '';
    return `<div class="msg ${m.mine ? 'out' : 'in'}" data-id="${m._id}">${who}<div style="white-space:pre-wrap;word-break:break-word;">${esc(m.text)}</div><div style="font-size:10.5px;opacity:.7;margin-top:4px;text-align:right;">${when(m.createdAt)}</div></div>`;
  }

  async function openConversation(id) {
    activeId = id;
    lastAt = null;
    const c = conversations.find(x => String(x._id) === String(id));
    renderList();
    cfg.listHost.closest('.chat-shell')?.classList.add('chat-open');
    cfg.mainHost.innerHTML = `
      <div class="chat-head">
        <button class="icon-btn chat-back" title="Back" aria-label="Back to chats"><i class="bi bi-arrow-left"></i></button>
        <img src="${esc(personPic(c?.with))}" onerror="this.onerror=null;this.src='${FALLBACK}'" alt="">
        <div><b style="display:block;font-size:14px;">${esc(c?.with?.name || '')}</b><span class="muted" style="font-size:12px;">${roleLabel(c?.with?.role)}${c?.course && c?.with?.role !== 'admin' ? ' · ' + esc(c.course) : ''}${cfg.role === 'admin' ? ' · shared school-office inbox' : ''}</span></div>
      </div>
      <div class="chat-body" id="pgccChatBody"><p class="muted" style="text-align:center;font-size:13px;">Loading…</p></div>
      <form class="chat-input" id="pgccChatForm"><input type="text" maxlength="2000" placeholder="Type a message…" autocomplete="off" required><button type="submit" aria-label="Send"><i class="bi bi-send"></i></button></form>`;
    cfg.mainHost.querySelector('.chat-back').addEventListener('click', () => { cfg.listHost.closest('.chat-shell')?.classList.remove('chat-open'); });
    const body = cfg.mainHost.querySelector('#pgccChatBody');

    // Listen for "send" straight away — before the history finishes loading —
    // so a quick message is never lost (or turned into a page reload).
    cfg.mainHost.querySelector('#pgccChatForm').addEventListener('submit', async e => {
      e.preventDefault();
      const input = e.target.querySelector('input');
      const text = input.value.trim();
      if (!text) return;
      const btn = e.target.querySelector('button');
      btn.disabled = true;
      try {
        const m = await PGCC_AUTH.apiFetch(`/messages/conversations/${id}/messages`, { method: 'POST', body: JSON.stringify({ text }) });
        input.value = '';
        body.querySelector('.chat-empty-note')?.remove();
        body.insertAdjacentHTML('beforeend', msgHTML(m));
        lastAt = m.createdAt;
        body.scrollTop = body.scrollHeight;
        if (c) { c.lastMessageText = text.slice(0, 140); c.lastMessageAt = m.createdAt; c.lastSenderRole = cfg.role; }
        conversations.sort((a, b) => new Date(b.lastMessageAt || 0) - new Date(a.lastMessageAt || 0));
        renderList();
      } catch (err) {
        PGCC_UI.toast(err.message, 'bi-exclamation-triangle');
      }
      btn.disabled = false;
      input.focus();
    });

    try {
      const msgs = await PGCC_AUTH.apiFetch(`/messages/conversations/${id}/messages`);
      if (String(activeId) !== String(id)) return;
      // Keep any message sent while the history was still loading.
      const loaded = new Set(msgs.map(m => String(m._id)));
      const sentMeanwhile = [...body.querySelectorAll('.msg[data-id]')].filter(el => !loaded.has(el.dataset.id)).map(el => el.outerHTML).join('');
      body.innerHTML = (msgs.length || sentMeanwhile) ? msgs.map(msgHTML).join('') + sentMeanwhile : '<p class="muted chat-empty-note" style="text-align:center;font-size:13px;">No messages yet — say hello!</p>';
      const newest = msgs.length ? msgs[msgs.length - 1].createdAt : null;
      if (newest && (!lastAt || new Date(newest) > new Date(lastAt))) lastAt = newest;
      else if (!sentMeanwhile) lastAt = newest;
      body.scrollTop = body.scrollHeight;
      if (c?.unread) { await PGCC_AUTH.apiFetch(`/messages/conversations/${id}/read`, { method: 'POST' }); c.unread = 0; renderList(); refreshBadge(); }
    } catch (err) {
      body.innerHTML = `<p class="muted" style="text-align:center;">${esc(err.message)}</p>`;
    }
  }

  /** Opens (or creates) the chat with this person — used by "Message" buttons elsewhere. */
  async function openWith(userId) {
    try {
      const conv = await PGCC_AUTH.apiFetch('/messages/conversations', { method: 'POST', body: JSON.stringify({ userId, ...(cfg.scope ? { scope: cfg.scope } : {}) }) });
      if (!conversations.some(c => String(c._id) === String(conv._id))) conversations.unshift(conv);
      await openConversation(conv._id);
    } catch (err) {
      PGCC_UI.toast(err.message, 'bi-exclamation-triangle');
    }
  }

  async function poll() {
    if (!cfg || !sectionOpen()) return;
    try {
      if (activeId) {
        const body = cfg.mainHost.querySelector('#pgccChatBody');
        const q = lastAt ? `?after=${encodeURIComponent(lastAt)}` : '';
        const fresh = await PGCC_AUTH.apiFetch(`/messages/conversations/${activeId}/messages${q}`);
        const shown = new Set([...(body?.querySelectorAll('[data-id]') || [])].map(el => el.dataset.id));
        const add = fresh.filter(m => !shown.has(String(m._id)));
        if (body && add.length) {
          const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 60;
          body.querySelector('.chat-empty-note')?.remove();
          body.insertAdjacentHTML('beforeend', add.map(msgHTML).join(''));
          lastAt = add[add.length - 1].createdAt;
          if (atBottom) body.scrollTop = body.scrollHeight;
          await PGCC_AUTH.apiFetch(`/messages/conversations/${activeId}/read`, { method: 'POST' });
        }
      }
      const before = JSON.stringify(conversations.map(c => [c._id, c.lastMessageAt, c.unread]));
      conversations = await PGCC_AUTH.apiFetch('/messages/conversations' + scopeQ());
      const active = conversations.find(c => String(c._id) === String(activeId));
      if (active) active.unread = 0;
      if (JSON.stringify(conversations.map(c => [c._id, c.lastMessageAt, c.unread])) !== before) renderList();
      refreshBadge();
    } catch (e) { /* try again next tick */ }
  }

  async function start() {
    cfg = {
      listHost: document.querySelector(options.listSel),
      mainHost: document.querySelector(options.mainSel),
      sectionId: options.sectionId,
      badgeEl: options.badgeSel ? document.querySelector(options.badgeSel) : null,
      role: options.role,
      emptyText: options.emptyText || 'No one to message yet.',
      contactLabel: options.contactLabel || 'Start a new chat',
      scope: options.scope || ''
    };
    if (!cfg.listHost || !cfg.mainHost) return;
    renderEmptyMain();
    try { await loadLists(); renderList(); }
    catch (err) { cfg.listHost.innerHTML = `<p class="muted" style="padding:16px;font-size:13px;">Could not load messages: ${esc(err.message)}</p>`; }
    refreshBadge();
    clearInterval(pollTimer); clearInterval(badgeTimer);
    pollTimer = setInterval(poll, 5000);
    badgeTimer = setInterval(refreshBadge, 30000);
    // Re-check straight away when the Messages section is opened.
    document.querySelectorAll(`[data-section="${cfg.sectionId}"]`).forEach(link => link.addEventListener('click', () => setTimeout(poll, 50)));
  }

  const ready = start();
  return { openWith: async userId => { await ready; return openWith(userId); }, ready };
  } // createChat

  let first = null;
  return {
    /**
     * Sets up one chat box and returns it ({ openWith }).
     * @param {{ listSel, mainSel, sectionId, badgeSel?, role: 'student'|'instructor'|'admin', emptyText, contactLabel, scope?: 'students'|'tutors' }} options
     */
    init(options) { const chat = createChat(options); if (!first) first = chat; return chat; },
    /** Opens a chat in the page's first chat box (kept for existing callers). */
    openWith(userId) { return first?.openWith(userId); }
  };
})();
