/* VolunteerHub - pages/admin/messages.js
   Contact-form inbox (hash #messages).
   GET    /admin/messages?status&page&limit  -> { items, page, limit, total, totalPages, counts:{new,read,archived} }
   PATCH  /admin/messages/:id { status: 'new' | 'read' | 'archived' }
   DELETE /admin/messages/:id
   Tabs New / Read / Archived with counts, a table that stacks into cards on narrow screens,
   a modal with the full message + mailto reply, auto "read" when a new message is opened. */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml, admin = VH.admin, td = admin.td;

  var TABS = [
    { key: 'new', label: 'New' },
    { key: 'read', label: 'Read' },
    { key: 'archived', label: 'Archived' }
  ];
  var EMPTY = {
    new: { title: 'No new messages', message: 'Messages sent through the contact form show up here. You are all caught up.' },
    read: { title: 'No read messages', message: 'Messages you have opened stay here until you archive or delete them.' },
    archived: { title: 'Nothing archived', message: 'Archive a message to keep it out of your way without deleting it.' }
  };
  var EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

  var state = { status: 'new', page: 1 };
  var list = null;
  var rootEl = null;
  var cache = {};   // id -> message from the page currently shown
  var counts = { new: 0, read: 0, archived: 0 };

  /* ---------- helpers ---------- */
  function preview(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    return t.length > 110 ? t.slice(0, 110).trim() + '…' : t;
  }

  function mailto(m) {
    var email = String(m.email || '').trim();
    if (!EMAIL_RE.test(email)) return '';
    return 'mailto:' + email + '?subject=' + encodeURIComponent('Re: ' + (m.subject || 'Your message to VolunteerHub'));
  }

  function setCounts(c) {
    if (!c) return;
    TABS.forEach(function (t) { counts[t.key] = Number(c[t.key]) || 0; });
    if (!rootEl) return;
    TABS.forEach(function (t) {
      var el = rootEl.querySelector('[data-count="' + t.key + '"]');
      if (el) el.textContent = String(counts[t.key]);
    });
    var hint = rootEl.querySelector('#msg-new-hint');
    if (hint) hint.hidden = !(counts['new'] > 0);
    // keep a number on the sidebar link, when there is one
    var link = document.querySelector('.dash-link[data-key="messages"]');
    if (link) {
      var badge = link.querySelector('.count');
      if (counts['new'] > 0) {
        if (!badge) { badge = document.createElement('span'); badge.className = 'count'; link.appendChild(badge); }
        badge.textContent = String(counts['new']);
      } else if (badge) badge.remove();
    }
  }

  /* ---------- table ---------- */
  function row(m) {
    var id = admin.id(m);
    cache[id] = m;
    var isNew = m.status === 'new';
    var from = '<div class="msg-from">' + (isNew ? '<span class="msg-dot" title="New"><span class="sr-only">New message</span></span>' : '') +
      '<div class="admin-cell-text"><button type="button" class="msg-open' + (isNew ? ' is-new' : '') + '" data-act="open" data-id="' + esc(id) + '">' + esc(m.name || 'Anonymous') + '</button>' +
      '<div class="cell-sub break">' + esc(m.email || '') + '</div></div></div>';
    var subject = '<div class="msg-subject' + (isNew ? ' is-new' : '') + '">' + esc(m.subject || '(no subject)') + '</div>' +
      '<div class="msg-preview">' + esc(preview(m.message)) + '</div>';
    var archived = m.status === 'archived';
    var actions = '<div class="actions">' +
      '<button type="button" class="btn btn-secondary btn-sm" data-act="open" data-id="' + esc(id) + '">Open</button>' +
      '<button type="button" class="btn btn-secondary btn-sm btn-icon" data-act="' + (archived ? 'restore' : 'archive') + '" data-id="' + esc(id) + '" aria-label="' + (archived ? 'Restore' : 'Archive') + ' message from ' + esc(m.name || 'sender') + '" title="' + (archived ? 'Move back to Read' : 'Archive') + '">' + ui.icon(archived ? 'refresh' : 'layers') + '</button>' +
      '<button type="button" class="btn btn-danger-ghost btn-sm btn-icon" data-act="delete" data-id="' + esc(id) + '" aria-label="Delete message from ' + esc(m.name || 'sender') + '" title="Delete">' + ui.icon('trash') + '</button></div>';
    return '<tr data-id="' + esc(id) + '" class="msg-row' + (isNew ? ' is-new' : '') + '">' +
      td('', from, 'cell-primary') +
      td('Message', subject, 'msg-cell') +
      td('Received', '<span title="' + esc(ui.formatDateTime(m.createdAt)) + '">' + esc(ui.timeAgo(m.createdAt)) + '</span>', 'nowrap') +
      td('Actions', actions, 'cell-actions') + '</tr>';
  }

  /* ---------- mutations ---------- */
  async function setStatus(id, status, quiet) {
    var done = await admin.run(null, function () { return VH.api.patch('/admin/messages/' + encodeURIComponent(id), { status: status }); });
    if (done === undefined) return false;
    if (cache[id]) cache[id].status = status;
    if (!quiet) ui.toast(status === 'archived' ? 'Message archived.' : status === 'read' ? 'Message moved to Read.' : 'Message marked as new.');
    list.reload();
    return true;
  }

  async function removeMessage(id, msg) {
    var m = msg || cache[id] || {};
    var ok = await ui.confirm({
      title: 'Delete this message?',
      message: 'The message from ' + (m.name || 'this sender') + ' will be permanently deleted. This cannot be undone. Archive it instead if you may need it later.',
      confirmText: 'Delete message',
      danger: true
    });
    if (!ok) return false;
    var done = await admin.run(null, function () { return VH.api.del('/admin/messages/' + encodeURIComponent(id)); });
    if (done === undefined) return false;
    ui.toast('Message deleted.');
    list.reload();
    return true;
  }

  /* ---------- modal ---------- */
  function openMessage(id) {
    var m = cache[id];
    if (!m) return;
    var reply = mailto(m);
    var archived = m.status === 'archived';
    var html = '<div class="msg-modal">' +
      '<dl class="msg-modal__meta">' +
      '<div><dt>From</dt><dd>' + esc(m.name || 'Anonymous') + '</dd></div>' +
      '<div><dt>Email</dt><dd class="break">' + (reply ? '<a href="' + esc(reply) + '">' + esc(m.email) + '</a>' : esc(m.email || 'Not provided')) + '</dd></div>' +
      '<div><dt>Received</dt><dd>' + esc(ui.formatDateTime(m.createdAt)) + ' <span class="muted">(' + esc(ui.timeAgo(m.createdAt)) + ')</span></dd></div>' +
      (m.user ? '<div><dt>Account</dt><dd>Signed-in user</dd></div>' : '') +
      '</dl>' +
      '<div class="msg-modal__text" tabindex="0">' + esc(m.message || '') + '</div>' +
      '<div class="modal__actions msg-modal__actions">' +
      '<button type="button" class="btn btn-danger-ghost" data-m="delete">' + ui.icon('trash') + 'Delete</button>' +
      '<button type="button" class="btn btn-secondary" data-m="' + (archived ? 'restore' : 'archive') + '">' + ui.icon(archived ? 'refresh' : 'layers') + (archived ? 'Restore' : 'Archive') + '</button>' +
      (reply ? '<a class="btn btn-primary" href="' + esc(reply) + '">' + ui.icon('mail') + 'Reply by email</a>' : '') +
      '</div></div>';
    var modal = ui.openModal({ title: m.subject || '(no subject)', html: html, size: 'lg' });
    modal.root.classList.add('msg-dialog');

    modal.root.addEventListener('click', async function (e) {
      var b = e.target.closest('[data-m]');
      if (!b) return;
      var act = b.getAttribute('data-m');
      if (act === 'delete') { if (await removeMessage(id, m)) modal.close(true); }
      else if (act === 'archive') { if (await setStatus(id, 'archived')) modal.close(true); }
      else if (act === 'restore') { if (await setStatus(id, 'read')) modal.close(true); }
    });

    // Opening a new message marks it as read.
    if (m.status === 'new') setStatus(id, 'read', true);
  }

  function onClick(e) {
    var b = e.target.closest('button[data-act]');
    if (b) {
      var id = b.getAttribute('data-id'), act = b.getAttribute('data-act');
      if (act === 'open') openMessage(id);
      else if (act === 'archive') setStatus(id, 'archived');
      else if (act === 'restore') setStatus(id, 'read');
      else if (act === 'delete') removeMessage(id);
      return;
    }
    // Clicking anywhere else on the row opens it too.
    if (e.target.closest('a, select, input, textarea')) return;
    var tr = e.target.closest('tr[data-id]');
    if (tr) openMessage(tr.getAttribute('data-id'));
  }

  /* ---------- tabs ---------- */
  function tabsHtml() {
    return '<div class="tabs msg-tabs" role="group" aria-label="Filter messages by status">' + TABS.map(function (t) {
      return '<button type="button" class="tab' + (t.key === state.status ? ' is-active' : '') + '" data-tab="' + t.key + '" aria-pressed="' + (t.key === state.status) + '">' +
        esc(t.label) + '<span class="msg-count" data-count="' + t.key + '">' + esc(counts[t.key]) + '</span></button>';
    }).join('') + '</div>';
  }

  function selectTab(key) {
    if (key === state.status) return;
    state.status = key;
    state.page = 1;
    rootEl.querySelectorAll('.msg-tabs .tab').forEach(function (b) {
      var on = b.getAttribute('data-tab') === key;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    list.load(1);
  }

  admin.register('messages', {
    title: 'Messages',
    mount: function (root) {
      rootEl = root;
      cache = {};
      state.page = 1;
      root.innerHTML = admin.header('Messages', 'Questions and feedback sent through the contact form.',
        '<button type="button" class="btn btn-secondary btn-sm" id="msg-refresh">' + ui.icon('refresh') + 'Refresh</button>') +
        tabsHtml() + '<div id="msg-list" class="msg-list"></div>';
      var host = root.querySelector('#msg-list');
      list = admin.dataList({
        host: host,
        noun: 'messages',
        caption: 'Contact messages',
        columns: [{ label: 'From' }, { label: 'Message' }, { label: 'Received' }, { label: 'Actions', cls: 'text-right' }],
        fetch: function (page) {
          return VH.api.get('/admin/messages', { status: state.status, page: page, limit: 15 }).then(function (data) {
            cache = {};
            setCounts(data && data.counts);
            return data;
          });
        },
        renderRow: row,
        empty: function () { return EMPTY[state.status]; }
      });
      host.addEventListener('click', onClick);
      root.querySelectorAll('.msg-tabs .tab').forEach(function (b) {
        b.addEventListener('click', function () { selectTab(b.getAttribute('data-tab')); });
      });
      root.querySelector('#msg-refresh').addEventListener('click', function () { list.load(1); });
      list.load(1);
    },
    unmount: function () { rootEl = null; list = null; }
  });
})();
