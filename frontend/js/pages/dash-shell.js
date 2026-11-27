/* VolunteerHub - pages/dash-shell.js
   Shared chrome for every dashboard page (volunteer, organization, admin).
   Loaded after ui.js / api.js / auth.js and before the page script.

   What it does
   - Adds the brand (logo + name) to the top of the dark sidebar that
     VH.ui.renderSidebar() fills, and re-adds it whenever the sidebar is re-rendered.
   - Builds the content top bar: page title (h1) + notification bell + avatar.
     Title comes from <body data-dash-title="..."> or VH.dash.setTitle(text).
   - Keeps the bell's unread count fresh (the global navbar is not on these pages).
   - Small helpers for pages: VH.dash.photo(opp, cls), VH.dash.focusTitle().
   Everything dynamic goes through VH.ui.escapeHtml. No inline styles / handlers (CSP). */
(function () {
  'use strict';

  var VH = (window.VH = window.VH || {});
  var dash = (VH.dash = VH.dash || {});
  var ui = VH.ui;
  var esc = ui.escapeHtml, icon = ui.icon;

  var HEX = /^#[0-9a-f]{3,8}$/i;
  var title = null;

  /* ---------------- brand in the sidebar ---------------- */
  function brandHtml() {
    return '<a class="dash-brand" href="/index.html" aria-label="VolunteerHub home">' +
      '<img src="/assets/logo.svg" alt="" width="36" height="36"><span>VolunteerHub</span></a>';
  }

  function ensureBrand() {
    var sb = document.getElementById('sidebar');
    if (!sb) return;
    sb.classList.add('dash-sidebar');
    if (!sb.querySelector('.dash-brand')) sb.insertAdjacentHTML('afterbegin', brandHtml());
  }

  function watchSidebar() {
    var sb = document.getElementById('sidebar');
    if (!sb) return;
    ensureBrand();
    if (!window.MutationObserver) return;
    new MutationObserver(function () {
      if (!sb.querySelector('.dash-brand')) ensureBrand();
    }).observe(sb, { childList: true });
  }

  /* ---------------- top bar ---------------- */
  function initialTitle() {
    var t = document.body.getAttribute('data-dash-title');
    if (t) return t;
    return String(document.title || 'Dashboard').split(' - ')[0].replace(/^Admin:\s*/, '');
  }

  function buildTopbar() {
    var main = document.querySelector('main.dash-main') || document.getElementById('main');
    if (!main || main.querySelector('.dash-topbar')) return;
    title = initialTitle();
    var bar = document.createElement('div');
    bar.className = 'dash-topbar';
    bar.innerHTML = '<h1 class="dash-topbar__title" id="dash-title" tabindex="-1">' + esc(title) + '</h1>' +
      '<div class="dash-topbar__tools">' +
      '<a class="dash-tool bell" href="/notifications.html" aria-label="Notifications">' + icon('bell') +
      '<span class="bell__count" hidden>0</span></a>' +
      '<span class="dash-topbar__me" id="dash-me"></span></div>';
    main.insertBefore(bar, main.firstChild);
  }

  dash.setTitle = function (text) {
    title = String(text || '');
    var h = document.getElementById('dash-title');
    if (h) h.textContent = title;
  };

  dash.focusTitle = function () {
    var h = document.getElementById('dash-title');
    if (h) h.focus({ preventScroll: true });
  };

  function profileHref(role) {
    return role === 'organization' ? '/organization-profile.html' : role === 'admin' ? '' : '/volunteer-profile.html';
  }

  function fillMe(me) {
    var host = document.getElementById('dash-me');
    if (!host || !me || !me.user) return;
    var u = me.user;
    var who = u.role === 'organization' && me.organization ? { name: me.organization.name, logoUrl: me.organization.logoUrl } : u;
    var av = ui.avatar(who, { size: 'sm' });
    var href = profileHref(u.role);
    host.innerHTML = href
      ? '<a class="dash-tool dash-tool--avatar" href="' + esc(href) + '" aria-label="' + esc('Your profile, ' + (u.fullName || '')) + '">' + av + '</a>'
      : '<span class="dash-tool dash-tool--avatar" role="img" aria-label="' + esc(u.fullName || 'Administrator') + '">' + av + '</span>';
  }

  async function refreshUnread() {
    try {
      var r = await VH.api.get('/notifications/unread-count', null, { silent401: true });
      ui.setUnreadCount(r && r.count);
    } catch (e) { /* the bell just stays quiet */ }
  }

  async function loadUser() {
    try {
      await (VH.ready || Promise.resolve());
      var me = (VH.auth && VH.auth.current) || (await VH.auth.getCurrentUserOptional());
      if (!me) return;
      fillMe(me);
      refreshUnread();
      setInterval(refreshUnread, 60000);
    } catch (e) { /* ignore */ }
  }

  /* ---------------- photo helper ---------------- */
  /** Best photo URL for an opportunity ('' when none). Guards the optional images module. */
  dash.imageFor = function (o) {
    var url = null;
    try {
      if (VH.images && typeof VH.images.forOpportunity === 'function') url = VH.images.forOpportunity(o);
    } catch (e) { url = null; }
    return ui.safeUrl(url || (o && o.imageUrl) || '');
  };

  /**
   * photo(opp, cls) -> html. A category colored placeholder (emoji) with the photo laid over it.
   * If the image fails to load the global error listener removes it, revealing the placeholder.
   */
  dash.photo = function (o, cls) {
    o = o || {};
    var cat = o.category || {};
    var color = HEX.test(cat.color || '') ? cat.color : '#2b6450';
    var img = dash.imageFor(o);
    return '<span class="dash-photo ' + esc(cls || '') + '" data-cat-color="' + esc(color) + '" aria-hidden="true">' +
      '<span class="dash-photo__ph">' + esc(cat.icon || '🌱') + '</span>' +
      (img ? '<img src="' + esc(img) + '" alt="" loading="lazy">' : '') + '</span>';
  };

  document.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t.tagName === 'IMG' && t.closest && t.closest('.dash-photo')) t.remove();
  }, true);

  /* ---------------- boot ---------------- */
  function boot() {
    buildTopbar();
    watchSidebar();
    loadUser();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
