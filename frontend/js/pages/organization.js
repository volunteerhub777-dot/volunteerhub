/* VolunteerHub - pages/organization.js: public organization profile (?id=). */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml, icon = ui.icon;
  var root;

  function contactRows(o) {
    var c = o.contact || {}, loc = o.location || {};
    var place = [loc.address, loc.city, loc.country].filter(Boolean).join(', ');
    var site = ui.safeUrl(c.website || o.website);
    var rows = '';
    if (place) rows += '<li>' + icon('pin') + '<span>' + esc(place) + '</span></li>';
    if (c.email) rows += '<li>' + icon('mail') + '<a href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a></li>';
    if (c.phone) rows += '<li>' + icon('phone') + '<span>' + esc(c.phone) + '</span></li>';
    if (site) rows += '<li>' + icon('globe') + '<a href="' + esc(site) + '" target="_blank" rel="noopener noreferrer">' + esc(site.replace(/^https?:\/\//, '')) + '</a></li>';
    return rows;
  }

  function render(data) {
    var org = data.organization || data;
    var opps = data.opportunities || org.opportunities || [];
    document.title = (org.name || 'Organization') + ' - VolunteerHub';
    var loc = org.location || {};
    var where = [loc.city, loc.country].filter(Boolean).join(', ');
    var rows = contactRows(org);
    var focus = (org.focusAreas || []).filter(function (f) { return f && f.name; })
      .map(function (f) { return '<span class="chip chip-green">' + esc((f.icon ? f.icon + ' ' : '') + f.name) + '</span>'; }).join('');

    var firstFocus = (org.focusAreas || []).filter(function (f) { return f && f.slug; })[0];
    var cover = VH.images ? (firstFocus ? VH.images.forCategory(firstFocus.slug, org._id, 1400) : VH.images.about) : '';
    root.innerHTML =
      '<div class="org-cover" aria-hidden="true">' + (cover ? '<img src="' + esc(cover) + '" alt="" decoding="async">' : '') + '</div>' +
      '<section class="org-hero"><div class="container org-hero__inner">' +
      ui.avatar({ name: org.name, logoUrl: org.logoUrl }, { size: 'xl', square: true }).replace('class="avatar ', 'class="avatar org-hero__logo ') +
      '<div class="org-hero__text">' +
            '<h1>' + esc(org.name) + (org.verificationStatus === 'verified' ? ' <span class="badge badge-verified no-dot org-hero__badge">' + icon('shield') + 'Verified</span>' : '') + '</h1>' +
      (org.mission ? '<p class="lead">' + esc(org.mission) + '</p>' : '') +
      (where ? '<p class="org-hero__where">' + icon('pin') + '<span>' + esc(where) + '</span></p>' : '') +
      '</div></div></section>' +

      '<div class="container org-layout"><div>' +
      '<section class="details__block"><h2>About us</h2>' +
      (org.description ? '<div class="pre-line details__desc">' + esc(org.description) + '</div>' : '<p class="muted">This organization has not added a description yet.</p>') +
      (focus ? '<div class="chips mt-4">' + focus + '</div>' : '') + '</section>' +
      '<section class="details__block"><div class="section-head section-head--tight"><h2>Open opportunities</h2><span class="muted small">' + opps.length + ' open</span></div>' +
      '<div class="grid grid-cards" id="org-opps"></div></section>' +
      '</div>' +
      '<aside><div class="card card-pad"><h2 class="org-side__title">Get in touch</h2>' +
      (rows ? '<ul class="contact-list">' + rows + '</ul>' : '<p class="small muted">No public contact details yet.</p>') + '</div></aside></div>';

    var grid = document.getElementById('org-opps');
    if (!opps.length) {
      ui.renderEmpty(grid, { title: 'No open opportunities right now', message: 'Check back soon, new opportunities are posted regularly.', actionHtml: '<a class="btn btn-secondary" href="/opportunities.html">Browse other opportunities</a>' });
    } else {
      opps.forEach(function (o) { if (!o.organization || typeof o.organization === 'string') o.organization = org; });
      grid.innerHTML = opps.map(ui.opportunityCard).join('');
    }
  }

  async function load() {
    var id = ui.qs('id');
    if (!id) {
      ui.renderEmpty(root, { title: 'No organization selected', message: 'Find organizations through the opportunities they post.', actionHtml: '<a class="btn btn-primary" href="/opportunities.html">Browse opportunities</a>' });
      root.firstElementChild.classList.add('details__state');
      return;
    }
    root.innerHTML = '<div class="container details__loading"><div class="skeleton sk-title"></div><div class="skeleton sk-line w-60"></div><div class="skeleton sk-line w-80"></div></div>';
    try {
      render(await VH.api.get('/organizations/' + encodeURIComponent(id)));
    } catch (err) {
      if (err.status === 404) {
        ui.renderEmpty(root, { title: 'Organization not found', message: 'It may have been removed or the link is incorrect.', actionHtml: '<a class="btn btn-primary" href="/opportunities.html">Browse opportunities</a>' });
      } else ui.renderError(root, err, load);
      root.firstElementChild.classList.add('details__state');
    }
  }

  (async function init() {
    await VH.ready;
    root = document.getElementById('org-root');
    load();
  })();
})();
