/* ==========================================================================
   VolunteerHub - core/ui.js
   Shared UI helpers, exposed as VH.ui. Everything that interpolates dynamic
   text MUST go through VH.ui.escapeHtml (XSS safety).

   CSP note: inline style="" attributes are blocked. Use data attributes:
     data-cat-color="#16a34a"   -> --cat custom property
     data-pct="40"              -> --pct custom property (+ width on .meter__fill)
   VH.ui.applyDynamicStyles(root) applies them via the CSSOM; a MutationObserver
   calls it automatically for everything inserted into the page.

   API overview
   ------------
   Helpers      escapeHtml(str) formatDate(d) formatDateTime(d) formatDateRange(a,b)
                timeAgo(d) qs(name) debounce(fn, ms) initials(name) icon(name, cls)
                safeUrl(u) countUp(el, n) avatar(nameOrUser, {size,url})
   Feedback     toast(msg, type='success'|'error'|'info'|'warning')
                confirm({title,message,confirmText,danger}) -> Promise<boolean>
                openModal({title, html, size}) -> { root, close }
                setLoading(btn, bool)
   States       renderSkeletonCards(container, n) renderEmpty(container, {title,message,actionHtml})
                renderError(container, err, onRetry) renderPagination(container,{page,totalPages},onPage)
   Forms        validateForm(form, rules) -> bool   clearErrors(form)
                applyServerErrors(form, details) -> unmatched messages[]
                bindPasswordToggles(root)  passwordStrength(pw)  bindPasswordStrength(input, meter, label)
                passwordRules(label) -> rule object  setAlert(el, message|'')
   Tabs         initTabs(tablist, onChange?)   (role=tab buttons + role=tabpanel panels)
   Components   opportunityCard(opp) -> html   statusBadge(status) -> html
                meter({used,total}) -> html    verifiedMark() -> html
                brand(variant) -> html (logo + wordmark; "light" = white, for dark backgrounds)
                formatEventWhen(start, end) -> "Sat, Dec 6 • 9:00 AM"
   Chrome       renderNavbar() renderFooter() renderSidebar(activeKey) setSidebarActive(key)
                setUnreadCount(n) authNotConfiguredBanner() -> html
   ========================================================================== */
