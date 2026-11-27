/* VolunteerHub - pages/about.js: live platform numbers. */
(function () {
  'use strict';
  var VH = window.VH, ui = VH.ui;

  (async function init() {
    await VH.ready;
    var strip = document.getElementById('about-stats');
    try {
      var s = await VH.api.get('/stats/public');
      var run = function () {
        strip.querySelectorAll('[data-stat]').forEach(function (el) { ui.countUp(el, s[el.getAttribute('data-stat')]); });
      };
      if ('IntersectionObserver' in window) {
        var io = new IntersectionObserver(function (entries) {
          if (entries.some(function (en) { return en.isIntersecting; })) { io.disconnect(); run(); }
        }, { threshold: 0.25 });
        io.observe(strip);
      } else run();
    } catch (e) {
      strip.querySelectorAll('[data-stat]').forEach(function (el) { el.textContent = '–'; });
    }
  })();
})();
