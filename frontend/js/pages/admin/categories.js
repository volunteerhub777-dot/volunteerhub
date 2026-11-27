/* VolunteerHub - pages/admin/categories.js
   GET /admin/categories (array, incl. inactive, with opportunityCount + totalOpportunities)
   POST /categories      PUT /categories/:id      DELETE /categories/:id (409 CONFLICT -> offer to deactivate) */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui, esc = ui.escapeHtml, admin = VH.admin;

  var PRESETS = ['#15803d', '#0f766e', '#175cd3', '#6d28d9', '#be185d', '#c2410c', '#b45309', '#475569'];
  var root = null;
  var body = null;
  var items = [];

  /* ---------- rendering ---------- */
  function card(c) {
    var id = admin.id(c);
    var color = admin.hex(c.color);
    var active = c.isActive !== false;
    return '<article class="admin-cat-card' + (active ? '' : ' is-inactive') + '" data-cat-color="' + esc(color) + '" data-id="' + esc(id) + '">' +
      '<div class="admin-cat-card__top"><span class="admin-cat-card__icon" aria-hidden="true">' + esc(c.icon || '🏷️') + '</span>' +
      '<div class="admin-cat-card__title"><h3>' + esc(c.name) + '</h3><span class="cell-sub">/' + esc(c.slug || '') + '</span></div>' +
      '<label class="switch admin-cat-card__switch"><input type="checkbox" data-act="active" data-id="' + esc(id) + '"' + (active ? ' checked' : '') + ' aria-label="Category ' + esc(c.name) + ' is active">' +
      '<span class="sr-only">Active</span></label></div>' +
      '<p class="admin-cat-card__desc">' + (c.description ? esc(c.description) : '<span class="muted">No description</span>') + '</p>' +
      '<div class="admin-cat-card__meta"><span class="admin-dot" aria-hidden="true"></span><code>' + esc(color) + '</code>' +
      '<span class="admin-cat-card__counts">' + esc(admin.num(c.opportunityCount)) + ' open &middot; ' + esc(admin.num(c.totalOpportunities)) + ' total</span>' +
      (active ? '' : '<span class="badge badge-closed">Inactive</span>') + '</div>' +
      '<div class="admin-cat-card__actions">' +
      '<button type="button" class="btn btn-secondary btn-sm" data-act="edit" data-id="' + esc(id) + '">' + ui.icon('edit') + 'Edit</button>' +
      '<button type="button" class="btn btn-danger-ghost btn-sm" data-act="delete" data-id="' + esc(id) + '">' + ui.icon('trash') + 'Delete</button></div></article>';
  }

  function renderGrid() {
    if (!items.length) {
      ui.renderEmpty(body, {
        title: 'No categories yet',
        message: 'Create the first category so organizations can classify their opportunities.',
        actionHtml: '<button type="button" class="btn btn-primary" data-act="new">' + ui.icon('plus') + 'New category</button>'
      });
      return;
    }
    body.removeAttribute('aria-busy');
    var activeCount = items.filter(function (c) { return c.isActive !== false; }).length;
    body.innerHTML = '<p class="admin-meta" role="status">' + admin.num(items.length) + ' categories &middot; ' + admin.num(activeCount) + ' active</p>' +
      '<div class="admin-cat-grid">' + items.map(card).join('') + '</div>';
  }

  async function load() {
    var target = body;
    target.setAttribute('aria-busy', 'true');
    target.innerHTML = '<div class="admin-cat-grid" aria-hidden="true">' + new Array(7).join('<div class="skeleton admin-skel-card admin-skel-card--sm"></div>') + '</div>';
    try {
      var data = await VH.api.get('/admin/categories');
      if (target !== body || !target.isConnected) return;
      items = Array.isArray(data) ? data : (data && data.items) || [];
    } catch (err) {
      if (target !== body || !target.isConnected) return;
      ui.renderError(target, err, load);
      return;
    }
    renderGrid();
  }

  function find(id) { return items.filter(function (c) { return admin.id(c) === id; })[0]; }

  /* ---------- create / edit modal ---------- */
  function formHtml(c) {
    c = c || {};
    var color = admin.hex(c.color);
    return '<form id="cat-form" novalidate>' +
      '<div class="alert alert-danger" id="cat-form-error" role="alert" hidden></div>' +
      '<div class="field"><label for="cat-name">Name <span class="req" aria-hidden="true">*</span></label>' +
      '<input class="input" id="cat-name" name="name" maxlength="60" autocomplete="off" required value="' + esc(c.name || '') + '" data-autofocus></div>' +
      '<div class="field"><label for="cat-desc">Description</label>' +
      '<textarea class="textarea" id="cat-desc" name="description" rows="3" maxlength="300">' + esc(c.description || '') + '</textarea>' +
      '<div class="counter" id="cat-desc-count">0/300</div></div>' +
      '<div class="field-row"><div class="field"><label for="cat-icon">Icon</label>' +
      '<input class="input admin-emoji-input" id="cat-icon" name="icon" maxlength="16" autocomplete="off" placeholder="🌱" value="' + esc(c.icon || '') + '">' +
      '<p class="hint">One emoji, e.g. 🌳 or 📚.</p></div>' +
      '<div class="field"><label for="cat-color">Color</label><div class="admin-color">' +
      '<input class="admin-color__input" type="color" id="cat-color" name="color" value="' + esc(color) + '">' +
      '<code class="admin-color__hex" id="cat-color-hex">' + esc(color) + '</code></div>' +
      '<div class="admin-presets" role="group" aria-label="Color presets">' + PRESETS.map(function (p) {
        return '<button type="button" class="admin-preset" data-preset="' + p + '" data-cat-color="' + p + '" aria-label="Use color ' + p + '"></button>';
      }).join('') + '</div></div></div>' +
      '<div class="admin-cat-preview" id="cat-preview" data-cat-color="' + esc(color) + '"><span class="admin-cat-card__icon" id="cat-preview-icon" aria-hidden="true">' + esc(c.icon || '🏷️') + '</span>' +
      '<div><strong id="cat-preview-name">' + esc(c.name || 'Category name') + '</strong><div class="cell-sub">Live preview</div></div></div>' +
      '<div class="modal__actions"><button type="button" class="btn btn-secondary" data-cancel>Cancel</button>' +
      '<button type="submit" class="btn btn-primary" id="cat-submit">' + (c._id ? 'Save changes' : 'Create category') + '</button></div></form>';
  }

  function openForm(existing) {
    var modal = ui.openModal({ title: existing ? 'Edit category' : 'New category', html: formHtml(existing) });
    var form = modal.root.querySelector('#cat-form');
    var alertBox = form.querySelector('#cat-form-error');
    var submit = form.querySelector('#cat-submit');
    var colorInput = form.elements.color;
    var preview = form.querySelector('#cat-preview');

    function syncPreview() {
      preview.setAttribute('data-cat-color', colorInput.value);
      ui.applyDynamicStyles(preview);
      form.querySelector('#cat-color-hex').textContent = colorInput.value;
      form.querySelector('#cat-preview-icon').textContent = form.elements.icon.value.trim() || '🏷️';
      form.querySelector('#cat-preview-name').textContent = form.elements.name.value.trim() || 'Category name';
    }
    function syncCount() {
      var n = form.elements.description.value.length, el = form.querySelector('#cat-desc-count');
      el.textContent = n + '/300';
      el.classList.toggle('is-over', n > 300);
    }
    form.addEventListener('input', function () { syncPreview(); syncCount(); });
    form.addEventListener('click', function (e) {
      var p = e.target.closest('[data-preset]');
      if (p) { colorInput.value = p.getAttribute('data-preset'); syncPreview(); return; }
      if (e.target.closest('[data-cancel]')) modal.close(false);
    });
    syncCount();

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      ui.setAlert(alertBox, '');
      var valid = ui.validateForm(form, {
        name: { label: 'Name', required: true, minLength: 2, maxLength: 60 },
        description: { label: 'Description', maxLength: 300 },
        icon: { label: 'Icon', maxLength: 16 },
        color: { label: 'Color', required: true, pattern: { value: /^#[0-9a-f]{6}$/i, message: 'Pick a valid color.' } }
      });
      if (!valid) return;
      var payload = {
        name: form.elements.name.value.trim(),
        description: form.elements.description.value.trim(),
        icon: form.elements.icon.value.trim(),
        color: colorInput.value
      };
      ui.setLoading(submit, true);
      try {
        if (existing) await VH.api.put('/categories/' + encodeURIComponent(admin.id(existing)), payload);
        else await VH.api.post('/categories', Object.assign({ isActive: true }, payload));
        modal.close(true);
        ui.toast(existing ? 'Category updated.' : 'Category created.');
        load();
      } catch (err) {
        ui.setLoading(submit, false);
        var rest = err && err.details ? ui.applyServerErrors(form, err.details) : [];
        var msg = rest.length ? rest.join(' ') : (err && err.details && err.details.length ? '' : admin.errMsg(err));
        if (err && err.status === 409) msg = 'A category with this name already exists. Choose a different name.';
        if (msg) ui.setAlert(alertBox, msg);
      }
    });
  }

  /* ---------- actions ---------- */
  async function toggleActive(input) {
    var id = input.getAttribute('data-id'), c = find(id);
    var next = input.checked;
    input.disabled = true;
    try {
      var updated = await VH.api.put('/categories/' + encodeURIComponent(id), { isActive: next });
      if (c) Object.assign(c, updated);
      ui.toast(next ? 'Category activated.' : 'Category deactivated. It is hidden from new opportunities.');
      if (body && body.isConnected) renderGrid();
    } catch (err) {
      input.checked = !next;
      input.disabled = false;
      ui.toast(admin.errMsg(err), 'error');
    }
  }

  async function removeCategory(btn) {
    var id = btn.getAttribute('data-id'), c = find(id);
    if (!c) return;
    var ok = await ui.confirm({
      title: 'Delete "' + c.name + '"?',
      message: 'This permanently deletes the category. It cannot be undone.',
      confirmText: 'Delete category',
      danger: true
    });
    if (!ok) return;
    ui.setLoading(btn, true);
    try {
      await VH.api.del('/categories/' + encodeURIComponent(id));
      ui.toast('Category deleted.');
      load();
    } catch (err) {
      ui.setLoading(btn, false);
      if (err && err.status === 409) {
        if (c.isActive === false) { ui.toast(admin.errMsg(err), 'warning'); return; }
        var deactivate = await ui.confirm({
          title: 'Category is in use',
          message: admin.errMsg(err).replace(/\s*Deactivate it instead\.?$/i, '') + ' Deactivate "' + c.name + '" instead? It will be hidden from new opportunities but existing ones keep it.',
          confirmText: 'Deactivate instead'
        });
        if (!deactivate) return;
        try {
          var updated = await VH.api.put('/categories/' + encodeURIComponent(id), { isActive: false });
          Object.assign(c, updated);
          ui.toast('Category deactivated.');
          if (body && body.isConnected) renderGrid();
        } catch (e2) { ui.toast(admin.errMsg(e2), 'error'); }
      } else {
        ui.toast(admin.errMsg(err), 'error');
      }
    }
  }

  function onClick(e) {
    var b = e.target.closest('button[data-act]');
    if (!b || b.disabled) return;
    var act = b.getAttribute('data-act');
    if (act === 'new') openForm(null);
    else if (act === 'edit') { var c = find(b.getAttribute('data-id')); if (c) openForm(c); }
    else if (act === 'delete') removeCategory(b);
  }
  function onChange(e) {
    var i = e.target.closest('input[data-act="active"]');
    if (i) toggleActive(i);
  }

  admin.register('categories', {
    title: 'Categories',
    mount: function (rootEl) {
      root = rootEl;
      root.innerHTML = admin.header('Categories', 'Organize opportunities into causes. Deactivate a category to hide it without losing history.',
        '<button type="button" class="btn btn-primary btn-sm" data-act="new">' + ui.icon('plus') + 'New category</button>') +
        '<div id="cat-body"></div>';
      body = root.querySelector('#cat-body');
      root.addEventListener('click', onClick);
      root.addEventListener('change', onChange);
      load();
    },
    unmount: function () {
      if (root) { root.removeEventListener('click', onClick); root.removeEventListener('change', onChange); }
      root = null;
      body = null;
    }
  });
})();
