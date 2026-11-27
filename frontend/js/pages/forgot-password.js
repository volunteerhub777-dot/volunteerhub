/* VolunteerHub - pages/forgot-password.js: request a password reset email. */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui;

  (async function init() {
    await VH.ready;
    var form = document.getElementById('forgot-form');
    var btn = document.getElementById('submit-btn');
    var err = document.getElementById('form-error');
    if (!VH.authConfigured) document.getElementById('auth-banner').innerHTML = ui.authNotConfiguredBanner();

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      ui.setAlert(err, '');
      if (!VH.authConfigured) { ui.setAlert(err, 'Authentication is not configured yet — add Supabase keys to backend/.env.'); return; }
      if (!ui.validateForm(form, { email: { label: 'Email', required: true, email: true } })) return;
      ui.setLoading(btn, true);
      try {
        var res = await VH.supabase.auth.resetPasswordForEmail(form.elements.email.value.trim().toLowerCase(), {
          redirectTo: window.location.origin + '/reset-password.html'
        });
        // Rate limiting is the only error we surface; everything else gets the same neutral message
        // so the page never reveals whether an address has an account.
        if (res.error && (res.error.status === 429 || /rate limit/i.test(res.error.message || ''))) throw res.error;
        document.getElementById('forgot-panel').hidden = true;
        document.getElementById('sent-panel').hidden = false;
      } catch (ex) {
        ui.setAlert(err, VH.auth.friendlyError(ex));
      } finally { ui.setLoading(btn, false); }
    });
  })();
})();
