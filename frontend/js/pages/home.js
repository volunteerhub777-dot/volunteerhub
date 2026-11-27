/* VolunteerHub - pages/home.js: hero search, live stats, categories, featured opportunities, tabs. */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml;

  /* Line icon per category slug (falls back to a leaf) */
  var CAT_ICONS = {
    environment: 'leaf',
    education: 'graduation',
    'health-care': 'heart-pulse',
    'animal-welfare': 'paw',
    'community-development': 'users',
    'elderly-support': 'hand-heart',
    'disaster-relief': 'lifebuoy',
    'arts-culture': 'palette'
  };

  /* Order the cards the way the design shows them (unknown categories go last). */
  var CAT_ORDER = ['environment', 'health-care', 'education', 'community-development', 'elderly-support', 'animal-welfare', 'disaster-relief', 'arts-culture'];
  function catRank(c) { var i = CAT_ORDER.indexOf(c.slug); return i < 0 ? 99 : i; }

  /* ---- Hero search -> opportunities.html?q= ---- */
  function initSearch() {
    var form = document.getElementById('hero-search');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var q = form.elements.q.value.trim();
      window.location.href = '/opportunities.html' + (q ? '?q=' + encodeURIComponent(q) : '');
    });
  }

  /* ---- Live stats with count-up (starts when visible) ---- */
  function whenVisible(el, fn) {
    if (!el) return;
    if (!('IntersectionObserver' in window)) { fn(); return; }
    var io = new IntersectionObserver(function (entries) {
      if (entries.some(function (en) { return en.isIntersecting; })) { io.disconnect(); fn(); }
    }, { threshold: 0.25 });
    io.observe(el);
  }

  async function loadStats() {
    var strip = document.getElementById('stats-strip');
    var impact = document.getElementById('impact-hours');
    try {
      var s = await VH.api.get('/stats/public');
      whenVisible(strip, function () {
        strip.querySelectorAll('[data-stat]').forEach(function (el) { ui.countUp(el, s[el.getAttribute('data-stat')]); });
      });
      whenVisible(impact, function () { ui.countUp(impact, s.hours); });
    } catch (e) {
      document.querySelectorAll('[data-stat]').forEach(function (el) { el.textContent = '–'; });
    }
  }

  /* ---- Categories ---- */
  async function loadCategories() {
    var grid = document.getElementById('categories-grid');
    grid.innerHTML = new Array(8 + 1).join('<div class="cat-card cat-card--skeleton skeleton" aria-hidden="true"></div>');
    try {
      var cats = await VH.api.get('/categories');
      var list = Array.isArray(cats) ? cats : (cats && cats.items) || [];
      if (!list.length) {
        ui.renderEmpty(grid, { title: 'No categories yet', message: 'Categories will appear here as soon as they are created.' });
        return;
      }
      list = list.slice().sort(function (a, b) { return catRank(a) - catRank(b); });
      grid.innerHTML = list.map(function (c) {
        var n = Number(c.opportunityCount) || 0;
        return '<a class="cat-card" href="/opportunities.html?category=' + encodeURIComponent(c.slug) + '">' +
          '<span class="cat-card__icon" aria-hidden="true">' + ui.icon(CAT_ICONS[c.slug] || 'leaf', 'icon') + '</span>' +
          '<span class="cat-card__name">' + esc(c.name) + '</span>' +
          (c.description ? '<span class="cat-card__desc">' + esc(c.description) + '</span>' : '') +
          '<span class="cat-card__count">' + (n === 1 ? '1 open opportunity' : n + ' open opportunities') + '</span></a>';
      }).join('');
    } catch (err) {
      ui.renderError(grid, err, loadCategories);
    }
  }

  /* ---- Featured opportunities (fallback: soonest) ---- */
  async function loadFeatured() {
    var grid = document.getElementById('featured-grid');
    ui.renderSkeletonCards(grid, 6);
    try {
      var data = await VH.api.get('/opportunities', { featured: 'true', limit: 6 });
      var items = (data && data.items) || [];
      if (items.length < 6) {
        // Top up with the soonest open opportunities so the grid is never ragged.
        var more = await VH.api.get('/opportunities', { sort: 'soonest', limit: 12 });
        var seen = {};
        items.forEach(function (o) { seen[o._id] = true; });
        ((more && more.items) || []).forEach(function (o) { if (items.length < 6 && !seen[o._id]) { items.push(o); seen[o._id] = true; } });
        if (!data.items || !data.items.length) document.getElementById('featured-sub').textContent = 'The soonest opportunities that are open for applications.';
      }
      grid.removeAttribute('aria-busy');
      if (!items.length) {
        ui.renderEmpty(grid, {
          title: 'No open opportunities right now',
          message: 'Check back soon, or register your organization to post the first one.',
          actionHtml: '<a class="btn btn-primary" href="/register.html?type=organization">Register your organization</a>'
        });
        return;
      }
      grid.innerHTML = items.map(ui.opportunityCard).join('');
    } catch (err) {
      ui.renderError(grid, err, loadFeatured);
    }
  }

  (async function init() {
    await VH.ready;
    initSearch();
    ui.initTabs(document.getElementById('how-tabs'));
    loadStats();
    loadCategories();
    loadFeatured();
  })();
})();