(function () {
  'use strict';

  var VH = (window.VH = window.VH || {});
  var ui = (VH.ui = VH.ui || {});

  /* ------------------------------------------------------------------ */
  /* Basics                                                              */
  /* ------------------------------------------------------------------ */
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
  ui.escapeHtml = function (v) {
    if (v === null || v === undefined) return '';
    return String(v).replace(/[&<>"'`]/g, function (c) { return ESC[c]; });
  };
  var esc = ui.escapeHtml;

  /** Only allow http(s) and site-relative URLs (for src/href built from data). */
  ui.safeUrl = function (u) {
    if (!u || typeof u !== 'string') return '';
    var s = u.trim();
    if (/^https?:\/\//i.test(s) || (s.charAt(0) === '/' && s.charAt(1) !== '/')) return s;
    return '';
  };

  ui.qs = function (name) {
    try { return new URLSearchParams(window.location.search).get(name); } catch (e) { return null; }
  };

  ui.debounce = function (fn, ms) {
    var t;
    return function () {
      var args = arguments, ctx = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, ms === undefined ? 300 : ms);
    };
  };

  function toDate(d) { var x = d instanceof Date ? d : new Date(d); return isNaN(x) ? null : x; }

  ui.formatDate = function (d, opts) {
    var x = toDate(d); if (!x) return '';
    return x.toLocaleDateString('en-US', opts || { month: 'short', day: 'numeric', year: 'numeric' });
  };
  ui.formatDateTime = function (d) {
    var x = toDate(d); if (!x) return '';
    return x.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) + ', ' +
      x.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  };
  ui.formatDateRange = function (a, b) {
    var s = toDate(a), e = toDate(b);
    if (!s) return '';
    if (!e || s.toDateString() === e.toDateString()) return ui.formatDate(s);
    var sameYear = s.getFullYear() === e.getFullYear();
    if (sameYear && s.getMonth() === e.getMonth()) {
      return s.toLocaleDateString('en-US', { month: 'short' }) + ' ' + s.getDate() + ' – ' + e.getDate() + ', ' + e.getFullYear();
    }
    if (sameYear) {
      return ui.formatDate(s, { month: 'short', day: 'numeric' }) + ' – ' + ui.formatDate(e);
    }
    return ui.formatDate(s) + ' – ' + ui.formatDate(e);
  };
  ui.timeAgo = function (d) {
    var x = toDate(d); if (!x) return '';
    var s = Math.round((Date.now() - x.getTime()) / 1000);
    if (s < 0) return ui.formatDate(x);
    if (s < 45) return 'just now';
    var m = Math.round(s / 60); if (m < 60) return m + (m === 1 ? ' minute ago' : ' minutes ago');
    var h = Math.round(m / 60); if (h < 24) return h + (h === 1 ? ' hour ago' : ' hours ago');
    var dd = Math.round(h / 24); if (dd < 7) return dd + (dd === 1 ? ' day ago' : ' days ago');
    return ui.formatDate(x);
  };
  ui.initials = function (name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    var first = parts[0].charAt(0), last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
    return (first + last).toUpperCase();
  };
  ui.pluralize = function (n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); };

  /* ------------------------------------------------------------------ */
  /* Icons (24x24, stroke based)                                         */
  /* ------------------------------------------------------------------ */
  var ICONS = {
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    'check-circle': '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m9 11 3 3L22 4"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
    home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    'eye-off': '<path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c6.4 0 10 8 10 8a13.2 13.2 0 0 1-1.67 2.68M6.61 6.61A13.5 13.5 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.39-1.61M2 2l20 20"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    filter: '<path d="M22 3H2l8 9.46V19l4 2v-8.54z"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
    trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    arrow: '<path d="M5 12h14M12 5l7 7-7 7"/>',
    building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/>',
    clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    tag: '<path d="M12.59 2.59A2 2 0 0 0 11.17 2H4a2 2 0 0 0-2 2v7.17a2 2 0 0 0 .59 1.42l8.7 8.7a2 2 0 0 0 2.82 0l7.18-7.18a2 2 0 0 0 0-2.82z"/><path d="M7 7h.01"/>',
    activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
    leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>',
    chart: '<path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5"/>',
    laptop: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/>',
    star: '<path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z"/>',
    graduation: '<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>',
    paw: '<circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z"/>',
    'heart-pulse': '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/><path d="M3.22 12H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27"/>',
    lifebuoy: '<circle cx="12" cy="12" r="10"/><path d="m4.93 4.93 4.24 4.24M14.83 9.17l4.24-4.24M14.83 14.83l4.24 4.24M9.17 14.83l-4.24 4.24"/><circle cx="12" cy="12" r="4"/>',
    palette: '<circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
    'hand-heart': '<path d="M11 14h2a2 2 0 1 0 0-4h-3c-.6 0-1.1.2-1.4.6L3 16"/><path d="m7 20 1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a2 2 0 0 0-2.75-2.91l-4.2 3.9"/><path d="m2 15 6 6"/><path d="M19.5 8.5c.7-.7 1.5-1.6 1.5-2.7A2.73 2.73 0 0 0 16 4a2.78 2.78 0 0 0-5 1.8c0 1.2.8 2 1.5 2.8L16 12Z"/>',
    landmark: '<path d="M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7"/><path d="M12 2 20 7H4Z"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.59 13.51 6.83 3.98M15.41 6.51l-6.82 3.98"/>',
    'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    quote: '<path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/><path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/>',
    sliders: '<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
    send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
    trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
    handshake: '<path d="m11 17 2 2a1 1 0 1 0 3-3"/><path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4"/><path d="m21 3 1 11h-2"/><path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3"/><path d="M3 4h8"/>',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    'map-pin': '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    sprout: '<path d="M7 20h10"/><path d="M10 20c5.5-2.5.8-6.4 3-10"/><path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z"/><path d="M14.1 6a7 7 0 0 0-1.1 4c1.9-.1 3.3-.6 4.3-1.4 1-1 1.6-2.3 1.7-4.6-2.7.1-4 1-4.9 2z"/>'
  };
  ui.icon = function (name, cls) {
    var p = ICONS[name] || ICONS.info;
    return '<svg class="' + esc(cls || 'icon') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
  };
  var icon = ui.icon;

  /* ------------------------------------------------------------------ */
  /* Dynamic styles via CSSOM (CSP-safe)                                 */
  /* ------------------------------------------------------------------ */
  var HEX = /^#[0-9a-f]{3,8}$/i;
  ui.applyDynamicStyles = function (root) {
    root = root || document;
    if (!root.querySelectorAll) return;
    var list = [];
    if (root.nodeType === 1) {
      if (root.hasAttribute('data-cat-color') || root.hasAttribute('data-pct')) list.push(root);
    }
    list.push.apply(list, root.querySelectorAll('[data-cat-color],[data-pct]'));
    list.forEach(function (el) {
      var c = el.getAttribute('data-cat-color');
      if (c && HEX.test(c)) el.style.setProperty('--cat', c);
      var p = el.getAttribute('data-pct');
      if (p !== null) {
        var n = Math.max(0, Math.min(100, parseFloat(p) || 0));
        el.style.setProperty('--pct', n + '%');
        if (el.classList.contains('meter__fill') || el.hasAttribute('data-pct-width')) el.style.width = n + '%';
      }
    });
  };
  function observeDynamicStyles() {
    ui.applyDynamicStyles(document);
    if (!window.MutationObserver) return;
    new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        m.addedNodes.forEach(function (n) { if (n.nodeType === 1) ui.applyDynamicStyles(n); });
      });
    }).observe(document.body, { childList: true, subtree: true });
  }

  /* ------------------------------------------------------------------ */
  /* Toasts                                                              */
  /* ------------------------------------------------------------------ */
  function toastRegion() {
    var r = document.getElementById('toast-region');
    if (!r) {
      r = document.createElement('div');
      r.id = 'toast-region';
      r.className = 'toast-region';
      r.setAttribute('aria-live', 'polite');
      r.setAttribute('aria-atomic', 'false');
      document.body.appendChild(r);
    }
    return r;
  }
  ui.toast = function (message, type) {
    type = type || 'success';
    var iconName = { success: 'check-circle', error: 'alert', warning: 'alert', info: 'info' }[type] || 'info';
    var el = document.createElement('div');
    el.className = 'toast toast-' + type;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.innerHTML = icon(iconName) + '<div class="toast__msg">' + esc(message) + '</div>' +
      '<button type="button" class="toast__close" aria-label="Dismiss">' + icon('x') + '</button>';
    var region = toastRegion();
    region.appendChild(el);
    var closed = false;
    function close() {
      if (closed) return; closed = true;
      el.classList.add('is-leaving');
      setTimeout(function () { el.remove(); }, 200);
    }
    el.querySelector('.toast__close').addEventListener('click', close);
    setTimeout(close, type === 'error' ? 7000 : 4500);
    return close;
  };

  /* ------------------------------------------------------------------ */
  /* Buttons                                                             */
  /* ------------------------------------------------------------------ */
  ui.setLoading = function (btn, loading) {
    if (!btn) return;
    btn.classList.toggle('is-loading', !!loading);
    btn.disabled = !!loading;
    if (loading) btn.setAttribute('aria-busy', 'true'); else btn.removeAttribute('aria-busy');
  };

  /* ------------------------------------------------------------------ */
  /* Modal (focus trap, ESC, backdrop click)                             */
  /* ------------------------------------------------------------------ */
  var FOCUSABLE = 'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';
  /**
   * openModal({ title, html, size }) -> { root, body, close }
   * `html` is trusted markup (escape dynamic pieces yourself). Calls opts.onClose.
   */
  ui.openModal = function (opts) {
    opts = opts || {};
    var previous = document.activeElement;
    var backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    var titleId = 'modal-title-' + Math.random().toString(36).slice(2, 8);
    backdrop.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="' + titleId + '">' +
      '<h2 class="modal__title" id="' + titleId + '">' + esc(opts.title || '') + '</h2>' +
      '<div class="modal__body">' + (opts.html || '') + '</div></div>';
    var modal = backdrop.firstChild;
    if (opts.size === 'lg') modal.style.width = 'min(680px, 100%)';
    document.body.appendChild(backdrop);
    document.body.classList.add('modal-open');
    var closed = false;
    function close(result) {
      if (closed) return; closed = true;
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      if (!document.querySelector('.modal-backdrop')) document.body.classList.remove('modal-open');
      if (previous && previous.focus) { try { previous.focus(); } catch (e) { /* noop */ } }
      if (opts.onClose) opts.onClose(result);
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.stopPropagation(); close(false); return; }
      if (e.key === 'Tab') {
        var f = Array.prototype.filter.call(modal.querySelectorAll(FOCUSABLE), function (n) { return n.offsetParent !== null; });
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }
    document.addEventListener('keydown', onKey, true);
    backdrop.addEventListener('mousedown', function (e) { if (e.target === backdrop) close(false); });
    setTimeout(function () {
      var target = modal.querySelector('[data-autofocus]') || modal.querySelector(FOCUSABLE);
      if (target) target.focus();
    }, 30);
    return { root: modal, body: modal.querySelector('.modal__body'), close: close };
  };

  /** confirm({title,message,confirmText,cancelText,danger}) -> Promise<boolean> */
  ui.confirm = function (o) {
    o = o || {};
    return new Promise(function (resolve) {
      var m = ui.openModal({
        title: o.title || 'Are you sure?',
        html: '<p class="modal__text">' + esc(o.message || '') + '</p>' +
          '<div class="modal__actions">' +
          '<button type="button" class="btn btn-secondary" data-act="cancel">' + esc(o.cancelText || 'Cancel') + '</button>' +
          '<button type="button" class="btn ' + (o.danger ? 'btn-danger' : 'btn-primary') + '" data-act="ok" data-autofocus>' + esc(o.confirmText || 'Confirm') + '</button></div>',
        onClose: function (r) { resolve(r === true); }
      });
      m.root.addEventListener('click', function (e) {
        var b = e.target.closest('[data-act]');
        if (!b) return;
        m.close(b.getAttribute('data-act') === 'ok');
      });
    });
  };

  /* ------------------------------------------------------------------ */
  /* Skeleton / empty / error / pagination                               */
  /* ------------------------------------------------------------------ */
  ui.renderSkeletonCards = function (container, n) {
    if (!container) return;
    n = n || 6;
    var one = '<div class="opp-card opp-card--skeleton" aria-hidden="true"><div class="opp-card__media skeleton"></div>' +
      '<div class="opp-card__body"><div class="skeleton sk-title"></div>' +
      '<div class="skeleton sk-line w-60"></div><div class="skeleton sk-line w-80"></div><div class="skeleton sk-line w-40"></div><div class="skeleton sk-title"></div></div></div>';
    var html = '';
    for (var i = 0; i < n; i++) html += one;
    container.setAttribute('aria-busy', 'true');
    container.innerHTML = html;
  };
  /** Generic list/table skeleton rows. */
  ui.renderSkeletonRows = function (container, n) {
    if (!container) return;
    var html = '';
    for (var i = 0; i < (n || 4); i++) html += '<div class="skeleton sk-title" aria-hidden="true"></div>';
    container.setAttribute('aria-busy', 'true');
    container.innerHTML = html;
  };

  ui.renderEmpty = function (container, o) {
    if (!container) return;
    o = o || {};
    container.removeAttribute('aria-busy');
    container.innerHTML = '<div class="state"><img src="/assets/empty.svg" alt="" width="150" height="120">' +
      '<h3 class="state__title">' + esc(o.title || 'Nothing here yet') + '</h3>' +
      (o.message ? '<p class="state__text">' + esc(o.message) + '</p>' : '') +
      (o.actionHtml ? '<div class="state__actions">' + o.actionHtml + '</div>' : '') + '</div>';
  };

  ui.renderError = function (container, err, onRetry) {
    if (!container) return;
    container.removeAttribute('aria-busy');
    var msg = (err && err.message) || 'Something went wrong.';
    if (err && err.code === 'NETWORK_ERROR') msg = 'We could not reach the server. Check your connection and try again.';
    container.innerHTML = '<div class="state state-error" role="alert"><div class="state__icon">' + icon('alert') + '</div>' +
      '<h3 class="state__title">We hit a snag</h3><p class="state__text">' + esc(msg) + '</p>' +
      (onRetry ? '<div class="state__actions"><button type="button" class="btn btn-secondary" data-retry>' + icon('refresh') + 'Try again</button></div>' : '') + '</div>';
    var b = container.querySelector('[data-retry]');
    if (b && onRetry) b.addEventListener('click', function () { onRetry(); });
  };

  /** renderPagination(container, { page, totalPages }, onPage(n)) */
  ui.renderPagination = function (container, o, onPage) {
    if (!container) return;
    var page = (o && o.page) || 1, total = (o && o.totalPages) || 1;
    if (total <= 1) { container.innerHTML = ''; return; }
    var pages = [], i;
    var add = function (n) { pages.push(n); };
    add(1);
    if (page - 2 > 2) add('gap');
    for (i = Math.max(2, page - 2); i <= Math.min(total - 1, page + 2); i++) add(i);
    if (page + 2 < total - 1) add('gap');
    if (total > 1) add(total);
    var html = '<nav class="pagination" aria-label="Pagination">' +
      '<button type="button" data-page="' + (page - 1) + '"' + (page <= 1 ? ' disabled' : '') + ' aria-label="Previous page">Previous</button>';
    pages.forEach(function (p) {
      html += p === 'gap' ? '<span class="gap" aria-hidden="true">&hellip;</span>'
        : '<button type="button" data-page="' + p + '"' + (p === page ? ' aria-current="page"' : '') + ' aria-label="Page ' + p + '">' + p + '</button>';
    });
    html += '<button type="button" data-page="' + (page + 1) + '"' + (page >= total ? ' disabled' : '') + ' aria-label="Next page">Next</button></nav>';
    container.innerHTML = html;
    container.querySelectorAll('button[data-page]').forEach(function (b) {
      b.addEventListener('click', function () {
        var n = parseInt(b.getAttribute('data-page'), 10);
        if (n >= 1 && n <= total && n !== page && onPage) onPage(n);
      });
    });
  };

  /* ------------------------------------------------------------------ */
  /* Form validation                                                     */
  /* ------------------------------------------------------------------ */
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function fieldEl(form, name) { return form.elements[name] || null; }
  function primaryEl(el) { return el && (el.length !== undefined && !el.tagName ? el[0] : el); }
  function valueOf(el) {
    if (!el) return '';
    if (el.tagName === undefined) return el.value; // RadioNodeList
    if (el.type === 'checkbox') return el.checked;
    if (el.type === 'password') return el.value || '';
    return (el.value || '').trim();
  }
  function errHost(el) { return el.closest('.field') || el.parentElement; }

  function showError(el, msg) {
    var first = primaryEl(el);
    if (!first) return;
    var host = errHost(first);
    var id = 'err-' + (first.name || first.id);
    var p = host.querySelector('.field-error[data-for="' + id + '"]');
    if (!p) {
      p = document.createElement('p');
      p.className = 'field-error';
      p.id = id;
      p.setAttribute('data-for', id);
      host.appendChild(p);
    }
    p.textContent = msg;
    var targets = el.tagName === undefined ? Array.prototype.slice.call(el) : [el];
    targets.forEach(function (t) {
      t.setAttribute('aria-invalid', 'true');
      var d = (t.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
      if (d.indexOf(id) < 0) d.push(id);
      t.setAttribute('aria-describedby', d.join(' '));
    });
  }
  function clearFieldError(el) {
    var first = primaryEl(el);
    if (!first) return;
    var host = errHost(first);
    var id = 'err-' + (first.name || first.id);
    var p = host.querySelector('.field-error[data-for="' + id + '"]');
    if (p) p.remove();
    var targets = el.tagName === undefined ? Array.prototype.slice.call(el) : [el];
    targets.forEach(function (t) {
      t.removeAttribute('aria-invalid');
      var d = (t.getAttribute('aria-describedby') || '').split(/\s+/).filter(function (x) { return x && x !== id; });
      if (d.length) t.setAttribute('aria-describedby', d.join(' ')); else t.removeAttribute('aria-describedby');
    });
  }

  ui.clearErrors = function (form) {
    if (!form) return;
    form.querySelectorAll('.field-error').forEach(function (n) { n.remove(); });
    form.querySelectorAll('[aria-invalid]').forEach(function (n) { n.removeAttribute('aria-invalid'); });
  };

  function bindLiveClear(form) {
    if (form.__vhLive) return;
    form.__vhLive = true;
    var handler = function (e) { if (e.target && e.target.name) clearFieldError(fieldEl(form, e.target.name) || e.target); };
    form.addEventListener('input', handler);
    form.addEventListener('change', handler);
  }

  /**
   * validateForm(form, rules) -> boolean
   * rules = { fieldName: { label, required, email, minLength, maxLength, match, min, max,
   *                        pattern (RegExp | {value, message}), custom(value, form) -> string|false|undefined,
   *                        messages: { required, email, ... } } }
   * `required` may be a string (custom message). `match` is the name of another field.
   */
  ui.validateForm = function (form, rules) {
    if (!form) return false;
    ui.clearErrors(form);
    bindLiveClear(form);
    var firstBad = null, ok = true;
    Object.keys(rules || {}).forEach(function (name) {
      var r = rules[name] || {}, el = fieldEl(form, name);
      if (!el) return;
      var msgs = r.messages || {};
      var label = r.label || name;
      var v = valueOf(el);
      var empty = (typeof v === 'boolean') ? !v : v === '';
      var err = null;
      if (r.required && empty) err = msgs.required || (typeof r.required === 'string' ? r.required : (typeof v === 'boolean' ? 'Please tick this box to continue.' : label + ' is required.'));
      else if (!empty) {
        if (r.email && !EMAIL_RE.test(v)) err = msgs.email || 'Enter a valid email address.';
        else if (r.minLength && String(v).length < r.minLength) err = msgs.minLength || label + ' must be at least ' + r.minLength + ' characters.';
        else if (r.maxLength && String(v).length > r.maxLength) err = msgs.maxLength || label + ' must be at most ' + r.maxLength + ' characters.';
        else if (r.match && v !== valueOf(fieldEl(form, r.match))) err = msgs.match || (r.label || 'Values') + ' do not match.';
        else if (r.min !== undefined && Number(v) < r.min) err = msgs.min || label + ' must be at least ' + r.min + '.';
        else if (r.max !== undefined && Number(v) > r.max) err = msgs.max || label + ' must be at most ' + r.max + '.';
        else if (r.pattern) {
          var re = r.pattern.value || r.pattern;
          if (!re.test(v)) err = (r.pattern.message) || msgs.pattern || label + ' is not in the expected format.';
        }
      }
      if (!err && r.custom) {
        var c = r.custom(v, form);
        if (typeof c === 'string' && c) err = c;
      }
      if (err) {
        showError(el, err);
        ok = false;
        if (!firstBad) firstBad = primaryEl(el);
      }
    });
    if (firstBad && firstBad.focus) firstBad.focus();
    return ok;
  };

  /**
   * applyServerErrors(form, details) - details = [{ field, message }] from an ApiError.
   * Returns the messages that could not be attached to a field (show them in a toast).
   */
  ui.applyServerErrors = function (form, details) {
    var leftovers = [];
    if (!form || !Array.isArray(details)) return leftovers;
    var firstBad = null;
    details.forEach(function (d) {
      if (!d) return;
      var name = d.field || d.param || d.path || '';
      var el = fieldEl(form, name) || fieldEl(form, String(name).split('.').pop()) || fieldEl(form, String(name).replace(/\./g, '_')) || fieldEl(form, String(name).replace(/\.(\w)/g, function (_, c) { return c.toUpperCase(); }));
      if (el) { showError(el, d.message || 'Invalid value.'); if (!firstBad) firstBad = primaryEl(el); }
      else if (d.message) leftovers.push(d.message);
    });
    if (firstBad && firstBad.focus) firstBad.focus();
    return leftovers;
  };

  /** Wires every [data-toggle-pass] button inside root to its sibling password input. */
  ui.bindPasswordToggles = function (root) {
    (root || document).querySelectorAll('[data-toggle-pass]').forEach(function (btn) {
      if (btn.__vhBound) return; btn.__vhBound = true;
      var input = btn.parentElement.querySelector('input');
      btn.innerHTML = icon('eye');
      btn.addEventListener('click', function () {
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.innerHTML = icon(show ? 'eye-off' : 'eye');
        btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        btn.setAttribute('aria-pressed', show ? 'true' : 'false');
      });
    });
  };

  /** passwordStrength(pw) -> { level: 0-4, label } */
  ui.passwordStrength = function (pw) {
    pw = pw || '';
    if (!pw) return { level: 0, label: '' };
    var score = 0;
    if (pw.length >= 8) score++;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
    if (/\d/.test(pw)) score++;
    if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 12) score++;
    var level = Math.max(1, score);
    return { level: level, label: ['', 'Weak', 'Fair', 'Good', 'Strong'][level] };
  };

  /** Live strength meter: bindPasswordStrength(inputEl, meterEl, labelEl?) */
  ui.bindPasswordStrength = function (input, meter, label) {
    if (!input || !meter) return;
    input.addEventListener('input', function () {
      var s = ui.passwordStrength(input.value);
      meter.setAttribute('data-level', String(s.level));
      if (label) label.textContent = s.label ? 'Strength: ' + s.label : '';
    });
  };

  /** Shows/hides an inline alert box (e.g. #form-error). Pass a falsy message to hide. */
  ui.setAlert = function (el, message) {
    if (!el) return;
    if (message) { el.textContent = message; el.hidden = false; } else { el.textContent = ''; el.hidden = true; }
  };

  /** Shared password policy (SPEC / register + reset): min 8, upper, lower, number. */
  ui.passwordRules = function (label) {
    return {
      label: label || 'Password',
      required: true,
      minLength: 8,
      messages: { minLength: 'Password must be at least 8 characters.' },
      custom: function (v) {
        if (!/[A-Z]/.test(v) || !/[a-z]/.test(v) || !/\d/.test(v)) return 'Use an uppercase letter, a lowercase letter and a number.';
      }
    };
  };

  /* ------------------------------------------------------------------ */
  /* Components                                                          */
  /* ------------------------------------------------------------------ */
  ui.statusBadge = function (status) {
    var s = String(status || 'unknown').toLowerCase();
    var safe = s.replace(/[^a-z_-]/g, '');
    return '<span class="badge badge-' + safe + '">' + esc(s.charAt(0).toUpperCase() + s.slice(1)) + '</span>';
  };
  ui.verifiedMark = function () {
    return '<span class="verified-mark" title="Verified organization" role="img" aria-label="Verified organization">' + icon('check') + '</span>';
  };
  ui.avatar = function (who, o) {
    o = o || {};
    var name = typeof who === 'string' ? who : (who && (who.fullName || who.name)) || '';
    var url = o.url || (who && (who.avatarUrl || who.logoUrl)) || '';
    var cls = 'avatar' + (o.size ? ' avatar-' + o.size : '') + (o.square ? ' avatar-square' : '');
    var safe = ui.safeUrl(url);
    return '<span class="' + cls + '" aria-hidden="true">' + (safe ? '<img src="' + esc(safe) + '" alt="" loading="lazy">' : esc(ui.initials(name))) + '</span>';
  };

  /** meter({ used, total, label }) -> html. Shows "N spots left". */
  ui.meter = function (o) {
    var total = Math.max(0, Number(o.total) || 0), used = Math.max(0, Number(o.used) || 0);
    var left = Math.max(0, total - used);
    var pct = total ? Math.min(100, Math.round((used / total) * 100)) : 0;
    var cls = 'meter' + (left === 0 ? ' is-full' : (left <= 3 || pct >= 80 ? ' is-low' : ''));
    var text = left === 0 ? 'Full' : (left === 1 ? '1 spot left' : left + ' spots left');
    return '<div class="' + cls + '"><div class="meter__bar" role="img" aria-label="' + esc(used + ' of ' + total + ' places filled') + '"><span class="meter__fill" data-pct="' + pct + '"></span></div>' +
      '<div class="meter__label"><strong>' + esc(text) + '</strong><span>' + esc(used + '/' + total + ' filled') + '</span></div></div>';
  };

  ui.locationText = function (loc) {
    loc = loc || {};
    if (loc.type === 'remote') return 'Remote';
    var parts = [loc.city, loc.country].filter(Boolean);
    return parts.length ? parts.join(', ') : (loc.address || 'Location to be confirmed');
  };

  /** "Sat, Dec 6 • 9:00 AM" (one day) or "Dec 6 – Dec 8" (several days). */
  ui.formatEventWhen = function (a, b) {
    var s = toDate(a), e = toDate(b);
    if (!s) return '';
    var day = s.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    var time = s.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    if (e && s.toDateString() !== e.toDateString()) {
      return s.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' – ' + e.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }
    return day + ' • ' + time;
  };

  /** True when an opportunity can still take applications (uses the API virtual when present). */
  ui.isAccepting = function (opp) {
    if (!opp) return false;
    if (typeof opp.isAcceptingApplications === 'boolean') return opp.isAcceptingApplications;
    var total = Number(opp.volunteersNeeded) || 0, used = Number(opp.acceptedCount) || 0;
    var cutoff = new Date(opp.applicationDeadline || opp.startDate);
    return (!opp.status || opp.status === 'open') && !(total > 0 && used >= total) && !(cutoff.getTime() <= Date.now());
  };

  /** opportunityCard(opp) -> HTML string. Used on home, browse and dashboards. Needs VH.images (falls back gracefully). */
  ui.opportunityCard = function (opp) {
    if (!opp) return '';
    var cat = opp.category || {};
    var color = HEX.test(cat.color || '') ? cat.color : '#2b6450';
    var href = '/opportunity-details.html?id=' + encodeURIComponent(opp._id || opp.id || '');
    var total = Number(opp.volunteersNeeded) || 0;
    var used = Number(opp.acceptedCount) || 0;
    var left = Math.max(0, total - used);
    var isFull = opp.isFull === true || (total > 0 && used >= total);
    var accepting = ui.isAccepting(opp);
    var img = '';
    try { img = (VH.images && VH.images.forOpportunity) ? VH.images.forOpportunity(opp, 640) : ui.safeUrl(opp.imageUrl); } catch (e) { img = ui.safeUrl(opp.imageUrl); }
    var flags = '';
    if (opp.isFeatured) flags += '<span class="badge badge-featured no-dot">Featured</span>';
    if (opp.status && opp.status !== 'open') flags += ui.statusBadge(opp.status);
    var loc = opp.location || {};
    var isRemote = loc.type === 'remote';
    var people = isFull ? 'Full, no spots left' : (used > 0 ? left + (left === 1 ? ' spot left' : ' spots left') + ' of ' + total : total + (total === 1 ? ' volunteer needed' : ' volunteers needed'));
    return '<article class="opp-card" data-cat-color="' + esc(color) + '">' +
      '<a class="opp-card__media" href="' + esc(href) + '" tabindex="-1" aria-hidden="true">' +
      (img ? '<img src="' + esc(img) + '" alt="" loading="lazy" decoding="async">' : '<span class="opp-card__fallback">' + esc(cat.icon || '🌱') + '</span>') +
      (flags ? '<span class="opp-card__flags">' + flags + '</span>' : '') +
      (cat.name ? '<span class="opp-card__cat">' + esc(cat.name) + '</span>' : '') + '</a>' +
      '<div class="opp-card__body">' +
      '<h3 class="opp-card__title"><a href="' + esc(href) + '">' + esc(opp.title) + '</a></h3>' +
      '<ul class="opp-card__meta">' +
      '<li>' + icon(isRemote ? 'laptop' : 'pin') + '<span>' + esc(isRemote ? 'Remote' : ui.locationText(loc)) + '</span></li>' +
      '<li>' + icon('calendar') + '<span>' + esc(ui.formatEventWhen(opp.startDate, opp.endDate)) + '</span></li>' +
      (total ? '<li>' + icon('users') + '<span>' + esc(people) + '</span></li>' : '') +
      '</ul>' +
      '<div class="opp-card__foot"><a class="btn btn-primary btn-arrow" href="' + esc(href) + '"><span>' + (accepting ? 'Join Now' : 'View details') + '</span>' + icon('arrow') + '</a></div>' +
      '</div></article>';
  };

  /** Animates a number into el. Respects prefers-reduced-motion. */
  ui.countUp = function (el, target, opts) {
    if (!el) return;
    target = Number(target) || 0;
    var fmt = function (n) { return Math.round(n).toLocaleString('en-US'); };
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || target === 0) { el.textContent = fmt(target); return; }
    var dur = (opts && opts.duration) || 1400, t0 = null;
    function step(ts) {
      if (t0 === null) t0 = ts;
      var p = Math.min(1, (ts - t0) / dur);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = fmt(target * eased);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  };

  ui.authNotConfiguredBanner = function () {
    return '<div class="alert alert-warning" role="status">' + icon('alert') +
      '<div>Authentication is not configured yet — add Supabase keys to <code>backend/.env</code>.</div></div>';
  };

  /* ------------------------------------------------------------------ */
  /* Navbar / footer / sidebar                                           */
  /* ------------------------------------------------------------------ */
  /** Inline logo mark (heart + clasped hands). Uses currentColor so it works on light and dark backgrounds. */
  var LOGO_SVG = '<svg class="brand__mark" viewBox="0 0 48 48" width="34" height="34" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<path d="M24 42C10.5 32.6 5 25 5 17.6 5 11.8 9.2 7.5 14.6 7.5c3.7 0 7 2 9.4 5.5 2.4-3.5 5.7-5.5 9.4-5.5C38.8 7.5 43 11.8 43 17.6 43 25 37.5 32.6 24 42Z" stroke-width="3"/>' +
    '<g transform="translate(12.5 12.5) scale(.96)" stroke-width="2"><path d="m11 17 2 2a1 1 0 1 0 3-3"/>' +
    '<path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4"/>' +
    '<path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3"/></g></svg>';
  /** brand('light') -> white logo for dark backgrounds; default is forest green. */
  ui.brand = function (variant) {
    return '<a class="brand' + (variant === 'light' ? ' brand--light' : '') + '" href="/index.html" aria-label="VolunteerHub home">' + LOGO_SVG + '<span>VolunteerHub</span></a>';
  };
  var BRAND = ui.brand();

  function currentPath() { return window.location.pathname.replace(/\/$/, '') || '/index.html'; }
  function isActive(href) {
    var p = currentPath();
    if (p === '/' || p === '') p = '/index.html';
    if (href === '/opportunities.html' && p === '/opportunity-details.html') return true;
    return href.split('#')[0] === p;
  }
  function dashHref(role) { return (VH.auth && VH.auth.dashboardFor) ? VH.auth.dashboardFor(role) : '/index.html'; }
  function profileHref(role) {
    return role === 'organization' ? '/organization-profile.html' : role === 'admin' ? '/admin-dashboard.html' : '/volunteer-profile.html';
  }

  ui.setUnreadCount = function (n) {
    n = Number(n) || 0;
    document.querySelectorAll('.bell__count').forEach(function (b) {
      b.textContent = n > 99 ? '99+' : String(n);
      b.hidden = n <= 0;
    });
    document.querySelectorAll('.bell').forEach(function (b) {
      b.setAttribute('aria-label', n > 0 ? 'Notifications, ' + n + ' unread' : 'Notifications');
    });
  };

  var unreadTimer = null;
  async function refreshUnread() {
    try {
      var r = await VH.api.get('/notifications/unread-count', null, { silent401: true });
      ui.setUnreadCount(r && r.count);
    } catch (e) { /* ignore */ }
  }

  var NAV = [
    { href: '/index.html', label: 'Home' },
    { href: '/opportunities.html', label: 'Opportunities' },
    { href: '/about.html', label: 'About' },
    { href: '/contact.html', label: 'Contact' }
  ];

  function navLinksHtml() {
    return NAV.map(function (l) {
      return '<a href="' + l.href + '"' + (isActive(l.href) ? ' aria-current="page"' : '') + '>' + l.label + '</a>';
    }).join('');
  }

  function bellHtml(extraCls) {
    return '<a class="icon-btn bell ' + (extraCls || '') + '" href="/notifications.html" aria-label="Notifications">' + icon('bell') +
      '<span class="bell__count" hidden>0</span></a>';
  }

  function searchBtnHtml() {
    return '<a class="icon-btn nav-search" href="/opportunities.html?focus=search" aria-label="Search opportunities">' + icon('search') + '</a>';
  }

  function navbarHtml(me) {
    var actions, mobile;
    var mobileLinks = NAV.map(function (l) { return '<a href="' + l.href + '"' + (isActive(l.href) ? ' aria-current="page"' : '') + '>' + l.label + '</a>'; }).join('');
    if (me) {
      var u = me.user, role = u.role;
      actions = searchBtnHtml() + bellHtml() +
        '<div class="user-menu"><button type="button" class="user-menu__btn" aria-haspopup="true" aria-expanded="false" aria-controls="user-menu-panel" aria-label="Account menu for ' + esc(u.fullName) + '">' +
        ui.avatar(u, { size: 'sm' }) + '</button>' +
        '<div class="user-menu__panel" id="user-menu-panel" hidden>' +
        '<div class="user-menu__who"><strong>' + esc(u.fullName) + '</strong><span>' + esc(u.email) + '</span></div>' +
        '<a href="' + dashHref(role) + '">' + icon('grid') + 'Dashboard</a>' +
        (role !== 'admin' ? '<a href="' + profileHref(role) + '">' + icon('user') + 'Profile</a>' : '') +
        '<a href="/notifications.html">' + icon('bell') + 'Notifications</a>' +
        '<button type="button" data-logout>' + icon('logout') + 'Log out</button></div></div>';
      mobile = mobileLinks + '<hr class="mobile-menu__rule"><a href="' + dashHref(role) + '">Dashboard</a>' +
        (role !== 'admin' ? '<a href="' + profileHref(role) + '">Profile</a>' : '') +
        '<a href="/notifications.html">Notifications</a>' +
        '<button type="button" class="mobile-menu__btn" data-logout>Log out</button>';
    } else {
      actions = searchBtnHtml() + '<a class="nav-login" href="/login.html">Login</a><a class="btn btn-outline btn-sm nav-signup" href="/register.html">Sign Up</a>';
      mobile = mobileLinks + '<div class="mobile-menu__cta"><a class="btn btn-primary btn-arrow" href="/register.html"><span>Sign Up</span>' + icon('arrow') + '</a><a class="btn btn-secondary" href="/login.html">Login</a></div>';
    }
    return '<div class="navbar__inner container">' + BRAND +
      '<nav class="nav-links" aria-label="Main">' + navLinksHtml() + '</nav>' +
      '<span class="nav-spacer"></span>' +
      '<div class="nav-actions">' + actions + '</div>' +
      (me ? bellHtml('nav-bell-mobile') : '') +
      '<button type="button" class="icon-btn nav-burger" aria-label="Open menu" aria-expanded="false" aria-controls="mobile-menu"><span class="bar"></span></button>' +
      '</div><div class="mobile-scrim" hidden></div><nav class="mobile-menu" id="mobile-menu" aria-label="Mobile" hidden><div class="mobile-menu__inner">' + mobile + '</div></nav>';
  }

  function bindNavbar(host) {
    var burger = host.querySelector('.nav-burger'), menu = host.querySelector('#mobile-menu'), scrim = host.querySelector('.mobile-scrim');
    function setMenu(open) {
      if (!menu) return;
      menu.hidden = !open;
      if (scrim) scrim.hidden = !open;
      host.classList.toggle('is-menu-open', open);
      document.body.classList.toggle('menu-open', open);
      burger.setAttribute('aria-expanded', String(open));
      burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    }
    if (burger && menu) {
      burger.addEventListener('click', function () { setMenu(menu.hidden); });
      if (scrim) scrim.addEventListener('click', function () { setMenu(false); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !menu.hidden) { setMenu(false); burger.focus(); } });
      window.addEventListener('resize', function () { if (window.innerWidth >= 900 && !menu.hidden) setMenu(false); });
    }
    var btn = host.querySelector('.user-menu__btn'), panel = host.querySelector('.user-menu__panel');
    if (btn && panel) {
      var setOpen = function (o) { panel.hidden = !o; btn.setAttribute('aria-expanded', String(o)); };
      btn.addEventListener('click', function (e) { e.stopPropagation(); setOpen(panel.hidden); });
      document.addEventListener('click', function (e) { if (!panel.hidden && !panel.contains(e.target)) setOpen(false); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) { setOpen(false); btn.focus(); } });
    }
    host.querySelectorAll('[data-logout]').forEach(function (b) {
      b.addEventListener('click', function () { VH.auth.logout(); });
    });
    // Search icon: on the browse page just focus the keyword field.
    var search = host.querySelector('.nav-search');
    if (search) {
      search.addEventListener('click', function (e) {
        var field = document.getElementById('f-q');
        if (field && currentPath() === '/opportunities.html') {
          e.preventDefault();
          field.scrollIntoView({ behavior: 'smooth', block: 'center' });
          field.focus();
        }
      });
    }
  }

  ui.renderNavbar = async function () {
    var host = document.getElementById('navbar');
    if (!host) return;
    host.classList.add('navbar');
    if (!host.__vhScroll) {
      host.__vhScroll = true;
      var onScroll = function () { host.classList.toggle('is-scrolled', window.scrollY > 8); };
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }
    // First paint: logged-out shell (fast), then upgrade when we know the user.
    if (!host.firstChild) { host.innerHTML = navbarHtml(null); bindNavbar(host); }
    var me = null;
    try { me = await VH.auth.getCurrentUserOptional(); } catch (e) { me = null; }
    if (me) {
      host.innerHTML = navbarHtml(me);
      bindNavbar(host);
      refreshUnread();
      clearInterval(unreadTimer);
      unreadTimer = setInterval(refreshUnread, 60000);
    }
  };

  ui.renderFooter = function () {
    var host = document.getElementById('footer');
    if (!host) return;
    host.classList.add('footer');
    var year = new Date().getFullYear();
    host.innerHTML = '<div class="footer__wave" aria-hidden="true"><svg viewBox="0 0 1440 60" preserveAspectRatio="none"><path d="M0 0h1440v8C1200 48 960 60 720 56 480 52 240 36 0 8Z"/></svg></div>' +
      '<div class="container"><div class="footer__grid">' +
      '<div class="footer__about">' + ui.brand('light') + '<p>Connecting people who have time to give with the organizations that put it to good use.</p></div>' +
      '<div><h4>Explore</h4><ul><li><a href="/index.html">Home</a></li><li><a href="/opportunities.html">Opportunities</a></li><li><a href="/about.html">About</a></li><li><a href="/contact.html">Contact</a></li></ul></div>' +
      '<div><h4>Volunteers</h4><ul><li><a href="/opportunities.html">Find an opportunity</a></li><li><a href="/index.html#how-it-works">How it works</a></li><li><a href="/register.html">Create an account</a></li></ul></div>' +
      '<div><h4>Organizations</h4><ul><li><a href="/register.html?type=organization">Register your organization</a></li><li><a href="/login.html">Log in</a></li><li><a href="/forgot-password.html">Forgot password</a></li></ul></div>' +
      '</div><div class="footer__bottom"><span>&copy; ' + year + ' VolunteerHub. Made for communities.</span><span>Photos: <a href="https://unsplash.com" target="_blank" rel="noopener noreferrer">Unsplash</a></span></div></div>';
  };

  /* ---- Sidebar ---- */
  function sidebarLinks(role, unread) {
    var notif = { key: 'notifications', href: '/notifications.html', label: 'Notifications', icon: 'bell' };
    if (role === 'organization') {
      return [
        { key: 'dashboard', href: '/organization-dashboard.html', label: 'Dashboard', icon: 'home' },
        { key: 'new-opportunity', href: '/create-opportunity.html', label: 'New opportunity', icon: 'plus' },
        { key: 'applications', href: '/manage-applications.html', label: 'Applications', icon: 'clipboard' },
        { key: 'volunteers', href: '/volunteers.html', label: 'Volunteers', icon: 'users' },
        { key: 'organization-profile', href: '/organization-profile.html', label: 'Organization profile', icon: 'building' },
        notif
      ];
    }
    if (role === 'admin') {
      return [
        { key: 'overview', href: '/admin-dashboard.html#overview', label: 'Overview', icon: 'chart' },
        { key: 'users', href: '/admin-dashboard.html#users', label: 'Users', icon: 'users' },
        { key: 'organizations', href: '/admin-dashboard.html#organizations', label: 'Organizations', icon: 'building' },
        { key: 'opportunities', href: '/admin-dashboard.html#opportunities', label: 'Opportunities', icon: 'list' },
        { key: 'categories', href: '/admin-dashboard.html#categories', label: 'Categories', icon: 'tag' },
        { key: 'applications', href: '/admin-dashboard.html#applications', label: 'Applications', icon: 'clipboard' },
        { key: 'activity', href: '/admin-dashboard.html#activity', label: 'Activity', icon: 'activity' },
        { key: 'messages', href: '/admin-dashboard.html#messages', label: 'Messages', icon: 'mail' },
        notif
      ];
    }
    return [
      { key: 'dashboard', href: '/volunteer-dashboard.html', label: 'Dashboard', icon: 'home' },
      { key: 'browse', href: '/opportunities.html', label: 'Browse', icon: 'search' },
      { key: 'applications', href: '/my-applications.html', label: 'My applications', icon: 'clipboard' },
      { key: 'profile', href: '/volunteer-profile.html', label: 'Profile', icon: 'user' },
      notif
    ];
  }

  ui.setSidebarActive = function (key) {
    document.querySelectorAll('.dash-link[data-key]').forEach(function (a) {
      if (a.getAttribute('data-key') === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    var label = document.querySelector('.dash-sidebar__current');
    var active = document.querySelector('.dash-link[aria-current="page"]');
    if (label && active) label.textContent = active.textContent.trim();
  };

  /**
   * renderSidebar(activeKey) fills <aside id="sidebar" class="dash-sidebar">.
   * Keys - volunteer: dashboard, browse, applications, profile, notifications
   *        organization: dashboard, new-opportunity, applications, volunteers, organization-profile, notifications
   *        admin: overview, users, organizations, opportunities, categories, applications, activity, messages, notifications
   */
  ui.renderSidebar = async function (activeKey) {
    var host = document.getElementById('sidebar');
    if (!host) return;
    host.classList.add('dash-sidebar');
    var me = (VH.auth && VH.auth.current) || (await VH.auth.getCurrentUserOptional());
    if (!me) return;
    var u = me.user;
    var links = sidebarLinks(u.role).map(function (l) {
      return '<a class="dash-link" data-key="' + l.key + '" href="' + l.href + '">' + icon(l.icon) + '<span>' + l.label + '</span></a>';
    }).join('');
    var roleLabel = u.role === 'organization' && me.organization ? me.organization.name : u.role;
    host.innerHTML = '<button type="button" class="dash-sidebar__toggle" aria-expanded="false" aria-controls="sidebar-nav">' +
      '<span class="flex items-center gap-3"><span class="bar" aria-hidden="true"></span> <span>Menu: <strong class="dash-sidebar__current"></strong></span></span>' + icon('chevron') + '</button>' +
      '<nav class="dash-sidebar__nav" id="sidebar-nav" aria-label="Dashboard">' +
      '<div class="dash-sidebar__user">' + ui.avatar(me.organization && u.role === 'organization' ? { name: me.organization.name, logoUrl: me.organization.logoUrl } : u) +
      '<div><strong>' + esc(u.fullName) + '</strong><span>' + esc(roleLabel) + '</span></div></div>' + links +
      '<hr class="divider">' +
      '<button type="button" class="dash-link" data-logout>' + icon('logout') + '<span>Log out</span></button></nav>';
    ui.setSidebarActive(activeKey);
    var toggle = host.querySelector('.dash-sidebar__toggle');
    toggle.addEventListener('click', function () {
      var open = host.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', String(open));
    });
    host.querySelectorAll('.dash-link[href]').forEach(function (a) {
      a.addEventListener('click', function () { host.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); });
    });
    host.querySelector('[data-logout]').addEventListener('click', function () { VH.auth.logout(); });
  };

  /**
   * initTabs(tablist, onChange?) - progressive tabs. Each [role=tab] needs aria-controls
   * pointing at a [role=tabpanel]. Supports arrow keys / Home / End.
   */
  ui.initTabs = function (tablist, onChange) {
    if (!tablist) return;
    var tabs = Array.prototype.slice.call(tablist.querySelectorAll('[role="tab"]'));
    function select(tab, focus) {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        var panel = document.getElementById(t.getAttribute('aria-controls'));
        if (panel) panel.hidden = !on;
      });
      if (focus) tab.focus();
      if (onChange) onChange(tab.getAttribute('data-tab') || tab.id, tab);
    }
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { select(t); });
      t.addEventListener('keydown', function (e) {
        var n = null;
        if (e.key === 'ArrowRight') n = tabs[(i + 1) % tabs.length];
        else if (e.key === 'ArrowLeft') n = tabs[(i - 1 + tabs.length) % tabs.length];
        else if (e.key === 'Home') n = tabs[0];
        else if (e.key === 'End') n = tabs[tabs.length - 1];
        if (n) { e.preventDefault(); select(n, true); }
      });
    });
    var current = tabs.filter(function (t) { return t.getAttribute('aria-selected') === 'true'; })[0] || tabs[0];
    if (current) select(current);
  };

  /* ------------------------------------------------------------------ */
  /* Auto boot: styles observer + navbar + footer                        */
  /* ------------------------------------------------------------------ */
  function boot() {
    observeDynamicStyles();
    // Skip link
    if (!document.querySelector('.skip-link') && document.getElementById('main')) {
      var a = document.createElement('a');
      a.className = 'skip-link'; a.href = '#main'; a.textContent = 'Skip to content';
      document.body.insertBefore(a, document.body.firstChild);
    }
    document.querySelectorAll('[data-vh-logo]').forEach(function (n) { n.innerHTML = LOGO_SVG; });
    ui.renderFooter();
    (VH.ready || Promise.resolve()).then(function () { return ui.renderNavbar(); });
  }
  ui.boot = boot;
  // Deferred scripts run while readyState is "interactive"; wait for DOMContentLoaded
  // so api.js / auth.js (loaded after this file) are defined before the navbar renders.
  if (document.readyState === 'complete') boot();
  else document.addEventListener('DOMContentLoaded', boot);
})();
