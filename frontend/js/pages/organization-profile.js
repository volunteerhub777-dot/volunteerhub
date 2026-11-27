/* VolunteerHub - pages/organization-profile.js
   View / edit the organization profile and delete the account.
   API: GET /organizations/me, GET /categories, PUT /organizations/me, DELETE /users/me */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml, icon = ui.icon;

  var URL_RE = /^https?:\/\/[^\s/$.?#].[^\s]*$/i;
  var MAX_FOCUS = 10;
  var root, form, org = null, categories = [];

  function enc(v) { return encodeURIComponent(v == null ? '' : v); }

  /* ------------------------------------------------------------------ */
  /* Markup                                                              */
  /* ------------------------------------------------------------------ */
  function verificationHtml() {
    var s = org.verificationStatus || 'pending';
    var cfg = {
      verified: { cls: 'op-verify--verified', ic: 'shield', title: 'Verified organization', text: 'Administrators have verified your organization. Volunteers see a verified badge next to your name on every opportunity.' },
      pending: { cls: 'op-verify--pending', ic: 'clock', title: 'Verification pending', text: 'Administrators review every new organization. A complete profile (mission, description and contact details) helps them approve you faster. You can keep publishing opportunities in the meantime.' },
      rejected: { cls: 'op-verify--rejected', ic: 'alert', title: 'Not approved', text: 'Your organization was not approved, so you cannot publish new opportunities. Make sure your details are accurate and contact the platform team to request another review.' }
    }[s] || { cls: 'op-verify--pending', ic: 'clock', title: 'Verification pending', text: '' };
    return '<section class="card op-verify ' + cfg.cls + '" aria-label="Verification status"><div class="op-verify__icon">' + icon(cfg.ic) + '</div>' +
      '<div class="op-verify__body"><div class="op-verify__top"><h2>' + esc(cfg.title) + '</h2>' + ui.statusBadge(s) + '</div><p>' + esc(cfg.text) + '</p></div>' +
      '<a class="btn btn-secondary op-verify__cta" href="/organization.html?id=' + enc(org._id) + '">' + icon('eye') + 'View public page</a></section>';
  }

  function focusChips() {
    var selected = {};
    (org.focusAreas || []).forEach(function (c) { selected[String(c && c._id ? c._id : c)] = true; });
    var list = categories.slice();
    // Keep categories that are already chosen but no longer active, so saving does not drop them silently.
    (org.focusAreas || []).forEach(function (c) {
      if (c && c._id && !list.some(function (x) { return x._id === c._id; })) list.push(c);
    });
    return list.map(function (c) {
      return '<label class="chip-check"><input type="checkbox" name="focusAreas" value="' + esc(c._id) + '"' + (selected[c._id] ? ' checked' : '') + '><span>' + esc((c.icon ? c.icon + ' ' : '') + c.name) + '</span></label>';
    }).join('');
  }

  function formHtml() {
    var c = org.contact || {}, l = org.location || {};
    return '<form id="org-form" class="op-form" novalidate>' +

      '<section class="card" aria-labelledby="sec-identity"><div class="card-head"><h2 id="sec-identity">Identity</h2></div><div class="card-body">' +
      '<div class="op-identity"><div class="op-logo" id="logo-preview"></div><div class="op-identity__fields">' +
      '<div class="field"><label for="o-name">Organization name <span class="req" aria-hidden="true">*</span></label>' +
      '<input class="input" id="o-name" name="name" type="text" maxlength="120" autocomplete="organization" required></div>' +
      '<div class="field"><label for="o-logo">Logo URL <span class="muted">(optional)</span></label>' +
      '<input class="input" id="o-logo" name="logoUrl" type="url" maxlength="500" inputmode="url" placeholder="https://example.org/logo.png">' +
      '<div class="hint">A square image works best. Without one we show your initials.</div></div></div></div>' +
      '<div class="field"><label for="o-mission">Mission <span class="muted">(one sentence)</span></label>' +
      '<input class="input" id="o-mission" name="mission" type="text" maxlength="300" placeholder="What does your organization stand for?">' +
      '<div class="counter" id="mission-counter">0 / 300</div></div>' +
      '</div></section>' +

      '<section class="card" aria-labelledby="sec-about"><div class="card-head"><h2 id="sec-about">About your organization</h2></div><div class="card-body">' +
      '<div class="field"><label for="o-desc">Description</label>' +
      '<textarea class="textarea op-textarea" id="o-desc" name="description" rows="7" maxlength="2000" placeholder="Tell volunteers who you are, what you do and who you help."></textarea>' +
      '<div class="counter" id="desc-counter">0 / 2000</div></div></div></section>' +

      '<section class="card" aria-labelledby="sec-contact"><div class="card-head"><h2 id="sec-contact">Contact and location</h2></div><div class="card-body">' +
      '<div class="field-row"><div class="field"><label for="o-email">Contact email</label>' +
      '<input class="input" id="o-email" name="contact_email" type="email" maxlength="254" autocomplete="email"></div>' +
      '<div class="field"><label for="o-phone">Contact phone</label>' +
      '<input class="input" id="o-phone" name="contact_phone" type="tel" maxlength="30" autocomplete="tel"></div></div>' +
      '<div class="field"><label for="o-web">Website</label>' +
      '<input class="input" id="o-web" name="website" type="url" maxlength="300" inputmode="url" placeholder="https://www.example.org"></div>' +
      '<div class="field"><label for="o-address">Address</label>' +
      '<input class="input" id="o-address" name="location_address" type="text" maxlength="200" autocomplete="street-address"></div>' +
      '<div class="field-row"><div class="field"><label for="o-city">City</label>' +
      '<input class="input" id="o-city" name="location_city" type="text" maxlength="80" autocomplete="address-level2"></div>' +
      '<div class="field"><label for="o-country">Country</label>' +
      '<input class="input" id="o-country" name="location_country" type="text" maxlength="80" autocomplete="country-name"></div></div>' +
      '</div></section>' +

      '<section class="card" aria-labelledby="sec-focus"><div class="card-head"><h2 id="sec-focus">Focus areas</h2><span class="muted small" id="focus-count"></span></div><div class="card-body">' +
      '<p class="small muted mb-4">Pick up to ' + MAX_FOCUS + ' causes you work on. They appear on your public page.</p>' +
      '<div class="field op-focus"><div class="chip-group" id="focus-group" role="group" aria-label="Focus areas">' + (categories.length ? focusChips() : '<span class="muted small">No categories available yet.</span>') + '</div></div>' +
      '</div></section>' +

      '<div class="alert alert-danger" id="form-error" role="alert" hidden></div>' +
      '<div class="op-actions"><button type="button" class="btn btn-secondary" id="reset-btn">Discard changes</button>' +
      '<button type="submit" class="btn btn-primary btn-lg" id="save-btn">Save changes</button></div>' +
      '</form>';
  }

  function dangerHtml() {
    return '<section class="card op-danger" aria-labelledby="sec-danger"><div class="card-body"><div class="op-danger__text"><h2 id="sec-danger">Delete account</h2>' +
      '<p>Permanently delete your account, your organization and all of its opportunities and applications. Applicants will be notified. Volunteer hours already recorded stay on the volunteers\' history. This cannot be undone.</p></div>' +
      '<button type="button" class="btn btn-danger-ghost" id="delete-btn">' + icon('trash') + 'Delete account</button></div></section>';
  }

  function pageHtml() {
    return '<header class="dash-header"><div><p class="dash-lead">This is how volunteers see you. Keep it accurate and welcoming.</p></div></header>' +
      '<div class="op-wrap"><div id="verify-host">' + verificationHtml() + '</div>' + formHtml() + dangerHtml() + '</div>';
  }

  /* ------------------------------------------------------------------ */
  /* Form                                                                */
  /* ------------------------------------------------------------------ */
  function fill() {
    var f = form.elements, c = org.contact || {}, l = org.location || {};
    f.name.value = org.name || '';
    f.logoUrl.value = org.logoUrl || '';
    f.mission.value = org.mission || '';
    f.description.value = org.description || '';
    f.contact_email.value = c.email || '';
    f.contact_phone.value = c.phone || '';
    f.website.value = org.website || '';
    f.location_address.value = l.address || '';
    f.location_city.value = l.city || '';
    f.location_country.value = l.country || '';
    var selected = {};
    (org.focusAreas || []).forEach(function (x) { selected[String(x && x._id ? x._id : x)] = true; });
    form.querySelectorAll('input[name="focusAreas"]').forEach(function (cb) { cb.checked = !!selected[cb.value]; });
    counters();
    renderLogo();
    syncFocus();
  }

  function counters() {
    var f = form.elements;
    var m = document.getElementById('mission-counter'), d = document.getElementById('desc-counter');
    m.textContent = f.mission.value.length + ' / 300';
    d.textContent = f.description.value.length + ' / 2000';
  }

  function renderLogo() {
    var f = form.elements, url = f.logoUrl.value.trim();
    document.getElementById('logo-preview').innerHTML = ui.avatar({ name: f.name.value.trim() || org.name }, { size: 'xl', square: true, url: URL_RE.test(url) ? url : '' });
  }

  function syncFocus() {
    var boxes = form.querySelectorAll('input[name="focusAreas"]');
    var n = 0;
    boxes.forEach(function (b) { if (b.checked) n++; });
    boxes.forEach(function (b) { b.disabled = !b.checked && n >= MAX_FOCUS; });
    document.getElementById('focus-count').textContent = n + ' of ' + MAX_FOCUS + ' selected';
  }

  function validate() {
    return ui.validateForm(form, {
      name: { label: 'Organization name', required: true, minLength: 2, maxLength: 120 },
      mission: { label: 'Mission', maxLength: 300 },
      description: { label: 'Description', maxLength: 2000 },
      logoUrl: { label: 'Logo URL', maxLength: 500, custom: function (v) { if (v && !URL_RE.test(v)) return 'Logo must be a valid http(s) URL.'; } },
      website: { label: 'Website', maxLength: 300, custom: function (v) { if (v && !URL_RE.test(v)) return 'Website must be a valid http(s) URL.'; } },
      contact_email: { label: 'Contact email', email: true, maxLength: 254 },
      contact_phone: { label: 'Contact phone', maxLength: 30 },
      location_address: { label: 'Address', maxLength: 200 },
      location_city: { label: 'City', maxLength: 80 },
      location_country: { label: 'Country', maxLength: 80 }
    });
  }

  function payload() {
    var f = form.elements, focus = [];
    form.querySelectorAll('input[name="focusAreas"]:checked').forEach(function (b) { focus.push(b.value); });
    return {
      name: f.name.value.trim(),
      mission: f.mission.value.trim(),
      description: f.description.value.trim(),
      logoUrl: f.logoUrl.value.trim(),
      website: f.website.value.trim(),
      contact: { email: f.contact_email.value.trim(), phone: f.contact_phone.value.trim() },
      location: { address: f.location_address.value.trim(), city: f.location_city.value.trim(), country: f.location_country.value.trim() },
      focusAreas: focus
    };
  }

  async function onSubmit(e) {
    e.preventDefault();
    var errBox = document.getElementById('form-error'), btn = document.getElementById('save-btn');
    ui.setAlert(errBox, '');
    if (!validate()) { ui.setAlert(errBox, 'Please fix the highlighted fields and try again.'); return; }
    ui.setLoading(btn, true);
    try {
      org = await VH.api.put('/organizations/me', payload());
      ui.setLoading(btn, false);
      ui.toast('Profile saved.', 'success');
      if (VH.auth.current) {
        VH.auth.current.organization = Object.assign({}, VH.auth.current.organization, { name: org.name, logoUrl: org.logoUrl });
        ui.renderSidebar('organization-profile');
      }
      document.getElementById('verify-host').innerHTML = verificationHtml();
      fill();
    } catch (err) {
      ui.setLoading(btn, false);
      if (err.code === 'VALIDATION_ERROR') {
        var left = ui.applyServerErrors(form, err.details);
        ui.setAlert(errBox, left.length ? left.join(' ') : 'Please fix the highlighted fields and try again.');
      } else {
        ui.setAlert(errBox, err.message || 'Could not save your profile. Please try again.');
      }
      errBox.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Delete account                                                      */
  /* ------------------------------------------------------------------ */
  function openDelete() {
    var m = ui.openModal({
      title: 'Delete your account?',
      html: '<form id="del-form" novalidate><p class="modal__text">This permanently removes your organization <strong>' + esc(org.name) + '</strong>, all of its opportunities and every application to them. ' +
        'Applicants are notified. Volunteer hours that were already recorded remain in the volunteers\' history. <strong>This cannot be undone.</strong></p>' +
        '<div class="field"><label for="del-confirm">Type <strong>DELETE</strong> to confirm</label>' +
        '<input class="input" id="del-confirm" name="confirm" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" data-autofocus></div>' +
        '<div class="alert alert-danger" id="del-error" role="alert" hidden></div>' +
        '<div class="modal__actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button>' +
        '<button type="submit" class="btn btn-danger" id="del-submit" disabled>Delete my account</button></div></form>'
    });
    var input = m.root.querySelector('#del-confirm'), btn = m.root.querySelector('#del-submit'), err = m.root.querySelector('#del-error');
    input.addEventListener('input', function () { btn.disabled = input.value.trim() !== 'DELETE'; });
    m.root.querySelector('[data-close]').addEventListener('click', function () { m.close(false); });
    m.root.querySelector('#del-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      if (input.value.trim() !== 'DELETE') return;
      ui.setAlert(err, '');
      ui.setLoading(btn, true);
      try {
        await VH.api.del('/users/me');
        m.close(true);
        ui.toast('Your account has been deleted.', 'success');
        setTimeout(function () { VH.auth.logout(); }, 600);
      } catch (ex) {
        ui.setLoading(btn, false);
        btn.disabled = input.value.trim() !== 'DELETE';
        ui.setAlert(err, ex.message || 'Could not delete the account. Please try again.');
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Load                                                                */
  /* ------------------------------------------------------------------ */
  async function load() {
    ui.renderSkeletonRows(root, 5);
    try {
      var results = await Promise.all([VH.api.get('/organizations/me'), VH.api.get('/categories')]);
      org = results[0];
      categories = Array.isArray(results[1]) ? results[1] : ((results[1] && results[1].items) || []);
      root.removeAttribute('aria-busy');
      root.innerHTML = pageHtml();
      form = document.getElementById('org-form');
      fill();
      var counterUpdate = function () { counters(); };
      form.addEventListener('input', function (e) {
        counterUpdate();
        if (e.target.name === 'logoUrl' || e.target.name === 'name') renderLogo();
      });
      form.addEventListener('change', function (e) { if (e.target.name === 'focusAreas') syncFocus(); });
      form.addEventListener('submit', onSubmit);
      document.getElementById('reset-btn').addEventListener('click', function () { ui.clearErrors(form); ui.setAlert(document.getElementById('form-error'), ''); fill(); });
      document.getElementById('delete-btn').addEventListener('click', openDelete);
      document.getElementById('logo-preview').addEventListener('error', function (e) {
        if (e.target && e.target.tagName === 'IMG') e.target.replaceWith(document.createTextNode(ui.initials(form.elements.name.value || org.name)));
      }, true);
    } catch (err) {
      ui.renderError(root, err, load);
    }
  }

  (async function init() {
    await VH.ready;
    root = document.getElementById('page-root');
    await VH.auth.requireUser({ roles: ['organization'] });
    ui.renderSidebar('organization-profile');
    load();
  })();
})();
