/* VolunteerHub - pages/manage-applications.js
   Applicant management for one opportunity: accept / reject with a note, applicant details,
   volunteer hours (record / edit / delete) and announcements.
   API: GET /organizations/me/opportunities, GET /opportunities/:id/applications,
        GET /opportunities/:id/hours, PATCH /applications/:id/status, GET /users/:id,
        POST /hours, PUT /hours/:id, DELETE /hours/:id, POST /opportunities/:id/announcements */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml, icon = ui.icon;

  var FILTERS = ['all', 'pending', 'accepted', 'rejected', 'cancelled'];
  var COUNTED = ['present', 'late'];
  var DAY = 86400000;

  var root, user, isAdmin;
  var orgOpps = [], oppId = null, opp = null, apps = [], hours = [];
  var filter = 'all', expanded = {};

  function enc(v) { return encodeURIComponent(v == null ? '' : v); }
  function byId(id) { return apps.filter(function (a) { return String(a._id) === String(id); })[0]; }
  function num(n) { return (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
  function fmtDay(d) { return ui.formatDate(d, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }); }
  function utcDay(d) { var x = new Date(d); return Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()); }
  function dayStr(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function idOf(v) { return v && typeof v === 'object' ? v._id : v; }

  function counts() {
    var c = { all: apps.length, pending: 0, accepted: 0, rejected: 0, cancelled: 0 };
    apps.forEach(function (a) { if (c[a.status] !== undefined) c[a.status]++; });
    return c;
  }
  function entriesFor(app) {
    return hours.filter(function (h) { return String(idOf(h.application)) === String(app._id); })
      .sort(function (a, b) { return new Date(b.date) - new Date(a.date); });
  }
  function hoursTotal(app) {
    return entriesFor(app).reduce(function (n, h) { return n + (COUNTED.indexOf(h.attendanceStatus) >= 0 ? Number(h.hours) || 0 : 0); }, 0);
  }

  /* ------------------------------------------------------------------ */
  /* Data                                                                */
  /* ------------------------------------------------------------------ */
  async function fetchAll(path, extra) {
    var items = [], first = null, page = 1, res;
    do {
      res = await VH.api.get(path, Object.assign({ page: page, limit: 100 }, extra || {}));
      if (!first) first = res;
      items = items.concat((res && res.items) || []);
      page++;
    } while (res && res.page < res.totalPages && page <= 10);
    return { items: items, first: first };
  }

  function syncUrl() {
    try {
      var q = new URLSearchParams();
      if (oppId) q.set('opportunity', oppId);
      if (filter !== 'all') q.set('status', filter);
      window.history.replaceState(null, '', window.location.pathname + (q.toString() ? '?' + q.toString() : ''));
    } catch (e) { /* ignore */ }
  }

  /* ------------------------------------------------------------------ */
  /* Shell + selector + summary                                          */
  /* ------------------------------------------------------------------ */
  function optionLabel(o) {
    var c = o.applicationCounts || {};
    var p = Number(c.pending) || 0;
    return o.title + '  (' + o.status + (p ? ', ' + p + ' pending' : '') + ')';
  }

  function selectorHtml() {
    return '<div class="field ma-picker"><label for="ma-select">Opportunity</label><select class="select" id="ma-select">' +
      orgOpps.map(function (o) { return '<option value="' + esc(o._id) + '"' + (String(o._id) === String(oppId) ? ' selected' : '') + '>' + esc(optionLabel(o)) + '</option>'; }).join('') +
      '</select></div>';
  }

  function renderShell() {
    root.removeAttribute('aria-busy');
    root.innerHTML = '<header class="dash-header"><div><ol class="breadcrumb"><li><a href="' + esc(VH.auth.dashboardFor(user.role)) + '">Dashboard</a></li><li>Applications</li></ol>' +
      '<p class="dash-lead">Review applicants, record the hours they volunteer and keep everyone informed.</p></div></header>' +
      (isAdmin ? '' : selectorHtml()) +
      '<div id="ma-summary" class="ma-summary-host"></div>' +
      '<div class="ma-filters-host" id="ma-filters"></div>' +
      '<div id="ma-list" role="tabpanel" aria-label="Applicants"></div>';
    var sel = document.getElementById('ma-select');
    if (sel) sel.addEventListener('change', function () {
      oppId = sel.value; filter = 'all'; expanded = {}; syncUrl(); loadOpportunity();
    });
  }

  function refreshSelector() {
    var sel = document.getElementById('ma-select');
    if (!sel || !opp) return;
    var c = counts(), o = orgOpps.filter(function (x) { return String(x._id) === String(oppId); })[0];
    if (!o) return;
    o.applicationCounts = { pending: c.pending, accepted: c.accepted, rejected: c.rejected, cancelled: c.cancelled };
    o.status = opp.status;
    Array.prototype.forEach.call(sel.options, function (op) {
      if (String(op.value) === String(oppId)) op.textContent = optionLabel(o);
    });
  }

  function summaryHtml() {
    var id = enc(opp._id);
    var total = Number(opp.volunteersNeeded) || 0, used = Number(opp.acceptedCount) || 0;
    return '<section class="card ma-summary" aria-label="Opportunity summary">' +
      '<div class="ma-summary__main"><div class="ma-summary__title"><h2><a href="/opportunity-details.html?id=' + id + '">' + esc(opp.title) + '</a></h2>' + ui.statusBadge(opp.status) + '</div>' +
      '<ul class="ma-summary__meta plain"><li>' + icon('calendar') + '<span>' + esc(ui.formatDateRange(opp.startDate, opp.endDate)) + '</span></li>' +
      '<li>' + icon('users') + '<span>' + esc(used + ' of ' + total + ' places filled') + '</span></li></ul></div>' +
      '<div class="ma-summary__meter">' + ui.meter({ used: used, total: total }) + '</div>' +
      '<div class="ma-summary__actions"><a class="btn btn-secondary btn-sm" href="/create-opportunity.html?id=' + id + '">' + icon('edit') + 'Edit</a>' +
      '<button type="button" class="btn btn-primary btn-sm" data-act="announce">' + icon('bell') + 'Send announcement</button></div></section>';
  }

  function renderSummary() {
    document.getElementById('ma-summary').innerHTML = summaryHtml();
    refreshSelector();
  }

  function renderFilters() {
    var c = counts();
    var labels = { all: 'All', pending: 'Pending', accepted: 'Accepted', rejected: 'Rejected', cancelled: 'Cancelled' };
    document.getElementById('ma-filters').innerHTML = '<div class="tabs ma-tabs" role="tablist" aria-label="Filter applicants by status">' +
      FILTERS.map(function (k) {
        return '<button type="button" class="tab" role="tab" data-act="filter" data-filter="' + k + '" aria-controls="ma-list" aria-selected="' + (filter === k) + '" tabindex="' + (filter === k ? 0 : -1) + '">' +
          esc(labels[k]) + ' <span class="ma-count">' + c[k] + '</span></button>';
      }).join('') + '</div>';
  }

  /* ------------------------------------------------------------------ */
  /* Applicant table                                                     */
  /* ------------------------------------------------------------------ */
  function skillChips(list) {
    list = list || [];
    if (!list.length) return '<span class="muted small">None listed</span>';
    var shown = list.slice(0, 3).map(function (s) { return '<span class="chip">' + esc(s) + '</span>'; }).join('');
    return '<div class="chips">' + shown + (list.length > 3 ? '<span class="chip">+' + (list.length - 3) + '</span>' : '') + '</div>';
  }

  function actionsHtml(a) {
    var id = esc(a._id), v = [];
    v.push('<button type="button" class="btn btn-ghost btn-sm" data-act="view" data-id="' + id + '">' + icon('eye') + 'View</button>');
    if (a.status === 'pending') {
      v.push('<button type="button" class="btn btn-danger-ghost btn-sm" data-act="reject" data-id="' + id + '">' + icon('x') + 'Reject</button>');
      v.push('<button type="button" class="btn btn-primary btn-sm" data-act="accept" data-id="' + id + '">' + icon('check') + 'Accept</button>');
    } else if (a.status === 'accepted') {
      v.push('<button type="button" class="btn btn-danger-ghost btn-sm" data-act="reject" data-id="' + id + '">Remove</button>');
      v.push('<button type="button" class="btn btn-secondary btn-sm" data-act="record" data-id="' + id + '">' + icon('clock') + 'Record hours</button>');
    } else if (a.status === 'rejected') {
      v.push('<button type="button" class="btn btn-secondary btn-sm" data-act="accept" data-id="' + id + '">' + icon('check') + 'Accept instead</button>');
    }
    return '<div class="actions">' + v.join('') + '</div>';
  }

  function hoursRowHtml(a) {
    var entries = entriesFor(a);
    var list = entries.length ? '<ul class="ma-hours__list plain">' + entries.map(function (h) {
      return '<li class="ma-hours__item"><div class="ma-hours__when"><strong>' + esc(fmtDay(h.date)) + '</strong>' + ui.statusBadge(h.attendanceStatus) + '</div>' +
        '<div class="ma-hours__qty">' + esc(num(h.hours)) + ' h</div>' +
        '<div class="ma-hours__notes">' + (h.notes ? esc(h.notes) : '<span class="muted">No notes</span>') + '</div>' +
        '<div class="ma-hours__btns"><button type="button" class="od-act" data-act="edit-hours" data-id="' + esc(h._id) + '" data-app="' + esc(a._id) + '" title="Edit" aria-label="Edit hours entry">' + icon('edit') + '</button>' +
        '<button type="button" class="od-act od-act--danger" data-act="delete-hours" data-id="' + esc(h._id) + '" data-app="' + esc(a._id) + '" title="Delete" aria-label="Delete hours entry">' + icon('trash') + '</button></div></li>';
    }).join('') + '</ul>' : '<p class="muted small">No hours recorded yet for this volunteer.</p>';
    return '<tr class="ma-hours-row"><td colspan="6"><div class="ma-hours"><div class="ma-hours__head"><h3>Hours log for ' + esc((a.volunteer && a.volunteer.fullName) || 'volunteer') + '</h3>' +
      '<button type="button" class="btn btn-secondary btn-sm" data-act="record" data-id="' + esc(a._id) + '">' + icon('plus') + 'Record hours</button></div>' + list + '</div></td></tr>';
  }

  function rowHtml(a) {
    var v = a.volunteer || {};
    var statusCell = ui.statusBadge(a.status);
    if (a.status === 'accepted') {
      var entries = entriesFor(a), total = hoursTotal(a), open = !!expanded[a._id];
      statusCell += '<div class="ma-hours-sum"><button type="button" class="link-btn" data-act="toggle-hours" data-id="' + esc(a._id) + '" aria-expanded="' + open + '">' +
        (entries.length ? esc(num(total) + ' h recorded') : 'No hours yet') + '</button></div>';
    }
    return '<tr data-id="' + esc(a._id) + '">' +
      '<td data-label="Applicant"><div class="cell-user">' + ui.avatar(v) + '<div class="ma-person"><div class="cell-main">' + esc(v.fullName || 'Unknown volunteer') + '</div>' +
      '<div class="cell-sub break">' + (v.email ? '<a href="mailto:' + esc(v.email) + '">' + esc(v.email) + '</a>' : '') + '</div></div></div></td>' +
      '<td data-label="Skills">' + skillChips(v.skills) + '</td>' +
      '<td data-label="Applied"><span class="nowrap">' + esc(ui.formatDate(a.appliedAt || a.createdAt)) + '</span><div class="cell-sub">' + esc(ui.timeAgo(a.appliedAt || a.createdAt)) + '</div></td>' +
      '<td data-label="Message">' + (a.message ? '<p class="ma-msg" title="' + esc(a.message) + '">' + esc(a.message) + '</p>' : '<span class="muted small">No message</span>') + '</td>' +
      '<td data-label="Status">' + statusCell + '</td>' +
      '<td class="ma-actions-cell">' + actionsHtml(a) + '</td></tr>' +
      (a.status === 'accepted' && expanded[a._id] ? hoursRowHtml(a) : '');
  }

  function renderList() {
    var host = document.getElementById('ma-list');
    host.removeAttribute('aria-busy');
    var list = apps.filter(function (a) { return filter === 'all' || a.status === filter; });
    if (!list.length) {
      if (!apps.length) {
        ui.renderEmpty(host, { title: 'No applications yet', message: 'When volunteers apply to this opportunity they will appear here so you can review them.',
          actionHtml: '<a class="btn btn-secondary" href="/opportunity-details.html?id=' + enc(oppId) + '">View public listing</a>' });
      } else {
        ui.renderEmpty(host, { title: 'No ' + filter + ' applications', message: 'Pick another status above to see the rest of the applicants.' });
      }
      return;
    }
    host.innerHTML = '<div class="table-wrap"><table class="table table-stack ma-table"><thead><tr>' +
      '<th scope="col">Applicant</th><th scope="col">Skills</th><th scope="col">Applied</th><th scope="col">Message</th><th scope="col">Status</th>' +
      '<th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>' + list.map(rowHtml).join('') + '</tbody></table></div>';
  }

  function renderAll() { renderSummary(); renderFilters(); renderList(); }

  /* ------------------------------------------------------------------ */
  /* Loading an opportunity                                              */
  /* ------------------------------------------------------------------ */
  async function loadOpportunity() {
    var sum = document.getElementById('ma-summary'), list = document.getElementById('ma-list');
    sum.innerHTML = '';
    document.getElementById('ma-filters').innerHTML = '';
    ui.renderSkeletonRows(list, 5);
    try {
      var results = await Promise.all([
        fetchAll('/opportunities/' + enc(oppId) + '/applications'),
        fetchAll('/opportunities/' + enc(oppId) + '/hours').catch(function () { return { items: [] }; })
      ]);
      apps = results[0].items;
      opp = results[0].first.opportunity;
      hours = results[1].items;
      if (!opp) throw new VH.ApiError(404, 'NOT_FOUND', 'Opportunity not found');
      document.title = 'Applications: ' + opp.title + ' - VolunteerHub';
      syncUrl();
      renderAll();
    } catch (err) {
      list.removeAttribute('aria-busy');
      if (err.status === 403) {
        list.innerHTML = '<div class="state state-error" role="alert"><div class="state__icon">' + icon('shield') + '</div><h3 class="state__title">This is not your opportunity</h3>' +
          '<p class="state__text">You can only manage applications for opportunities that belong to your organization.</p>' +
          '<div class="state__actions"><a class="btn btn-primary" href="' + esc(VH.auth.dashboardFor(user.role)) + '">Back to dashboard</a></div></div>';
      } else if (err.status === 404) {
        ui.renderEmpty(list, { title: 'Opportunity not found', message: 'It may have been deleted, or the link is incorrect.',
          actionHtml: '<a class="btn btn-primary" href="' + esc(VH.auth.dashboardFor(user.role)) + '">Back to dashboard</a>' });
      } else ui.renderError(list, err, loadOpportunity);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Decision modal (accept / reject with note)                          */
  /* ------------------------------------------------------------------ */
  function openDecision(app, status) {
    var name = (app.volunteer && app.volunteer.fullName) || 'this applicant';
    var accept = status === 'accepted', removing = !accept && app.status === 'accepted';
    var title = accept ? 'Accept ' + name : (removing ? 'Remove ' + name : 'Reject ' + name);
    var intro = accept
      ? 'They will be notified right away. You can add a short welcome note, for example where to meet or what to bring.'
      : (removing ? 'They will be removed from the accepted volunteers and notified. A place becomes available again.' : 'They will be notified that they were not accepted. A short note (optional) helps them understand why.');
    var m = ui.openModal({
      title: title,
      html: '<form id="decision-form" novalidate><p class="modal__text">' + esc(intro) + '</p>' +
        '<div class="field"><label for="d-note">Note <span class="muted">(optional)</span></label>' +
        '<textarea class="textarea" id="d-note" name="note" rows="4" maxlength="500" data-autofocus placeholder="' + (accept ? 'Welcome aboard! Please arrive 10 minutes early.' : 'Thank you for your interest.') + '"></textarea>' +
        '<div class="counter" id="d-counter">0 / 500</div></div>' +
        '<div class="alert alert-danger" id="d-error" role="alert" hidden></div>' +
        '<div class="modal__actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button>' +
        '<button type="submit" class="btn ' + (accept ? 'btn-primary' : 'btn-danger') + '" id="d-submit">' + (accept ? 'Accept applicant' : (removing ? 'Remove volunteer' : 'Reject applicant')) + '</button></div></form>'
    });
    var form = m.root.querySelector('#decision-form'), ta = form.elements.note, err = m.root.querySelector('#d-error');
    ta.addEventListener('input', function () {
      m.root.querySelector('#d-counter').textContent = ta.value.length + ' / 500';
    });
    m.root.querySelector('[data-close]').addEventListener('click', function () { m.close(false); });
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var btn = m.root.querySelector('#d-submit');
      ui.setAlert(err, '');
      ui.setLoading(btn, true);
      try {
        var body = { status: status };
        if (ta.value.trim()) body.note = ta.value.trim();
        var res = await VH.api.patch('/applications/' + enc(app._id) + '/status', body);
        app.status = res.status || status;
        if (res.statusHistory) app.statusHistory = res.statusHistory;
        if (res.decidedAt) app.decidedAt = res.decidedAt;
        if (res.opportunity && typeof res.opportunity === 'object') {
          opp.acceptedCount = res.opportunity.acceptedCount != null ? res.opportunity.acceptedCount : opp.acceptedCount;
          opp.volunteersNeeded = res.opportunity.volunteersNeeded || opp.volunteersNeeded;
          opp.status = res.opportunity.status || opp.status;
        }
        m.close(true);
        ui.toast(accept ? name + ' has been accepted.' : (removing ? name + ' was removed.' : 'Application rejected.'), 'success');
        renderAll();
      } catch (ex) {
        ui.setLoading(btn, false);
        if (ex.code === 'OPPORTUNITY_FULL') ui.setAlert(err, 'This opportunity is full. Raise "Volunteers needed" in the opportunity settings to accept more people.');
        else if (ex.code === 'OPPORTUNITY_CLOSED') ui.setAlert(err, 'This opportunity is no longer active, so applicants cannot be accepted.');
        else if (ex.code === 'VALIDATION_ERROR') {
          var left = ui.applyServerErrors(form, ex.details);
          ui.setAlert(err, left.length ? left.join(' ') : ex.message);
        } else ui.setAlert(err, ex.message || 'Could not update the application.');
        if (ex.status === 409 && ex.code !== 'OPPORTUNITY_FULL' && ex.code !== 'OPPORTUNITY_CLOSED') {
          ui.setAlert(err, (ex.message || 'This application changed.') + ' Reload the page to see the latest status.');
        }
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Applicant details modal                                             */
  /* ------------------------------------------------------------------ */
  function factRow(ic, label, valueHtml) {
    return '<div>' + icon(ic) + '<div><dt>' + esc(label) + '</dt><dd>' + valueHtml + '</dd></div></div>';
  }

  function openDetails(app) {
    var v = app.volunteer || {}, loc = v.location || {};
    var place = [loc.city, loc.country].filter(Boolean).join(', ');
    var history = (app.statusHistory || []).slice().sort(function (a, b) { return new Date(a.changedAt) - new Date(b.changedAt); });
    var html = '<div class="ma-detail">' +
      '<div class="ma-detail__head">' + ui.avatar(v, { size: 'lg' }) + '<div><h3>' + esc(v.fullName || 'Volunteer') + '</h3>' +
      '<div class="ma-detail__badges">' + ui.statusBadge(app.status) + '</div>' +
      '<p class="small muted break">' + (v.email ? '<a href="mailto:' + esc(v.email) + '">' + esc(v.email) + '</a>' : '') + (v.phone ? ' &middot; ' + esc(v.phone) : '') + '</p></div></div>' +
      '<dl class="kv ma-detail__facts">' +
      factRow('pin', 'Location', place ? esc(place) : '<span class="muted">Not provided</span>') +
      factRow('clock', 'Total volunteer hours', esc(num(v.totalHours)) + ' h') +
      factRow('calendar', 'Applied', esc(ui.formatDateTime(app.appliedAt || app.createdAt))) +
      '<div id="ma-extra-facts" hidden></div></dl>' +
      '<section class="ma-detail__block"><h4>Message to you</h4>' + (app.message ? '<p class="pre-line">' + esc(app.message) + '</p>' : '<p class="muted small">The volunteer did not leave a message.</p>') + '</section>' +
      '<section class="ma-detail__block"><h4>About</h4>' + (v.bio ? '<p class="pre-line">' + esc(v.bio) + '</p>' : '<p class="muted small">No bio provided.</p>') + '</section>' +
      '<section class="ma-detail__block"><h4>Skills</h4>' + ((v.skills || []).length ? '<div class="chips">' + v.skills.map(function (s) { return '<span class="chip chip-green">' + esc(s) + '</span>'; }).join('') + '</div>' : '<p class="muted small">No skills listed.</p>') + '</section>' +
      '<section class="ma-detail__block" id="ma-extra" hidden></section>' +
      '<section class="ma-detail__block"><h4>Status history</h4>' + (history.length ? '<ul class="timeline">' + history.map(function (h) {
        return '<li>' + ui.statusBadge(h.status) + '<time>' + esc(ui.formatDateTime(h.changedAt)) + '</time>' + (h.note ? '<span class="ma-history-note">' + esc(h.note) + '</span>' : '') + '</li>';
      }).join('') + '</ul>' : '<p class="muted small">No history recorded.</p>') + '</section>' +
      '<div class="modal__actions"><button type="button" class="btn btn-secondary" data-close>Close</button>' +
      (app.status === 'pending' ? '<button type="button" class="btn btn-danger-ghost" data-go="rejected">Reject</button><button type="button" class="btn btn-primary" data-go="accepted">Accept</button>' : '') +
      (app.status === 'accepted' ? '<button type="button" class="btn btn-primary" data-go="record">Record hours</button>' : '') + '</div></div>';
    var m = ui.openModal({ title: 'Applicant details', html: html, size: 'lg' });
    m.root.querySelector('[data-close]').addEventListener('click', function () { m.close(false); });
    m.root.querySelectorAll('[data-go]').forEach(function (b) {
      b.addEventListener('click', function () {
        var go = b.getAttribute('data-go');
        m.close(false);
        if (go === 'record') openHours(app); else openDecision(app, go);
      });
    });
    // Full profile data (interests, availability, hours by category)
    if (v._id) {
      VH.api.get('/users/' + enc(v._id)).then(function (res) {
        if (!m.root.isConnected) return;
        var u = (res && res.user) || {}, hs = (res && res.hoursSummary) || {};
        var facts = '';
        if (u.availability) facts += factRow('calendar', 'Availability', '<span class="ma-cap">' + esc(u.availability) + '</span>');
        if (u.createdAt) facts += factRow('user', 'Member since', esc(ui.formatDate(u.createdAt)));
        var fx = m.root.querySelector('#ma-extra-facts');
        if (facts) { fx.outerHTML = facts; } else if (fx) fx.remove();
        var extra = '';
        if ((u.interests || []).length) extra += '<h4>Interests</h4><div class="chips">' + u.interests.map(function (s) { return '<span class="chip">' + esc(s) + '</span>'; }).join('') + '</div>';
        if ((hs.byCategory || []).length) {
          extra += '<h4 class="mt-4">Hours by category</h4><ul class="ma-cat plain">' + hs.byCategory.map(function (c) {
            return '<li><span>' + esc(c.name) + '</span><strong>' + esc(num(c.hours)) + ' h</strong></li>';
          }).join('') + '</ul>';
        }
        if (extra) { var ex = m.root.querySelector('#ma-extra'); ex.innerHTML = extra; ex.hidden = false; }
      }).catch(function () { /* the brief profile above is enough */ });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Hours modal                                                         */
  /* ------------------------------------------------------------------ */
  function openHours(app, record) {
    var name = (app.volunteer && app.volunteer.fullName) || 'volunteer';
    var today = utcDay(new Date());
    var minDay = utcDay(opp.startDate) - DAY;
    var maxDay = Math.min(utcDay(opp.endDate) + DAY, today);
    var tooEarly = minDay > today;
    var defDay = record ? dayStr(utcDay(record.date)) : dayStr(Math.max(minDay, Math.min(utcDay(opp.startDate), today)));
    var att = record ? record.attendanceStatus : 'present';
    var m = ui.openModal({
      title: (record ? 'Edit hours for ' : 'Record hours for ') + name,
      html: '<form id="hours-form" novalidate>' +
        (tooEarly ? '<div class="alert alert-warning mb-4">' + icon('info') + '<div>This opportunity has not started yet. Hours can be recorded from ' + esc(fmtDay(minDay)) + '.</div></div>' : '') +
        '<div class="field-row"><div class="field"><label for="h-date">Date <span class="req" aria-hidden="true">*</span></label>' +
        '<input class="input" id="h-date" name="date" type="date" min="' + dayStr(minDay) + '" max="' + dayStr(Math.max(minDay, maxDay)) + '" value="' + defDay + '"><div class="hint">Within the opportunity dates (1 day tolerance), not in the future.</div></div>' +
        '<div class="field"><label for="h-hours">Hours <span class="req" aria-hidden="true">*</span></label>' +
        '<input class="input" id="h-hours" name="hours" type="number" min="0" max="24" step="0.5" inputmode="decimal" value="' + (record ? esc(record.hours) : '') + '" data-autofocus></div></div>' +
        '<div class="field"><label for="h-att">Attendance</label><select class="select" id="h-att" name="attendanceStatus">' +
        ['present', 'late', 'absent', 'excused'].map(function (k) { return '<option value="' + k + '"' + (k === att ? ' selected' : '') + '>' + k.charAt(0).toUpperCase() + k.slice(1) + '</option>'; }).join('') +
        '</select><div class="hint" id="h-att-hint">Only present and late count towards total hours.</div></div>' +
        '<div class="field"><label for="h-notes">Notes <span class="muted">(optional)</span></label>' +
        '<textarea class="textarea" id="h-notes" name="notes" rows="3" maxlength="500" placeholder="What did they work on?">' + (record && record.notes ? esc(record.notes) : '') + '</textarea></div>' +
        '<div class="alert alert-danger" id="h-error" role="alert" hidden></div>' +
        '<div class="modal__actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button>' +
        '<button type="submit" class="btn btn-primary" id="h-submit"' + (tooEarly ? ' disabled' : '') + '>' + (record ? 'Save changes' : 'Record hours') + '</button></div></form>'
    });
    var form = m.root.querySelector('#hours-form'), f = form.elements, err = m.root.querySelector('#h-error');
    function syncAttendance() {
      var counted = COUNTED.indexOf(f.attendanceStatus.value) >= 0;
      f.hours.disabled = !counted;
      if (!counted) f.hours.value = '0';
      else if (f.hours.value === '0') f.hours.value = '';
    }
    f.attendanceStatus.addEventListener('change', syncAttendance);
    if (COUNTED.indexOf(att) < 0) { f.hours.disabled = true; f.hours.value = '0'; }
    m.root.querySelector('[data-close]').addEventListener('click', function () { m.close(false); });
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      ui.setAlert(err, '');
      var ok = ui.validateForm(form, {
        date: {
          label: 'Date', required: 'Choose the date.',
          custom: function (v) {
            if (!v) return;
            var t = Date.parse(v + 'T00:00:00Z');
            if (isNaN(t)) return 'Enter a valid date.';
            if (t > today) return 'Date cannot be in the future.';
            if (t < minDay || t > utcDay(opp.endDate) + DAY) return 'Date must be within the opportunity dates (1 day tolerance).';
          }
        },
        hours: {
          label: 'Hours', min: 0, max: 24,
          custom: function (v) {
            var counted = COUNTED.indexOf(f.attendanceStatus.value) >= 0;
            if (counted && (v === '' || !(Number(v) > 0))) return 'Enter more than 0 hours for present or late attendance.';
            if (counted && Number(v) > 24) return 'Hours cannot exceed 24 per day.';
          }
        },
        notes: { label: 'Notes', maxLength: 500 }
      });
      if (!ok) return;
      var btn = m.root.querySelector('#h-submit');
      ui.setLoading(btn, true);
      var counted = COUNTED.indexOf(f.attendanceStatus.value) >= 0;
      var body = { date: f.date.value, hours: counted ? Number(f.hours.value) : 0, attendanceStatus: f.attendanceStatus.value, notes: f.notes.value.trim() };
      try {
        var saved;
        if (record) {
          saved = await VH.api.put('/hours/' + enc(record._id), body);
          hours = hours.map(function (h) { return String(h._id) === String(saved._id) ? Object.assign({}, h, saved) : h; });
        } else {
          saved = await VH.api.post('/hours', Object.assign({ applicationId: app._id }, body));
          hours.push(saved);
        }
        expanded[app._id] = true;
        m.close(true);
        ui.toast(record ? 'Hours updated.' : 'Hours recorded. ' + name + ' has been notified.', 'success');
        renderList();
      } catch (ex) {
        ui.setLoading(btn, false);
        if (ex.code === 'VALIDATION_ERROR') {
          var left = ui.applyServerErrors(form, ex.details);
          ui.setAlert(err, left.length ? left.join(' ') : '');
        } else if (ex.status === 409) {
          ui.setAlert(err, ex.message || 'Hours are already recorded for this date.');
        } else ui.setAlert(err, ex.message || 'Could not save the hours.');
      }
    });
  }

  async function deleteHours(id, appId) {
    var ok = await ui.confirm({ title: 'Delete this hours entry?', message: 'The volunteer\'s total hours will be recalculated. This cannot be undone.', confirmText: 'Delete entry', danger: true });
    if (!ok) return;
    try {
      await VH.api.del('/hours/' + enc(id));
      hours = hours.filter(function (h) { return String(h._id) !== String(id); });
      expanded[appId] = true;
      ui.toast('Hours entry deleted.', 'success');
      renderList();
    } catch (err) {
      ui.toast(err.message || 'Could not delete the entry.', 'error');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Announcement modal                                                  */
  /* ------------------------------------------------------------------ */
  function openAnnouncement() {
    var accepted = counts().accepted;
    var m = ui.openModal({
      title: 'Send announcement',
      html: '<form id="ann-form" novalidate><p class="modal__text">' + (accepted
        ? 'This message goes to the ' + accepted + (accepted === 1 ? ' accepted volunteer' : ' accepted volunteers') + ' of <strong>' + esc(opp.title) + '</strong> as a notification.'
        : 'Announcements are sent to accepted volunteers. Nobody has been accepted for this opportunity yet.') + '</p>' +
        '<div class="field"><label for="a-title">Title <span class="req" aria-hidden="true">*</span></label>' +
        '<input class="input" id="a-title" name="title" type="text" maxlength="150" data-autofocus placeholder="e.g. Meeting point changed"></div>' +
        '<div class="field"><label for="a-msg">Message <span class="req" aria-hidden="true">*</span></label>' +
        '<textarea class="textarea" id="a-msg" name="message" rows="5" maxlength="1000" placeholder="Share what volunteers need to know."></textarea>' +
        '<div class="counter" id="a-counter">0 / 1000</div></div>' +
        '<div class="alert alert-danger" id="a-error" role="alert" hidden></div>' +
        '<div class="modal__actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button>' +
        '<button type="submit" class="btn btn-primary" id="a-submit"' + (accepted ? '' : ' disabled') + '>Send announcement</button></div></form>'
    });
    var form = m.root.querySelector('#ann-form'), err = m.root.querySelector('#a-error');
    form.elements.message.addEventListener('input', function () {
      m.root.querySelector('#a-counter').textContent = form.elements.message.value.length + ' / 1000';
    });
    m.root.querySelector('[data-close]').addEventListener('click', function () { m.close(false); });
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      ui.setAlert(err, '');
      if (!ui.validateForm(form, {
        title: { label: 'Title', required: true, minLength: 3, maxLength: 150 },
        message: { label: 'Message', required: true, minLength: 5, maxLength: 1000 }
      })) return;
      var btn = m.root.querySelector('#a-submit');
      ui.setLoading(btn, true);
      try {
        var res = await VH.api.post('/opportunities/' + enc(opp._id) + '/announcements', { title: form.elements.title.value.trim(), message: form.elements.message.value.trim() });
        var n = res && (res.count != null ? res.count : res.notified);
        m.close(true);
        ui.toast(n ? 'Announcement sent to ' + n + (n === 1 ? ' volunteer.' : ' volunteers.') : 'Announcement saved, but there were no accepted volunteers to notify.', n ? 'success' : 'info');
      } catch (ex) {
        ui.setLoading(btn, false);
        if (ex.code === 'VALIDATION_ERROR') {
          var left = ui.applyServerErrors(form, ex.details);
          ui.setAlert(err, left.length ? left.join(' ') : '');
        } else ui.setAlert(err, ex.message || 'Could not send the announcement.');
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Events                                                              */
  /* ------------------------------------------------------------------ */
  function bind() {
    root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-act]');
      if (!b || !root.contains(b)) return;
      var act = b.getAttribute('data-act'), id = b.getAttribute('data-id'), app = id ? byId(id) : null;
      if (act === 'filter') { filter = b.getAttribute('data-filter'); syncUrl(); renderFilters(); renderList(); }
      else if (act === 'accept' && app) openDecision(app, 'accepted');
      else if (act === 'reject' && app) openDecision(app, 'rejected');
      else if (act === 'view' && app) openDetails(app);
      else if (act === 'record' && app) openHours(app);
      else if (act === 'toggle-hours' && app) { expanded[app._id] = !expanded[app._id]; renderList(); }
      else if (act === 'edit-hours') {
        var a2 = byId(b.getAttribute('data-app')), rec = hours.filter(function (h) { return String(h._id) === String(id); })[0];
        if (a2 && rec) openHours(a2, rec);
      } else if (act === 'delete-hours') deleteHours(id, b.getAttribute('data-app'));
      else if (act === 'announce') openAnnouncement();
    });
    root.addEventListener('keydown', function (e) {
      var tab = e.target.closest && e.target.closest('[role="tab"]');
      if (!tab || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
      var i = FILTERS.indexOf(tab.getAttribute('data-filter')), n = FILTERS[(i + (e.key === 'ArrowRight' ? 1 : FILTERS.length - 1)) % FILTERS.length];
      e.preventDefault();
      filter = n; syncUrl(); renderFilters(); renderList();
      var nt = root.querySelector('[data-filter="' + n + '"]'); if (nt) nt.focus();
    });
  }

  /* ------------------------------------------------------------------ */
  /* Boot                                                                */
  /* ------------------------------------------------------------------ */
  function noOpportunities() {
    ui.renderEmpty(root, {
      title: isAdmin ? 'Choose an opportunity' : 'No opportunities yet',
      message: isAdmin ? 'Open an opportunity from the admin dashboard to review its applications.' : 'Create your first opportunity and applications will show up here.',
      actionHtml: isAdmin ? '<a class="btn btn-primary" href="/admin-dashboard.html#opportunities">Go to opportunities</a>' : '<a class="btn btn-primary" href="/create-opportunity.html">' + icon('plus') + 'New opportunity</a>'
    });
  }

  async function load() {
    ui.renderSkeletonRows(root, 5);
    try {
      if (!isAdmin) {
        orgOpps = (await fetchAll('/organizations/me/opportunities')).items;
        if (!orgOpps.length && !oppId) { noOpportunities(); return; }
        if (!oppId) {
          var withPending = orgOpps.filter(function (o) { return o.applicationCounts && o.applicationCounts.pending > 0; })[0];
          oppId = (withPending || orgOpps[0])._id;
        } else if (!orgOpps.some(function (o) { return String(o._id) === String(oppId); })) {
          // Not in our list (or beyond the first pages): still try, the API enforces ownership.
          orgOpps.unshift({ _id: oppId, title: 'Selected opportunity', status: 'open', applicationCounts: {} });
        }
      } else if (!oppId) { noOpportunities(); return; }
      renderShell();
      await loadOpportunity();
      var sel = document.getElementById('ma-select');
      if (sel && opp) {
        var cur = orgOpps.filter(function (o) { return String(o._id) === String(oppId); })[0];
        if (cur && cur.title === 'Selected opportunity') { cur.title = opp.title; cur.status = opp.status; refreshSelector(); }
      }
    } catch (err) {
      ui.renderError(root, err, load);
    }
  }

  (async function init() {
    await VH.ready;
    root = document.getElementById('page-root');
    var res = await VH.auth.requireUser({ roles: ['organization', 'admin'] });
    user = res.user;
    isAdmin = user.role === 'admin';
    ui.renderSidebar(isAdmin ? 'applications' : 'applications');
    var st = ui.qs('status');
    if (FILTERS.indexOf(st) >= 0) filter = st;
    oppId = ui.qs('opportunity');
    bind();
    load();
  })();
})();
