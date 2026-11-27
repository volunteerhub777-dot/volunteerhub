/* VolunteerHub - pages/notifications.js (all roles)
   GET    /notifications?unread&page&limit   list (+ unreadCount in the response)
   PATCH  /notifications/:id/read            mark one read (on click)
   PATCH  /notifications/read-all            mark everything read
   DELETE /notifications/:id                 delete one */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml;

  var LIMIT = 15;
  var TYPE_ICON = { application_status: 'clipboard', event_reminder: 'clock', announcement: 'bell', system: 'info' };
  var TYPE_LABEL = { application_status: 'Application update', event_reminder: 'Event reminder', announcement: 'Announcement', system: 'System' };
  var TABS = [{ key: 'all', label: 'All' }, { key: 'unread', label: 'Unread' }];

  var tab = 'all', page = 1, unreadCount = 0, reqId = 0, loaded = false;
  var el = {};

  /* ---------- helpers ---------- */
  function safeLink(l) {
    if (typeof l !== 'string') return '';
    l = l.trim();
    return l.charAt(0) === '/' && l.charAt(1) !== '/' && l.indexOf('\\') < 0 ? l : '';
  }

  function setUnread(n) {
    unreadCount = Math.max(0, Number(n) || 0);
    ui.setUnreadCount(unreadCount);
    el.markAll.disabled = unreadCount === 0;
    el.sub.textContent = unreadCount > 0
      ? 'You have ' + unreadCount + ' unread ' + (unreadCount === 1 ? 'notification.' : 'notifications.')
      : 'You are all caught up.';
    renderTabs();
  }

  /* ---------- tabs ---------- */
  function renderTabs() {
    el.tabs.innerHTML = TABS.map(function (t) {
      var on = t.key === tab;
      var count = t.key === 'unread' && loaded && unreadCount > 0
        ? '<span class="tab__count tab__count--alert">' + (unreadCount > 99 ? '99+' : unreadCount) + '</span>' : '';
      return '<button type="button" class="tab" role="tab" id="nt-tab-' + t.key + '" data-tab="' + t.key + '" aria-selected="' + on + '" aria-controls="nt-panel" tabindex="' + (on ? 0 : -1) + '">' +
        esc(t.label) + count + '</button>';
    }).join('');
    el.panel.setAttribute('aria-labelledby', 'nt-tab-' + tab);
  }

  function selectTab(key, focus) {
    if (key === tab) return;
    tab = key;
    page = 1;
    try {
      window.history.replaceState(null, '', window.location.pathname + (key === 'unread' ? '?tab=unread' : ''));
    } catch (e) { /* ignore */ }
    renderTabs();
    if (focus) { var b = document.getElementById('nt-tab-' + key); if (b) b.focus(); }
    load();
  }

  /* ---------- rendering ---------- */
  function skeleton() {
    var one = '<div class="nt-skeleton" aria-hidden="true"><div class="skeleton"></div><div><div class="skeleton sk-line w-40"></div><div class="skeleton sk-line w-80"></div></div></div>';
    el.list.setAttribute('aria-busy', 'true');
    el.list.innerHTML = '<div class="nt-list">' + one + one + one + one + '</div>';
    el.pagination.innerHTML = '';
  }

  function item(n) {
    var link = safeLink(n.link);
    var unread = !n.isRead;
    var type = TYPE_ICON[n.type] ? n.type : 'system';
    var tag = link ? 'a' : 'button';
    return '<li class="nt-item' + (unread ? ' is-unread' : '') + '" data-id="' + esc(n._id) + '">' +
      '<' + tag + ' class="nt-row"' + (link ? ' href="' + esc(link) + '"' : ' type="button"') +
      ' data-open="' + esc(n._id) + '" data-link="' + esc(link) + '" data-unread="' + unread + '">' +
      '<span class="nt-icon nt-icon--' + type + '" title="' + esc(TYPE_LABEL[type]) + '">' + ui.icon(TYPE_ICON[type]) + '</span>' +
      '<span class="nt-body"><span class="nt-title">' + esc(n.title || TYPE_LABEL[type]) + '</span>' +
      '<span class="nt-msg">' + esc(n.message) + '</span>' +
      '<span class="nt-time"><time datetime="' + esc(n.createdAt) + '" title="' + esc(ui.formatDateTime(n.createdAt)) + '">' + esc(ui.timeAgo(n.createdAt)) + '</time>' +
      (link ? '<span class="nt-link-hint">View ' + ui.icon('arrow') + '</span>' : '') + '</span></span>' +
      (unread ? '<span class="nt-dot"><span class="sr-only">Unread</span></span>' : '') +
      '</' + tag + '>' +
      '<button type="button" class="icon-btn nt-item__del" data-delete="' + esc(n._id) + '" aria-label="Delete notification">' + ui.icon('trash') + '</button></li>';
  }

  function render(d) {
    var items = (d && d.items) || [];
    el.list.removeAttribute('aria-busy');
    if (!items.length) {
      ui.renderEmpty(el.list, tab === 'unread'
        ? { title: 'No unread notifications', message: 'You are all caught up. New updates will appear here.' }
        : { title: 'No notifications yet', message: 'Updates about applications, reminders and announcements will show up here.' });
      el.pagination.innerHTML = '';
      return;
    }
    el.list.innerHTML = '<ul class="nt-list">' + items.map(item).join('') + '</ul>';
    ui.renderPagination(el.pagination, { page: d.page, totalPages: d.totalPages }, function (n) {
      page = n;
      load();
      el.tabs.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  /* ---------- data ---------- */
  async function load(opts) {
    opts = opts || {};
    var my = ++reqId;
    if (!opts.silent) skeleton();
    try {
      var d = await VH.api.get('/notifications', { unread: tab === 'unread' ? 'true' : '', page: page, limit: LIMIT });
      if (my !== reqId) return;
      if (d && d.total > 0 && !(d.items || []).length && page > 1) {
        page = Math.max(1, d.totalPages || 1);
        return load(opts);
      }
      loaded = true;
      setUnread(d && d.unreadCount);
      render(d);
    } catch (err) {
      if (my !== reqId) return;
      if (opts.silent) ui.toast(err.message || 'Could not refresh notifications.', 'error');
      else { el.pagination.innerHTML = ''; ui.renderError(el.list, err, function () { load(); }); }
    }
  }

  /* ---------- actions ---------- */
  async function openNotification(row, e) {
    var id = row.getAttribute('data-open');
    var link = row.getAttribute('data-link');
    var unread = row.getAttribute('data-unread') === 'true';
    var newTab = e.metaKey || e.ctrlKey || e.shiftKey;
    var navigate = !!link && !newTab;
    if (navigate) e.preventDefault();

    if (unread) {
      var marked = VH.api.patch('/notifications/' + encodeURIComponent(id) + '/read').then(function () {
        var li = row.closest('.nt-item');
        if (li) li.classList.remove('is-unread');
        row.setAttribute('data-unread', 'false');
        var dot = row.querySelector('.nt-dot');
        if (dot) dot.remove();
        setUnread(unreadCount - 1);
        if (!navigate && tab === 'unread') load({ silent: true });
      }).catch(function (err) {
        if (!navigate) ui.toast(err.message || 'Could not mark as read.', 'error');
      });
      if (navigate) await marked;
    }
    if (navigate) window.location.href = link;
  }

  async function markAll() {
    ui.setLoading(el.markAll, true);
    try {
      var r = await VH.api.patch('/notifications/read-all');
      var n = (r && r.updated) || 0;
      ui.toast(n > 0 ? n + (n === 1 ? ' notification' : ' notifications') + ' marked as read.' : 'Everything was already read.', 'success');
      await load({ silent: true });
    } catch (err) {
      ui.toast(err.message || 'Could not mark notifications as read.', 'error');
    } finally {
      ui.setLoading(el.markAll, false);
      el.markAll.disabled = unreadCount === 0;
    }
  }

  async function remove(btn) {
    var id = btn.getAttribute('data-delete');
    ui.setLoading(btn, true);
    try {
      await VH.api.del('/notifications/' + encodeURIComponent(id));
      ui.toast('Notification deleted.', 'info');
      await load({ silent: true });
    } catch (err) {
      ui.setLoading(btn, false);
      ui.toast(err.message || 'Could not delete the notification.', 'error');
    }
  }

  /* ---------- init ---------- */
  (async function init() {
    await VH.ready;
    await VH.auth.requireUser(); // any role
    ui.renderSidebar('notifications');

    el.tabs = document.getElementById('nt-tabs');
    el.panel = document.getElementById('nt-panel');
    el.list = document.getElementById('nt-list');
    el.pagination = document.getElementById('nt-pagination');
    el.markAll = document.getElementById('mark-all');
    el.sub = document.getElementById('nt-sub');

    if (ui.qs('tab') === 'unread') tab = 'unread';
    renderTabs();

    el.tabs.addEventListener('click', function (e) {
      var b = e.target.closest('[data-tab]');
      if (b) selectTab(b.getAttribute('data-tab'));
    });
    el.tabs.addEventListener('keydown', function (e) {
      var i = TABS.map(function (t) { return t.key; }).indexOf(tab), n = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') n = (i + 1) % TABS.length;
      else if (e.key === 'Home') n = 0;
      else if (e.key === 'End') n = TABS.length - 1;
      if (n >= 0) { e.preventDefault(); selectTab(TABS[n].key, true); }
    });
    el.list.addEventListener('click', function (e) {
      var del = e.target.closest('[data-delete]');
      if (del) { remove(del); return; }
      var row = e.target.closest('[data-open]');
      if (row) openNotification(row, e);
    });
    el.markAll.addEventListener('click', markAll);

    load();
  })();
})();
