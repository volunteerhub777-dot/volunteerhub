/* VolunteerHub - pages/admin-dashboard.js
   Admin shell: guards the page (admin only), renders the sidebar and switches between
   the sections registered by pages/admin/*.js using the URL hash (#overview, #users, ...). */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, admin = VH.admin;

  var root = document.getElementById('admin-root');
  var current = null;

  function keyFromHash() {
    var key = (window.location.hash || '').replace(/^#\/?/, '').split(/[?&]/)[0];
    return Object.prototype.hasOwnProperty.call(admin.sections, key) ? key : 'overview';
  }

  function route(initial) {
    var key = keyFromHash();
    var section = admin.sections[key];
    if (current && current.unmount) { try { current.unmount(); } catch (e) { /* noop */ } }
    root.innerHTML = '';
    current = section;
    ui.setSidebarActive(key);
    document.title = 'Admin: ' + section.title + ' - VolunteerHub';
    section.mount(root, admin.ctx);
    if (!initial) {
      window.scrollTo({ top: 0 });
      var h = root.querySelector('#admin-title');
      if (h) h.focus({ preventScroll: true });
      else if (VH.dash) VH.dash.focusTitle();
    }
  }

  async function start() {
    await VH.ready;
    var me = await VH.auth.requireUser({ roles: ['admin'] });
    admin.ctx.user = me.user;
    await ui.renderSidebar(keyFromHash());
    route(true);
    window.addEventListener('hashchange', function () { route(false); });
  }

  start().catch(function (err) {
    ui.renderError(root, err, function () { window.location.reload(); });
  });
})();
