/* ==========================================================================
   VolunteerHub - core/auth.js
   Session + current-user helpers on top of Supabase Auth and /api/auth/*.

   VH.auth.getSession()                -> Supabase session | null
   VH.auth.requireUser({ roles })      -> Promise<{ user, organization }>  (protected pages)
        no session            -> redirect /login.html?next=<current> (promise never resolves)
        PROFILE_NOT_FOUND     -> POST /auth/sync, then continue
        EMAIL_NOT_VERIFIED    -> redirect /verify-email.html
        role not in `roles`   -> redirect to that user's own dashboard
   VH.auth.getCurrentUserOptional()    -> Promise<{user, organization} | null>  (public pages; never redirects)
   VH.auth.current                     -> last known { user, organization } or null
   VH.auth.dashboardFor(role)          -> '/volunteer-dashboard.html' | ...
   VH.auth.safeNext(next)              -> same-origin relative path or null
   VH.auth.syncAndRedirect(next)       -> POST /auth/sync then navigate (throws ApiError on failure)
   VH.auth.logout()                    -> signOut then /index.html
   VH.auth.friendlyError(err)          -> user-friendly string for Supabase/API errors
   VH.auth.resendVerification(email)   -> re-send the signup confirmation email (throws on error)
   VH.auth.signInWithGoogle()          -> start the Google OAuth flow (redirects; throws a friendly-able error)
   VH.auth.refresh()                   -> drop caches and re-read /auth/me
   ========================================================================== */
