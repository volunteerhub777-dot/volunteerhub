/* VolunteerHub - pages/admin/opportunities.js
   GET /admin/opportunities?status&q&page&limit
   PATCH /admin/opportunities/:id { status } | { isFeatured }
   DELETE /opportunities/:id */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml, admin = VH.admin, td = admin.td;

  var state = { q: '', status: '', page: 1 };
  var list = null;
  var toolbar = null;
  var STATUSES = ['draft', 'open', 'closed', 'completed', 'cancelled'];

  function label(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  var CFG = {
    search: { id: 'p-q', key: 'q', label: 'Search opportunities', placeholder: 'Search by title' },
    filters: [
      { id: 'p-status', key: 'status', label: 'Filter by status', options: [['', 'All statuses']].concat(STATUSES.map(function (s) { return [s, label(s)]; })) }
    ]
  };

  function row(o) {
    var id = admin.id(o);
    var org = o.organization && typeof o.organization === 'object' ? o.organization : null;
    var needed = Number(o.volunteersNeeded) || 0, accepted = Number(o.acceptedCount) || 0;
    var pct = needed ? Math.min(100, Math.round((accepted / needed) * 100)) : 0;
    var left = Math.max(0, needed - accepted);
    var featured = !!o.isFeatured;

    var title = '<div class="admin-cell-text"><div class="cell-main"><a href="/opportunity-details.html?id=' + encodeURIComponent(id) + '">' + esc(o.title) + '</a>' +
      (featured ? ' <span class="badge badge-featured no-dot">Featured</span>' : '') + '</div>' +
      '<div class="cell-sub">' + esc(org ? org.name : 'Unknown organization') + (org && org.verificationStatus === 'verified' ? ' ' + ui.verifiedMark() : '') + '</div></div>';

    var statusOptions = STATUSES.map(function (s) {
      return '<option value="' + s + '"' + (s === o.status ? ' selected' : '') + '>' + label(s) + '</option>';
    }).join('');

    var actions = '<div class="actions admin-actions">' +
      '<select class="select select-sm" data-act="status" data-id="' + esc(id) + '" data-current="' + esc(o.status) + '" data-title="' + esc(o.title) + '" aria-label="Change status of ' + esc(o.title) + '">' + statusOptions + '</select>' +
      '<button type="button" class="btn btn-secondary btn-sm btn-icon admin-star' + (featured ? ' is-on' : '') + '" data-act="feature" data-id="' + esc(id) + '" data-next="' + (featured ? 'false' : 'true') + '" data-title="' + esc(o.title) + '" aria-pressed="' + featured + '" aria-label="' + (featured ? 'Remove featured flag from ' : 'Feature ') + esc(o.title) + '" title="' + (featured ? 'Featured - click to unfeature' : 'Feature on the home page') + '">' + ui.icon('star') + '</button>' +
      '<a class="btn btn-secondary btn-sm btn-icon" href="/manage-applications.html?opportunity=' + encodeURIComponent(id) + '" aria-label="Manage applications for ' + esc(o.title) + '" title="Manage applications">' + ui.icon('clipboard') + '</a>' +
      '<button type="button" class="btn btn-danger-ghost btn-sm btn-icon" data-act="delete" data-id="' + esc(id) + '" data-title="' + esc(o.title) + '" aria-label="Delete ' + esc(o.title) + '" title="Delete opportunity">' + ui.icon('trash') + '</button></div>';

    return '<tr data-id="' + esc(id) + '">' +
      td('', title, 'cell-primary') +
      td('Category', admin.categoryPill(o.category)) +
      td('Dates', esc(ui.formatDateRange(o.startDate, o.endDate))) +
      td('Status', ui.statusBadge(o.status)) +
      td('Spots', '<div class="admin-spots"><strong>' + admin.num(accepted) + '/' + admin.num(needed) + '</strong><span class="cell-sub">' + (left ? admin.num(left) + ' left' : 'Full') + '</span>' +
        '<div class="meter__bar admin-spots__bar" aria-hidden="true"><span class="meter__fill" data-pct="' + pct + '"></span></div></div>') +
      td('Actions', actions, 'cell-actions') + '</tr>';
  }

  async function changeStatus(sel) {
    var id = sel.getAttribute('data-id'), prev = sel.getAttribute('data-current'), title = sel.getAttribute('data-title');
    var next = sel.value;
    if (!id || next === prev) return;
    if (next === 'cancelled') {
      var ok = await ui.confirm({
        title: 'Cancel this opportunity?',
        message: '"' + title + '" will be marked as cancelled and everyone with a pending or accepted application will be notified.',
        confirmText: 'Cancel opportunity',
        danger: true
      });
      if (!ok) { sel.value = prev; return; }
    }
    var done = await admin.run(sel, function () { return VH.api.patch('/admin/opportunities/' + encodeURIComponent(id), { status: next }); });
    if (done === undefined) { sel.value = prev; return; }
    ui.toast('Status set to ' + next + '.');
    list.reload();
  }

  async function toggleFeatured(btn) {
    var id = btn.getAttribute('data-id'), next = btn.getAttribute('data-next') === 'true';
    var done = await admin.run(btn, function () { return VH.api.patch('/admin/opportunities/' + encodeURIComponent(id), { isFeatured: next }); });
    if (done === undefined) return;
    ui.toast(next ? 'Opportunity is now featured.' : 'Opportunity is no longer featured.');
    list.reload();
  }

  async function removeOpportunity(btn) {
    var id = btn.getAttribute('data-id'), title = btn.getAttribute('data-title');
    var ok = await ui.confirm({
      title: 'Delete this opportunity?',
      message: '"' + title + '" and all of its applications will be permanently deleted and applicants will be notified. Recorded volunteer hours are kept. This cannot be undone.',
      confirmText: 'Delete opportunity',
      danger: true
    });
    if (!ok) return;
    var done = await admin.run(btn, function () { return VH.api.del('/opportunities/' + encodeURIComponent(id)); });
    if (done === undefined) return;
    ui.toast('Opportunity deleted.');
    list.reload();
  }

  function onClick(e) {
    var b = e.target.closest('button[data-act]');
    if (!b || b.disabled) return;
    if (b.getAttribute('data-act') === 'feature') toggleFeatured(b);
    else if (b.getAttribute('data-act') === 'delete') removeOpportunity(b);
  }
  function onChange(e) {
    var s = e.target.closest('select[data-act="status"]');
    if (s && !s.disabled) changeStatus(s);
  }

  function filtered() { return !!(state.q || state.status); }

  admin.register('opportunities', {
    title: 'Opportunities',
    mount: function (root) {
      root.innerHTML = admin.header('Opportunities', 'Moderate every listing, whatever its status. Feature the best ones or remove what does not belong.') +
        admin.toolbar(CFG) + '<div id="opps-list"></div>';
      var host = root.querySelector('#opps-list');
      state.page = 1;
      list = admin.dataList({
        host: host,
        noun: 'opportunities',
        caption: 'Opportunities',
        columns: [{ label: 'Opportunity' }, { label: 'Category' }, { label: 'Dates' }, { label: 'Status' }, { label: 'Spots' }, { label: 'Actions', cls: 'text-right' }],
        fetch: function (page) {
          return VH.api.get('/admin/opportunities', { q: state.q, status: state.status, page: page, limit: 15 });
        },
        renderRow: row,
        empty: function () {
          return filtered()
            ? { title: 'No opportunities match your filters', message: 'Try a different title or clear the filters.', filtered: true }
            : { title: 'No opportunities yet', message: 'Listings created by organizations will appear here.' };
        },
        onClear: function () { toolbar.clear(); list.load(1); }
      });
      toolbar = admin.bindToolbar(root, CFG, state, function () { list.load(1); });
      host.addEventListener('click', onClick);
      host.addEventListener('change', onChange);
      list.load(1);
    }
  });
})();
