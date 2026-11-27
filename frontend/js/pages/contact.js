/* VolunteerHub - pages/contact.js: contact form -> POST /api/contact. */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui;

  var form, btn, formError, counter;

  function showSuccess(name, email) {
    document.getElementById('success-name').textContent = name;
    document.getElementById('success-email').textContent = email;
    document.getElementById('contact-panel').hidden = true;
    document.getElementById('contact-success').hidden = false;
    document.getElementById('send-another').focus();
    window.scrollTo({ top: document.querySelector('.contact').offsetTop - 80, behavior: 'smooth' });
  }

  async function onSubmit(e) {
    e.preventDefault();
    ui.setAlert(formError, '');
    var ok = ui.validateForm(form, {
      name: { label: 'Name', required: true, minLength: 2, maxLength: 80 },
      email: { label: 'Email', required: true, email: true, maxLength: 254 },
      subject: { label: 'Subject', required: true, minLength: 3, maxLength: 120 },
      message: { label: 'Message', required: true, minLength: 10, maxLength: 2000, messages: { minLength: 'Message must be at least 10 characters.' } }
    });
    if (!ok) return;
    var payload = {
      name: form.elements.name.value.trim(),
      email: form.elements.email.value.trim(),
      subject: form.elements.subject.value.trim(),
      message: form.elements.message.value.trim()
    };
    ui.setLoading(btn, true);
    try {
      await VH.api.post('/contact', payload, { silent401: true });
      showSuccess(payload.name, payload.email);
    } catch (err) {
      if (err.code === 'VALIDATION_ERROR') {
        var left = ui.applyServerErrors(form, err.details);
        if (left.length) ui.setAlert(formError, left.join(' '));
      } else if (err.status === 429) {
        ui.setAlert(formError, 'You have sent several messages recently. Please wait a few minutes before sending another.');
      } else {
        ui.setAlert(formError, err.message || 'We could not send your message. Please try again.');
      }
    } finally {
      ui.setLoading(btn, false);
    }
  }

  (async function init() {
    await VH.ready;
    form = document.getElementById('contact-form');
    btn = document.getElementById('submit-btn');
    formError = document.getElementById('form-error');
    counter = document.getElementById('message-counter');

    form.elements.message.addEventListener('input', function () {
      var n = form.elements.message.value.length;
      counter.textContent = n + ' / 2000';
      counter.classList.toggle('is-over', n > 2000);
    });
    form.addEventListener('submit', onSubmit);
    document.getElementById('send-another').addEventListener('click', function () {
      form.elements.subject.value = '';
      form.elements.message.value = '';
      counter.textContent = '0 / 2000';
      document.getElementById('contact-success').hidden = true;
      document.getElementById('contact-panel').hidden = false;
      form.elements.subject.focus();
    });

    // Logged in? Save them some typing.
    try {
      var me = await VH.auth.getCurrentUserOptional();
      if (me && me.user) {
        if (!form.elements.name.value) form.elements.name.value = me.user.fullName || '';
        if (!form.elements.email.value) form.elements.email.value = me.user.email || '';
      }
    } catch (e) { /* ignore */ }
  })();
})();
