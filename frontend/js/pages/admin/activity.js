/* VolunteerHub - pages/admin/activity.js
   GET /admin/activity?page&limit -> timeline feed of the ActivityLog, grouped by day. */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml, admin = VH.admin;

  var ICONS = { application: 'clipboard', opportunity: 'list', user: 'user', hours: 'clock', category: 'tag', organization: 'building' };

  /** action like "application.created" -> { icon, tone } */
  function describe(action) {
    var parts = String(action || '').split('.');
    var verb = parts[1] || '';
    var tone = 'neutral';
    if (/deleted|rejected|cancelled|suspended/.test(verb)) tone = 'danger';
    else if (/created|registered|accepted|verified|recorded/.test(verb)) tone = 'success';
    else if (/updated|moderated|role_changed|announcement|pending/.test(verb)) tone = 'info';
    return { icon: ICONS[parts[0]] || 'activity', tone: tone };
  }

  function dayLabel(d) {
    var x = new Date(d);
    if (isNaN(x)) return 'Earlier';
    var start = function (v) { return new Date(v.getFullYear(), v.getMonth(), v.getDate()).getTime(); };
    var diff = Math.round((start(new Date()) - start(x)) / 86400000);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Yesterday';
    return ui.formatDate(x, { weekday: 'long', month: 'long', day: 'numeric', year: x.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  }

  function item(e) {
    var d = describe(e.action);
    var actor = e.actor && typeof e.actor === 'object' ? e.actor : null;
    var who = actor ? '<strong>' + esc(actor.fullName) + '</strong>' + (actor.role ? ' <span class="chip">' + esc(actor.role) + '</span>' : '') : '<span class="muted">System</span>';
    return '<li class="admin-feed__item"><span class="admin-feed__icon tone-' + d.tone + '" aria-hidden="true">' + ui.icon(d.icon) + '</span>' +
      '<div class="admin-feed__body"><p class="admin-feed__summary">' + esc(e.summary || e.action) + '</p>' +
      '<div class="admin-feed__meta"><span>' + who + '</span><span aria-hidden="true">&middot;</span>' +
      '<time datetime="' + esc(e.createdAt) + '" title="' + esc(ui.formatDateTime(e.createdAt)) + '">' + esc(ui.timeAgo(e.createdAt)) + '</time>' +
      '<code class="admin-feed__action">' + esc(e.action) + '</code></div></div></li>';
  }

  function renderFeed(items) {
    var groups = [], last = null;
    items.forEach(function (e) {
      var label = dayLabel(e.createdAt);
      if (!last || last.label !== label) { last = { label: label, rows: [] }; groups.push(last); }
      last.rows.push(e);
    });
    return groups.map(function (g) {
      return '<section class="admin-feed__group"><h2 class="admin-feed__day">' + esc(g.label) + '</h2><ol class="admin-feed">' + g.rows.map(item).join('') + '</ol></section>';
    }).join('');
  }

  admin.register('activity', {
    title: 'Activity',
    mount: function (root) {
      root.innerHTML = admin.header('Activity', 'An audit trail of the main actions taken on VolunteerHub, newest first.',
        '<button type="button" class="btn btn-secondary btn-sm" id="act-refresh">' + ui.icon('refresh') + 'Refresh</button>') +
        '<div id="activity-list"></div>';
      var list = admin.dataList({
        host: root.querySelector('#activity-list'),
        noun: 'events',
        columns: [],
        fetch: function (page) { return VH.api.get('/admin/activity', { page: page, limit: 20 }); },
        renderList: renderFeed,
        empty: function () { return { title: 'No activity yet', message: 'Actions such as sign-ups, applications and moderation will be logged here.' }; }
      });
      root.querySelector('#act-refresh').addEventListener('click', function () { list.load(1); });
      list.load(1);
    }
  });
})();
