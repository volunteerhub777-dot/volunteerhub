/* VolunteerHub - pages/register.js: sign up with Supabase Auth (SPEC section 6). */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui;

  var form, submitBtn, formError;

  function accountType() { return form.elements.accountType.value; }

  function toggleOrgFields() {
    var isOrg = accountType() === 'organization';
    document.getElementById('org-fields').hidden = !isOrg;
    document.getElementById('submit-btn').textContent = isOrg ? 'Create organization account' : 'Create account';
  }

  function rules() {
    var r = {
      fullName: { label: 'Full name', required: true, minLength: 2, maxLength: 80 },
      email: { label: 'Email', required: true, email: true },
      password: ui.passwordRules('Password'),
      confirmPassword: { label: 'Confirm password', required: true, match: 'password', messages: { match: 'Passwords do not match.' } }
    };
    if (accountType() === 'organization') {
      r.organizationName = { label: 'Organization name', required: true, minLength: 2, maxLength: 120 };
      r.organizationCity = { label: 'City', maxLength: 60 };
      r.organizationCountry = { label: 'Country', maxLength: 60 };
      r.organizationDescription = { label: 'Description', maxLength: 500 };
    }
    return r;
  }

  function showCheckInbox(email) {
    document.getElementById('register-panel').hidden = true;
    var panel = document.getElementById('check-inbox');
    panel.hidden = false;
    document.getElementById('sent-email').textContent = email;
    document.getElementById('resend-btn').focus();
    window.scrollTo({ top: 0 });
    var resend = document.getElementById('resend-btn'), msg = document.getElementById('resend-message');
    var cooldown = null;
    resend.addEventListener('click', async function () {
      ui.setLoading(resend, true);
      msg.textContent = '';
      msg.className = 'small';
      try {
        await VH.auth.resendVerification(email);
        msg.textContent = 'Sent! Check your inbox again.';
        msg.classList.add('text-success');
        var left = 30;
        resend.disabled = true;
        ui.setLoading(resend, false);
        resend.disabled = true;
        resend.textContent = 'Resend in ' + left + 's';
        cooldown = setInterval(function () {
          left--;
          if (left <= 0) { clearInterval(cooldown); resend.disabled = false; resend.textContent = 'Resend email'; }
          else resend.textContent = 'Resend in ' + left + 's';
        }, 1000);
      } catch (err) {
        ui.setLoading(resend, false);
        msg.textContent = VH.auth.friendlyError(err);
        msg.classList.add('text-danger');
      }
    });
  }

  async function onSubmit(e) {
    e.preventDefault();
    ui.setAlert(formError, '');
    if (!VH.authConfigured) { ui.setAlert(formError, 'Authentication is not configured yet — add Supabase keys to backend/.env.'); return; }
    if (!ui.validateForm(form, rules())) return;

    var isOrg = accountType() === 'organization';
    var email = form.elements.email.value.trim().toLowerCase();
    var data = { full_name: form.elements.fullName.value.trim(), account_type: isOrg ? 'organization' : 'volunteer' };
    if (isOrg) {
      data.organization_name = form.elements.organizationName.value.trim();
      data.organization_city = form.elements.organizationCity.value.trim();
      data.organization_country = form.elements.organizationCountry.value.trim();
      data.organization_description = form.elements.organizationDescription.value.trim();
    }

    ui.setLoading(submitBtn, true);
    try {
      var res = await VH.supabase.auth.signUp({
        email: email,
        password: form.elements.password.value,
        options: { emailRedirectTo: window.location.origin + '/verify-email.html', data: data }
      });
      if (res.error) throw res.error;

      // Supabase hides "already registered" for confirmed emails: identities comes back empty.
      var u = res.data && res.data.user;
      if (u && Array.isArray(u.identities) && u.identities.length === 0) {
        throw { code: 'user_already_exists', message: 'User already registered' };
      }
      // Email confirmation disabled in Supabase: we already have a session.
      if (res.data && res.data.session) {
        VH.setRemember(true);
        await VH.auth.syncAndRedirect(null);
        return;
      }
      showCheckInbox(email);
    } catch (err) {
      ui.setLoading(submitBtn, false);
      var msg = VH.auth.friendlyError(err);
      if (err && (err.code === 'user_already_exists' || /already registered/i.test(err.message || ''))) {
        ui.setAlert(formError, msg);
        form.elements.email.setAttribute('aria-invalid', 'true');
      } else if (/password/i.test(msg) && /weak|short/i.test(msg)) {
        ui.applyServerErrors(form, [{ field: 'password', message: msg }]);
      } else {
        ui.setAlert(formError, msg);
      }
    }
  }

  (async function init() {
    await VH.ready;
    form = document.getElementById('register-form');
    submitBtn = document.getElementById('submit-btn');
    formError = document.getElementById('form-error');

    if (!VH.authConfigured) document.getElementById('auth-banner').innerHTML = ui.authNotConfiguredBanner();

    // Already signed in? Go straight to the dashboard.
    var me = await VH.auth.getCurrentUserOptional();
    if (me) { window.location.replace(VH.auth.dashboardFor(me.user.role)); return; }

    if (ui.qs('type') === 'organization') form.elements.accountType.value = 'organization';
    toggleOrgFields();
    form.querySelectorAll('input[name="accountType"]').forEach(function (r) { r.addEventListener('change', toggleOrgFields); });
    ui.bindPasswordToggles(form);
    ui.bindPasswordStrength(form.elements.password, document.getElementById('pw-strength'), document.getElementById('pw-strength-label'));
    var next = ui.qs('next');
    if (next) {
      var loginHref = '/login.html?next=' + encodeURIComponent(next);
      document.getElementById('login-link').href = loginHref;
      document.getElementById('tab-login').href = loginHref;
    }
    form.addEventListener('submit', onSubmit);
  })();
})();
