/* VolunteerHub - pages/admin/organizations.js
   GET /admin/organizations?verificationStatus&q&page&limit
   PATCH /admin/organizations/:id { verificationStatus }   (verify / reject / reset to pending) */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml, admin = VH.admin, td = admin.td;

  var state = { q: '', verificationStatus: '', page: 1 };
  var list = null;
  var toolbar = null;

  var CFG = {
    search: { id: 'o-q', key: 'q', label: 'Search organizations', placeholder: 'Search by organization name' },
    filters: [
      { id: 'o-vs', key: 'verificationStatus', label: 'Filter by verification', options: [['', 'All verification states'], ['pending', 'Pending review'], ['verified', 'Verified'], ['rejected', 'Rejected']] }
    ]
  };

  function row(o) {
    var id = admin.id(o);
    var vs = o.verificationStatus || 'pending';
    var owner = o.owner && typeof o.owner === 'object' ? o.owner : null;
    var cityLine = [o.location && o.location.city, o.location && o.location.country].filter(Boolean).join(', ');

    var name = '<div class="cell-user">' + admin.orgMark(o) + '<div class="admin-cell-text"><div class="cell-main">' + esc(o.name) +
      (vs === 'verified' ? ' ' + ui.verifiedMark() : '') + '</div>' +
      (cityLine ? '<div class="cell-sub">' + ui.icon('pin') + esc(cityLine) + '</div>' : '') + '</div></div>';

    var btn = function (act, cls, label, iconName, iconOnly) {
      return '<button type="button" class="btn ' + cls + ' btn-sm' + (iconOnly ? ' btn-icon' : '') + '" data-act="' + act + '" data-id="' + esc(id) + '" data-name="' + esc(o.name) + '"' +
        (iconOnly ? ' aria-label="' + esc(label + ' ' + o.name) + '" title="' + esc(label) + '"' : '') + '>' + ui.icon(iconName) + (iconOnly ? '' : label) + '</button>';
    };
    var actions = '<div class="actions admin-actions admin-actions--wrap">' +
      (vs !== 'verified' ? btn('verified', 'btn-primary', 'Verify', 'check') : '') +
      (vs !== 'rejected' ? btn('rejected', 'btn-danger-ghost', 'Reject', 'x') : '') +
      (vs !== 'pending' ? btn('pending', 'btn-secondary', 'Reset to pending', 'refresh', true) : '') +
      '<a class="btn btn-secondary btn-sm btn-icon" href="/organization.html?id=' + encodeURIComponent(id) + '" aria-label="View public page of ' + esc(o.name) + '" title="View public page">' + ui.icon('eye') + '</a></div>';

    return '<tr data-id="' + esc(id) + '">' +
      td('', name, 'cell-primary') +
      td('Owner', owner ? '<div class="cell-main">' + esc(owner.fullName) + '</div><div class="cell-sub break">' + esc(owner.email) + '</div>' : '<span class="muted">Unknown</span>') +
      td('Verification', ui.statusBadge(vs)) +
      td('Opportunities', esc(admin.num(o.opportunityCount))) +
      td('Created', esc(ui.formatDate(o.createdAt)), 'nowrap') +
      td('Actions', actions, 'cell-actions cell-actions--wrap') + '</tr>';
  }

  var VERBS = { verified: 'verified', rejected: 'rejected', pending: 'reset to pending' };

  async function setStatus(btn) {
    var id = btn.getAttribute('data-id'), name = btn.getAttribute('data-name'), next = btn.getAttribute('data-act');
    if (next === 'rejected') {
      var ok = await ui.confirm({
        title: 'Reject ' + name + '?',
        message: 'The organization owner will be notified that the verification was rejected. You can verify it later.',
        confirmText: 'Reject organization',
        danger: true
      });
      if (!ok) return;
    }
    var done = await admin.run(btn, function () {
      return VH.api.patch('/admin/organizations/' + encodeURIComponent(id), { verificationStatus: next });
    });
    if (done === undefined) return;
    ui.toast(name + ' was ' + VERBS[next] + '.');
    list.reload();
  }

  function onClick(e) {
    var b = e.target.closest('button[data-act]');
    if (b && !b.disabled) setStatus(b);
  }

  function filtered() { return !!(state.q || state.verificationStatus); }

  admin.register('organizations', {
    title: 'Organizations',
    mount: function (root) {
      root.innerHTML = admin.header('Organizations', 'Review organizations and decide who gets the verified badge.') +
        admin.toolbar(CFG) + '<div id="orgs-list"></div>';
      var host = root.querySelector('#orgs-list');
      state.page = 1;
      list = admin.dataList({
        host: host,
        noun: 'organizations',
        caption: 'Organizations',
        columns: [{ label: 'Organization' }, { label: 'Owner' }, { label: 'Verification' }, { label: 'Opportunities' }, { label: 'Created' }, { label: 'Actions', cls: 'text-right' }],
        fetch: function (page) {
          return VH.api.get('/admin/organizations', { q: state.q, verificationStatus: state.verificationStatus, page: page, limit: 15 });
        },
        renderRow: row,
        empty: function () {
          return filtered()
            ? { title: 'No organizations match your filters', message: 'Try a different name or clear the filters.', filtered: true }
            : { title: 'No organizations yet', message: 'Organizations appear here when they register.' };
        },
        onClear: function () { toolbar.clear(); list.load(1); }
      });
      toolbar = admin.bindToolbar(root, CFG, state, function () { list.load(1); });
      host.addEventListener('click', onClick);
      list.load(1);
    }
  });
})();
