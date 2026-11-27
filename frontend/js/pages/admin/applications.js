/* VolunteerHub - pages/admin/applications.js
   GET /admin/applications?status&page&limit  (read-only monitoring) */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml, admin = VH.admin, td = admin.td;

  var state = { status: '', page: 1 };
  var list = null;
  var toolbar = null;

  var CFG = {
    filters: [
      { id: 'a-status', key: 'status', label: 'Filter by application status', options: [['', 'All statuses'], ['pending', 'Pending'], ['accepted', 'Accepted'], ['rejected', 'Rejected'], ['cancelled', 'Cancelled']] }
    ]
  };

  function row(a) {
    var v = a.volunteer && typeof a.volunteer === 'object' ? a.volunteer : null;
    var o = a.opportunity && typeof a.opportunity === 'object' ? a.opportunity : null;
    var org = a.organization && typeof a.organization === 'object' ? a.organization : null;

    var volunteer = v
      ? '<div class="cell-user">' + ui.avatar(v) + '<div class="admin-cell-text"><div class="cell-main">' + esc(v.fullName) + '</div><div class="cell-sub break">' + esc(v.email) + '</div></div></div>'
      : '<span class="muted">Deleted volunteer</span>';
    var opp = o
      ? '<div class="cell-main"><a href="/opportunity-details.html?id=' + encodeURIComponent(admin.id(o)) + '">' + esc(o.title) + '</a></div>' +
        '<div class="cell-sub">' + (o.startDate ? 'Starts ' + esc(ui.formatDate(o.startDate)) : '') + '</div>'
      : '<span class="muted">Deleted opportunity</span>';

    return '<tr>' +
      td('', volunteer, 'cell-primary') +
      td('Opportunity', opp) +
      td('Organization', org ? esc(org.name) : '<span class="muted">&mdash;</span>') +
      td('Applied', '<span title="' + esc(ui.formatDateTime(a.appliedAt || a.createdAt)) + '">' + esc(ui.formatDate(a.appliedAt || a.createdAt)) + '</span>', 'nowrap') +
      td('Status', ui.statusBadge(a.status)) + '</tr>';
  }

  admin.register('applications', {
    title: 'Applications',
    mount: function (root) {
      root.innerHTML = admin.header('Applications', 'Monitor every application across the platform. Decisions are made by the organizations.') +
        admin.toolbar(CFG) + '<div id="apps-list"></div>';
      var host = root.querySelector('#apps-list');
      state.page = 1;
      list = admin.dataList({
        host: host,
        noun: 'applications',
        caption: 'Applications',
        columns: [{ label: 'Volunteer' }, { label: 'Opportunity' }, { label: 'Organization' }, { label: 'Applied' }, { label: 'Status' }],
        fetch: function (page) { return VH.api.get('/admin/applications', { status: state.status, page: page, limit: 15 }); },
        renderRow: row,
        empty: function () {
          return state.status
            ? { title: 'No ' + state.status + ' applications', message: 'Try another status.', filtered: true }
            : { title: 'No applications yet', message: 'Applications appear here as volunteers start applying.' };
        },
        onClear: function () { toolbar.clear(); list.load(1); }
      });
      toolbar = admin.bindToolbar(root, CFG, state, function () { list.load(1); });
      list.load(1);
    }
  });
})();
