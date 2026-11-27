/* VolunteerHub - pages/login.js: email + password sign in (SPEC section 6). */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui;

  var form, submitBtn, formError, resendBox, resendBtn, lastEmail = '';

  async function onSubmit(e) {
    e.preventDefault();
    ui.setAlert(formError, '');
    resendBox.hidden = true;
    if (!VH.authConfigured) { ui.setAlert(formError, 'Authentication is not configured yet — add Supabase keys to backend/.env.'); return; }
    var ok = ui.validateForm(form, {
      email: { label: 'Email', required: true, email: true },
      password: { label: 'Password', required: true }
    });
    if (!ok) return;

    var email = form.elements.email.value.trim().toLowerCase();
    var remember = form.elements.remember.checked;
    lastEmail = email;
    ui.setLoading(submitBtn, true);
    try {
      var res = await VH.supabase.auth.signInWithPassword({ email: email, password: form.elements.password.value });
      if (res.error) throw res.error;
      VH.setRemember(remember);
      await VH.auth.syncAndRedirect(ui.qs('next'));
    } catch (err) {
      ui.setLoading(submitBtn, false);
      if (err && (err.code === 'email_not_confirmed' || /email not confirmed/i.test(err.message || ''))) {
        resendBox.hidden = false;
        return;
      }
      if (err && err.code === 'ACCOUNT_SUSPENDED') {
        try { await VH.supabase.auth.signOut(); } catch (x) { /* noop */ }
        ui.setAlert(formError, 'This account has been suspended. Please contact the VolunteerHub team.');
        return;
      }
      ui.setAlert(formError, VH.auth.friendlyError(err));
    }
  }

  async function onResend() {
    var email = lastEmail || form.elements.email.value.trim();
    if (!email) { ui.toast('Enter your email address first.', 'warning'); form.elements.email.focus(); return; }
    ui.setLoading(resendBtn, true);
    try {
      await VH.auth.resendVerification(email);
      ui.toast('Verification email sent. Check your inbox.', 'success');
    } catch (err) {
      ui.toast(VH.auth.friendlyError(err), 'error');
    } finally { ui.setLoading(resendBtn, false); }
  }

  (async function init() {
    await VH.ready;
    form = document.getElementById('login-form');
    submitBtn = document.getElementById('submit-btn');
    formError = document.getElementById('form-error');
    resendBox = document.getElementById('resend-box');
    resendBtn = document.getElementById('resend-btn');

    if (!VH.authConfigured) document.getElementById('auth-banner').innerHTML = ui.authNotConfiguredBanner();

    var notice = document.getElementById('notice');
    if (ui.qs('suspended')) { notice.className = 'alert alert-danger'; ui.setAlert(notice, 'This account has been suspended. Please contact the VolunteerHub team.'); }
    else if (ui.qs('reset')) { notice.className = 'alert alert-success'; ui.setAlert(notice, 'Password updated. Log in with your new password.'); }

    var next = ui.qs('next');
    if (next) {
      var reg = '/register.html?next=' + encodeURIComponent(next);
      document.getElementById('register-link').href = reg;
      document.getElementById('tab-register').href = reg;
    }

    // Already signed in: skip the form.
    if (!ui.qs('suspended')) {
      var me = await VH.auth.getCurrentUserOptional();
      if (me) { window.location.replace(VH.auth.safeNext(next) || VH.auth.dashboardFor(me.user.role)); return; }
    }

    ui.bindPasswordToggles(form);
    form.addEventListener('submit', onSubmit);
    resendBtn.addEventListener('click', onResend);
  })();
})();
