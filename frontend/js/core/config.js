/* ==========================================================================
   VolunteerHub - core/config.js
   Loaded first (after the Supabase UMD bundle). Creates the global `VH`
   namespace, fetches /api/config and builds the Supabase client.

   Public surface
   --------------
   VH.ready          Promise<void>  resolves once config + client are set up
                                    (never rejects; check VH.authConfigured).
   VH.config         { supabaseUrl, supabasePublishableKey, appUrl, authConfigured }
   VH.authConfigured boolean  - true when Supabase keys exist AND the client loaded
   VH.supabase       Supabase client or null (when auth is not configured)
   VH.setRemember(bool)  Persist the "Keep me signed in" choice (SPEC section 6)

   Script order on every page (all with `defer`):
     supabase UMD -> core/config.js -> core/ui.js -> core/api.js -> core/auth.js -> pages/x.js
   ========================================================================== */
(function () {
  'use strict';

  var VH = (window.VH = window.VH || {});
  VH.config = { supabaseUrl: '', supabasePublishableKey: '', appUrl: window.location.origin, authConfigured: false };
  VH.supabase = null;
  VH.authConfigured = false;

  /**
   * Remember-me (SPEC 6). When remember === false we flag the browser session;
   * on any later page load without that session flag the user is signed out.
   */
  VH.setRemember = function (remember) {
    try {
      if (remember) {
        localStorage.removeItem('vh_remember');
        sessionStorage.removeItem('vh_session_alive');
      } else {
        localStorage.setItem('vh_remember', '0');
        sessionStorage.setItem('vh_session_alive', '1');
      }
    } catch (e) { /* storage blocked: ignore */ }
  };

  async function init() {
    var cfg = null;
    try {
      var res = await fetch('/api/config', { headers: { Accept: 'application/json' } });
      var body = await res.json();
      cfg = body && body.data ? body.data : null;
    } catch (e) {
      cfg = null;
    }
    if (cfg) VH.config = Object.assign(VH.config, cfg);

    var lib = window.supabase;
    var ok = !!(cfg && cfg.authConfigured && cfg.supabaseUrl && cfg.supabasePublishableKey && lib && lib.createClient);
    if (!ok) {
      VH.config.authConfigured = false;
      VH.authConfigured = false;
      return;
    }

    VH.supabase = lib.createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    VH.authConfigured = true;

    // Remember-me check: "Keep me signed in" was unchecked and this is a fresh browser session.
    try {
      if (localStorage.getItem('vh_remember') === '0' && !sessionStorage.getItem('vh_session_alive')) {
        // On the verify/reset pages the session comes from the URL; do not kill it.
        var path = window.location.pathname;
        var fromLink = /verify-email|reset-password/.test(path);
        if (!fromLink) {
          await VH.supabase.auth.signOut();
          localStorage.removeItem('vh_remember');
        }
      }
    } catch (e) { /* ignore */ }
  }

  VH.ready = init().catch(function () { /* never reject */ });
})();
