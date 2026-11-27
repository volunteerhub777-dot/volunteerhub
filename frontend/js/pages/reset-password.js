/* VolunteerHub - pages/reset-password.js: set a new password from the emailed recovery link. */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui;

  // Read the URL before the Supabase client consumes (and strips) the hash.
  var hashParams = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
  var queryParams = new URLSearchParams(window.location.search);
  var urlError = hashParams.get('error_description') || queryParams.get('error_description') || '';
  var looksLikeRecovery = hashParams.get('type') === 'recovery' || queryParams.get('type') === 'recovery';

  var recovery = false, shown = false;

  function show(id) {
    ['state-loading', 'state-invalid', 'state-form'].forEach(function (s) { document.getElementById(s).hidden = s !== id; });
  }

  function showForm() {
    if (shown) return;
    shown = true;
    show('state-form');
    document.getElementById('password').focus();
  }

  function showInvalid(reason) {
    if (shown) return;
    if (reason) document.getElementById('invalid-reason').textContent = reason;
    show('state-invalid');
  }

  async function onSubmit(e, form) {
    e.preventDefault();
    var btn = document.getElementById('submit-btn'), err = document.getElementById('form-error');
    ui.setAlert(err, '');
    var ok = ui.validateForm(form, {
      password: ui.passwordRules('New password'),
      confirmPassword: { label: 'Confirm password', required: true, match: 'password', messages: { match: 'Passwords do not match.' } }
    });
    if (!ok) return;
    ui.setLoading(btn, true);
    try {
      var res = await VH.supabase.auth.updateUser({ password: form.elements.password.value });
      if (res.error) throw res.error;
      await VH.supabase.auth.signOut();
      try { localStorage.removeItem('vh_remember'); } catch (x) { /* noop */ }
      window.location.replace('/login.html?reset=1');
    } catch (ex) {
      ui.setLoading(btn, false);
      ui.setAlert(err, VH.auth.friendlyError(ex));
    }
  }

  (async function init() {
    await VH.ready;
    if (!VH.authConfigured) {
      show('state-form');
      document.getElementById('auth-banner').innerHTML = ui.authNotConfiguredBanner();
      document.getElementById('submit-btn').disabled = true;
      return;
    }
    if (urlError) { showInvalid(urlError.replace(/\+/g, ' ')); return; }

    var form = document.getElementById('reset-form');
    ui.bindPasswordToggles(form);
    ui.bindPasswordStrength(form.elements.password, document.getElementById('pw-strength'), document.getElementById('pw-strength-label'));
    form.addEventListener('submit', function (e) { onSubmit(e, form); });

    VH.supabase.auth.onAuthStateChange(function (event) {
      if (event === 'PASSWORD_RECOVERY') { recovery = true; showForm(); }
    });

    // getSession() resolves after the client has processed the URL.
    var r = await VH.supabase.auth.getSession();
    var session = r && r.data && r.data.session;
    if (session && (recovery || looksLikeRecovery)) { showForm(); return; }
    // Give the PASSWORD_RECOVERY event a moment before declaring the link bad.
    setTimeout(function () { showInvalid(); }, 1500);
  })();
})();
