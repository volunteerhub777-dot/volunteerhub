/* ==========================================================================
   VolunteerHub - core/images.js
   Free Unsplash photos, hotlinked (never downloaded). Credit lives in the footer.

   Public surface (window.VH.images)
   ---------------------------------
   VH.images.hero / browse / auth / about / contact   base image URLs (w=1600)
   VH.images.url(id, w)                               build a URL from a photo id
   VH.images.byCategory                               { slug: [url, url, ...] } (w=800)
   VH.images.forOpportunity(opp, w?)                  opp.imageUrl if it is a safe http(s) URL,
                                                      otherwise a deterministic pick from the
                                                      category pool (hash of the opportunity id)
   VH.images.forCategory(slug, seed?, w?)             same pool, by category slug
   VH.images.apply(root?)                             fills <img data-vh-img="hero|browse|auth|about|contact"
                                                      data-w="1600"> (runs automatically on load)

   KEEP the pools in sync with backend/scripts/seed-images.js.
   Load it right after config.js:
     <script defer src="/js/core/images.js"></script>
   ========================================================================== */
(function () {
  'use strict';

  var VH = (window.VH = window.VH || {});

  function url(id, w) {
    return 'https://images.unsplash.com/photo-' + id + '?auto=format&fit=crop&w=' + (w || 800) + '&q=70';
  }

  var IDS = {
    hero: '1704386651981-0729a60da579',    // hands stacked together on grass
    browse: '1782248908857-48c70eb31bec',  // hill town with a bell tower
    auth: '1761558572012-b77d646929d3',    // city skyline by the water at dusk
    about: '1584365098838-50ccef838f4a',   // volunteers laughing together in blue shirts
    contact: '1714976327299-398b8fcc2e06'  // friendly team
  };

  var POOL = {
    environment: ['1777150895644-2ca253ee1c93', '1758599668949-5118d71838fd', '1758599668429-121d54188b9c', '1551855350-c86caeaf8707', '1758599669064-89f1ffe5c8d8'],
    education: ['1577896851231-70ef18881754', '1649386525679-214da4fa6676', '1527822618093-743f3e57977c', '1574130303188-31a915382726'],
    'health-care': ['1615461066159-fea0960485d5', '1784798340504-a0893a7743da', '1615461065624-21b562ee5566', '1615461066841-6116e61058f4'],
    'animal-welfare': ['1550121855-61f5555a9282', '1604606363386-dd3f2357ad87', '1553688738-a278b9f063e0', '1550121855-3bb17bb18c83'],
    'community-development': ['1599059813005-11265ba4b4ce', '1650819786866-9708fd7bf3d3', '1732194438313-40cb4261f49b', '1628717341663-0007b0ee2597'],
    'elderly-support': ['1773227059780-5e865ce7fb13', '1544164559-90f4302d5142', '1603129473525-4cd6f36fe057', '1672640770474-e1d8a28fd0d2'],
    'disaster-relief': ['1710093072228-8c3129f27357', '1593113616828-6f22bca04804', '1727475806600-ff8dc5d2cbfd', '1793266651801-49d99002e673'],
    'arts-culture': ['1594051081684-2aef06f92655', '1632267071031-1cda764f851f', '1574521355290-c7bfcafd5c9d', '1787013297320-7ec1e54029a1']
  };

  var byCategory = {};
  Object.keys(POOL).forEach(function (slug) {
    byCategory[slug] = POOL[slug].map(function (id) { return url(id, 800); });
  });
  var ALL = [];
  Object.keys(POOL).forEach(function (slug) { ALL = ALL.concat(POOL[slug]); });

  function hash(str) {
    var h = 0, s = String(str || '');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }

  function safe(u) {
    if (!u || typeof u !== 'string') return '';
    var s = u.trim();
    return /^https?:\/\//i.test(s) ? s : '';
  }

  function forCategory(slug, seed, w) {
    var list = POOL[slug] || ALL;
    return url(list[hash(seed === undefined ? slug : seed) % list.length], w || 800);
  }

  function forOpportunity(opp, w) {
    if (!opp) return forCategory('environment', 'x', w);
    var own = safe(opp.imageUrl);
    if (own) return own;
    var cat = opp.category || {};
    var slug = typeof cat === 'string' ? '' : cat.slug;
    return forCategory(slug, opp._id || opp.id || opp.title, w);
  }

  function apply(root) {
    (root || document).querySelectorAll('img[data-vh-img]').forEach(function (img) {
      var id = IDS[img.getAttribute('data-vh-img')];
      if (id && !img.getAttribute('src')) img.src = url(id, parseInt(img.getAttribute('data-w'), 10) || 1600);
    });
  }

  VH.images = {
    hero: url(IDS.hero, 1600),
    browse: url(IDS.browse, 1600),
    auth: url(IDS.auth, 1200),
    about: url(IDS.about, 1600),
    contact: url(IDS.contact, 1600),
    url: url,
    byCategory: byCategory,
    forCategory: forCategory,
    forOpportunity: forOpportunity,
    apply: apply
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { apply(); });
  else apply();
})();
