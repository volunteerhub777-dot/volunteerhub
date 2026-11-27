/* VolunteerHub - pages/admin/overview.js
   GET /admin/stats -> stat tiles, applications by status, opportunities by category,
   last-6-months column chart (SVG) with a table fallback, top organizations. */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml, admin = VH.admin;

  var SERIES = [
    { key: 'users', label: 'New users', cls: 'users' },
    { key: 'opportunities', label: 'New opportunities', cls: 'opportunities' },
    { key: 'applications', label: 'Applications', cls: 'applications' }
  ];
  var STATUSES = [
    { key: 'pending', label: 'Pending' },
    { key: 'accepted', label: 'Accepted' },
    { key: 'rejected', label: 'Rejected' },
    { key: 'cancelled', label: 'Cancelled' }
  ];

  var body = null;
  var stats = null;
  var observer = null;
  var lastWidth = 0;

  /* ---------- chart helpers ---------- */
  function monthDate(key) {
    var p = String(key).split('-');
    return new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, 1));
  }
  function monthShort(key) { return monthDate(key).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }); }
  function monthLong(key) { return monthDate(key).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }); }

  /** Always 4 intervals: returns { step, top }. */
  function scaleFor(max) {
    var raw = Math.max(max, 4) / 4;
    var pow = Math.pow(10, Math.floor(Math.log10(raw)));
    var step = [1, 2, 5, 10].map(function (f) { return f * pow; }).filter(function (s) { return s >= raw; })[0];
    return { step: step, top: step * 4 };
  }

  function chartSvg(months, width) {
    var W = Math.max(240, Math.floor(width)), H = 280;
    var m = { t: 14, r: 12, b: 32, l: 38 };
    var innerW = W - m.l - m.r, innerH = H - m.t - m.b;
    var max = 0;
    months.forEach(function (row) { SERIES.forEach(function (s) { max = Math.max(max, Number(row[s.key]) || 0); }); });
    var sc = scaleFor(max);
    var groupW = innerW / months.length;
    var gap = 3;
    var barW = Math.max(4, Math.min(28, (groupW * 0.78 - gap * (SERIES.length - 1)) / SERIES.length));
    var clusterW = barW * SERIES.length + gap * (SERIES.length - 1);
    var y = function (v) { return m.t + innerH - (v / sc.top) * innerH; };

    var out = '<svg class="admin-chart__svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-labelledby="chart-title chart-desc">' +
      '<title id="chart-title">Monthly activity, last ' + months.length + ' months</title>' +
      '<desc id="chart-desc">Grouped column chart of new users, new opportunities and applications per month. The same figures are available in the table below the chart.</desc>';

    for (var t = 0; t <= 4; t++) {
      var v = sc.step * t, ty = y(v);
      out += '<line class="admin-chart__grid" x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + ty + '" y2="' + ty + '"/>' +
        '<text class="admin-chart__tick" x="' + (m.l - 8) + '" y="' + (ty + 4) + '" text-anchor="end">' + admin.num(v) + '</text>';
    }

    months.forEach(function (row, i) {
      var x0 = m.l + i * groupW + (groupW - clusterW) / 2;
      SERIES.forEach(function (s, j) {
        var val = Number(row[s.key]) || 0;
        var h = (val / sc.top) * innerH;
        var x = x0 + j * (barW + gap);
        if (val > 0) {
          out += '<rect class="admin-chart__bar admin-chart__bar--' + s.cls + '" x="' + x.toFixed(1) + '" y="' + y(val).toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + Math.max(1, h).toFixed(1) + '" rx="3">' +
            '<title>' + esc(monthLong(row.month) + ' - ' + s.label + ': ' + admin.num(val)) + '</title></rect>';
          if (barW >= 15) {
            out += '<text class="admin-chart__value" x="' + (x + barW / 2).toFixed(1) + '" y="' + (y(val) - 4).toFixed(1) + '" text-anchor="middle">' + admin.num(val) + '</text>';
          }
        } else {
          out += '<rect class="admin-chart__bar admin-chart__bar--zero" x="' + x.toFixed(1) + '" y="' + (m.t + innerH - 2) + '" width="' + barW.toFixed(1) + '" height="2" rx="1"><title>' +
            esc(monthLong(row.month) + ' - ' + s.label + ': 0') + '</title></rect>';
        }
      });
      out += '<text class="admin-chart__tick" x="' + (m.l + i * groupW + groupW / 2).toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle">' + esc(monthShort(row.month)) + '</text>';
    });
    return out + '</svg>';
  }

  function drawChart() {
    var host = body && body.querySelector('[data-chart]');
    if (!host || !stats) return;
    var months = stats.monthly || [];
    if (!months.length) { host.innerHTML = '<p class="muted small">No activity recorded yet.</p>'; return; }
    lastWidth = host.clientWidth || 600;
    host.innerHTML = chartSvg(months, lastWidth);
  }

  function chartTable(months) {
    return '<table class="table admin-table admin-table--plain"><caption class="sr-only">Monthly activity, last ' + months.length + ' months</caption>' +
      '<thead><tr><th scope="col">Month</th>' + SERIES.map(function (s) { return '<th scope="col" class="text-right">' + esc(s.label) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      months.map(function (r) {
        return '<tr><th scope="row">' + esc(monthLong(r.month)) + '</th>' +
          SERIES.map(function (s) { return '<td class="text-right">' + admin.num(r[s.key]) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table>';
  }

  /* ---------- sections ---------- */
  function tiles(t) {
    var items = [
      { icon: 'users', label: 'Total users', value: t.users, hint: admin.num(t.admins) + (Number(t.admins) === 1 ? ' administrator' : ' administrators') },
      { icon: 'heart', label: 'Volunteers', value: t.volunteers },
      { icon: 'building', label: 'Organizations', value: t.organizations },
      { icon: 'list', label: 'Opportunities', value: t.opportunities, hint: admin.num(t.openOpportunities) + ' open now' },
      { icon: 'clipboard', label: 'Applications', value: t.applications },
      { icon: 'clock', label: 'Volunteer hours', value: t.hours }
    ];
    return '<section aria-label="Platform totals"><div class="grid grid-stats admin-stats">' + items.map(function (it, i) {
      return '<div class="stat-tile"><span class="stat-tile__icon" aria-hidden="true">' + ui.icon(it.icon) + '</span>' +
        '<span class="stat-tile__value" data-count="' + i + '" data-value="' + esc(Number(it.value) || 0) + '">' + esc(admin.num(it.value)) + '</span>' +
        '<span class="stat-tile__label">' + esc(it.label) + '</span>' +
        (it.hint ? '<span class="stat-tile__hint">' + esc(it.hint) + '</span>' : '') + '</div>';
    }).join('') + '</div></section>';
  }

  function statusCard(by) {
    by = by || {};
    var total = STATUSES.reduce(function (n, s) { return n + (Number(by[s.key]) || 0); }, 0);
    var rows = total === 0 ? '<p class="muted small">No applications yet.</p>' :
      '<ul class="admin-bars">' + STATUSES.map(function (s) {
        var n = Number(by[s.key]) || 0, pct = Math.round((n / total) * 100);
        return '<li class="admin-bar admin-bar--' + s.key + '"><div class="admin-bar__head"><span class="admin-bar__label">' + esc(s.label) + '</span>' +
          '<span class="admin-bar__value">' + admin.num(n) + ' <small>' + pct + '%</small></span></div>' +
          '<div class="admin-bar__track" aria-hidden="true"><span class="admin-bar__fill" data-pct="' + pct + '" data-pct-width></span></div></li>';
      }).join('') + '</ul>';
    return '<section class="card" aria-labelledby="ov-status"><div class="card-head"><h2 id="ov-status">Applications by status</h2>' +
      '<span class="muted small">' + admin.num(total) + ' total</span></div><div class="card-body">' + rows + '</div></section>';
  }

  function categoryCard(rows) {
    rows = rows || [];
    var max = rows.reduce(function (n, r) { return Math.max(n, Number(r.count) || 0); }, 0);
    var total = rows.reduce(function (n, r) { return n + (Number(r.count) || 0); }, 0);
    var inner = !rows.length ? '<p class="muted small">No opportunities yet.</p>' :
      '<ul class="admin-bars">' + rows.map(function (r) {
        var n = Number(r.count) || 0;
        var pct = max ? Math.max(3, Math.round((n / max) * 100)) : 0;
        var share = total ? Math.round((n / total) * 100) : 0;
        return '<li class="admin-bar" data-cat-color="' + esc(admin.hex(r.color)) + '"><div class="admin-bar__head"><span class="admin-bar__label">' + esc(r.name || 'Uncategorized') + '</span>' +
          '<span class="admin-bar__value">' + admin.num(n) + ' <small>' + share + '%</small></span></div>' +
          '<div class="admin-bar__track" aria-hidden="true"><span class="admin-bar__fill" data-pct="' + pct + '" data-pct-width></span></div></li>';
      }).join('') + '</ul>';
    return '<section class="card" aria-labelledby="ov-cat"><div class="card-head"><h2 id="ov-cat">Opportunities by category</h2>' +
      '<span class="muted small">' + admin.num(total) + ' total</span></div><div class="card-body">' + inner + '</div></section>';
  }

  function chartCard(months) {
    var legend = '<ul class="admin-legend" aria-label="Legend">' + SERIES.map(function (s) {
      return '<li><span class="admin-swatch admin-swatch--' + s.cls + '" aria-hidden="true"></span>' + esc(s.label) + '</li>';
    }).join('') + '</ul>';
    return '<section class="card" aria-labelledby="ov-chart"><div class="card-head"><h2 id="ov-chart">Activity over the last ' + (months || []).length + ' months</h2>' + legend + '</div>' +
      '<div class="card-body"><div class="admin-chart" data-chart></div>' +
      '<details class="admin-chart__data"><summary>View chart data as a table</summary><div class="table-wrap admin-table-wrap admin-table-wrap--plain">' + chartTable(months || []) + '</div></details></div></section>';
  }

  function topOrgsCard(rows) {
    rows = rows || [];
    var max = rows.reduce(function (n, r) { return Math.max(n, Number(r.opportunities) || 0); }, 0);
    var inner = !rows.length ? '<p class="muted small">No organizations have published opportunities yet.</p>' :
      '<ol class="admin-rank">' + rows.map(function (r, i) {
        var pct = max ? Math.max(4, Math.round(((Number(r.opportunities) || 0) / max) * 100)) : 0;
        return '<li class="admin-rank__item"><span class="admin-rank__pos" aria-hidden="true">' + (i + 1) + '</span>' +
          '<div class="admin-rank__main"><div class="admin-rank__head"><strong class="admin-rank__name">' + (r._id ? '<a href="/organization.html?id=' + encodeURIComponent(r._id) + '">' + esc(r.name) + '</a>' : esc(r.name)) + '</strong>' +
          '<span class="muted small">' + esc(ui.pluralize(Number(r.opportunities) || 0, 'opportunity', 'opportunities')) + ' &middot; ' + esc(ui.pluralize(Number(r.volunteers) || 0, 'volunteer')) + '</span></div>' +
          '<div class="admin-bar__track" aria-hidden="true"><span class="admin-bar__fill admin-bar__fill--soft" data-pct="' + pct + '" data-pct-width></span></div></div></li>';
      }).join('') + '</ol>';
    return '<section class="card" aria-labelledby="ov-orgs"><div class="card-head"><h2 id="ov-orgs">Top organizations</h2><span class="muted small">By opportunities published</span></div><div class="card-body">' + inner + '</div></section>';
  }

  function render() {
    body.removeAttribute('aria-busy');
    body.innerHTML = tiles(stats.totals || {}) +
      '<div class="admin-grid admin-grid--2 dash-section">' + statusCard(stats.applicationsByStatus) + categoryCard(stats.opportunitiesByCategory) + '</div>' +
      '<div class="dash-section">' + chartCard(stats.monthly) + '</div>' +
      '<div class="dash-section">' + topOrgsCard(stats.topOrganizations) + '</div>';
    body.querySelectorAll('[data-count]').forEach(function (el) { ui.countUp(el, el.getAttribute('data-value'), { duration: 900 }); });
    drawChart();
    watchWidth();
  }

  function watchWidth() {
    if (!window.ResizeObserver) return;
    var host = body && body.querySelector('[data-chart]');
    if (!host) return;
    if (observer) observer.disconnect();
    observer = new ResizeObserver(function () {
      var w = host.clientWidth;
      if (w && Math.abs(w - lastWidth) > 2) drawChart();
    });
    observer.observe(host);
  }

  async function load() {
    var target = body;
    if (!target) return;
    body.setAttribute('aria-busy', 'true');
    body.innerHTML ='<div class="grid grid-stats" aria-hidden="true">' + new Array(7).join('<div class="skeleton admin-skel-tile"></div>') + '</div>' +
      '<div class="admin-grid admin-grid--2 dash-section" aria-hidden="true"><div class="skeleton admin-skel-card"></div><div class="skeleton admin-skel-card"></div></div>';
    try {
      stats = await VH.api.get('/admin/stats');
    } catch (err) {
      if (target !== body || !target.isConnected) return;
      ui.renderError(target, err, load);
      return;
    }
    if (target !== body || !target.isConnected) return;
    render();
  }

  admin.register('overview', {
    title: 'Overview',
    mount: function (root) {
      root.innerHTML = admin.header('Platform overview', 'A live snapshot of users, opportunities and activity across VolunteerHub.',
        '<button type="button" class="btn btn-secondary btn-sm" id="ov-refresh">' + ui.icon('refresh') + 'Refresh</button>') +
        '<div id="ov-body"></div>';
      body = root.querySelector('#ov-body');
      root.querySelector('#ov-refresh').addEventListener('click', function () { load(); });
      load();
    },
    unmount: function () {
      if (observer) { observer.disconnect(); observer = null; }
      body = null;
    }
  });
})();