(function () {
  'use strict';

  var VH = (window.VH = window.VH || {});
  var NEVER = function () { return new Promise(function () { /* page is navigating away */ }); };

  var auth = (VH.auth = {
    current: null,
    _optional: null,

    dashboardFor: function (role) {
      return role === 'admin' ? '/admin-dashboard.html' : role === 'organization' ? '/organization-dashboard.html' : '/volunteer-dashboard.html';
    },

    /** Accepts only same-origin relative paths; never loops back to auth pages. */
    safeNext: function (next) {
      if (!next || typeof next !== 'string') return null;
      if (next.charAt(0) !== '/' || next.charAt(1) === '/' || next.indexOf('\\') >= 0) return null;
      if (/^\/(login|register|forgot-password|reset-password|verify-email)\.html/.test(next)) return null;
      return next;
    },

    getSession: async function () {
      await VH.ready;
      if (!VH.supabase) return null;
      try {
        var r = await VH.supabase.auth.getSession();
        return (r && r.data && r.data.session) || null;
      } catch (e) { return null; }
    },

    _goLogin: function () {
      var here = window.location.pathname + window.location.search + window.location.hash;
      window.location.replace('/login.html?next=' + encodeURIComponent(here));
    },

    /** Calls /auth/me, creating the profile through /auth/sync when it is missing. */
    _loadMe: async function () {
      try {
        return await VH.api.get('/auth/me', null, { silent401: true });
      } catch (err) {
        if (err.code === 'PROFILE_NOT_FOUND' || err.status === 404) {
          return await VH.api.post('/auth/sync', {}, { silent401: true });
        }
        throw err;
      }
    },

    requireUser: async function (opts) {
      opts = opts || {};
      var session = await auth.getSession();
      if (!session) { auth._goLogin(); return NEVER(); }
      var me;
      try {
        me = await auth._loadMe();
      } catch (err) {
        if (err.code === 'EMAIL_NOT_VERIFIED') { window.location.replace('/verify-email.html'); return NEVER(); }
        if (err.status === 401) { try { await VH.supabase.auth.signOut(); } catch (e) { /* noop */ } auth._goLogin(); return NEVER(); }
        if (err.code === 'ACCOUNT_SUSPENDED') {
          try { await VH.supabase.auth.signOut(); } catch (e) { /* noop */ }
          window.location.replace('/login.html?suspended=1');
          return NEVER();
        }
        throw err;
      }
      auth.current = me;
      if (opts.roles && opts.roles.length && opts.roles.indexOf(me.user.role) < 0) {
        window.location.replace(auth.dashboardFor(me.user.role));
        return NEVER();
      }
      return me;
    },

    /** For public pages: returns the signed-in user or null. Never redirects, never throws. */
    getCurrentUserOptional: function () {
      if (!auth._optional) {
        auth._optional = (async function () {
          var session = await auth.getSession();
          if (!session) return null;
          try {
            var me = await auth._loadMe();
            auth.current = me;
            return me;
          } catch (e) { return null; }
        })();
      }
      return auth._optional;
    },

    refresh: function () {
      auth._optional = null;
      auth.current = null;
      return auth.getCurrentUserOptional();
    },

    /** Idempotent profile sync, then go to `next` (if safe) or the role dashboard. */
    syncAndRedirect: async function (next) {
      var me;
      try {
        me = await VH.api.post('/auth/sync', {}, { silent401: true });
      } catch (err) {
        if (err.code === 'EMAIL_NOT_VERIFIED') { window.location.replace('/verify-email.html'); return NEVER(); }
        throw err;
      }
      auth.current = me;
      window.location.replace(auth.safeNext(next) || auth.dashboardFor(me.user.role));
      return NEVER();
    },

    /** Maps a Supabase Auth error (or ApiError) to a friendly sentence. */
    friendlyError: function (err) {
      var code = String((err && err.code) || '').toLowerCase();
      var msg = String((err && err.message) || '');
      var m = msg.toLowerCase();
      var status = err && err.status;
      if (code === 'oauth_provider_disabled' || /provider is not enabled|unsupported provider/.test(m)) return 'Google sign-in is not set up for this site yet. Please use your email and password instead.';
      if (code === 'user_already_exists' || code === 'email_exists' || /already (been )?registered|already exists/.test(m)) return 'An account with this email already exists. Try logging in instead.';
      if (code === 'weak_password' || /password (is )?(too )?(weak|short)|at least \d+ char/.test(m)) return 'That password is too weak. Use at least 8 characters with upper and lower case letters and a number.';
      if (/rate limit|too many/.test(m) || code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || status === 429) return 'Too many attempts. Please wait a minute and try again.';
      if (code === 'invalid_credentials' || /invalid login credentials/.test(m)) return 'Incorrect email or password.';
      if (code === 'email_not_confirmed' || /email not confirmed/.test(m)) return 'Please confirm your email address before logging in.';
      if (code === 'same_password' || /different from the old password/.test(m)) return 'Choose a password that is different from your current one.';
      if (code === 'signup_disabled' || /signups not allowed/.test(m)) return 'Sign-ups are currently disabled.';
      if (code === 'validation_failed' || /unable to validate email|invalid format/.test(m)) return 'Enter a valid email address.';
      if (/failed to fetch|network/.test(m) || code === 'NETWORK_ERROR') return 'We could not reach the server. Check your connection and try again.';
      return msg || 'Something went wrong. Please try again.';
    },

    /**
     * Google sign-in through Supabase OAuth; Supabase sends the user back to /verify-email.html with a session,
     * which syncs the profile and redirects to the role dashboard. If the provider is switched off in the Supabase
     * project, /authorize answers 400 JSON: we probe for that first so the visitor gets a friendly message instead
     * of a raw error page.
     */
    signInWithGoogle: async function () {
      await VH.ready;
      if (!VH.supabase) throw new Error('Authentication is not configured yet.');
      var res = await VH.supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin + '/verify-email.html', skipBrowserRedirect: true }
      });
      if (res.error) throw res.error;
      var target = res.data && res.data.url;
      if (!target) throw new Error('Could not start Google sign-in.');
      try {
        var probe = await fetch(target, { redirect: 'manual' });
        if (probe.type !== 'opaqueredirect' && probe.status >= 400) {
          var body = null;
          try { body = await probe.json(); } catch (x) { /* not JSON */ }
          throw { code: 'oauth_provider_disabled', message: (body && (body.msg || body.error_description || body.message)) || 'provider is not enabled' };
        }
      } catch (probeErr) {
        if (probeErr && probeErr.code === 'oauth_provider_disabled') throw probeErr;
        /* network or CORS failure while probing: just continue to the provider */
      }
      window.location.assign(target);
    },

    /** Re-sends the signup confirmation email. Throws a Supabase error on failure. */
    resendVerification: async function (email) {
      await VH.ready;
      if (!VH.supabase) throw new Error('Authentication is not configured yet.');
      var r = await VH.supabase.auth.resend({
        type: 'signup',
        email: email,
        options: { emailRedirectTo: window.location.origin + '/verify-email.html' }
      });
      if (r.error) throw r.error;
    },

    logout: async function () {
      try { if (VH.supabase) await VH.supabase.auth.signOut(); } catch (e) { /* ignore */ }
      try { localStorage.removeItem('vh_remember'); sessionStorage.removeItem('vh_session_alive'); } catch (e) { /* ignore */ }
      auth.current = null;
      auth._optional = null;
      window.location.href = '/index.html';
    }
  });
})();
