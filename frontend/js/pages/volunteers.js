/* VolunteerHub - pages/volunteers.js
   Everyone who has been accepted by this organization, with hours.
   API: GET /organizations/me/volunteers */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml, icon = ui.icon;

  var root, items = [], query = '', sort = 'name';

  function enc(v) { return encodeURIComponent(v == null ? '' : v); }
  function num(n) { return (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 1 }); }

  function sorted(list) {
    var out = list.slice();
    out.sort(function (a, b) {
      if (sort === 'hours') return (Number(b.hoursWithOrg) || 0) - (Number(a.hoursWithOrg) || 0) || a.volunteer.fullName.localeCompare(b.volunteer.fullName);
      if (sort === 'total') return (Number(b.volunteer.totalHours) || 0) - (Number(a.volunteer.totalHours) || 0) || a.volunteer.fullName.localeCompare(b.volunteer.fullName);
      return String(a.volunteer.fullName || '').localeCompare(String(b.volunteer.fullName || ''));
    });
    return out;
  }

  function matches(row) {
    if (!query) return true;
    var v = row.volunteer || {};
    var hay = [v.fullName, v.email].concat(v.skills || [], (row.opportunities || []).map(function (o) { return o.title; })).join(' ').toLowerCase();
    return query.toLowerCase().split(/\s+/).filter(Boolean).every(function (t) { return hay.indexOf(t) >= 0; });
  }

  function summaryHtml() {
    var totalHours = items.reduce(function (n, r) { return n + (Number(r.hoursWithOrg) || 0); }, 0);
    var opps = {};
    items.forEach(function (r) { (r.opportunities || []).forEach(function (o) { opps[o._id] = true; }); });
    function tile(ic, v, label) {
      return '<div class="stat-tile"><div class="stat-tile__icon">' + icon(ic) + '</div><div class="stat-tile__value">' + esc(num(v)) + '</div><div class="stat-tile__label">' + esc(label) + '</div></div>';
    }
    return '<section class="grid grid-stats ov-stats" aria-label="Volunteer summary">' +
      tile('users', items.length, items.length === 1 ? 'Volunteer' : 'Volunteers') +
      tile('clock', totalHours, 'Hours with you') +
      tile('list', Object.keys(opps).length, 'Opportunities with volunteers') + '</section>';
  }

  function rowHtml(r) {
    var v = r.volunteer || {};
    var skills = (v.skills || []);
    var chips = skills.length
      ? '<div class="chips">' + skills.slice(0, 4).map(function (s) { return '<span class="chip">' + esc(s) + '</span>'; }).join('') + (skills.length > 4 ? '<span class="chip">+' + (skills.length - 4) + '</span>' : '') + '</div>'
      : '<span class="muted small">None listed</span>';
    var opps = (r.opportunities || []).map(function (o) {
      return '<li><a class="ov-opp" href="/manage-applications.html?opportunity=' + enc(o._id) + '" title="Manage applications">' + esc(o.title) +
        '<span class="ov-opp__date">' + esc(ui.formatDate(o.startDate)) + '</span></a></li>';
    }).join('');
    return '<tr>' +
      '<td data-label="Volunteer"><div class="cell-user">' + ui.avatar(v) + '<div class="ma-person"><div class="cell-main">' + esc(v.fullName || 'Volunteer') + '</div>' +
      '<div class="cell-sub break">' + (v.email ? '<a href="mailto:' + esc(v.email) + '">' + esc(v.email) + '</a>' : '') + '</div></div></div></td>' +
      '<td data-label="Skills">' + chips + '</td>' +
      '<td data-label="Opportunities"><ul class="ov-opps plain">' + opps + '</ul></td>' +
      '<td data-label="Hours with you" class="ov-num"><strong>' + esc(num(r.hoursWithOrg)) + ' h</strong></td>' +
      '<td data-label="Total hours" class="ov-num"><span class="muted">' + esc(num(v.totalHours)) + ' h</span><div class="cell-sub">across all organizations</div></td></tr>';
  }

  function renderList() {
    var host = document.getElementById('ov-list'), count = document.getElementById('ov-count');
    var list = sorted(items.filter(matches));
    count.textContent = list.length === items.length ? items.length + (items.length === 1 ? ' volunteer' : ' volunteers') : list.length + ' of ' + items.length + ' shown';
    if (!list.length) {
      ui.renderEmpty(host, { title: 'No volunteers match your search', message: 'Try a different name, email, skill or opportunity.' });
      return;
    }
    host.innerHTML = '<div class="table-wrap"><table class="table table-stack ov-table"><thead><tr>' +
      '<th scope="col">Volunteer</th><th scope="col">Skills</th><th scope="col">Opportunities with you</th><th scope="col">Hours with you</th><th scope="col">Total hours</th>' +
      '</tr></thead><tbody>' + list.map(rowHtml).join('') + '</tbody></table></div>';
  }

  function render() {
    root.removeAttribute('aria-busy');
    if (!items.length) {
      root.innerHTML = '<header class="dash-header"><div><p class="dash-lead">People who volunteer with your organization, with the hours they have given you.</p></div></header><div id="ov-empty"></div>';
      ui.renderEmpty(document.getElementById('ov-empty'), {
        title: 'No volunteers yet',
        message: 'Volunteers show up here once you accept their application. Review pending applications to build your team.',
        actionHtml: '<a class="btn btn-primary" href="/manage-applications.html">' + icon('clipboard') + 'Review applications</a><a class="btn btn-secondary" href="/create-opportunity.html">New opportunity</a>'
      });
      return;
    }
    root.innerHTML = '<header class="dash-header"><div><p class="dash-lead">People who volunteer with your organization, with the hours they have given you.</p></div></header>' +
      summaryHtml() +
      '<div class="ov-toolbar"><div class="search-field ov-search">' + icon('search') +
      '<label class="sr-only" for="ov-q">Search volunteers</label>' +
      '<input class="input" id="ov-q" type="search" placeholder="Search by name, email, skill or opportunity" autocomplete="off"></div>' +
      '<div class="ov-sort"><label for="ov-sort" class="small muted">Sort by</label><select class="select" id="ov-sort">' +
      '<option value="name">Name</option><option value="hours">Hours with you</option><option value="total">Total hours</option></select></div>' +
      '<p class="muted small ov-count" id="ov-count" aria-live="polite"></p></div>' +
      '<div id="ov-list"></div>';
    document.getElementById('ov-q').addEventListener('input', ui.debounce(function (e) { query = e.target.value.trim(); renderList(); }, 150));
    document.getElementById('ov-sort').addEventListener('change', function (e) { sort = e.target.value; renderList(); });
    renderList();
  }

  async function load() {
    ui.renderSkeletonRows(root, 5);
    try {
      var res = await VH.api.get('/organizations/me/volunteers');
      items = ((res && res.items) || []).filter(function (r) { return r && r.volunteer; });
      render();
    } catch (err) {
      ui.renderError(root, err, load);
    }
  }

  (async function init() {
    await VH.ready;
    root = document.getElementById('page-root');
    await VH.auth.requireUser({ roles: ['organization'] });
    ui.renderSidebar('volunteers');
    load();
  })();
})();
