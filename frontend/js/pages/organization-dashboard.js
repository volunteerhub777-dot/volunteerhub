/* VolunteerHub - pages/organization-dashboard.js
   Organization overview: stats, applications by status, recent applications
   with quick accept / reject, latest opportunities and a filterable list of all
   own opportunities.
   API: GET /organizations/me/dashboard, GET /organizations/me/opportunities,
        PATCH /applications/:id/status, DELETE /opportunities/:id */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml, icon = ui.icon;

  var PAGE_SIZE = 10;
  var root, data = null, me = null, animated = false;
  var all = { page: 1, status: '', loaded: false };

  var VERIFY = {
    pending: { label: 'Pending review', cls: 'badge-pending' },
    verified: { label: 'Verified', cls: 'badge-verified' },
    rejected: { label: 'Not approved', cls: 'badge-rejected' }
  };
  var STATUS_ORDER = ['pending', 'accepted', 'rejected', 'cancelled'];
  var STATUS_LABEL = { pending: 'Pending review', accepted: 'Accepted', rejected: 'Rejected', cancelled: 'Cancelled by volunteer' };

  function num(n) { return (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 1 }); }
  function enc(v) { return encodeURIComponent(v == null ? '' : v); }

  /* ------------------------------------------------------------------ */
  /* Header + verification                                               */
  /* ------------------------------------------------------------------ */
  function headerHtml() {
    var org = data.organization || {};
    var v = VERIFY[org.verificationStatus] || VERIFY.pending;
    var loc = org.location || {};
    var place = [loc.city, loc.country].filter(Boolean).join(', ');
    return '<header class="dash-header od-head">' +
      '<div class="od-head__id">' + ui.avatar({ name: org.name, logoUrl: org.logoUrl }, { size: 'lg', square: true }) +
      '<div><h2>' + esc(org.name || 'Your organization') + '</h2>' +
      '<p class="od-head__meta"><span class="badge ' + v.cls + (org.verificationStatus === 'verified' ? ' no-dot' : '') + '">' +
      (org.verificationStatus === 'verified' ? icon('check') : '') + esc(v.label) + '</span>' +
      (place ? '<span class="od-head__place">' + icon('pin') + esc(place) + '</span>' : '') + '</p></div></div>' +
      '<div class="od-head__actions">' +
      '<a class="btn btn-secondary" href="/organization.html?id=' + enc(org._id) + '">' + icon('eye') + 'Public page</a>' +
      '<a class="btn btn-primary" href="/create-opportunity.html">' + icon('plus') + 'New opportunity</a></div></header>' +
      verificationAlert(org);
  }

  function verificationAlert(org) {
    if (org.verificationStatus === 'pending') {
      return '<div class="alert alert-info od-alert" role="status">' + icon('info') +
        '<div><strong>Your organization is waiting for verification.</strong> Administrators review every new organization. ' +
        'You can already publish opportunities; a verified badge will appear next to your name once the review is complete.' +
        ' <a href="/organization-profile.html">Complete your profile</a> to speed things up.</div></div>';
    }
    if (org.verificationStatus === 'rejected') {
      return '<div class="alert alert-danger od-alert" role="alert">' + icon('alert') +
        '<div><strong>Your organization was not approved.</strong> You cannot publish new opportunities until an administrator reviews it again. ' +
        'Update your <a href="/organization-profile.html">organization profile</a> with accurate details and contact the platform team.</div></div>';
    }
    return '';
  }

  /* ------------------------------------------------------------------ */
  /* Stats                                                               */
  /* ------------------------------------------------------------------ */
  function tile(iconName, value, label, hint, count) {
    return '<div class="stat-tile"><div class="stat-tile__icon">' + icon(iconName) + '</div>' +
      '<div class="stat-tile__value"' + (count ? ' data-count="' + esc(value) + '"' : '') + '>' + esc(count ? '0' : num(value)) + '</div>' +
      '<div class="stat-tile__label">' + esc(label) + '</div>' +
      (hint ? '<div class="stat-tile__hint">' + hint + '</div>' : '') + '</div>';
  }

  function statsHtml() {
    var s = data.stats || {};
    return '<section class="grid grid-stats od-stats" aria-label="Key numbers">' +
      tile('list', s.totalOpportunities, 'Opportunities', esc(num(s.openOpportunities)) + ' open now', true) +
      tile('clipboard', s.totalApplications, 'Applications', esc(num(s.pendingApplications)) + ' waiting for review', true) +
      tile('users', s.acceptedVolunteers, 'Accepted volunteers', '', true) +
      tile('clock', s.totalHours, 'Volunteer hours', 'Recorded with you', false) + '</section>';
  }

  /* ------------------------------------------------------------------ */
  /* Applications by status                                              */
  /* ------------------------------------------------------------------ */
  function statusCardHtml() {
    var by = data.applicationsByStatus || {};
    var total = STATUS_ORDER.reduce(function (n, k) { return n + (Number(by[k]) || 0); }, 0);
    var body;
    if (!total) {
      body = '<p class="muted small od-empty-note">No applications yet. Once volunteers apply you will see how they split between pending, accepted and rejected here.</p>';
    } else {
      var segs = STATUS_ORDER.map(function (k) {
        var n = Number(by[k]) || 0;
        if (!n) return '';
        return '<span class="od-seg od-seg--' + k + '" data-pct="' + ((n / total) * 100).toFixed(2) + '" data-pct-width title="' + esc(STATUS_LABEL[k] + ': ' + n) + '"></span>';
      }).join('');
      var legend = STATUS_ORDER.map(function (k) {
        var n = Number(by[k]) || 0;
        return '<li><span class="od-dot od-dot--' + k + '" aria-hidden="true"></span><span class="od-legend__label">' + esc(STATUS_LABEL[k]) + '</span>' +
          '<strong class="od-legend__n">' + esc(n) + '</strong><span class="od-legend__pct">' + Math.round((n / total) * 100) + '%</span></li>';
      }).join('');
      body = '<div class="od-bar" role="img" aria-label="' + esc('Applications by status: ' + STATUS_ORDER.map(function (k) { return (by[k] || 0) + ' ' + k; }).join(', ')) + '">' + segs + '</div>' +
        '<ul class="od-legend plain">' + legend + '</ul>';
    }
    return '<section class="card od-card"><div class="card-head"><h2>Applications by status</h2><span class="muted small">' + esc(total) + ' total</span></div>' +
      '<div class="card-body">' + body + '</div></section>';
  }

  /* ------------------------------------------------------------------ */
  /* Recent applications                                                 */
  /* ------------------------------------------------------------------ */
  function recentHtml() {
    var list = data.recentApplications || [];
    var body;
    if (!list.length) {
      body = '<p class="muted small od-empty-note">Nothing to review yet. New applications will appear here as soon as volunteers apply.</p>';
    } else {
      body = '<ul class="od-apps plain">' + list.map(function (a) {
        var v = a.volunteer || {}, o = a.opportunity || {};
        var side = a.status === 'pending'
          ? '<div class="od-app__btns"><button type="button" class="btn btn-primary btn-sm" data-act="accept" data-id="' + esc(a._id) + '">' + icon('check') + 'Accept</button>' +
            '<button type="button" class="btn btn-danger-ghost btn-sm" data-act="reject" data-id="' + esc(a._id) + '" data-name="' + esc(v.fullName || 'this applicant') + '">' + icon('x') + 'Reject</button></div>'
          : ui.statusBadge(a.status);
        return '<li class="od-app" data-id="' + esc(a._id) + '">' + ui.avatar(v) +
          '<div class="od-app__main"><a class="od-app__name" href="/manage-applications.html?opportunity=' + enc(o._id) + '">' + esc(v.fullName || 'Volunteer') + '</a>' +
          '<span class="od-app__sub">applied to <strong>' + esc(o.title || 'an opportunity') + '</strong></span>' +
          '<span class="od-app__time">' + esc(ui.timeAgo(a.appliedAt || a.createdAt)) + '</span></div>' +
          '<div class="od-app__side">' + side + '</div></li>';
      }).join('') + '</ul>';
    }
    return '<section class="card od-card"><div class="card-head"><h2>Recent applications</h2>' +
      '<a class="btn btn-ghost btn-sm" href="/manage-applications.html">Review all</a></div>' +
      '<div class="od-card__flush">' + body + '</div></section>';
  }

  /* ------------------------------------------------------------------ */
  /* Opportunity table                                                   */
  /* ------------------------------------------------------------------ */
  function actionLink(href, ic, label, title) {
    return '<a class="od-act" href="' + esc(href) + '" title="' + esc(label) + '" aria-label="' + esc(label + ': ' + title) + '">' + icon(ic) + '</a>';
  }

  function oppTable(items) {
    var rows = items.map(function (o) {
      var c = o.applicationCounts || {};
      var cat = o.category || {};
      var id = enc(o._id);
      var pending = Number(c.pending) || 0;
      return '<tr data-id="' + esc(o._id) + '">' +
        '<td data-label="Opportunity"><div class="od-opp-cell">' + (VH.dash ? VH.dash.photo(o, 'od-thumb') : '') + '<div class="od-opp-cell__text"><div class="cell-main"><a class="od-link" href="/opportunity-details.html?id=' + id + '">' + esc(o.title) + '</a></div>' +
        '<div class="cell-sub">' + (cat.name ? esc((cat.icon ? cat.icon + ' ' : '') + cat.name) : 'Uncategorised') + '</div></div></div></td>' +
        '<td data-label="Dates"><span class="nowrap">' + esc(ui.formatDateRange(o.startDate, o.endDate)) + '</span></td>' +
        '<td data-label="Status">' + ui.statusBadge(o.status) + '</td>' +
        '<td data-label="Spots" class="od-spots">' + ui.meter({ used: o.acceptedCount || 0, total: o.volunteersNeeded || 0 }) + '</td>' +
        '<td data-label="Pending">' + (pending
          ? '<a class="od-pending" href="/manage-applications.html?opportunity=' + id + '&amp;status=pending">' + esc(pending) + ' pending</a>'
          : '<span class="muted">None</span>') + '</td>' +
        '<td class="od-actions-cell"><div class="actions od-actions">' +
        actionLink('/opportunity-details.html?id=' + id, 'eye', 'View', o.title) +
        actionLink('/create-opportunity.html?id=' + id, 'edit', 'Edit', o.title) +
        actionLink('/manage-applications.html?opportunity=' + id, 'clipboard', 'Manage applications', o.title) +
        '<button type="button" class="od-act od-act--danger" data-act="delete" data-id="' + esc(o._id) + '" data-title="' + esc(o.title) + '" data-apps="' + esc(Object.keys(c).reduce(function (n, k) { return n + (Number(c[k]) || 0); }, 0)) + '" title="Delete" aria-label="' + esc('Delete: ' + o.title) + '">' + icon('trash') + '</button>' +
        '</div></td></tr>';
    }).join('');
    return '<div class="table-wrap"><table class="table table-stack od-table"><thead><tr>' +
      '<th scope="col">Opportunity</th><th scope="col">Dates</th><th scope="col">Status</th><th scope="col">Spots</th><th scope="col">Applications</th>' +
      '<th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function noOppsHtml() {
    return '<div class="state"><img src="/assets/empty.svg" alt="" width="150" height="120">' +
      '<h3 class="state__title">Create your first opportunity</h3>' +
      '<p class="state__text">Describe what volunteers will do, when and where, and start receiving applications.</p>' +
      '<div class="state__actions"><a class="btn btn-primary" href="/create-opportunity.html">' + icon('plus') + 'New opportunity</a></div></div>';
  }

  function overviewOppsHtml() {
    var items = data.opportunities || [];
    var total = (data.stats && data.stats.totalOpportunities) || items.length;
    return '<div class="od-section-head"><h2>Your latest opportunities</h2>' +
      (total > items.length ? '<button type="button" class="link-btn dash-more" data-act="goto-all">View all ' + esc(total) + icon('arrow') + '</button>' : '') + '</div>' +
      (items.length ? oppTable(items) : noOppsHtml());
  }

  /* ------------------------------------------------------------------ */
  /* All opportunities tab                                               */
  /* ------------------------------------------------------------------ */
  async function loadAll() {
    var list = document.getElementById('od-all-list'), pager = document.getElementById('od-all-pager'), count = document.getElementById('od-all-count');
    if (!list) return;
    ui.renderSkeletonRows(list, 4);
    pager.innerHTML = '';
    try {
      var res = await VH.api.get('/organizations/me/opportunities', { status: all.status, page: all.page, limit: PAGE_SIZE });
      var items = (res && res.items) || [];
      all.loaded = true;
      count.textContent = res.total === 1 ? '1 opportunity' : (res.total || 0) + ' opportunities';
      list.removeAttribute('aria-busy');
      if (!items.length) {
        if (all.status) {
          ui.renderEmpty(list, { title: 'No ' + all.status + ' opportunities', message: 'Try a different status filter.' });
        } else list.innerHTML = noOppsHtml();
        return;
      }
      list.innerHTML = oppTable(items);
      ui.renderPagination(pager, { page: res.page, totalPages: res.totalPages }, function (n) { all.page = n; loadAll(); });
    } catch (err) {
      ui.renderError(list, err, loadAll);
    }
  }

  function allPanelHtml() {
    return '<div class="od-filters"><div class="field od-filters__field"><label for="od-status">Filter by status</label>' +
      '<select class="select" id="od-status"><option value="">All statuses</option><option value="draft">Draft</option><option value="open">Open</option>' +
      '<option value="closed">Closed</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></div>' +
      '<p class="muted small" id="od-all-count" aria-live="polite"></p></div>' +
      '<div id="od-all-list" class="od-all-list"></div><div id="od-all-pager"></div>';
  }

  /* ------------------------------------------------------------------ */
  /* Render                                                              */
  /* ------------------------------------------------------------------ */
  function renderOverviewParts() {
    var s = document.getElementById('od-stats'), o = document.getElementById('od-overview');
    if (s) {
      s.innerHTML = statsHtml();
      s.querySelectorAll('[data-count]').forEach(function (el) {
        if (animated) el.textContent = num(el.getAttribute('data-count'));
        else ui.countUp(el, el.getAttribute('data-count'), { duration: 800 });
      });
      animated = true;
    }
    if (o) {
      o.innerHTML = '<div class="od-two">' + statusCardHtml() + recentHtml() + '</div><section class="dash-section" id="od-latest">' + overviewOppsHtml() + '</section>';
    }
  }

  function render() {
    root.removeAttribute('aria-busy');
    root.innerHTML = '<div id="od-head">' + headerHtml() + '</div>' +
      '<div id="od-stats"></div>' +
      '<div class="od-tabs"><div class="tabs" role="tablist" aria-label="Dashboard sections">' +
      '<button type="button" class="tab" role="tab" id="tab-overview" data-tab="overview" aria-controls="panel-overview" aria-selected="true">Overview</button>' +
      '<button type="button" class="tab" role="tab" id="tab-all" data-tab="all" aria-controls="panel-all" aria-selected="false">All opportunities</button></div></div>' +
      '<div role="tabpanel" id="panel-overview" aria-labelledby="tab-overview"><div id="od-overview"></div></div>' +
      '<div role="tabpanel" id="panel-all" aria-labelledby="tab-all" hidden>' + allPanelHtml() + '</div>';
    renderOverviewParts();
    var sel = document.getElementById('od-status');
    sel.addEventListener('change', function () { all.status = sel.value; all.page = 1; loadAll(); });
    ui.initTabs(root.querySelector('[role="tablist"]'), function (key) {
      if (key === 'all' && !all.loaded) loadAll();
    });
  }

  async function refresh() {
    try {
      data = await VH.api.get('/organizations/me/dashboard');
      document.getElementById('od-head').innerHTML = headerHtml();
      renderOverviewParts();
      if (all.loaded) loadAll();
    } catch (err) {
      ui.toast(err.message || 'Could not refresh the dashboard.', 'error');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Actions                                                             */
  /* ------------------------------------------------------------------ */
  async function decide(id, status, btn) {
    var row = btn.closest('.od-app');
    var btns = row ? row.querySelectorAll('button') : [btn];
    btns.forEach(function (b) { b.disabled = true; });
    ui.setLoading(btn, true);
    try {
      await VH.api.patch('/applications/' + enc(id) + '/status', { status: status });
      ui.toast(status === 'accepted' ? 'Applicant accepted. They have been notified.' : 'Application rejected.', 'success');
      await refresh();
    } catch (err) {
      ui.setLoading(btn, false);
      btns.forEach(function (b) { b.disabled = false; });
      if (err.code === 'OPPORTUNITY_FULL') ui.toast('This opportunity is already full. Increase the number of volunteers needed to accept more people.', 'error');
      else if (err.code === 'OPPORTUNITY_CLOSED') ui.toast('This opportunity is no longer active, so applicants cannot be accepted.', 'error');
      else ui.toast(err.message || 'Could not update the application.', 'error');
    }
  }

  async function removeOpportunity(btn) {
    var title = btn.getAttribute('data-title') || 'this opportunity', apps = Number(btn.getAttribute('data-apps')) || 0;
    var ok = await ui.confirm({
      title: 'Delete this opportunity?',
      message: '"' + title + '" will be permanently removed' + (apps ? ' together with its ' + apps + (apps === 1 ? ' application' : ' applications') + ' (applicants are notified)' : '') +
        '. Volunteer hours that were already recorded are kept. This cannot be undone.',
      confirmText: 'Delete opportunity', danger: true
    });
    if (!ok) return;
    ui.setLoading(btn, true);
    try {
      await VH.api.del('/opportunities/' + enc(btn.getAttribute('data-id')));
      ui.toast('Opportunity deleted.', 'success');
      await refresh();
    } catch (err) {
      ui.setLoading(btn, false);
      ui.toast(err.message || 'Could not delete the opportunity.', 'error');
    }
  }

  function bind() {
    root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-act]');
      if (!b || !root.contains(b)) return;
      var act = b.getAttribute('data-act');
      if (act === 'accept') decide(b.getAttribute('data-id'), 'accepted', b);
      else if (act === 'reject') {
        ui.confirm({ title: 'Reject this application?', message: 'The volunteer will be notified that they were not accepted.', confirmText: 'Reject', danger: true })
          .then(function (ok) { if (ok) decide(b.getAttribute('data-id'), 'rejected', b); });
      } else if (act === 'delete') removeOpportunity(b);
      else if (act === 'goto-all') {
        var tab = document.getElementById('tab-all');
        if (tab) tab.click();
      }
    });
  }

  async function load() {
    ui.renderSkeletonRows(root, 5);
    try {
      data = await VH.api.get('/organizations/me/dashboard');
      render();
    } catch (err) {
      ui.renderError(root, err, load);
    }
  }

  (async function init() {
    await VH.ready;
    root = document.getElementById('page-root');
    var res = await VH.auth.requireUser({ roles: ['organization'] });
    me = res;
    ui.renderSidebar('dashboard');
    bind();
    load();
  })();
})();
