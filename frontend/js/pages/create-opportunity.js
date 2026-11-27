/* VolunteerHub - pages/create-opportunity.js
   Create (POST /opportunities) or edit (?id=  -> GET + PUT /opportunities/:id) an opportunity,
   with client validation that mirrors the backend rules and a live preview card.
   API: GET /categories, GET /opportunities/:id, POST /opportunities, PUT /opportunities/:id */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml, icon = ui.icon;

  var root, form, user, organization;
  var editId = null, existing = null, categories = [], skills = [], requirements = [];
  var MAX_SKILLS = 15, MAX_REQ = 10, MAX_REQ_LEN = 120;

  function enc(v) { return encodeURIComponent(v == null ? '' : v); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function toLocalInput(v) {
    var d = new Date(v);
    if (isNaN(d)) return '';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function ts(v) { return v ? new Date(v).getTime() : NaN; }
  function isRemote() { return form.elements.location_type.value === 'remote'; }

  /* ------------------------------------------------------------------ */
  /* Markup                                                              */
  /* ------------------------------------------------------------------ */
  function statusOptions() {
    var opts = [['draft', 'Draft - only you can see it'], ['open', 'Open - accepting applications']];
    if (editId) {
      opts.push(['closed', 'Closed - not accepting applications']);
      opts.push(['cancelled', 'Cancelled - applicants are notified']);
      if (existing && existing.status === 'completed') opts.push(['completed', 'Completed']);
    }
    return opts.map(function (o) { return '<option value="' + o[0] + '">' + esc(o[1]) + '</option>'; }).join('');
  }

  function formHtml() {
    var catOptions = '<option value="">Choose a category</option>' + categories.map(function (c) {
      return '<option value="' + esc(c._id) + '">' + esc((c.icon ? c.icon + '  ' : '') + c.name) + '</option>';
    }).join('');
    return '<form id="opp-form" class="of-form" novalidate>' +

      '<section class="card of-card" aria-labelledby="sec-basics"><div class="card-head"><h2 id="sec-basics">The basics</h2></div><div class="card-body">' +
      '<div class="field"><label for="f-title">Title <span class="req" aria-hidden="true">*</span></label>' +
      '<input class="input" id="f-title" name="title" type="text" maxlength="120" autocomplete="off" placeholder="e.g. Weekend food bank sorting crew" required>' +
      '<div class="hint">A clear, specific title (5 to 120 characters).</div></div>' +
      '<div class="field"><label for="f-category">Category <span class="req" aria-hidden="true">*</span></label>' +
      '<select class="select" id="f-category" name="category" required>' + catOptions + '</select></div>' +
      '<div class="field"><label for="f-description">Description <span class="req" aria-hidden="true">*</span></label>' +
      '<textarea class="textarea of-textarea" id="f-description" name="description" maxlength="5000" rows="7" placeholder="What will volunteers do? What should they bring? Who will they work with?" required></textarea>' +
      '<div class="counter" id="desc-counter">0 / 5000 (minimum 20)</div></div>' +
      '</div></section>' +

      '<section class="card of-card" aria-labelledby="sec-when"><div class="card-head"><h2 id="sec-when">When and where</h2></div><div class="card-body">' +
      '<fieldset class="of-fieldset field"><legend class="field-label">Where does it take place?</legend>' +
      '<div class="seg" role="radiogroup" aria-label="Location type">' +
      '<label class="seg__opt"><input type="radio" name="location_type" value="onsite" checked><span>' + icon('pin') + 'On-site</span></label>' +
      '<label class="seg__opt"><input type="radio" name="location_type" value="remote"><span>' + icon('laptop') + 'Remote</span></label></div></fieldset>' +
      '<div id="loc-fields">' +
      '<div class="field"><label for="f-address">Address</label>' +
      '<input class="input" id="f-address" name="address" type="text" maxlength="200" autocomplete="street-address" placeholder="Street and number"></div>' +
      '<div class="field-row"><div class="field"><label for="f-city">City <span class="req" aria-hidden="true">*</span></label>' +
      '<input class="input" id="f-city" name="city" type="text" maxlength="80" autocomplete="address-level2"></div>' +
      '<div class="field"><label for="f-country">Country</label>' +
      '<input class="input" id="f-country" name="country" type="text" maxlength="80" autocomplete="country-name"></div></div></div>' +
      '<p class="alert alert-info of-remote-note" id="remote-note" hidden>' + icon('laptop') + '<span>Remote opportunities do not need an address. Volunteers will see them under the remote filter.</span></p>' +
      '<div class="field-row"><div class="field"><label for="f-start">Starts <span class="req" aria-hidden="true">*</span></label>' +
      '<input class="input" id="f-start" name="startDate" type="datetime-local"></div>' +
      '<div class="field"><label for="f-end">Ends <span class="req" aria-hidden="true">*</span></label>' +
      '<input class="input" id="f-end" name="endDate" type="datetime-local"></div></div>' +
      '<div class="field-row"><div class="field"><label for="f-deadline">Application deadline <span class="muted">(optional)</span></label>' +
      '<input class="input" id="f-deadline" name="applicationDeadline" type="datetime-local">' +
      '<div class="hint">Must be on or before the start. Leave empty to accept applications until the start.</div></div>' +
      '<div class="field"><label for="f-duration">Hours per day <span class="muted">(optional)</span></label>' +
      '<input class="input" id="f-duration" name="durationHours" type="number" min="0.5" max="24" step="0.5" inputmode="decimal" placeholder="e.g. 4">' +
      '<div class="hint">Between 0.5 and 24. Times use your local time zone.</div></div></div>' +
      '</div></section>' +

      '<section class="card of-card" aria-labelledby="sec-people"><div class="card-head"><h2 id="sec-people">Volunteers</h2></div><div class="card-body">' +
      '<div class="field of-narrow"><label for="f-needed">Volunteers needed <span class="req" aria-hidden="true">*</span></label>' +
      '<input class="input" id="f-needed" name="volunteersNeeded" type="number" min="1" max="1000" step="1" inputmode="numeric" placeholder="e.g. 10">' +
      '<div class="hint" id="needed-hint">Between 1 and 1000.</div></div>' +
      '<div class="field"><label for="f-skill">Skills that help <span class="muted">(optional)</span></label>' +
      '<div class="taginput" id="taginput"><ul class="taginput__list plain" id="skill-list" aria-label="Selected skills"></ul>' +
      '<input class="taginput__field" id="f-skill" name="requiredSkills" type="text" maxlength="40" autocomplete="off" placeholder="Type a skill, press Enter"></div>' +
      '<div class="hint" id="skill-hint">Add up to ' + MAX_SKILLS + ' skills. Press Enter or comma after each one.</div></div>' +
      '</div></section>' +

      '<section class="card of-card" aria-labelledby="sec-req"><div class="card-head"><h2 id="sec-req">Requirements</h2></div><div class="card-body">' +
      '<div class="field" id="field-requirements"><label for="f-req">What should volunteers know or bring? <span class="muted">(optional)</span></label>' +
      '<div class="reqinput"><input class="input" id="f-req" name="requirementDraft" type="text" maxlength="' + MAX_REQ_LEN + '" autocomplete="off" placeholder="e.g. Bring gloves if possible" aria-describedby="req-hint">' +
      '<button type="button" class="btn btn-secondary" id="req-add">' + icon('plus') + 'Add</button></div>' +
      '<ul class="req-list plain" id="req-list" aria-label="Requirements"></ul>' +
      '<div class="hint" id="req-hint"></div></div>' +
      '</div></section>' +

      '<section class="card of-card" aria-labelledby="sec-publish"><div class="card-head"><h2 id="sec-publish">Image and publishing</h2></div><div class="card-body">' +
      '<div class="field"><label for="f-image">Image URL <span class="muted">(optional)</span></label>' +
      '<input class="input" id="f-image" name="imageUrl" type="url" maxlength="500" inputmode="url" placeholder="https://example.org/photo.jpg">' +
      '<div class="hint">A wide photo works best. It replaces the colored header on the card.</div></div>' +
      '<div class="field of-narrow"><label for="f-status">Status</label><select class="select" id="f-status" name="status">' + statusOptions() + '</select></div>' +
      '</div></section>' +

      '<div class="alert alert-danger" id="form-error" role="alert" hidden></div>' +
      '<div class="of-actions"><a class="btn btn-secondary" href="' + esc(VH.auth.dashboardFor(user.role)) + '">Cancel</a>' +
      '<button type="submit" class="btn btn-primary btn-lg" id="submit-btn">Publish opportunity</button></div>' +
      '</form>';
  }

  function pageHtml() {
    var title = editId ? 'Edit opportunity' : 'Create a new opportunity';
    if (VH.dash) VH.dash.setTitle(editId ? 'Edit Opportunity' : 'New Opportunity');
    var lead = editId
      ? 'Update the details below. Applicants are notified automatically if you change the dates or cancel.'
      : 'Describe the work, the schedule and the people you need. You can save it as a draft and publish later.';
    return '<header class="dash-header"><div>' +
      '<ol class="breadcrumb"><li><a href="' + esc(VH.auth.dashboardFor(user.role)) + '">Dashboard</a></li><li>' + esc(editId ? 'Edit' : 'New opportunity') + '</li></ol>' +
      '<p class="dash-lead">' + esc(lead) + '</p></div></header>' +
      '<div id="of-notice"></div>' +
      '<div class="of-layout">' + formHtml() +
      '<aside class="of-aside" aria-label="Preview"><div class="of-aside__sticky"><h2 class="of-aside__title">Live preview</h2>' +
      '<div class="of-preview" id="of-preview" aria-hidden="true"></div>' +
      '<p class="small muted mt-3">This is how volunteers will see your opportunity in search results.</p></div></aside></div>';
  }

  /* ------------------------------------------------------------------ */
  /* Preview                                                             */
  /* ------------------------------------------------------------------ */
  function previewData() {
    var f = form.elements, remote = isRemote();
    var cat = categories.filter(function (c) { return c._id === f.category.value; })[0] || {};
    var start = ts(f.startDate.value), end = ts(f.endDate.value);
    var org = organization || (existing && existing.organization) || {};
    return {
      _id: '', title: f.title.value.trim() || 'Your opportunity title',
      category: cat, organization: org,
      location: { type: remote ? 'remote' : 'onsite', address: f.address.value.trim(), city: f.city.value.trim(), country: f.country.value.trim() },
      startDate: isNaN(start) ? null : new Date(start).toISOString(),
      endDate: isNaN(end) ? (isNaN(start) ? null : new Date(start).toISOString()) : new Date(end).toISOString(),
      durationHours: Number(f.durationHours.value) || 0,
      volunteersNeeded: Number(f.volunteersNeeded.value) || 0,
      acceptedCount: existing ? existing.acceptedCount || 0 : 0,
      requiredSkills: skills.slice(), requirements: requirements.slice(), imageUrl: /^https?:\/\//i.test(f.imageUrl.value.trim()) ? f.imageUrl.value.trim() : '',
      status: f.status.value, isFeatured: false
    };
  }

  function renderPreview() {
    var host = document.getElementById('of-preview');
    if (!host) return;
    host.innerHTML = ui.opportunityCard(previewData()) + previewRequirements();
    host.querySelectorAll('a').forEach(function (a) { a.tabIndex = -1; a.removeAttribute('href'); });
    var f = form.elements, label = document.getElementById('submit-btn');
    if (label && !label.classList.contains('is-loading')) {
      label.textContent = editId ? 'Save changes' : (f.status.value === 'draft' ? 'Save draft' : 'Publish opportunity');
    }
  }

  function previewRequirements() {
    var items = requirements.map(function (r) { return '<li>' + icon('check') + '<span>' + esc(r) + '</span></li>'; }).join('');
    return '<div class="of-preview__req"><h3>Requirements</h3>' +
      (items ? '<ul>' + items + '</ul>' : '<p class="muted small">Requirements you add will be listed here.</p>') + '</div>';
  }

  /* ------------------------------------------------------------------ */
  /* Requirements list                                                   */
  /* ------------------------------------------------------------------ */
  function renderRequirements() {
    var list = document.getElementById('req-list'), input = document.getElementById('f-req'),
      add = document.getElementById('req-add'), hint = document.getElementById('req-hint');
    if (!list) return;
    list.innerHTML = requirements.map(function (r, i) {
      return '<li class="req-item"><span class="req-item__tick" aria-hidden="true">' + icon('check') + '</span><span class="req-item__text">' + esc(r) + '</span>' +
        '<button type="button" class="req-item__rm" data-remove-req="' + i + '" aria-label="' + esc('Remove requirement: ' + r) + '">' + icon('x') + '</button></li>';
    }).join('');
    var full = requirements.length >= MAX_REQ;
    input.disabled = full;
    add.disabled = full;
    input.placeholder = full ? 'Maximum reached' : 'e.g. Bring gloves if possible';
    hint.textContent = requirements.length + ' of ' + MAX_REQ + ' added. Keep each one short (up to ' + MAX_REQ_LEN + ' characters). Press Enter to add.';
    renderPreview();
  }

  function addRequirement() {
    var input = document.getElementById('f-req');
    var text = input.value.trim().replace(/\s+/g, ' ').slice(0, MAX_REQ_LEN);
    if (!text) return false;
    if (requirements.length >= MAX_REQ) return false;
    var dup = requirements.some(function (r) { return r.toLowerCase() === text.toLowerCase(); });
    if (!dup) requirements.push(text);
    input.value = '';
    renderRequirements();
    return true;
  }

  function bindRequirements() {
    var input = document.getElementById('f-req');
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); addRequirement(); }
    });
    document.getElementById('req-add').addEventListener('click', function () { addRequirement(); input.focus(); });
    document.getElementById('req-list').addEventListener('click', function (e) {
      var rm = e.target.closest('[data-remove-req]');
      if (!rm) return;
      requirements.splice(Number(rm.getAttribute('data-remove-req')), 1);
      renderRequirements();
      input.focus();
    });
  }

  /* ------------------------------------------------------------------ */
  /* Skills tag input                                                    */
  /* ------------------------------------------------------------------ */
  function renderSkills() {
    var list = document.getElementById('skill-list'), input = document.getElementById('f-skill'), hint = document.getElementById('skill-hint');
    list.innerHTML = skills.map(function (s, i) {
      return '<li class="chip chip-removable"><span>' + esc(s) + '</span><button type="button" data-remove="' + i + '" aria-label="' + esc('Remove ' + s) + '">' + icon('x') + '</button></li>';
    }).join('');
    var full = skills.length >= MAX_SKILLS;
    input.disabled = full;
    input.placeholder = full ? 'Maximum reached' : (skills.length ? 'Add another skill' : 'Type a skill, press Enter');
    hint.textContent = skills.length + ' of ' + MAX_SKILLS + ' skills added.' + (full ? '' : ' Press Enter or comma after each one.');
    renderPreview();
  }

  function addSkills(raw) {
    String(raw || '').split(',').forEach(function (part) {
      var s = part.trim().toLowerCase().slice(0, 40);
      if (!s || skills.indexOf(s) >= 0 || skills.length >= MAX_SKILLS) return;
      skills.push(s);
    });
    renderSkills();
  }

  function bindSkills() {
    var input = document.getElementById('f-skill'), box = document.getElementById('taginput');
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        if (input.value.trim()) { addSkills(input.value); input.value = ''; }
      } else if (e.key === 'Backspace' && !input.value && skills.length) {
        skills.pop();
        renderSkills();
      }
    });
    input.addEventListener('input', function () {
      if (input.value.indexOf(',') >= 0) { addSkills(input.value); input.value = ''; }
    });
    input.addEventListener('blur', function () { if (input.value.trim()) { addSkills(input.value); input.value = ''; } });
    box.addEventListener('click', function (e) {
      var rm = e.target.closest('[data-remove]');
      if (rm) {
        skills.splice(Number(rm.getAttribute('data-remove')), 1);
        renderSkills();
        input.focus();
      } else if (e.target === box || e.target.id === 'skill-list') input.focus();
    });
  }

  /* ------------------------------------------------------------------ */
  /* Validation (mirrors backend/routes/opportunities.js)                */
  /* ------------------------------------------------------------------ */
  function validate() {
    var f = form.elements;
    var onsite = !isRemote();
    var rules = {
      title: { label: 'Title', required: true, minLength: 5, maxLength: 120 },
      category: { label: 'Category', required: 'Choose a category.' },
      description: { label: 'Description', required: true, minLength: 20, maxLength: 5000 },
      address: { label: 'Address', maxLength: 200 },
      city: { label: 'City', maxLength: 80, custom: function (v) { if (onsite && !v) return 'City is required for on-site opportunities.'; } },
      country: { label: 'Country', maxLength: 80 },
      startDate: {
        label: 'Start', required: 'Choose when the opportunity starts.',
        custom: function (v) {
          if (v && isNaN(ts(v))) return 'Enter a valid start date.';
          if (v && !editId && ts(v) <= Date.now()) return 'Start date must be in the future.';
        }
      },
      endDate: {
        label: 'End', required: 'Choose when the opportunity ends.',
        custom: function (v) {
          if (!v) return;
          if (isNaN(ts(v))) return 'Enter a valid end date.';
          if (f.startDate.value && ts(v) < ts(f.startDate.value)) return 'End date must be on or after the start date.';
        }
      },
      applicationDeadline: {
        label: 'Deadline',
        custom: function (v) {
          if (!v) return;
          if (isNaN(ts(v))) return 'Enter a valid deadline.';
          if (f.startDate.value && ts(v) > ts(f.startDate.value)) return 'Application deadline must be on or before the start.';
        }
      },
      durationHours: { label: 'Hours per day', min: 0.5, max: 24, messages: { min: 'Hours per day must be between 0.5 and 24.', max: 'Hours per day must be between 0.5 and 24.' } },
      volunteersNeeded: {
        label: 'Volunteers needed', required: 'Enter how many volunteers you need.', min: 1, max: 1000,
        messages: { min: 'Volunteers needed must be a whole number from 1 to 1000.', max: 'Volunteers needed must be a whole number from 1 to 1000.' },
        custom: function (v) {
          if (v === '') return;
          if (!/^\d+$/.test(v)) return 'Volunteers needed must be a whole number from 1 to 1000.';
          if (existing && Number(v) < (existing.acceptedCount || 0)) return 'Cannot be lower than the ' + existing.acceptedCount + ' volunteers already accepted.';
        }
      },
      imageUrl: { label: 'Image URL', maxLength: 500, custom: function (v) { if (v && !/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(v)) return 'Image must be a valid http(s) URL.'; } }
    };
    return ui.validateForm(form, rules);
  }

  function buildPayload() {
    var f = form.elements, remote = isRemote();
    var p = {
      title: f.title.value.trim(),
      description: f.description.value.trim(),
      category: f.category.value,
      location: remote
        ? { type: 'remote', address: '', city: '', country: '' }
        : { type: 'onsite', address: f.address.value.trim(), city: f.city.value.trim(), country: f.country.value.trim() },
      startDate: new Date(f.startDate.value).toISOString(),
      endDate: new Date(f.endDate.value).toISOString(),
      requiredSkills: skills.slice(),
      requirements: requirements.slice(),
      volunteersNeeded: parseInt(f.volunteersNeeded.value, 10),
      imageUrl: f.imageUrl.value.trim(),
      status: f.status.value
    };
    var dur = f.durationHours.value.trim(), dl = f.applicationDeadline.value;
    if (dur) p.durationHours = Number(dur); else if (editId) p.durationHours = null;
    if (dl) p.applicationDeadline = new Date(dl).toISOString(); else if (editId) p.applicationDeadline = null;
    return p;
  }

  /* ------------------------------------------------------------------ */
  /* Form wiring                                                         */
  /* ------------------------------------------------------------------ */
  function syncLocation() {
    var remote = isRemote();
    document.getElementById('loc-fields').hidden = remote;
    document.getElementById('remote-note').hidden = !remote;
    renderPreview();
  }

  function fillForm(o) {
    var f = form.elements, loc = o.location || {};
    f.title.value = o.title || '';
    f.category.value = (o.category && (o.category._id || o.category)) || '';
    f.description.value = o.description || '';
    f.location_type.value = loc.type === 'remote' ? 'remote' : 'onsite';
    f.address.value = loc.address || '';
    f.city.value = loc.city || '';
    f.country.value = loc.country || '';
    f.startDate.value = toLocalInput(o.startDate);
    f.endDate.value = toLocalInput(o.endDate);
    f.applicationDeadline.value = o.applicationDeadline ? toLocalInput(o.applicationDeadline) : '';
    f.durationHours.value = o.durationHours || '';
    f.volunteersNeeded.value = o.volunteersNeeded || '';
    f.imageUrl.value = o.imageUrl || '';
    f.status.value = o.status || 'open';
    skills = (o.requiredSkills || []).slice(0, MAX_SKILLS);
    requirements = (Array.isArray(o.requirements) ? o.requirements : []).filter(function (r) { return typeof r === 'string' && r.trim(); })
      .map(function (r) { return r.trim().slice(0, MAX_REQ_LEN); }).slice(0, MAX_REQ);
  }

  function updateDescCounter() {
    var ta = form.elements.description, c = document.getElementById('desc-counter'), n = ta.value.length;
    c.textContent = n + ' / 5000' + (n < 20 ? ' (minimum 20)' : '');
    c.classList.toggle('is-over', n > 5000);
  }

  async function onSubmit(e) {
    e.preventDefault();
    var errBox = document.getElementById('form-error'), btn = document.getElementById('submit-btn');
    ui.setAlert(errBox, '');
    // Flush a half-typed skill before validating.
    var pending = document.getElementById('f-skill');
    if (pending.value.trim()) { addSkills(pending.value); pending.value = ''; }
    var pendingReq = document.getElementById('f-req');
    if (pendingReq && pendingReq.value.trim()) addRequirement();
    if (!validate()) { ui.setAlert(errBox, 'Please fix the highlighted fields and try again.'); return; }
    ui.setLoading(btn, true);
    try {
      var payload = buildPayload();
      if (editId) await VH.api.put('/opportunities/' + enc(editId), payload);
      else await VH.api.post('/opportunities', payload);
      ui.toast(editId ? 'Changes saved.' : (payload.status === 'draft' ? 'Draft saved.' : 'Opportunity published.'), 'success');
      setTimeout(function () { window.location.href = VH.auth.dashboardFor(user.role); }, 700);
    } catch (err) {
      ui.setLoading(btn, false);
      if (err.code === 'VALIDATION_ERROR') {
        var left = ui.applyServerErrors(form, err.details);
        ui.setAlert(errBox, left.length ? left.join(' ') : 'Please fix the highlighted fields and try again.');
      } else if (err.status === 403) {
        ui.setAlert(errBox, err.message || 'You do not have permission to do this.');
      } else {
        ui.setAlert(errBox, err.message || 'Could not save the opportunity. Please try again.');
      }
      errBox.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  function wire() {
    form = document.getElementById('opp-form');
    var f = form.elements;
    var startMin = !editId ? toLocalInput(new Date()) : '';
    if (startMin) f.startDate.min = startMin;
    if (existing) {
      fillForm(existing);
      if (existing.acceptedCount) {
        document.getElementById('needed-hint').textContent = existing.acceptedCount + ' already accepted, so this cannot go lower than that.';
        f.volunteersNeeded.min = String(Math.max(1, existing.acceptedCount));
      }
    } else {
      f.status.value = 'open';
    }
    if (organization && organization.verificationStatus === 'rejected') {
      document.getElementById('of-notice').innerHTML = '<div class="alert alert-danger of-notice" role="alert">' + icon('alert') +
        '<div>Your organization was not approved by the administrators, so new opportunities cannot be published right now.</div></div>';
    }
    updateDescCounter();
    renderSkills();
    bindSkills();
    renderRequirements();
    bindRequirements();
    syncLocation();
    var preview = ui.debounce(renderPreview, 120);
    form.addEventListener('input', function (e) {
      if (e.target === f.description) updateDescCounter();
      if (e.target.id !== 'f-skill' && e.target.id !== 'f-req') preview();
    });
    form.addEventListener('change', function (e) {
      if (e.target.name === 'location_type') syncLocation(); else renderPreview();
    });
    document.getElementById('of-preview').addEventListener('error', function (e) {
      if (e.target && e.target.tagName === 'IMG') e.target.remove();
    }, true);
    form.addEventListener('submit', onSubmit);
    renderPreview();
  }

  /* ------------------------------------------------------------------ */
  /* Load                                                                */
  /* ------------------------------------------------------------------ */
  function stateScreen(title, message, actionHtml) {
    ui.renderEmpty(root, { title: title, message: message, actionHtml: actionHtml });
  }

  async function load() {
    ui.renderSkeletonRows(root, 5);
    editId = ui.qs('id');
    if (VH.dash) VH.dash.setTitle(editId ? 'Edit Opportunity' : 'New Opportunity');
    try {
      if (!editId && user.role === 'admin') {
        stateScreen('Administrators edit existing listings', 'New opportunities are created from an organization account. Open an opportunity from the admin dashboard to edit it.',
          '<a class="btn btn-primary" href="/admin-dashboard.html#opportunities">Go to opportunities</a>');
        return;
      }
      var results = await Promise.all([
        VH.api.get('/categories'),
        editId ? VH.api.get('/opportunities/' + enc(editId)) : Promise.resolve(null)
      ]);
      categories = Array.isArray(results[0]) ? results[0] : ((results[0] && results[0].items) || []);
      existing = results[1];
      if (existing && user.role === 'organization') {
        var ownerId = existing.organization && (existing.organization._id || existing.organization);
        if (!organization || String(ownerId) !== String(organization._id)) {
          renderForbidden();
          return;
        }
      }
      root.removeAttribute('aria-busy');
      root.innerHTML = pageHtml();
      if (existing) document.title = 'Edit ' + existing.title + ' - VolunteerHub';
      wire();
    } catch (err) {
      if (err.status === 403) renderForbidden();
      else if (err.status === 404) stateScreen('Opportunity not found', 'It may have been deleted, or the link is incorrect.', '<a class="btn btn-primary" href="' + esc(VH.auth.dashboardFor(user.role)) + '">Back to dashboard</a>');
      else ui.renderError(root, err, load);
    }
  }

  function renderForbidden() {
    root.removeAttribute('aria-busy');
    root.innerHTML = '<div class="state state-error" role="alert"><div class="state__icon">' + icon('shield') + '</div>' +
      '<h3 class="state__title">You cannot edit this opportunity</h3>' +
      '<p class="state__text">Only the organization that published an opportunity (or an administrator) can change it.</p>' +
      '<div class="state__actions"><a class="btn btn-primary" href="' + esc(VH.auth.dashboardFor(user.role)) + '">Back to dashboard</a></div></div>';
  }

  (async function init() {
    await VH.ready;
    root = document.getElementById('page-root');
    var res = await VH.auth.requireUser({ roles: ['organization', 'admin'] });
    user = res.user;
    organization = res.organization;
    ui.renderSidebar(user.role === 'admin' ? 'opportunities' : (ui.qs('id') ? 'dashboard' : 'new-opportunity'));
    load();
  })();
})();
