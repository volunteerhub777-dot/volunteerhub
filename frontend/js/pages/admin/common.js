/* ==========================================================================
   VolunteerHub - pages/admin/common.js
   Shared building blocks for the admin dashboard sections (VH.admin).

   VH.admin.register(key, { title, mount(root, ctx), unmount? })
   VH.admin.ctx.user                      the signed-in admin (set by admin-dashboard.js)
   VH.admin.header(title, subtitle, actionsHtml) -> html
   VH.admin.toolbar(cfg) / bindToolbar(root, cfg, state, onChange)
   VH.admin.dataList({ host, columns, fetch(page), renderRow(item) | renderList(items), ... })
        -> { load(page, quiet), reload(), page() }
   VH.admin.td(label, html, cls) -> '<td>' with a data-label for the stacked mobile layout
   VH.admin.run(btn, fn)                  busy state + error toast around an async action
   Badges: roleBadge(role), categoryPill(cat)
   All dynamic text goes through VH.ui.escapeHtml.
   ========================================================================== */
(function () {
  'use strict';

  var VH = (window.VH = window.VH || {});
  var ui = VH.ui;
  var esc = ui.escapeHtml;
  var admin = (VH.admin = VH.admin || {});

  admin.sections = {};
  admin.ctx = { user: null };

  admin.register = function (key, def) {
    def.key = key;
    admin.sections[key] = def;
  };

  /* ---------- small helpers ---------- */
  admin.id = function (o) { return String((o && (o._id || o.id)) || ''); };
  admin.num = function (n, digits) {
    return (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: digits || 0 });
  };
  admin.errMsg = function (err) { return (err && err.message) || 'Something went wrong. Please try again.'; };
  admin.isSelf = function (id) {
    var me = admin.ctx.user;
    return !!me && String(id) === admin.id(me);
  };
  admin.hex = function (c, fallback) {
    return /^#[0-9a-f]{6}$/i.test(c || '') ? c : (fallback || '#15803d');
  };

  admin.header = function (title, subtitle, actionsHtml) {
    // The page title lives in the dashboard top bar (VH.dash); fall back to an h1 if that module is missing.
    if (VH.dash) VH.dash.setTitle(title);
    return '<header class="dash-header"><div>' + (VH.dash ? '' : '<h1 id="admin-title" tabindex="-1">' + esc(title) + '</h1>') +
      (subtitle ? '<p class="dash-lead">' + esc(subtitle) + '</p>' : '') + '</div>' +
      (actionsHtml ? '<div class="admin-header__actions">' + actionsHtml + '</div>' : '') + '</header>';
  };

  admin.td = function (label, html, cls) {
    return '<td data-label="' + esc(label) + '"' + (cls ? ' class="' + cls + '"' : '') + '>' + html + '</td>';
  };

  admin.roleBadge = function (role) {
    var r = String(role || 'volunteer').replace(/[^a-z_-]/g, '');
    return '<span class="badge badge-role badge-' + r + '">' + esc(r.charAt(0).toUpperCase() + r.slice(1)) + '</span>';
  };

  admin.categoryPill = function (cat) {
    if (!cat || !cat.name) return '<span class="muted">Uncategorized</span>';
    return '<span class="admin-cat-pill" data-cat-color="' + esc(admin.hex(cat.color)) + '">' +
      (cat.icon ? '<span aria-hidden="true">' + esc(cat.icon) + '</span>' : '') + '<span>' + esc(cat.name) + '</span></span>';
  };

  admin.orgMark = function (org, size) {
    return ui.avatar({ name: (org && org.name) || '', logoUrl: org && org.logoUrl }, { size: size, square: true });
  };

  /* ---------- busy wrapper ---------- */
  /** Runs fn while `el` shows its busy state; failures become an error toast. Resolves to fn's value or undefined. */
  admin.run = async function (el, fn) {
    if (el) { if (el.tagName === 'BUTTON') ui.setLoading(el, true); else el.disabled = true; }
    try {
      return await fn();
    } catch (err) {
      ui.toast(admin.errMsg(err), 'error');
      return undefined;
    } finally {
      if (el) { if (el.tagName === 'BUTTON') ui.setLoading(el, false); else el.disabled = false; }
    }
  };

  /* ---------- toolbar (search + filters) ---------- */
  /**
   * cfg = { search: { id, key?, label, placeholder }, filters: [{ id, key, label, options: [[value, text], ...] }] }
   */
  admin.toolbar = function (cfg) {
    var html = '<div class="admin-toolbar" role="search">';
    if (cfg.search) {
      html += '<div class="search-field admin-toolbar__search">' + ui.icon('search') +
        '<label class="sr-only" for="' + cfg.search.id + '">' + esc(cfg.search.label) + '</label>' +
        '<input class="input" id="' + cfg.search.id + '" type="search" autocomplete="off" maxlength="80" placeholder="' + esc(cfg.search.placeholder || '') + '"></div>';
    }
    (cfg.filters || []).forEach(function (f) {
      html += '<div class="admin-filter"><label class="sr-only" for="' + f.id + '">' + esc(f.label) + '</label>' +
        '<select class="select" id="' + f.id + '">' +
        f.options.map(function (o) { return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>'; }).join('') +
        '</select></div>';
    });
    return html + '</div>';
  };

  /** Fills the controls from `state` and keeps `state` in sync; calls onChange() (page reset to 1). */
  admin.bindToolbar = function (root, cfg, state, onChange) {
    var controls = [];
    if (cfg.search) controls.push({ el: root.querySelector('#' + cfg.search.id), key: cfg.search.key || 'q', text: true });
    (cfg.filters || []).forEach(function (f) { controls.push({ el: root.querySelector('#' + f.id), key: f.key, text: false }); });
    controls.forEach(function (c) {
      if (!c.el) return;
      c.el.value = state[c.key] || '';
      var apply = function () {
        var v = c.text ? c.el.value.trim() : c.el.value;
        if (v === state[c.key]) return;
        state[c.key] = v;
        state.page = 1;
        onChange();
      };
      c.el.addEventListener(c.text ? 'input' : 'change', c.text ? ui.debounce(apply, 350) : apply);
    });
    return {
      /** Resets every control + state key (used by "Clear filters"). */
      clear: function () {
        controls.forEach(function (c) { if (c.el) c.el.value = ''; state[c.key] = ''; });
        state.page = 1;
      }
    };
  };

  /* ---------- data list (table or custom list + pagination) ---------- */
  /**
   * o = {
   *   host, noun, caption,
   *   columns: [{ label, cls? }],
   *   fetch(page) -> Promise<{ items, page, limit, total, totalPages }>,
   *   renderRow(item) -> '<tr>...</tr>'      (table mode)
   *   renderList(items) -> html              (custom mode, e.g. the activity feed)
   *   empty() -> { title, message, filtered },  onClear()
   * }
   */
  admin.dataList = function (o) {
    var host = o.host;
    var current = { page: 1, req: 0 };
    host.innerHTML = '<p class="admin-meta" role="status" aria-live="polite"></p>' +
      '<div class="admin-list"></div><div class="admin-pager"></div>';
    var meta = host.querySelector('.admin-meta');
    var box = host.querySelector('.admin-list');
    var pager = host.querySelector('.admin-pager');

    function skeleton() {
      var rows = '';
      for (var i = 0; i < 6; i++) rows += '<div class="skeleton admin-skeleton__row"></div>';
      box.setAttribute('aria-busy', 'true');
      box.innerHTML = '<div class="admin-skeleton" aria-hidden="true">' + rows + '</div>';
    }

    function tableHtml(items) {
      var head = o.columns.map(function (c) {
        return '<th scope="col"' + (c.cls ? ' class="' + c.cls + '"' : '') + '>' + esc(c.label) + '</th>';
      }).join('');
      return '<div class="table-wrap admin-table-wrap"><table class="table admin-table">' +
        '<caption class="sr-only">' + esc(o.caption || o.noun || 'Results') + '</caption>' +
        '<thead><tr>' + head + '</tr></thead><tbody>' + items.map(o.renderRow).join('') + '</tbody></table></div>';
    }

    function scrollToTop() {
      var top = host.getBoundingClientRect().top;
      if (top < 80) window.scrollTo({ top: Math.max(0, window.scrollY + top - 130), behavior: 'smooth' });
    }

    async function load(page, quiet, scroll) {
      var my = ++current.req;
      if (page) current.page = page;
      if (!quiet) {
        skeleton();
        pager.innerHTML = '';
        meta.textContent = 'Loading…';
      }
      var data;
      try {
        data = await o.fetch(current.page);
      } catch (err) {
        if (my !== current.req || !host.isConnected) return;
        if (quiet) { ui.toast(admin.errMsg(err), 'error'); return; }
        meta.textContent = '';
        pager.innerHTML = '';
        ui.renderError(box, err, function () { load(current.page); });
        return;
      }
      if (my !== current.req || !host.isConnected) return;

      var items = (data && data.items) || [];
      if (!items.length && data && data.page > 1 && data.totalPages < data.page) {
        load(data.totalPages, quiet);
        return;
      }
      current.page = (data && data.page) || 1;
      if (!items.length) {
        meta.textContent = '';
        pager.innerHTML = '';
        var e = (o.empty && o.empty()) || {};
        ui.renderEmpty(box, {
          title: e.title || 'Nothing found',
          message: e.message || '',
          actionHtml: e.filtered && o.onClear ? '<button type="button" class="btn btn-secondary" data-clear>Clear filters</button>' : ''
        });
        var clear = box.querySelector('[data-clear]');
        if (clear) clear.addEventListener('click', function () { o.onClear(); });
        return;
      }

      box.removeAttribute('aria-busy');
      box.innerHTML = o.renderList ? o.renderList(items, data) : tableHtml(items);
      var from = (data.page - 1) * data.limit + 1;
      var to = from + items.length - 1;
      meta.textContent = 'Showing ' + admin.num(from) + '–' + admin.num(to) + ' of ' + admin.num(data.total) + ' ' + (o.noun || 'results');
      ui.renderPagination(pager, { page: data.page, totalPages: data.totalPages }, function (n) { load(n, false, true); });
      if (scroll) scrollToTop();
    }

    return {
      load: function (page) { return load(page || 1, false); },
      /** Refetch the current page without showing a skeleton (after a mutation). */
      reload: function () { return load(current.page, true); },
      page: function () { return current.page; }
    };
  };
})();
