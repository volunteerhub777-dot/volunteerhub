/* VolunteerHub - pages/admin/users.js
   GET /admin/users?role&status&q&page&limit
   PATCH /admin/users/:id { role } | { status }      DELETE /admin/users/:id */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml, admin = VH.admin, td = admin.td;

  var state = { q: '', role: '', status: '', page: 1 };
  var list = null;
  var toolbar = null;
  var ROLES = ['volunteer', 'organization', 'admin'];

  var CFG = {
    search: { id: 'u-q', key: 'q', label: 'Search users', placeholder: 'Search by name or email' },
    filters: [
      { id: 'u-role', key: 'role', label: 'Filter by role', options: [['', 'All roles'], ['volunteer', 'Volunteers'], ['organization', 'Organizations'], ['admin', 'Admins']] },
      { id: 'u-status', key: 'status', label: 'Filter by status', options: [['', 'All statuses'], ['active', 'Active'], ['suspended', 'Suspended']] }
    ]
  };

  function row(u) {
    var id = admin.id(u);
    var self = admin.isSelf(id);
    var dis = self ? ' disabled aria-disabled="true" title="You cannot change your own account here"' : '';
    var suspended = u.status === 'suspended';
    var orgName = u.organization && typeof u.organization === 'object' ? u.organization.name : '';
    var roleOptions = ROLES.map(function (r) {
      return '<option value="' + r + '"' + (r === u.role ? ' selected' : '') + '>' + r.charAt(0).toUpperCase() + r.slice(1) + '</option>';
    }).join('');

    var user = '<div class="cell-user">' + ui.avatar(u) + '<div class="admin-cell-text"><div class="cell-main">' + esc(u.fullName) +
      (self ? ' <span class="chip chip-green">You</span>' : '') + '</div><div class="cell-sub break">' + esc(u.email) + '</div></div></div>';

    var actions = '<div class="actions admin-actions">' +
      '<select class="select select-sm" data-act="role" data-id="' + esc(id) + '" data-current="' + esc(u.role) + '" data-name="' + esc(u.fullName) + '" aria-label="Change role for ' + esc(u.fullName) + '"' + dis + '>' + roleOptions + '</select>' +
      '<button type="button" class="btn btn-secondary btn-sm" data-act="status" data-id="' + esc(id) + '" data-name="' + esc(u.fullName) + '" data-next="' + (suspended ? 'active' : 'suspended') + '"' + dis + '>' +
      (suspended ? 'Activate' : 'Suspend') + '</button>' +
      '<button type="button" class="btn btn-danger-ghost btn-sm btn-icon" data-act="delete" data-id="' + esc(id) + '" data-name="' + esc(u.fullName) + '" aria-label="Delete ' + esc(u.fullName) + '"' + (self ? dis : ' title="Delete user"') + '>' + ui.icon('trash') + '</button></div>';

    return '<tr data-id="' + esc(id) + '">' +
      td('', user, 'cell-primary') +
      td('Role', admin.roleBadge(u.role) + (orgName ? '<div class="cell-sub">' + esc(orgName) + '</div>' : '')) +
      td('Status', ui.statusBadge(u.status || 'active')) +
      td('Hours', esc(admin.num(u.totalHours, 1)) + ' h') +
      td('Joined', esc(ui.formatDate(u.createdAt)), 'nowrap') +
      td('Actions', actions, 'cell-actions') + '</tr>';
  }

  function filtered() { return !!(state.q || state.role || state.status); }

  /* ---------- actions ---------- */
  var ROLE_COPY = {
    admin: function (n) { return n + ' will get full administrator access: they can manage every user, organization, opportunity and category, and delete accounts. Only continue if you trust this person.'; },
    organization: function (n) { return n + ' will become an organization account. An organization profile is created for them if they do not have one yet.'; },
    volunteer: function (n) { return n + ' will become a regular volunteer and lose access to organization or admin tools.'; }
  };

  async function changeRole(sel) {
    var id = sel.getAttribute('data-id'), prev = sel.getAttribute('data-current'), name = sel.getAttribute('data-name');
    var next = sel.value;
    if (!id || next === prev) return;
    var ok = await ui.confirm({
      title: 'Change role to ' + next + '?',
      message: ROLE_COPY[next](name),
      confirmText: 'Change role',
      danger: next === 'admin' || prev === 'admin'
    });
    if (!ok) { sel.value = prev; return; }
    var done = await admin.run(sel, function () { return VH.api.patch('/admin/users/' + encodeURIComponent(id), { role: next }); });
    if (done === undefined) { sel.value = prev; return; }
    ui.toast(name + ' is now ' + (next === 'admin' ? 'an administrator' : 'a' + (next === 'organization' ? 'n organization' : ' volunteer')) + '.');
    list.reload();
  }

  async function changeStatus(btn) {
    var id = btn.getAttribute('data-id'), name = btn.getAttribute('data-name'), next = btn.getAttribute('data-next');
    if (next === 'suspended') {
      var ok = await ui.confirm({
        title: 'Suspend ' + name + '?',
        message: 'They will be blocked from using VolunteerHub until you activate the account again.',
        confirmText: 'Suspend account',
        danger: true
      });
      if (!ok) return;
    }
    var done = await admin.run(btn, function () { return VH.api.patch('/admin/users/' + encodeURIComponent(id), { status: next }); });
    if (done === undefined) return;
    ui.toast(name + (next === 'suspended' ? ' was suspended.' : ' is active again.'));
    list.reload();
  }

  async function removeUser(btn) {
    var id = btn.getAttribute('data-id'), name = btn.getAttribute('data-name');
    var ok = await ui.confirm({
      title: 'Delete ' + name + '?',
      message: 'This permanently deletes the account and everything tied to it: applications, notifications and volunteer hours. For organizations it also deletes the organization and all its opportunities. This cannot be undone.',
      confirmText: 'Delete permanently',
      danger: true
    });
    if (!ok) return;
    var done = await admin.run(btn, function () { return VH.api.del('/admin/users/' + encodeURIComponent(id)); });
    if (done === undefined) return;
    ui.toast(name + ' was deleted.');
    list.reload();
  }

  function onClick(e) {
    var b = e.target.closest('button[data-act]');
    if (!b || b.disabled) return;
    if (b.getAttribute('data-act') === 'status') changeStatus(b);
    else if (b.getAttribute('data-act') === 'delete') removeUser(b);
  }
  function onChange(e) {
    var s = e.target.closest('select[data-act="role"]');
    if (s && !s.disabled) changeRole(s);
  }

  admin.register('users', {
    title: 'Users',
    mount: function (root) {
      root.innerHTML = admin.header('Users', 'Search, moderate and manage every account on VolunteerHub.') +
        admin.toolbar(CFG) + '<div id="users-list"></div>';
      var host = root.querySelector('#users-list');
      state.page = 1;
      list = admin.dataList({
        host: host,
        noun: 'users',
        caption: 'Users',
        columns: [{ label: 'User' }, { label: 'Role' }, { label: 'Status' }, { label: 'Hours' }, { label: 'Joined' }, { label: 'Actions', cls: 'text-right' }],
        fetch: function (page) {
          return VH.api.get('/admin/users', { q: state.q, role: state.role, status: state.status, page: page, limit: 15 });
        },
        renderRow: row,
        empty: function () {
          return filtered()
            ? { title: 'No users match your filters', message: 'Try a different search term or clear the filters.', filtered: true }
            : { title: 'No users yet', message: 'Accounts appear here as soon as people sign up.' };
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
