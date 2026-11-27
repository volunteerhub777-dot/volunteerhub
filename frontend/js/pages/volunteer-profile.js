/* VolunteerHub - pages/volunteer-profile.js
   PUT    /users/me           save profile (fullName, phone, bio, location, skills, interests, availability, avatarUrl)
   GET    /users/me/history   hours records, hours by category, past events
   GET    /categories         names for the interests suggestions + chart colours
   DELETE /users/me           delete the account (typed confirmation), then VH.auth.logout()
   Limits mirror backend/routes/users.js. */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml;

  var LIMITS = { name: 80, phone: 30, bio: 600, place: 80, avatar: 500, skills: 20, skillLen: 40, interests: 20, interestLen: 60 };
  var HOURS_PAGE = 10;

  var user = null, categories = [], baseline = '', dirty = false;
  var form, el = {}, skillsTI, interestsTI;
  var hoursShown = HOURS_PAGE, historyData = null;

  /* ---------- helpers ---------- */
  function $(id) { return document.getElementById(id); }

  function fmtHours(n) {
    n = Number(n) || 0;
    return (Math.round(n * 10) / 10).toLocaleString('en-US');
  }

  function oppHref(o) { return '/opportunity-details.html?id=' + encodeURIComponent((o && (o._id || o.id)) || ''); }

  function placeText(u) {
    var loc = (u && u.location) || {};
    return [loc.city, loc.country].filter(Boolean).join(', ');
  }

  function clearFieldErrors(host) {
    var f = host && host.closest('.field');
    if (f) f.querySelectorAll('.field-error').forEach(function (n) { n.remove(); });
  }

  /* ---------- tag input ---------- */
  function TagInput(o) {
    var tags = [];
    var host = o.host;
    var input = document.createElement('input');
    input.type = 'text';
    input.id = o.id;
    input.className = 'tag-input__input';
    input.placeholder = o.placeholder || '';
    input.autocomplete = 'off';
    input.setAttribute('aria-describedby', o.hintId);
    if (o.listId) input.setAttribute('list', o.listId);
    host.appendChild(input);

    function sync() {
      host.querySelectorAll('.chip').forEach(function (n) { n.remove(); });
      tags.forEach(function (t, i) {
        var chip = document.createElement('span');
        chip.className = 'chip chip-removable';
        chip.innerHTML = '<span>' + esc(t) + '</span><button type="button" data-remove="' + i + '" aria-label="Remove ' + esc(t) + '">' + ui.icon('x') + '</button>';
        host.insertBefore(chip, input);
      });
      o.countEl.textContent = tags.length + '/' + o.max;
      input.placeholder = tags.length ? '' : (o.placeholder || '');
      if (o.onChange) o.onChange(tags.slice());
    }

    function add(raw) {
      var v = String(raw || '').trim().replace(/\s+/g, ' ');
      if (!v) return true;
      if (o.lower) v = v.toLowerCase();
      if (v.length > o.maxLen) { ui.toast('Each ' + o.noun + ' can be at most ' + o.maxLen + ' characters.', 'warning'); return false; }
      if (tags.indexOf(v) >= 0) return true;
      if (tags.length >= o.max) { ui.toast('You can add up to ' + o.max + ' ' + o.noun + 's.', 'warning'); return false; }
      tags.push(v);
      clearFieldErrors(host);
      sync();
      return true;
    }

    function commit() {
      var pending = input.value;
      if (!pending.trim()) { input.value = ''; return; }
      if (add(pending)) input.value = '';
    }

    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        commit();
      } else if (e.key === 'Backspace' && !input.value && tags.length) {
        tags.pop();
        sync();
      }
    });
    input.addEventListener('input', function () {
      if (input.value.indexOf(',') < 0) return;
      var parts = input.value.split(',');
      var rest = parts.pop();
      parts.forEach(add);
      input.value = rest;
    });
    input.addEventListener('blur', commit);
    host.addEventListener('click', function (e) {
      var b = e.target.closest('[data-remove]');
      if (b) {
        tags.splice(parseInt(b.getAttribute('data-remove'), 10), 1);
        clearFieldErrors(host);
        sync();
        input.focus();
      } else if (e.target === host) input.focus();
    });

    return {
      get: function () { return tags.slice(); },
      set: function (arr) { tags = Array.isArray(arr) ? arr.slice(0, o.max) : []; sync(); },
      add: add,
      commit: commit
    };
  }

  function renderSuggestions() {
    var host = el.suggest;
    var have = interestsTI.get().map(function (s) { return s.toLowerCase(); });
    var names = categories.map(function (c) { return c.name; }).filter(function (n) { return n && have.indexOf(n.toLowerCase()) < 0; }).slice(0, 10);
    if (!names.length) { host.hidden = true; host.innerHTML = ''; return; }
    host.hidden = false;
    host.innerHTML = '<span class="tag-suggest__label">Suggestions:</span>' + names.map(function (n) {
      return '<button type="button" data-suggest="' + esc(n) + '">+ ' + esc(n) + '</button>';
    }).join('');
  }

  /* ---------- form state ---------- */
  function readFields() {
    return {
      fullName: form.elements.fullName.value.trim(),
      phone: form.elements.phone.value.trim(),
      bio: form.elements.bio.value.trim(),
      location: { city: form.elements.city.value.trim(), country: form.elements.country.value.trim() },
      skills: skillsTI.get(),
      interests: interestsTI.get(),
      availability: form.elements.availability.value,
      avatarUrl: form.elements.avatarUrl.value.trim()
    };
  }

  function updateDirty() {
    dirty = JSON.stringify(readFields()) !== baseline;
    el.reset.disabled = !dirty;
    el.dirtyNote.hidden = !dirty;
  }

  function updateBioCounter() {
    var n = form.elements.bio.value.length;
    el.bioCounter.textContent = n + '/' + LIMITS.bio;
    el.bioCounter.classList.toggle('is-over', n > LIMITS.bio);
  }

  function fillForm(u) {
    var loc = u.location || {};
    form.elements.fullName.value = u.fullName || '';
    el.email.value = u.email || '';
    form.elements.phone.value = u.phone || '';
    form.elements.availability.value = u.availability || '';
    form.elements.city.value = loc.city || '';
    form.elements.country.value = loc.country || '';
    form.elements.avatarUrl.value = u.avatarUrl || '';
    form.elements.bio.value = u.bio || '';
    skillsTI.set(u.skills || []);
    interestsTI.set(u.interests || []);
    updateBioCounter();
    ui.clearErrors(form);
    baseline = JSON.stringify(readFields());
    updateDirty();
  }

  var RULES = {
    fullName: { label: 'Full name', required: true, minLength: 2, maxLength: LIMITS.name },
    phone: { label: 'Phone', maxLength: LIMITS.phone },
    city: { label: 'City', maxLength: LIMITS.place },
    country: { label: 'Country', maxLength: LIMITS.place },
    bio: { label: 'Bio', maxLength: LIMITS.bio, messages: { maxLength: 'Bio must be at most ' + LIMITS.bio + ' characters.' } },
    avatarUrl: {
      label: 'Profile picture URL', maxLength: LIMITS.avatar,
      custom: function (v) {
        if (v && !/^https?:\/\/[^\s/$.?#][^\s]*$/i.test(v)) return 'Enter a valid link that starts with http:// or https://';
      }
    },
    skills: {
      label: 'Skills',
      custom: function () {
        var t = skillsTI.get();
        if (t.length > LIMITS.skills) return 'Provide at most ' + LIMITS.skills + ' skills.';
        if (t.some(function (s) { return s.length > LIMITS.skillLen; })) return 'Each skill must be at most ' + LIMITS.skillLen + ' characters.';
      }
    },
    interests: {
      label: 'Interests',
      custom: function () {
        var t = interestsTI.get();
        if (t.length > LIMITS.interests) return 'Provide at most ' + LIMITS.interests + ' interests.';
        if (t.some(function (s) { return s.length > LIMITS.interestLen; })) return 'Each interest must be at most ' + LIMITS.interestLen + ' characters.';
      }
    }
  };

  /** Server details use paths such as skills.2 or location.city; map them to real fields. */
  function remapDetails(details) {
    return (details || []).map(function (d) {
      var f = String((d && (d.field || d.param || d.path)) || '');
      if (/^skills/.test(f)) f = 'skills';
      else if (/^interests/.test(f)) f = 'interests';
      else if (/^location\./.test(f)) f = f.replace('location.', '');
      return { field: f, message: d && d.message };
    });
  }

  /* ---------- hero ---------- */
  function renderHero(u, hours) {
    var place = placeText(u);
    var since = u.createdAt ? ui.formatDate(u.createdAt, { month: 'long', year: 'numeric' }) : '';
    var total = hours !== undefined ? hours : u.totalHours;
    el.hero.innerHTML = ui.avatar(u, { size: 'xl' }) +
      '<div><h2 class="vp-hero__name">' + esc(u.fullName) + '</h2><div class="vp-hero__meta">' +
      '<span>' + ui.icon('mail') + esc(u.email) + '</span>' +
      (place ? '<span>' + ui.icon('pin') + esc(place) + '</span>' : '') +
      (since ? '<span>' + ui.icon('calendar') + 'Member since ' + esc(since) + '</span>' : '') +
      '</div></div>' +
      '<div class="vp-hero__hours"><strong>' + esc(fmtHours(total)) + '</strong><span>hours volunteered</span></div>';
  }

  async function refreshChrome() {
    try {
      await VH.auth.refresh();
      await ui.renderSidebar('profile');
      await ui.renderNavbar();
    } catch (e) { /* cosmetic only */ }
  }

  /* ---------- save ---------- */
  async function save(e) {
    e.preventDefault();
    skillsTI.commit();
    interestsTI.commit();
    ui.setAlert(el.formError, '');
    if (!ui.validateForm(form, RULES)) return;
    ui.setLoading(el.save, true);
    try {
      var saved = await VH.api.put('/users/me', readFields());
      user = Object.assign({}, user, saved || {});
      fillForm(user);
      renderHero(user, historyData ? historyData.totalHours : undefined);
      ui.toast('Profile saved.', 'success');
      refreshChrome();
    } catch (err) {
      if (err.status === 400 && err.details) {
        var left = ui.applyServerErrors(form, remapDetails(err.details));
        if (left.length) ui.setAlert(el.formError, left.join(' '));
        else if (!form.querySelector('.field-error')) ui.setAlert(el.formError, err.message);
        ui.toast('Please fix the highlighted fields.', 'error');
      } else {
        ui.toast(err.message || 'Could not save your profile.', 'error');
      }
    } finally {
      ui.setLoading(el.save, false);
    }
  }

  /* ---------- history ---------- */
  function colorFor(name) {
    var n = String(name || '').toLowerCase();
    var c = categories.filter(function (x) { return String(x.name || '').toLowerCase() === n; })[0];
    return c && c.color ? c.color : '';
  }

  function barsHtml(byCategory) {
    var rows = (byCategory || []).filter(function (r) { return Number(r.hours) > 0; });
    if (!rows.length) return '<p class="muted small">No hours logged yet. Hours appear here once an organization records your attendance.</p>';
    var max = Math.max.apply(null, rows.map(function (r) { return Number(r.hours) || 0; }));
    var sum = rows.reduce(function (a, r) { return a + (Number(r.hours) || 0); }, 0);
    return '<ul class="vp-bars">' + rows.map(function (r) {
      var h = Number(r.hours) || 0;
      var color = colorFor(r.name);
      return '<li class="vp-bar"' + (color ? ' data-cat-color="' + esc(color) + '"' : '') + '>' +
        '<div class="vp-bar__head"><span class="vp-bar__name">' + esc(r.name || 'Other') + '</span>' +
        '<span class="vp-bar__value">' + esc(fmtHours(h)) + ' h &middot; ' + Math.round(sum ? (h / sum) * 100 : 0) + '%</span></div>' +
        '<div class="vp-bar__track" aria-hidden="true"><span class="vp-bar__fill" data-pct="' + (max ? (h / max) * 100 : 0) + '" data-pct-width></span></div></li>';
    }).join('') + '</ul>';
  }

  function hourRow(h) {
    var s = h.opportunitySnapshot || {};
    return '<tr>' +
      '<td class="nowrap-cell" data-label="Date">' + esc(ui.formatDate(h.date)) + '</td>' +
      '<td class="cell-primary" data-label="Opportunity"><span class="cell-main">' + esc(s.title || 'Removed opportunity') + '</span>' +
      (s.categoryName ? '<span class="cell-sub">' + esc(s.categoryName) + '</span>' : '') + '</td>' +
      '<td data-label="Organization">' + esc(s.organizationName || '-') + '</td>' +
      '<td class="num" data-label="Hours">' + esc(fmtHours(h.hours)) + ' h</td>' +
      '<td data-label="Attendance">' + ui.statusBadge(h.attendanceStatus || 'present') + '</td></tr>';
  }

  function hoursTableHtml(hours) {
    if (!hours.length) {
      return '<p class="muted small">No hour records yet.</p>';
    }
    var shown = hours.slice(0, hoursShown);
    return '<div class="stack"><div class="stack-wrap"><table class="stack-table"><caption class="sr-only">Your recorded volunteer hours</caption>' +
      '<thead><tr><th scope="col">Date</th><th scope="col">Opportunity</th><th scope="col">Organization</th><th scope="col">Hours</th><th scope="col">Attendance</th></tr></thead><tbody>' +
      shown.map(hourRow).join('') + '</tbody></table></div></div>' +
      '<p class="muted xs mt-2">Only present and late records count toward your total.</p>' +
      (hours.length > shown.length ? '<div class="vp-more"><button type="button" class="btn btn-secondary btn-sm" data-more-hours>Show more (' + (hours.length - shown.length) + ' remaining)</button></div>' : '');
  }

  function pastHtml(list) {
    if (!list.length) return '<p class="muted small">Events you have attended will be listed here after they finish.</p>';
    return '<ul class="vp-past">' + list.map(function (a) {
      var o = a.opportunity || {}, cat = o.category || {}, org = o.organization || {};
      var color = /^#[0-9a-f]{3,8}$/i.test(cat.color || '') ? cat.color : '';
      return '<li class="vp-past__item"' + (color ? ' data-cat-color="' + esc(color) + '"' : '') + '>' +
        (cat.name ? '<span class="vp-past__cat">' + esc((cat.icon ? cat.icon + ' ' : '') + cat.name) + '</span>' : '') +
        '<h4 class="vp-past__title"><a href="' + esc(oppHref(o)) + '">' + esc(o.title) + '</a></h4>' +
        '<div class="vp-past__meta"><span>' + esc(org.name || 'Independent organization') + '</span><span>' + esc(ui.formatDateRange(o.startDate, o.endDate)) + '</span></div>' +
        '<div>' + ui.statusBadge('completed') + '</div></li>';
    }).join('') + '</ul>';
  }

  function renderHistory() {
    var d = historyData;
    el.history.removeAttribute('aria-busy');
    el.history.innerHTML =
      '<div class="vp-summary"><div class="vp-total"><strong>' + esc(fmtHours(d.totalHours)) + '</strong><span>total hours volunteered</span></div>' +
      '<div><h3 class="vp-sub">Hours by category</h3>' + barsHtml(d.byCategory) + '</div></div>' +
      '<div class="vp-block"><h3>Hour records</h3><div id="hours-table">' + hoursTableHtml(d.hours || []) + '</div></div>' +
      '<div class="vp-block"><h3>Past events</h3>' + pastHtml(d.pastEvents || []) + '</div>';
  }

  async function loadHistory() {
    ui.renderSkeletonRows(el.history, 4);
    try {
      var results = await Promise.all([
        VH.api.get('/users/me/history'),
        VH.api.get('/categories').catch(function () { return null; })
      ]);
      historyData = results[0] || { hours: [], totalHours: 0, byCategory: [], pastEvents: [] };
      if (results[1]) setCategories(results[1]);
      hoursShown = HOURS_PAGE;
      renderHistory();
      renderHero(user, historyData.totalHours);
    } catch (err) {
      ui.renderError(el.history, err, loadHistory);
    }
  }

  function setCategories(c) {
    categories = Array.isArray(c) ? c : (c && c.items) || [];
    var dl = $('interest-options');
    if (dl) {
      dl.innerHTML = categories.map(function (x) { return '<option value="' + esc(x.name) + '"></option>'; }).join('');
    }
    renderSuggestions();
  }

  async function loadCategories() {
    try { setCategories(await VH.api.get('/categories')); } catch (e) { /* suggestions are optional */ }
  }

  /* ---------- delete account ---------- */
  function openDelete() {
    var m = ui.openModal({
      title: 'Delete your account?',
      html: '<p class="modal__text">This permanently removes:</p>' +
        '<ul class="vp-confirm-list"><li>your profile, skills and interests</li><li>all of your applications</li><li>your notifications and logged hours</li></ul>' +
        '<div class="field"><label for="del-confirm">Type <strong>DELETE</strong> to confirm</label>' +
        '<input class="input" id="del-confirm" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" data-autofocus></div>' +
        '<div class="modal__actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button>' +
        '<button type="button" class="btn btn-danger" data-confirm disabled>Delete my account</button></div>'
    });
    var input = m.root.querySelector('#del-confirm'), go = m.root.querySelector('[data-confirm]');
    input.addEventListener('input', function () { go.disabled = input.value.trim() !== 'DELETE'; });
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (!go.disabled) go.click(); } });
    m.root.addEventListener('click', async function (e) {
      if (e.target.closest('[data-close]')) { m.close(false); return; }
      if (!e.target.closest('[data-confirm]') || go.disabled) return;
      ui.setLoading(go, true);
      try {
        await VH.api.del('/users/me');
        dirty = false;
        m.close(true);
        ui.toast('Your account has been deleted.', 'success');
        await VH.auth.logout();
      } catch (err) {
        ui.setLoading(go, false);
        go.disabled = input.value.trim() !== 'DELETE';
        ui.toast(err.message || 'Could not delete your account.', 'error');
      }
    });
  }

  /* ---------- init ---------- */
  (async function init() {
    await VH.ready;
    var me = await VH.auth.requireUser({ roles: ['volunteer'] });
    ui.renderSidebar('profile');
    user = me.user;

    form = $('profile-form');
    el.hero = $('profile-hero');
    el.email = $('p-email');
    el.bioCounter = $('bio-counter');
    el.formError = $('form-error');
    el.save = $('btn-save');
    el.reset = $('btn-reset');
    el.dirtyNote = $('dirty-note');
    el.suggest = $('interests-suggest');
    el.history = $('history');

    var dl = document.createElement('datalist');
    dl.id = 'interest-options';
    form.appendChild(dl);

    skillsTI = TagInput({
      host: $('skills-tags'), id: 'skills-input', hintId: 'skills-hint', countEl: $('skills-count'),
      max: LIMITS.skills, maxLen: LIMITS.skillLen, lower: true, noun: 'skill', placeholder: 'e.g. first aid, teaching',
      onChange: function () { form.elements.skills.value = skillsTI.get().join(','); if (baseline) updateDirty(); }
    });
    interestsTI = TagInput({
      host: $('interests-tags'), id: 'interests-input', hintId: 'interests-hint', countEl: $('interests-count'),
      max: LIMITS.interests, maxLen: LIMITS.interestLen, lower: true, noun: 'interest', placeholder: 'e.g. environment', listId: 'interest-options',
      onChange: function () { form.elements.interests.value = interestsTI.get().join(','); if (baseline) renderSuggestions(); if (baseline) updateDirty(); }
    });

    renderHero(user);
    fillForm(user);

    el.suggest.addEventListener('click', function (e) {
      var b = e.target.closest('[data-suggest]');
      if (b) interestsTI.add(b.getAttribute('data-suggest'));
    });
    form.addEventListener('input', function () { updateBioCounter(); updateDirty(); });
    form.addEventListener('change', updateDirty);
    form.addEventListener('submit', save);
    el.reset.addEventListener('click', function () { fillForm(user); ui.toast('Changes discarded.', 'info'); });
    $('btn-delete').addEventListener('click', openDelete);
    el.history.addEventListener('click', function (e) {
      if (e.target.closest('[data-more-hours]') && historyData) {
        hoursShown += HOURS_PAGE;
        $('hours-table').innerHTML = hoursTableHtml(historyData.hours || []);
      }
    });
    window.addEventListener('beforeunload', function (e) {
      if (dirty) { e.preventDefault(); e.returnValue = ''; }
    });

    loadCategories();
    loadHistory();
  })();
})();
