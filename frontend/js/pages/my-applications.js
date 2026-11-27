/* VolunteerHub - pages/my-applications.js
   GET   /applications/me                 every application of the volunteer (all pages are read once)
   PATCH /applications/:id/cancel         cancel a pending / accepted application
   The status tab is kept in the URL (?status=pending). Counts come from the full list. */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml;

  var TABS = [
    { key: 'all', label: 'All' },
    { key: 'pending', label: 'Pending' },
    { key: 'accepted', label: 'Accepted' },
    { key: 'rejected', label: 'Rejected' },
    { key: 'cancelled', label: 'Cancelled' }
  ];

  var apps = null;      // null until loaded
  var active = 'all';
  var tabsEl, listEl, panelEl;

  /* ---------- helpers ---------- */
  function oppHref(o) { return '/opportunity-details.html?id=' + encodeURIComponent((o && (o._id || o.id)) || ''); }

  function canCancel(app) {
    var o = app.opportunity;
    if (app.status !== 'pending' && app.status !== 'accepted') return false;
    return !!o && new Date(o.startDate).getTime() > Date.now();
  }

  function counts() {
    var c = { all: 0, pending: 0, accepted: 0, rejected: 0, cancelled: 0 };
    (apps || []).forEach(function (a) { c.all++; if (c[a.status] !== undefined) c[a.status]++; });
    return c;
  }

  function findApp(id) {
    return (apps || []).filter(function (a) { return a._id === id; })[0] || null;
  }

  function appliedAt(a) { return a.appliedAt || a.createdAt; }

  /* ---------- tabs ---------- */
  function renderTabs() {
    var c = apps ? counts() : null;
    tabsEl.innerHTML = TABS.map(function (t) {
      var on = t.key === active;
      return '<button type="button" class="tab" role="tab" id="tab-' + t.key + '" data-status="' + t.key + '" aria-selected="' + on + '" aria-controls="apps-panel" tabindex="' + (on ? 0 : -1) + '">' +
        esc(t.label) + (c ? '<span class="tab__count">' + c[t.key] + '</span>' : '') + '</button>';
    }).join('');
    panelEl.setAttribute('aria-labelledby', 'tab-' + active);
  }

  function selectTab(key, focus) {
    active = key;
    try {
      var p = new URLSearchParams(window.location.search);
      if (key === 'all') p.delete('status'); else p.set('status', key);
      var q = p.toString();
      window.history.replaceState(null, '', window.location.pathname + (q ? '?' + q : ''));
    } catch (e) { /* ignore */ }
    renderTabs();
    if (focus) { var b = document.getElementById('tab-' + key); if (b) b.focus(); }
    renderList();
  }

  function bindTabs() {
    tabsEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-status]');
      if (b) selectTab(b.getAttribute('data-status'));
    });
    tabsEl.addEventListener('keydown', function (e) {
      var i = TABS.map(function (t) { return t.key; }).indexOf(active), n = -1;
      if (e.key === 'ArrowRight') n = (i + 1) % TABS.length;
      else if (e.key === 'ArrowLeft') n = (i - 1 + TABS.length) % TABS.length;
      else if (e.key === 'Home') n = 0;
      else if (e.key === 'End') n = TABS.length - 1;
      if (n >= 0) { e.preventDefault(); selectTab(TABS[n].key, true); }
    });
  }

  /* ---------- list ---------- */
  function row(a) {
    var o = a.opportunity || {}, org = o.organization || {};
    var title = o.title || 'Opportunity no longer available';
    var cancellable = canCancel(a);
    return '<tr>' +
      '<td class="cell-primary" data-label="Opportunity">' +
      (o._id ? '<a class="cell-main" href="' + esc(oppHref(o)) + '">' + esc(title) + '</a>' : '<span class="cell-main">' + esc(title) + '</span>') +
      '<span class="cell-sub">' + esc(org.name || 'Independent organization') + '</span></td>' +
      '<td class="nowrap-cell" data-label="Event dates">' + esc(o.startDate ? ui.formatDateRange(o.startDate, o.endDate) : '-') + '</td>' +
      '<td class="nowrap-cell" data-label="Applied">' + esc(ui.formatDate(appliedAt(a))) + '</td>' +
      '<td data-label="Status">' + ui.statusBadge(a.status) + '</td>' +
      '<td class="cell-actions"><div class="actions">' +
      '<button type="button" class="btn btn-secondary btn-sm" data-view="' + esc(a._id) + '">View details</button>' +
      (cancellable ? '<button type="button" class="btn btn-danger-ghost btn-sm" data-cancel="' + esc(a._id) + '">Cancel</button>' : '') +
      '</div></td></tr>';
  }

  function renderList() {
    if (!apps) return;
    var items = active === 'all' ? apps : apps.filter(function (a) { return a.status === active; });
    if (!items.length) {
      if (active === 'all') {
        ui.renderEmpty(listEl, {
          title: 'You have not applied yet',
          message: 'When you apply to an opportunity, you can follow its progress here.',
          actionHtml: '<a class="btn btn-primary" href="/opportunities.html">Browse opportunities</a>'
        });
      } else {
        ui.renderEmpty(listEl, {
          title: 'No ' + active + ' applications',
          message: 'Nothing to show for this status right now.',
          actionHtml: '<button type="button" class="btn btn-secondary" data-show-all>Show all applications</button>'
        });
      }
      return;
    }
    listEl.removeAttribute('aria-busy');
    listEl.innerHTML = '<div class="stack"><div class="stack-wrap"><table class="stack-table">' +
      '<caption class="sr-only">Your volunteer applications</caption>' +
      '<thead><tr><th scope="col">Opportunity</th><th scope="col">Event dates</th><th scope="col">Applied</th><th scope="col">Status</th>' +
      '<th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>' +
      items.map(row).join('') + '</tbody></table></div></div>';
  }

  /* ---------- data ---------- */
  async function fetchAll() {
    var all = [], page = 1, pages = 1;
    do {
      var d = await VH.api.get('/applications/me', { page: page, limit: 100 });
      all = all.concat((d && d.items) || []);
      pages = (d && d.totalPages) || 1;
      page++;
    } while (page <= pages && page <= 10);
    return all;
  }

  async function load() {
    ui.renderSkeletonRows(listEl, 4);
    try {
      apps = await fetchAll();
      renderTabs();
      renderList();
    } catch (err) {
      apps = null;
      ui.renderError(listEl, err, load);
    }
  }

  /* ---------- actions ---------- */
  async function cancelApplication(id, btn, afterClose) {
    var app = findApp(id);
    if (!app) return;
    var title = (app.opportunity && app.opportunity.title) || 'this opportunity';
    var yes = await ui.confirm({
      title: 'Cancel this application?',
      message: 'Your ' + app.status + ' application for "' + title + '" will be withdrawn and the organization will be notified.',
      confirmText: 'Yes, cancel it',
      cancelText: 'Keep it',
      danger: true
    });
    if (!yes) return;
    if (btn) ui.setLoading(btn, true);
    try {
      var updated = await VH.api.patch('/applications/' + encodeURIComponent(id) + '/cancel');
      var i = apps.indexOf(app);
      if (i >= 0) apps[i] = updated && updated._id ? updated : Object.assign({}, app, { status: 'cancelled' });
      ui.toast('Application cancelled.', 'success');
      if (afterClose) afterClose();
      renderTabs();
      renderList();
    } catch (err) {
      if (btn) ui.setLoading(btn, false);
      ui.toast(err.message || 'Could not cancel the application.', 'error');
    }
  }

  function historyItems(a) {
    var h = Array.isArray(a.statusHistory) ? a.statusHistory.slice() : [];
    if (!h.length) h = [{ status: a.status, changedAt: appliedAt(a), note: a.status === 'pending' ? 'Application submitted' : '' }];
    h.sort(function (x, y) { return new Date(x.changedAt) - new Date(y.changedAt); });
    return h.map(function (s) {
      return '<li><div class="ma-timeline__row">' + ui.statusBadge(s.status) +
        '<time datetime="' + esc(s.changedAt) + '">' + esc(ui.formatDateTime(s.changedAt)) + '</time></div>' +
        (s.note ? '<p>' + esc(s.note) + '</p>' : '') + '</li>';
    }).join('');
  }

  function openDetails(id) {
    var a = findApp(id);
    if (!a) return;
    var o = a.opportunity || {}, org = o.organization || {};
    var isRemote = (o.location || {}).type === 'remote';
    var html = '<div class="ma-modal">' +
      '<dl class="ma-modal__meta">' +
      '<div><dt>Opportunity</dt><dd>' + (o._id ? '<a href="' + esc(oppHref(o)) + '">' + esc(o.title) + '</a>' : esc(o.title || 'No longer available')) + '</dd></div>' +
      '<div><dt>Organization</dt><dd>' + esc(org.name || 'Independent organization') + '</dd></div>' +
      (o.startDate ? '<div><dt>Event dates</dt><dd>' + esc(ui.formatDateRange(o.startDate, o.endDate)) + '</dd></div>' : '') +
      (o.startDate ? '<div><dt>Location</dt><dd>' + esc(isRemote ? 'Remote' : ui.locationText(o.location)) + '</dd></div>' : '') +
      '<div><dt>Applied</dt><dd>' + esc(ui.formatDateTime(appliedAt(a))) + '</dd></div>' +
      '<div><dt>Status</dt><dd>' + ui.statusBadge(a.status) + '</dd></div>' +
      '</dl>' +
      '<h3>Your message</h3>' +
      (a.message ? '<p class="ma-message">' + esc(a.message) + '</p>' : '<p class="ma-message ma-message--empty">You did not include a message.</p>') +
      '<h3>Status history</h3><ol class="timeline ma-timeline">' + historyItems(a) + '</ol>' +
      '<div class="modal__actions mt-6">' +
      '<button type="button" class="btn btn-secondary" data-close>Close</button>' +
      (canCancel(a) ? '<button type="button" class="btn btn-danger-ghost" data-cancel-modal>Cancel application</button>' : '') +
      (o._id ? '<a class="btn btn-primary" href="' + esc(oppHref(o)) + '">View opportunity</a>' : '') +
      '</div></div>';
    var m = ui.openModal({ title: 'Application details', html: html, size: 'lg' });
    m.root.addEventListener('click', function (e) {
      if (e.target.closest('[data-close]')) { m.close(false); return; }
      var c = e.target.closest('[data-cancel-modal]');
      if (c) cancelApplication(id, c, function () { m.close(false); });
    });
  }

  /* ---------- init ---------- */
  (async function init() {
    await VH.ready;
    await VH.auth.requireUser({ roles: ['volunteer'] });
    ui.renderSidebar('applications');

    tabsEl = document.getElementById('status-tabs');
    listEl = document.getElementById('apps-list');
    panelEl = document.getElementById('apps-panel');

    var want = ui.qs('status');
    if (TABS.some(function (t) { return t.key === want; })) active = want;

    renderTabs();
    bindTabs();

    panelEl.addEventListener('click', function (e) {
      var v = e.target.closest('[data-view]');
      if (v) { openDetails(v.getAttribute('data-view')); return; }
      var c = e.target.closest('[data-cancel]');
      if (c) { cancelApplication(c.getAttribute('data-cancel'), c); return; }
      if (e.target.closest('[data-show-all]')) selectTab('all', true);
    });

    load();
  })();
})();
