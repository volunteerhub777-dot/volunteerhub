/* VolunteerHub - pages/verify-email.js: handles the confirmation redirect from Supabase. */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui;

  // Capture URL errors before the Supabase client rewrites the hash.
  var hashParams = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
  var queryParams = new URLSearchParams(window.location.search);
  var urlError = hashParams.get('error_description') || queryParams.get('error_description') || '';

  function show(id) {
    ['state-loading', 'state-success', 'state-info'].forEach(function (s) { document.getElementById(s).hidden = s !== id; });
  }

  function showInfo(title, text) {
    if (title) document.getElementById('info-title').textContent = title;
    if (text) document.getElementById('info-text').textContent = text;
    show('state-info');
  }

  function bindResend() {
    var form = document.getElementById('resend-form');
    var btn = document.getElementById('submit-btn');
    var err = document.getElementById('form-error');
    var ok = document.getElementById('resend-ok');
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      ui.setAlert(err, ''); ok.hidden = true;
      if (!ui.validateForm(form, { email: { label: 'Email', required: true, email: true } })) return;
      ui.setLoading(btn, true);
      try {
        await VH.auth.resendVerification(form.elements.email.value.trim().toLowerCase());
        ok.hidden = false;
      } catch (ex) {
        ui.setAlert(err, VH.auth.friendlyError(ex));
      } finally { ui.setLoading(btn, false); }
    });
  }

  async function confirmed() {
    try {
      var me = await VH.api.post('/auth/sync', {}, { silent401: true });
      VH.auth.current = me;
      var dest = VH.auth.dashboardFor(me.user.role);
      document.getElementById('continue-link').href = dest;
      // Signed in through Google (OAuth redirect) rather than an email link: say so.
      var provider = me.user && me.user.provider;
      var session = await VH.auth.getSession();
      var viaOAuth = session && session.user && session.user.app_metadata && session.user.app_metadata.provider && session.user.app_metadata.provider !== 'email';
      if (viaOAuth || provider === 'google') {
        document.getElementById('success-title').textContent = 'You are signed in';
        document.getElementById('success-text').textContent = 'Welcome to VolunteerHub. Taking you to your dashboard…';
      }
      show('state-success');
      setTimeout(function () { window.location.replace(dest); }, 2000);
    } catch (err) {
      if (err.code === 'EMAIL_NOT_VERIFIED') {
        showInfo('Verify your email', 'Your email is not confirmed yet. Open the link we sent you, or request a new one below.');
      } else {
        showInfo('We could not finish setting up your account', VH.auth.friendlyError(err) + ' You can try logging in again.');
      }
    }
  }

  (async function init() {
    await VH.ready;
    bindResend();
    if (!VH.authConfigured) {
      show('state-info');
      document.getElementById('auth-banner').innerHTML = ui.authNotConfiguredBanner();
      document.getElementById('submit-btn').disabled = true;
      return;
    }
    if (urlError) {
      showInfo('This confirmation link did not work', urlError.replace(/\+/g, ' ') + ' Request a new confirmation email below.');
      return;
    }
    // getSession() resolves after the client has processed tokens in the URL.
    var session = await VH.auth.getSession();
    if (!session) { showInfo(); return; }
    VH.setRemember(true);
    await confirmed();
  })();
})();
