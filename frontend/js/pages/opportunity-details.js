/* VolunteerHub - pages/opportunity-details.js: opportunity page + apply / cancel flow + share. */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml, icon = ui.icon;

  var root, opp, me, orgData = null;

  function notAcceptingReason(o) {
    if (o.status && o.status !== 'open') return o.status === 'completed' ? 'Completed' : 'Closed';
    var total = Number(o.volunteersNeeded) || 0, used = Number(o.acceptedCount) || 0;
    if (o.isFull || (total && used >= total)) return 'Full';
    var cutoff = new Date(o.applicationDeadline || o.startDate);
    if (!isNaN(cutoff) && cutoff.getTime() <= Date.now()) return 'Deadline passed';
    return 'Closed';
  }

  function isOwner() {
    if (!me) return false;
    if (me.user.role === 'admin') return true;
    var orgId = opp.organization && (opp.organization._id || opp.organization);
    return me.user.role === 'organization' && me.organization && String(me.organization._id) === String(orgId);
  }

  function timeOf(d) { return new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); }
  function dayOf(d) { return new Date(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); }
  /** "Sat, Dec 6 • 9:00 AM – 12:00 PM" (one day) or "Sat, Dec 6 – Mon, Dec 8 • 9:00 AM". */
  function whenText() {
    var s = new Date(opp.startDate), e = new Date(opp.endDate);
    if (isNaN(s)) return '';
    if (isNaN(e) || s.toDateString() === e.toDateString()) {
      return dayOf(s) + ' • ' + timeOf(s) + (!isNaN(e) && e > s ? ' – ' + timeOf(e) : '');
    }
    return dayOf(s) + ' – ' + dayOf(e) + ' • ' + timeOf(s);
  }
  function hoursText() {
    var h = Number(opp.durationHours);
    return h ? h + (h === 1 ? ' Hour' : ' Hours') : '';
  }

  /* ---------------- Join card ---------------- */
  function joinFactsHtml() {
    var total = Number(opp.volunteersNeeded) || 0, used = Number(opp.acceptedCount) || 0;
    var org = opp.organization || {};
    var rows = '';
    if (total) rows += '<li>' + icon('users') + '<div><strong>' + esc(total) + '</strong><span>Volunteers needed</span>' + ui.meter({ used: used, total: total }) + '</div></li>';
    if (opp.durationHours) rows += '<li>' + icon('clock') + '<div><strong>' + esc(hoursText()) + '</strong><span>' + (new Date(opp.startDate).toDateString() !== new Date(opp.endDate).toDateString() ? 'Per day' : 'Time commitment') + '</span></div></li>';
    rows += '<li>' + icon('building') + '<div><strong class="is-text">' + esc(org.name || 'Independent organization') + '</strong><span>Organizer</span></div></li>';
    rows += '<li>' + icon('calendar') + '<div><strong class="is-text">' + esc(ui.formatDate(opp.applicationDeadline || opp.startDate)) + '</strong><span>Application deadline</span></div></li>';
    return '<ul class="join-facts">' + rows + '</ul>';
  }

  function applyActionHtml(accepting) {
    var action = '';
    var mine = opp.myApplication;
    if (!me) {
      var next = encodeURIComponent(window.location.pathname + window.location.search);
      action = accepting
        ? '<a class="btn btn-primary btn-lg btn-block btn-arrow" href="/login.html?next=' + next + '"><span>Log in to join</span>' + icon('arrow') + '</a>' +
          '<p class="small muted text-center mt-3">New here? <a href="/register.html?next=' + next + '">Create a free account</a></p>'
        : '<div class="alert alert-warning">' + icon('info') + '<div>' + esc(notAcceptingReason(opp)) + '. You can still browse similar opportunities.</div></div>' +
          '<a class="btn btn-secondary btn-block mt-3" href="/opportunities.html">Browse opportunities</a>';
    } else if (me.user.role === 'volunteer') {
      var active = mine && (mine.status === 'pending' || mine.status === 'accepted');
      if (mine && (active || mine.status === 'rejected')) {
        var started = new Date(opp.startDate).getTime() <= Date.now();
        action = '<div class="apply-panel__status"><span class="muted small">Your application</span>' + ui.statusBadge(mine.status) + '</div>' +
          (mine.status === 'accepted' ? '<p class="small">You are in! Check your notifications for updates from the organizer.</p>' : '') +
          (mine.status === 'pending' ? '<p class="small muted">The organization will review your application soon.</p>' : '') +
          (mine.status === 'rejected' ? '<p class="small muted">The organization could not offer you a place this time. Plenty of other opportunities are waiting.</p>' : '') +
          (active && !started ? '<button type="button" class="btn btn-danger-ghost btn-block mt-3" id="cancel-app-btn">Cancel application</button>' : '') +
          '<a class="btn btn-ghost btn-block mt-2" href="/my-applications.html">View my applications</a>';
      } else if (accepting) {
        action = (mine && mine.status === 'cancelled' ? '<p class="small muted mb-4">You cancelled an earlier application. You can apply again.</p>' : '') +
          '<button type="button" class="btn btn-primary btn-lg btn-block btn-arrow" id="apply-btn"><span>Join This Event</span>' + icon('arrow') + '</button>';
      } else {
        action = '<div class="alert alert-warning">' + icon('info') + '<div>' + esc(notAcceptingReason(opp)) + '. You cannot apply to this opportunity.</div></div>';
      }
    } else if (isOwner()) {
      action = '<p class="small muted mb-4">This is ' + (me.user.role === 'admin' ? 'a listing you can manage as an admin.' : 'your listing.') + '</p>' +
        '<a class="btn btn-primary btn-block" href="/create-opportunity.html?id=' + encodeURIComponent(opp._id) + '">' + icon('edit') + 'Edit opportunity</a>' +
        '<a class="btn btn-secondary btn-block mt-2" href="/manage-applications.html?opportunity=' + encodeURIComponent(opp._id) + '">' + icon('clipboard') + 'Manage applications</a>' +
        (accepting ? '' : '<p class="small muted mt-3">Not accepting applications: ' + esc(notAcceptingReason(opp)) + '.</p>');
    } else {
      action = '<div class="alert alert-info">' + icon('info') + '<div>Only volunteer accounts can apply to opportunities.</div></div>' +
        (accepting ? '' : '<p class="small muted mt-3">Not accepting applications: ' + esc(notAcceptingReason(opp)) + '.</p>');
    }
    return action;
  }

  function applyPanelHtml() {
    var total = Number(opp.volunteersNeeded) || 0, used = Number(opp.acceptedCount) || 0;
    var accepting = opp.isAcceptingApplications !== false && opp.status === 'open' && !(total && used >= total);
    return joinFactsHtml() +
      '<div class="apply-panel__action">' + applyActionHtml(accepting) + '</div>' +
      '<button type="button" class="btn btn-outline btn-block join-card__share" id="share-btn">' + icon('share') + 'Share</button>';
  }

  function renderApplyPanel() {
    var panel = document.getElementById('apply-panel');
    panel.innerHTML = applyPanelHtml();
    var a = document.getElementById('apply-btn'), c = document.getElementById('cancel-app-btn'), s = document.getElementById('share-btn');
    if (a) a.addEventListener('click', openApplyModal);
    if (c) c.addEventListener('click', cancelApplication);
    if (s) s.addEventListener('click', shareOpportunity);
  }

  async function shareOpportunity() {
    var link = window.location.href;
    var data = { title: opp.title, text: 'Volunteer opportunity: ' + opp.title, url: link };
    if (navigator.share) {
      try { await navigator.share(data); return; } catch (e) { if (e && e.name === 'AbortError') return; /* fall through to copy */ }
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(link);
      } else {
        var t = document.createElement('input');
        t.value = link; t.setAttribute('readonly', ''); t.className = 'sr-only';
        document.body.appendChild(t); t.select();
        var okCopy = document.execCommand('copy');
        t.remove();
        if (!okCopy) throw new Error('copy failed');
      }
      ui.toast('Link copied to your clipboard.', 'success');
    } catch (err) {
      ui.toast('Could not copy the link. Copy it from the address bar instead.', 'error');
    }
  }

  async function refreshOpportunity() {
    try { opp = await VH.api.get('/opportunities/' + encodeURIComponent(opp._id)); } catch (e) { /* keep stale data */ }
    renderApplyPanel();
  }

  function openApplyModal() {
    var m = ui.openModal({
      title: 'Apply to ' + opp.title,
      html: '<form id="apply-form" novalidate>' +
        '<p class="modal__text">Tell ' + esc((opp.organization && opp.organization.name) || 'the organizer') + ' why you would like to help. A short note is optional but makes a good first impression.</p>' +
        '<div class="field"><label for="apply-msg">Message (optional)</label>' +
        '<textarea class="textarea" id="apply-msg" name="message" rows="5" maxlength="1000" data-autofocus placeholder="Share relevant experience, your availability, or anything the organizer should know."></textarea>' +
        '<div class="counter" id="apply-counter">0 / 1000</div></div>' +
        '<div class="alert alert-danger" id="apply-error" role="alert" hidden></div>' +
        '<div class="modal__actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button>' +
        '<button type="submit" class="btn btn-primary" id="apply-submit">Send application</button></div></form>'
    });
    var form = m.root.querySelector('#apply-form'), ta = form.elements.message;
    var counter = m.root.querySelector('#apply-counter'), err = m.root.querySelector('#apply-error');
    ta.addEventListener('input', function () {
      counter.textContent = ta.value.length + ' / 1000';
      counter.classList.toggle('is-over', ta.value.length > 1000);
    });
    m.root.querySelector('[data-close]').addEventListener('click', function () { m.close(false); });
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var btn = m.root.querySelector('#apply-submit');
      ui.setAlert(err, '');
      if (ta.value.length > 1000) { ui.setAlert(err, 'Your message is too long (maximum 1000 characters).'); return; }
      ui.setLoading(btn, true);
      try {
        var res = await VH.api.post('/applications', { opportunityId: opp._id, message: ta.value.trim() });
        m.close(true);
        ui.toast('Application sent. The organization will review it soon.', 'success');
        opp.myApplication = { _id: res && (res._id || (res.application && res.application._id)), status: (res && (res.status || (res.application && res.application.status))) || 'pending' };
        renderApplyPanel();
        refreshOpportunity();
      } catch (ex) {
        ui.setLoading(btn, false);
        var msgs = {
          DUPLICATE_APPLICATION: 'You have already applied to this opportunity.',
          OPPORTUNITY_FULL: 'Sorry, this opportunity just filled up.',
          OPPORTUNITY_CLOSED: 'This opportunity is no longer accepting applications.'
        };
        if (msgs[ex.code]) {
          ui.setAlert(err, msgs[ex.code]);
          setTimeout(function () { m.close(false); refreshOpportunity(); }, 1800);
        } else if (ex.code === 'VALIDATION_ERROR') {
          var left = ui.applyServerErrors(form, ex.details);
          ui.setAlert(err, left.length ? left.join(' ') : ex.message);
        } else if (ex.status === 403) {
          ui.setAlert(err, ex.message || 'Your account is not allowed to apply.');
        } else {
          ui.setAlert(err, ex.message || 'Could not send your application. Please try again.');
        }
      }
    });
  }

  async function cancelApplication() {
    var ok = await ui.confirm({
      title: 'Cancel your application?',
      message: 'The organization will be notified. You can apply again later if places are still open.',
      confirmText: 'Cancel application', cancelText: 'Keep it', danger: true
    });
    if (!ok) return;
    var btn = document.getElementById('cancel-app-btn');
    ui.setLoading(btn, true);
    try {
      await VH.api.patch('/applications/' + encodeURIComponent(opp.myApplication._id) + '/cancel');
      ui.toast('Application cancelled.', 'success');
      opp.myApplication = Object.assign({}, opp.myApplication, { status: 'cancelled' });
      renderApplyPanel();
      refreshOpportunity();
    } catch (err) {
      ui.setLoading(btn, false);
      ui.toast(err.message || 'Could not cancel your application.', 'error');
    }
  }

  /* ---------------- Page render ---------------- */
  function orgCardHtml() {
    var o = orgData || opp.organization || {};
    var c = o.contact || {}, loc = o.location || {};
    var place = [loc.address, loc.city, loc.country].filter(Boolean).join(', ');
    var site = ui.safeUrl(c.website || o.website);
    var rows = '';
    if (place) rows += '<li>' + icon('pin') + '<span>' + esc(place) + '</span></li>';
    if (c.email) rows += '<li>' + icon('mail') + '<a href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a></li>';
    if (c.phone) rows += '<li>' + icon('phone') + '<span>' + esc(c.phone) + '</span></li>';
    if (site) rows += '<li>' + icon('globe') + '<a href="' + esc(site) + '" rel="noopener noreferrer" target="_blank">' + esc(site.replace(/^https?:\/\//, '')) + '</a></li>';
    return '<div class="org-mini">' + ui.avatar({ name: o.name, logoUrl: o.logoUrl }, { size: 'lg', square: true }) +
      '<div><h3><a href="/organization.html?id=' + encodeURIComponent(o._id || '') + '">' + esc(o.name || 'Organization') + '</a>' +
      (o.verificationStatus === 'verified' ? ' ' + ui.verifiedMark() : '') + '</h3>' +
      (o.mission ? '<p class="small muted">' + esc(o.mission) + '</p>' : '') + '</div></div>' +
      (o.description ? '<p class="pre-line org-mini__desc">' + esc(o.description) + '</p>' : '') +
      (rows ? '<ul class="contact-list">' + rows + '</ul>' : '') +
      '<a class="btn btn-secondary btn-sm mt-4" href="/organization.html?id=' + encodeURIComponent(o._id || '') + '">View organization</a>';
  }

  function render() {
    var cat = opp.category || {}, org = opp.organization || {}, loc = opp.location || {};
    var color = /^#[0-9a-f]{3,8}$/i.test(cat.color || '') ? cat.color : '#2b6450';
    document.title = opp.title + ' - VolunteerHub';
    var remote = loc.type === 'remote';
    var place = remote ? 'Remote' : ui.locationText(loc);
    var addr = !remote && loc.address ? ' (' + esc(loc.address) + ')' : '';
    var skills = (opp.requiredSkills || []).map(function (s) { return '<span class="chip chip-green">' + esc(s) + '</span>'; }).join('');
    var reqs = (opp.requirements || []).map(function (r) { return '<li>' + icon('check-circle') + '<span>' + esc(r) + '</span></li>'; }).join('');
    var flags = (opp.isFeatured ? '<span class="badge badge-featured no-dot">Featured</span>' : '') + (opp.status !== 'open' ? ui.statusBadge(opp.status) : '');
    var img = VH.images ? VH.images.forOpportunity(opp, 1400) : ui.safeUrl(opp.imageUrl);

    root.innerHTML =
      '<div class="container details">' +
      '<a class="details__back" href="/opportunities.html">' + icon('arrow-left') + 'Back to Opportunities</a>' +
      '<div class="details__photo" data-cat-color="' + esc(color) + '">' + (img ? '<img src="' + esc(img) + '" alt="" decoding="async">' : '') +
      (flags ? '<div class="details__flags">' + flags + '</div>' : '') + '</div>' +

      '<div class="details__layout">' +
      '<header class="details__head"><div class="details__titlerow"><h1 class="details__title">' + esc(opp.title) + '</h1>' +
      (cat.name ? '<a class="details__cat" href="/opportunities.html?category=' + encodeURIComponent(cat.slug || '') + '">' + esc(cat.name) + '</a>' : '') + '</div>' +
      '<ul class="details__meta"><li>' + icon(remote ? 'laptop' : 'pin') + '<span>' + esc(place) + addr + '</span></li>' +
      '<li>' + icon('calendar') + '<span>' + esc(whenText()) + '</span></li>' +
      (opp.durationHours ? '<li>' + icon('clock') + '<span>' + esc(hoursText()) + '</span></li>' : '') + '</ul>' +
      '<p class="details__org">Organized by <a href="/organization.html?id=' + encodeURIComponent(org._id || '') + '">' + esc(org.name || 'an independent organization') + '</a>' +
      (org.verificationStatus === 'verified' ? ' ' + ui.verifiedMark() + '<span class="sr-only">Verified</span>' : '') + '</p></header>' +
      '<div class="details__main">' +
      '<section class="details__block"><h2>About the Event</h2><div class="pre-line details__desc">' + esc(opp.description) + '</div></section>' +
      (reqs ? '<section class="details__block"><h2>Requirements</h2><ul class="check-list">' + reqs + '</ul></section>' : '') +
      (skills ? '<section class="details__block"><h2>Skills that help</h2><div class="chips">' + skills + '</div></section>' : '') +
      '<section class="details__block"><h2>About the organization</h2><div class="card card-pad" id="org-card">' + orgCardHtml() + '</div></section>' +
      '<section class="details__block" id="more-block" hidden><h2>More from this organization</h2><div class="grid grid-cards" id="more-grid"></div></section>' +
      '</div>' +
      '<aside class="details__aside" aria-label="Join this event"><div class="join-card" id="apply-panel"></div></aside></div></div>';

    renderApplyPanel();
  }

  async function loadOrganization() {
    var orgId = opp.organization && (opp.organization._id || opp.organization);
    if (!orgId) return;
    try {
      var data = await VH.api.get('/organizations/' + encodeURIComponent(orgId));
      orgData = (data && data.organization) || data;
      var list = (data && data.opportunities) || (orgData && orgData.opportunities) || [];
      var card = document.getElementById('org-card');
      if (card) card.innerHTML = orgCardHtml();
      var others = list.filter(function (o) { return String(o._id) !== String(opp._id); }).slice(0, 3);
      if (others.length) {
        // The org endpoint may return opportunities without the organization populated; add it for the card.
        others.forEach(function (o) { if (!o.organization || typeof o.organization === 'string') o.organization = orgData; });
        document.getElementById('more-grid').innerHTML = others.map(ui.opportunityCard).join('');
        document.getElementById('more-block').hidden = false;
      }
    } catch (e) { /* secondary content: ignore failures */ }
  }

  async function load() {
    var id = ui.qs('id');
    if (!id) {
      ui.renderEmpty(root, { title: 'No opportunity selected', message: 'Pick an opportunity from the list to see its details.', actionHtml: '<a class="btn btn-primary" href="/opportunities.html">Browse opportunities</a>' });
      root.firstElementChild.classList.add('details__state');
      return;
    }
    root.innerHTML = '<div class="container details__loading"><div class="skeleton sk-title"></div><div class="skeleton sk-line w-60"></div><div class="skeleton sk-line w-80"></div></div>';
    try {
      me = await VH.auth.getCurrentUserOptional();
      opp = await VH.api.get('/opportunities/' + encodeURIComponent(id));
      render();
      loadOrganization();
    } catch (err) {
      if (err.status === 404) {
        ui.renderEmpty(root, { title: 'Opportunity not found', message: 'It may have been removed or the link is incorrect.', actionHtml: '<a class="btn btn-primary" href="/opportunities.html">Browse opportunities</a>' });
        root.firstElementChild.classList.add('details__state');
      } else {
        ui.renderError(root, err, load);
        root.firstElementChild.classList.add('details__state');
      }
    }
  }

  (async function init() {
    await VH.ready;
    root = document.getElementById('details-root');
    load();
  })();
})();
