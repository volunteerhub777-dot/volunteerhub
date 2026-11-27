/* VolunteerHub - pages/volunteer-dashboard.js
   GET   /users/me/dashboard              stats, upcoming, applications, recommended, notifications
   PATCH /applications/:id/cancel         cancel a pending / accepted application
   PATCH /notifications/:id/read          mark a notification read when it is clicked
   GET   /notifications/unread-count      refresh the navbar badge */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml;

  var content, SHELL = '';

  var TYPE_ICON = { application_status: 'clipboard', event_reminder: 'clock', announcement: 'bell', system: 'info' };

  /* ---------- helpers ---------- */
  function $(id) { return document.getElementById(id); }

  function dayDiff(t) {
    var a = new Date(); a.setHours(0, 0, 0, 0);
    var b = new Date(t); b.setHours(0, 0, 0, 0);
    return Math.round((b - a) / 86400000);
  }

  /** Human "time until" text for an upcoming start date. */
  function timeUntil(d) {
    var t = new Date(d).getTime();
    if (isNaN(t)) return { text: '', soon: false };
    var ms = t - Date.now();
    if (ms <= 0) return { text: 'In progress', soon: true };
    var mins = Math.round(ms / 60000);
    if (mins < 60) return { text: 'Starts in ' + mins + ' min', soon: true };
    var days = dayDiff(t);
    if (days <= 0) return { text: 'Today, in ' + Math.round(ms / 3600000) + ' h', soon: true };
    if (days === 1) return { text: 'Tomorrow', soon: true };
    if (days < 14) return { text: 'In ' + days + ' days', soon: days <= 3 };
    if (days < 60) return { text: 'In ' + Math.round(days / 7) + ' weeks', soon: false };
    return { text: 'In ' + Math.round(days / 30) + ' months', soon: false };
  }

  function oppHref(o) { return '/opportunity-details.html?id=' + encodeURIComponent((o && (o._id || o.id)) || ''); }

  function safeLink(l) {
    if (typeof l !== 'string') return '';
    l = l.trim();
    return l.charAt(0) === '/' && l.charAt(1) !== '/' && l.indexOf('\\') < 0 ? l : '';
  }

  function locText(o) {
    var loc = (o && o.location) || {};
    return loc.type === 'remote' ? 'Remote' : ui.locationText(loc);
  }

  function formatHours(n) {
    n = Number(n) || 0;
    return Number.isInteger(n) ? String(n) : n.toFixed(1);
  }

  async function refreshBadge() {
    try {
      var r = await VH.api.get('/notifications/unread-count', null, { silent401: true });
      ui.setUnreadCount(r && r.count);
    } catch (e) { /* ignore */ }
  }

  /* ---------- skeletons ---------- */
  function listSkeleton(n) {
    var h = '';
    for (var i = 0; i < n; i++) {
      h += '<div class="vol-sk" aria-hidden="true"><div class="skeleton sk-line w-40"></div><div class="skeleton sk-title"></div><div class="skeleton sk-line w-60"></div></div>';
    }
    return h;
  }
  function mountShell() {
    content.innerHTML = SHELL;
    var stats = '';
    for (var i = 0; i < 4; i++) stats += '<div class="stat-tile" aria-hidden="true"><div class="skeleton sk-line w-40"></div><div class="skeleton sk-title"></div></div>';
    $('stats').setAttribute('aria-busy', 'true');
    $('stats').innerHTML = stats;
    $('upcoming').setAttribute('aria-busy', 'true');
    $('upcoming').innerHTML = '<div class="vd-events" aria-hidden="true"><div class="skeleton vd-event vd-event--sk"></div><div class="skeleton vd-event vd-event--sk"></div></div>';
    $('applications').innerHTML = listSkeleton(2);
    $('notifications').innerHTML = listSkeleton(2);
    ui.renderSkeletonCards($('recommended'), 3);
  }

  /* ---------- renderers ---------- */
  /** Number of earned achievements, or null when the API did not send any (older backend). */
  function earnedCount(list) {
    if (!Array.isArray(list)) return null;
    return list.filter(function (a) { return a && a.earned; }).length;
  }

  function renderStats(s, achievements) {
    s = s || {};
    var joined = s.eventsJoined != null ? s.eventsJoined : (Number(s.completedEvents) || 0) + (Number(s.upcomingEvents) || 0);
    var earned = earnedCount(achievements);
    var tiles = [
      { icon: 'heart', value: joined, label: 'Events joined', tone: 'peach' },
      { icon: 'clock', value: s.totalHours, label: 'Hours volunteered', tone: 'sand' }
    ];
    if (earned !== null) tiles.push({ icon: 'star', value: earned, label: earned === 1 ? 'Achievement' : 'Achievements', tone: 'gold' });
    tiles.push({ icon: 'calendar', value: s.upcomingEvents, label: 'Upcoming events', tone: 'mint' });
    var host = $('stats');
    host.removeAttribute('aria-busy');
    host.innerHTML = tiles.map(function (t) {
      return '<div class="stat-tile stat-tile--' + t.tone + '"><span class="stat-tile__icon" aria-hidden="true">' + ui.icon(t.icon) + '</span>' +
        '<span class="stat-tile__value">0</span><span class="stat-tile__label">' + esc(t.label) + '</span></div>';
    }).join('');
    host.querySelectorAll('.stat-tile__value').forEach(function (el, i) {
      var t = tiles[i], n = Number(t.value) || 0;
      if (Number.isInteger(n)) ui.countUp(el, n, { duration: 900 }); else el.textContent = formatHours(n);
    });
  }

  function eventCard(app) {
    var o = app.opportunity || {};
    var start = new Date(o.startDate);
    var until = timeUntil(o.startDate);
    var when = isNaN(start) ? '' : start.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) +
      ' at ' + start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    var href = oppHref(o);
    return '<article class="vd-event">' +
      '<div class="vd-event__media">' + (VH.dash ? VH.dash.photo(o, 'vd-event__photo') : '') +
      (until.text ? '<span class="vd-until vd-event__chip' + (until.soon ? ' vd-until--soon' : '') + '">' + esc(until.text) + '</span>' : '') + '</div>' +
      '<div class="vd-event__body">' +
      '<h3 class="vd-event__title"><a href="' + esc(href) + '">' + esc(o.title || 'Untitled opportunity') + '</a></h3>' +
      '<ul class="vd-event__meta">' +
      (when ? '<li>' + ui.icon('calendar') + '<span>' + esc(when) + '</span></li>' : '') +
      '<li>' + ui.icon(((o.location || {}).type === 'remote') ? 'laptop' : 'pin') + '<span>' + esc(locText(o)) + '</span></li></ul>' +
      '<a class="btn btn-primary btn-sm vd-event__cta" href="' + esc(href) + '">View Details<span class="sr-only"> for ' + esc(o.title || 'this event') + '</span></a>' +
      '</div></article>';
  }

  function renderUpcoming(list) {
    var host = $('upcoming');
    host.removeAttribute('aria-busy');
    if (!list || !list.length) {
      ui.renderEmpty(host, {
        title: 'No upcoming events',
        message: 'Once an organization accepts your application, the event shows up here.',
        actionHtml: '<a class="btn btn-primary btn-sm" href="/opportunities.html">Browse opportunities</a>'
      });
      host.firstChild.classList.add('state--flat');
      return;
    }
    host.innerHTML = '<div class="vd-events">' + list.slice(0, 4).map(eventCard).join('') + '</div>';
  }

  /* ---------- achievements ---------- */
  var BADGE_ICON = [
    [/hour|time/, 'clock'], [/org|team/, 'building'], [/appl|first/, 'clipboard'],
    [/categor|cause|explor/, 'tag'], [/streak|regular|consisten/, 'activity'], [/event|join|volunteer/, 'calendar']
  ];
  function badgeIcon(key) {
    var k = String(key || '').toLowerCase();
    for (var i = 0; i < BADGE_ICON.length; i++) if (BADGE_ICON[i][0].test(k)) return BADGE_ICON[i][1];
    return 'star';
  }

  function badgeCard(a) {
    var target = Number(a.target) || 0, progress = Math.max(0, Number(a.progress) || 0);
    var earned = !!a.earned;
    var pct = target ? Math.min(100, Math.round((progress / target) * 100)) : (earned ? 100 : 0);
    return '<article class="vd-badge' + (earned ? ' is-earned' : ' is-locked') + '">' +
      '<span class="vd-badge__icon" aria-hidden="true">' + ui.icon(earned ? badgeIcon(a.key) : 'star') + '</span>' +
      '<div class="vd-badge__body"><h3 class="vd-badge__title">' + esc(a.title || 'Achievement') + '</h3>' +
      (a.description ? '<p class="vd-badge__desc">' + esc(a.description) + '</p>' : '') +
      (earned
        ? '<span class="vd-badge__state">' + ui.icon('check') + 'Earned</span>'
        : '<div class="vd-badge__progress"><div class="vd-badge__bar" role="img" aria-label="' + esc(progress + ' of ' + target) + '"><span class="meter__fill" data-pct="' + pct + '"></span></div>' +
          '<span class="vd-badge__count">' + esc(progress + '/' + target) + '</span></div>') +
      '</div></article>';
  }

  function renderAchievements(list) {
    var sec = $('achievements-section');
    if (!sec) return;
    if (!Array.isArray(list) || !list.length) { sec.hidden = true; return; }
    sec.hidden = false;
    var sorted = list.slice().sort(function (a, b) { return (b.earned ? 1 : 0) - (a.earned ? 1 : 0); });
    $('achievements').innerHTML = sorted.map(badgeCard).join('');
    $('achievements-count').textContent = earnedCount(list) + ' of ' + list.length + ' earned';
  }

  function applicationRow(app) {
    var o = app.opportunity || {}, org = o.organization || {};
    var canCancel = (app.status === 'pending' || app.status === 'accepted') && new Date(o.startDate).getTime() > Date.now();
    return '<li class="vol-item">' +
      '<div class="vol-item__body"><a class="vol-item__title" href="' + esc(oppHref(o)) + '">' + esc(o.title || 'Untitled opportunity') + '</a>' +
      '<div class="vol-item__sub"><span>' + ui.icon('building') + esc(org.name || 'Independent organization') + '</span>' +
      '<span>' + ui.icon('calendar') + esc(ui.formatDateRange(o.startDate, o.endDate)) + '</span></div></div>' +
      '<div class="vol-item__aside">' + ui.statusBadge(app.status) +
      (canCancel ? '<button type="button" class="btn btn-danger-ghost btn-sm" data-cancel="' + esc(app._id) + '" data-title="' + esc(o.title || 'this opportunity') + '">Cancel</button>' : '') +
      '</div></li>';
  }

  function renderApplications(list) {
    var host = $('applications');
    if (!list || !list.length) {
      ui.renderEmpty(host, {
        title: 'No active applications',
        message: 'Find something that fits your skills and apply in a minute.',
        actionHtml: '<a class="btn btn-primary btn-sm" href="/opportunities.html">Find opportunities</a>'
      });
      host.firstChild.classList.add('state--flat');
      return;
    }
    host.innerHTML = '<ul class="vol-list">' + list.map(applicationRow).join('') + '</ul>';
  }

  function renderRecommended(list, user) {
    var host = $('recommended'), tip = $('recommended-tip');
    host.removeAttribute('aria-busy');
    var hasProfile = ((user && user.skills) || []).length || ((user && user.interests) || []).length;
    tip.innerHTML = hasProfile ? '' :
      '<div class="alert alert-info vd-tip" role="note">' + ui.icon('info') +
      '<div>Add your skills and interests on your <a href="/volunteer-profile.html">profile</a> to get recommendations that fit you.</div></div>';
    if (!list || !list.length) {
      ui.renderEmpty(host, {
        title: 'No recommendations yet',
        message: 'Add skills and interests to your profile and we will suggest opportunities that match them.',
        actionHtml: '<a class="btn btn-primary" href="/volunteer-profile.html">Update my profile</a>'
      });
      return;
    }
    host.innerHTML = list.map(ui.opportunityCard).join('');
  }

  function notifRow(n) {
    var link = safeLink(n.link);
    var unread = !n.isRead;
    var type = TYPE_ICON[n.type] ? n.type : 'system';
    var tag = link ? 'a' : 'button';
    return '<li><' + tag + ' class="nt-row' + (unread ? ' is-unread' : '') + '"' + (link ? ' href="' + esc(link) + '"' : ' type="button"') +
      ' data-notif="' + esc(n._id) + '" data-unread="' + unread + '" data-link="' + esc(link) + '">' +
      '<span class="nt-icon nt-icon--' + type + '">' + ui.icon(TYPE_ICON[type]) + '</span>' +
      '<span class="nt-body"><span class="nt-title">' + esc(n.title || 'Notification') + '</span>' +
      '<span class="nt-msg">' + esc(n.message) + '</span>' +
      '<span class="nt-time">' + esc(ui.timeAgo(n.createdAt)) + '</span></span>' +
      (unread ? '<span class="nt-dot"><span class="sr-only">Unread</span></span>' : '') +
      '</' + tag + '></li>';
  }

  function renderNotifications(list) {
    var host = $('notifications');
    if (!list || !list.length) {
      ui.renderEmpty(host, { title: 'You are all caught up', message: 'Updates about your applications and events will appear here.' });
      host.firstChild.classList.add('state--flat');
      return;
    }
    host.innerHTML = '<ul class="vol-list">' + list.map(notifRow).join('') + '</ul>';
  }

  function setGreeting(fullName) {
    var first = String(fullName || '').trim().split(/\s+/)[0];
    $('greeting').innerHTML = 'Welcome back' + (first ? ', ' + esc(first) : '') + '! <span aria-hidden="true">&#128075;</span>';
  }

  function render(d) {
    if (d.user && d.user.fullName) setGreeting(d.user.fullName);
    renderStats(d.stats, d.achievements);
    renderAchievements(d.achievements);
    renderUpcoming(d.upcoming);
    renderApplications(d.applications);
    renderRecommended(d.recommended, d.user);
    renderNotifications(d.notifications);
  }

  /* ---------- data ---------- */
  async function load(silent) {
    if (!silent) mountShell();
    try {
      var d = await VH.api.get('/users/me/dashboard');
      render(d || {});
    } catch (err) {
      if (silent) ui.toast(err.message || 'Could not refresh the dashboard.', 'error');
      else ui.renderError(content, err, function () { load(false); });
    }
  }

  async function cancelApplication(btn) {
    var id = btn.getAttribute('data-cancel'), title = btn.getAttribute('data-title');
    var yes = await ui.confirm({
      title: 'Cancel this application?',
      message: 'Your application for "' + title + '" will be withdrawn and the organization will be notified.',
      confirmText: 'Yes, cancel it',
      cancelText: 'Keep it',
      danger: true
    });
    if (!yes) return;
    ui.setLoading(btn, true);
    try {
      await VH.api.patch('/applications/' + encodeURIComponent(id) + '/cancel');
      ui.toast('Application cancelled.', 'success');
      await load(true);
    } catch (err) {
      ui.setLoading(btn, false);
      ui.toast(err.message || 'Could not cancel the application.', 'error');
    }
  }

  async function openNotification(row, e) {
    var id = row.getAttribute('data-notif');
    var link = row.getAttribute('data-link');
    var unread = row.getAttribute('data-unread') === 'true';
    var newTab = e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1;
    if (link && !newTab) e.preventDefault();
    if (unread) {
      var marked = VH.api.patch('/notifications/' + encodeURIComponent(id) + '/read').then(function () {
        row.classList.remove('is-unread');
        row.setAttribute('data-unread', 'false');
        var dot = row.querySelector('.nt-dot');
        if (dot) dot.remove();
        refreshBadge();
      }).catch(function () { /* navigation should still work */ });
      if (link && !newTab) await marked;
    }
    if (link && !newTab) window.location.href = link;
  }

  /* ---------- init ---------- */
  (async function init() {
    await VH.ready;
    var me = await VH.auth.requireUser({ roles: ['volunteer'] });
    ui.renderSidebar('dashboard');

    content = $('dash-content');
    SHELL = content.innerHTML;

    setGreeting(me.user && me.user.fullName);

    content.addEventListener('click', function (e) {
      var cancel = e.target.closest('[data-cancel]');
      if (cancel) { cancelApplication(cancel); return; }
      var row = e.target.closest('.nt-row');
      if (row) openNotification(row, e);
    });

    load(false);
  })();
})();
