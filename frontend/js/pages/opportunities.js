/* VolunteerHub - pages/opportunities.js: browse + filter. All state lives in the URL query string. */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml;

  var LIMIT = 12;
  var DEFAULTS = { q: '', category: '', city: '', dateFrom: '', dateTo: '', skills: '', remote: '', sort: 'soonest', page: 1 };
  var state = Object.assign({}, DEFAULTS);
  var categories = [];
  var cities = [];
  var customDates = false; // user picked "Custom range" in the Date select
  var reqId = 0;
  var el = {};

  /* ---- Helpers ---- */
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  /** "This week" = today until Sunday; "This month" = today until the last day of the month. */
  function presetRange(name) {
    var now = new Date();
    if (name === 'week') {
      var end = new Date(now);
      end.setDate(now.getDate() + ((7 - now.getDay()) % 7));
      return { from: ymd(now), to: ymd(end) };
    }
    if (name === 'month') return { from: ymd(now), to: ymd(new Date(now.getFullYear(), now.getMonth() + 1, 0)) };
    return null;
  }
  function dateMode() {
    if (!state.dateFrom && !state.dateTo) return customDates ? 'custom' : '';
    var w = presetRange('week'), m = presetRange('month');
    if (w && state.dateFrom === w.from && state.dateTo === w.to) return 'week';
    if (m && state.dateFrom === m.from && state.dateTo === m.to) return 'month';
    return 'custom';
  }
  function selectedCats() { return state.category ? state.category.split(',').filter(Boolean) : []; }
  function catByKey(k) { return categories.filter(function (x) { return x.slug === k || x._id === k; })[0]; }

  /* ---- URL <-> state ---- */
  function readUrl() {
    var p = new URLSearchParams(window.location.search);
    state = Object.assign({}, DEFAULTS);
    ['q', 'category', 'city', 'dateFrom', 'dateTo', 'skills'].forEach(function (k) { state[k] = (p.get(k) || '').trim(); });
    state.remote = p.get('remote') === 'true' ? 'true' : '';
    var sort = p.get('sort');
    state.sort = ['soonest', 'newest', 'spots'].indexOf(sort) >= 0 ? sort : 'soonest';
    state.page = Math.max(1, parseInt(p.get('page'), 10) || 1);
  }

  function writeUrl(push) {
    var p = new URLSearchParams();
    Object.keys(DEFAULTS).forEach(function (k) {
      if (String(state[k]) !== String(DEFAULTS[k]) && state[k] !== '') p.set(k, state[k]);
    });
    var url = window.location.pathname + (p.toString() ? '?' + p.toString() : '');
    if (url === window.location.pathname + window.location.search) return;
    window.history[push ? 'pushState' : 'replaceState'](null, '', url);
  }

  /* ---- State -> form ---- */
  function ensureCityOption(select, city) {
    if (city && !Array.prototype.some.call(select.options, function (o) { return o.value.toLowerCase() === city.toLowerCase(); })) {
      var o = document.createElement('option');
      o.value = city; o.textContent = city;
      select.appendChild(o);
    }
  }

  function syncForm() {
    el.q.value = state.q;
    [el.city, el.city2].forEach(function (s) {
      ensureCityOption(s, state.city);
      var match = Array.prototype.filter.call(s.options, function (o) { return o.value.toLowerCase() === state.city.toLowerCase(); })[0];
      s.value = match ? match.value : '';
    });
    var sel = selectedCats();
    el.cats.querySelectorAll('input[type="checkbox"]').forEach(function (cb) { cb.checked = sel.indexOf(cb.value) >= 0; });
    var multi = el.category.querySelector('option[data-multi]');
    if (multi) multi.remove();
    if (sel.length > 1) {
      var o = document.createElement('option');
      o.value = '__multi'; o.setAttribute('data-multi', ''); o.textContent = sel.length + ' categories';
      el.category.appendChild(o);
      el.category.value = '__multi';
    } else {
      el.category.value = sel[0] || '';
    }
    var mode = dateMode();
    el.date.value = mode;
    el.dates.hidden = mode !== 'custom';
    el.from.value = state.dateFrom;
    el.to.value = state.dateTo;
    el.skills.value = state.skills;
    el.remote.checked = state.remote === 'true';
    el.sort.value = state.sort;
  }

  /* ---- Active filter chips ---- */
  function activeFilters() {
    var list = [];
    if (state.q) list.push({ key: 'q', label: 'Search: ' + state.q });
    selectedCats().forEach(function (k) {
      var c = catByKey(k);
      list.push({ key: 'cat:' + k, label: c ? c.name : 'Category: ' + k });
    });
    if (state.city) list.push({ key: 'city', label: 'Location: ' + state.city });
    if (state.dateFrom) list.push({ key: 'dateFrom', label: 'From ' + ui.formatDate(state.dateFrom + 'T00:00:00') });
    if (state.dateTo) list.push({ key: 'dateTo', label: 'Until ' + ui.formatDate(state.dateTo + 'T00:00:00') });
    if (state.skills) list.push({ key: 'skills', label: 'Skills: ' + state.skills });
    if (state.remote) list.push({ key: 'remote', label: 'Remote only' });
    return list;
  }

  function renderChips() {
    var list = activeFilters();
    el.active.innerHTML = list.map(function (f) {
      return '<span class="chip chip-removable">' + esc(f.label) +
        '<button type="button" data-remove="' + esc(f.key) + '" aria-label="Remove filter: ' + esc(f.label) + '">' + ui.icon('x') + '</button></span>';
    }).join('');
    // The badge counts the filters inside the panel (not the keyword).
    var n = list.filter(function (f) { return f.key !== 'q'; }).length;
    el.filtersCount.textContent = n;
    el.filtersCount.hidden = n === 0;
    el.clear.disabled = list.length === 0;
  }

  /* ---- Data ---- */
  async function load() {
    var my = ++reqId;
    renderChips();
    ui.renderSkeletonCards(el.results, 6);
    el.pagination.innerHTML = '';
    el.count.textContent = 'Loading…';
    try {
      var data = await VH.api.get('/opportunities', {
        q: state.q, category: state.category, city: state.city, dateFrom: state.dateFrom, dateTo: state.dateTo,
        skills: state.skills, remote: state.remote, sort: state.sort, page: state.page, limit: LIMIT
      });
      if (my !== reqId) return;
      var items = (data && data.items) || [];
      var total = (data && data.total) || 0;
      el.results.removeAttribute('aria-busy');
      el.count.textContent = total === 0 ? 'No opportunities found' : total + (total === 1 ? ' opportunity' : ' opportunities') + (data.totalPages > 1 ? ' · page ' + data.page + ' of ' + data.totalPages : '');
      if (!items.length) {
        var hasFilters = activeFilters().length > 0;
        ui.renderEmpty(el.results, {
          title: hasFilters ? 'No matches for those filters' : 'No open opportunities yet',
          message: hasFilters ? 'Try a different keyword, widen the dates or clear some filters.' : 'New opportunities are added all the time. Check back soon.',
          actionHtml: hasFilters ? '<button type="button" class="btn btn-primary" data-clear-all>Clear filters</button>' : ''
        });
        var b = el.results.querySelector('[data-clear-all]');
        if (b) b.addEventListener('click', clearAll);
        return;
      }
      el.results.innerHTML = items.map(ui.opportunityCard).join('');
      ui.renderPagination(el.pagination, { page: data.page, totalPages: data.totalPages }, function (n) {
        state.page = n;
        writeUrl(true);
        load();
        document.getElementById('results-count').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    } catch (err) {
      if (my !== reqId) return;
      el.count.textContent = '';
      ui.renderError(el.results, err, load);
    }
  }

  /* ---- Handlers ---- */
  function commit(push) {
    state.page = 1;
    syncForm();
    writeUrl(push);
    load();
  }

  function onCatsChange() {
    var picked = [];
    el.cats.querySelectorAll('input[type="checkbox"]:checked').forEach(function (cb) { picked.push(cb.value); });
    state.category = picked.join(',');
    commit(true);
  }

  function onDateChange() {
    var mode = el.date.value;
    customDates = mode === 'custom';
    if (mode === 'week' || mode === 'month') {
      var r = presetRange(mode);
      state.dateFrom = r.from; state.dateTo = r.to;
    } else if (mode === '') {
      state.dateFrom = ''; state.dateTo = '';
    }
    commit(true);
  }

  function clearAll() {
    var sort = state.sort;
    state = Object.assign({}, DEFAULTS, { sort: sort });
    customDates = false;
    commit(true);
  }

  function setDrawer(open) {
    el.panel.classList.toggle('is-open', open);
    el.scrim.hidden = !open;
    el.toggle.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('menu-open', open);
    if (open) el.close.focus(); else if (document.activeElement && el.panel.contains(document.activeElement)) el.toggle.focus();
  }

  async function loadCategories() {
    try {
      var cats = await VH.api.get('/categories');
      categories = Array.isArray(cats) ? cats : (cats && cats.items) || [];
      el.category.innerHTML = '<option value="">All Categories</option>' + categories.map(function (c) {
        return '<option value="' + esc(c.slug) + '">' + esc(c.name) + '</option>';
      }).join('');
      el.cats.innerHTML = categories.map(function (c) {
        return '<label class="check"><input type="checkbox" value="' + esc(c.slug) + '"><span>' + esc(c.name) + '<b>' + (Number(c.opportunityCount) || 0) + '</b></span></label>';
      }).join('');
      // Old links may carry category ids: normalise to slugs.
      state.category = selectedCats().map(function (k) { var c = catByKey(k); return c ? c.slug : k; }).join(',');
    } catch (e) {
      el.cats.innerHTML = '<p class="small muted">Categories are unavailable right now.</p>';
    }
  }

  async function loadCities() {
    try {
      var list = await VH.api.get('/opportunities/cities');
      cities = Array.isArray(list) ? list : [];
      var opts = cities.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('');
      el.city.innerHTML = '<option value="">Location</option>' + opts;
      el.city2.innerHTML = '<option value="">Any Location</option>' + opts;
    } catch (e) { /* the page works without the city list */ }
  }

  (async function init() {
    await VH.ready;
    var ids = { q: 'f-q', category: 'f-category', city: 'f-city', city2: 'f-city2', date: 'f-date', dates: 'f-dates', from: 'f-from', to: 'f-to', skills: 'f-skills', remote: 'f-remote', sort: 'f-sort', cats: 'f-cats',
      results: 'results', active: 'active-filters', count: 'results-count', pagination: 'pagination', clear: 'filters-clear', filtersCount: 'filters-count',
      panel: 'filters-panel', scrim: 'filters-scrim', toggle: 'filters-toggle', close: 'filters-close', apply: 'filters-apply' };
    Object.keys(ids).forEach(function (k) { el[k] = document.getElementById(ids[k]); });

    readUrl();
    syncForm();

    // Arriving from the navbar search icon: put the cursor in the keyword field.
    var focusSearch = new URLSearchParams(window.location.search).get('focus') === 'search';

    el.toggle.addEventListener('click', function () { setDrawer(!el.panel.classList.contains('is-open')); });
    el.close.addEventListener('click', function () { setDrawer(false); });
    el.apply.addEventListener('click', function () { setDrawer(false); });
    el.scrim.addEventListener('click', function () { setDrawer(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && el.panel.classList.contains('is-open')) setDrawer(false); });

    var typing = ui.debounce(function () { state.q = el.q.value.trim(); commit(false); }, 350);
    el.q.addEventListener('input', typing);
    document.getElementById('search-form').addEventListener('submit', function (e) {
      e.preventDefault();
      state.q = el.q.value.trim();
      commit(true);
    });
    el.category.addEventListener('change', function () {
      if (el.category.value === '__multi') return;
      state.category = el.category.value;
      commit(true);
    });
    [el.city, el.city2].forEach(function (s) { s.addEventListener('change', function () { state.city = s.value; commit(true); }); });
    el.cats.addEventListener('change', onCatsChange);
    el.date.addEventListener('change', onDateChange);
    [el.from, el.to].forEach(function (i) { i.addEventListener('change', function () { state.dateFrom = el.from.value; state.dateTo = el.to.value; commit(true); }); });
    var skillsTyping = ui.debounce(function () {
      state.skills = el.skills.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean).join(',');
      state.page = 1; writeUrl(false); renderChips(); load();
    }, 400);
    el.skills.addEventListener('input', skillsTyping);
    el.remote.addEventListener('change', function () { state.remote = el.remote.checked ? 'true' : ''; commit(true); });
    el.sort.addEventListener('change', function () { state.sort = el.sort.value; commit(true); });
    el.clear.addEventListener('click', clearAll);
    document.getElementById('filters-form').addEventListener('submit', function (e) { e.preventDefault(); });

    el.active.addEventListener('click', function (e) {
      var b = e.target.closest('[data-remove]');
      if (!b) return;
      var k = b.getAttribute('data-remove');
      if (k.indexOf('cat:') === 0) {
        var drop = k.slice(4);
        state.category = selectedCats().filter(function (x) { return x !== drop; }).join(',');
      } else {
        state[k] = DEFAULTS[k];
        if (k === 'dateFrom' || k === 'dateTo') customDates = false;
      }
      commit(true);
    });

    window.addEventListener('popstate', function () { readUrl(); syncForm(); load(); });

    await Promise.all([loadCategories(), loadCities()]);
    syncForm();
    load();
    if (focusSearch) {
      el.q.focus();
      var p = new URLSearchParams(window.location.search); p.delete('focus');
      window.history.replaceState(null, '', window.location.pathname + (p.toString() ? '?' + p.toString() : ''));
    }
  })();
})();
