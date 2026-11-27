'use strict';

/**
 * Free Unsplash photos used for seeded opportunities (hotlinked, never downloaded).
 * KEEP IN SYNC with frontend/js/core/images.js (same ids per category slug), so a seeded
 * `imageUrl` and the frontend's fallback pick look like they belong together.
 */
const POOL = {
  environment: ['1777150895644-2ca253ee1c93', '1758599668949-5118d71838fd', '1758599668429-121d54188b9c', '1551855350-c86caeaf8707', '1758599669064-89f1ffe5c8d8'],
  education: ['1577896851231-70ef18881754', '1649386525679-214da4fa6676', '1527822618093-743f3e57977c', '1574130303188-31a915382726'],
  'health-care': ['1615461066159-fea0960485d5', '1784798340504-a0893a7743da', '1615461065624-21b562ee5566', '1615461066841-6116e61058f4'],
  'animal-welfare': ['1550121855-61f5555a9282', '1604606363386-dd3f2357ad87', '1553688738-a278b9f063e0', '1550121855-3bb17bb18c83'],
  'community-development': ['1599059813005-11265ba4b4ce', '1650819786866-9708fd7bf3d3', '1732194438313-40cb4261f49b', '1628717341663-0007b0ee2597'],
  'elderly-support': ['1773227059780-5e865ce7fb13', '1544164559-90f4302d5142', '1603129473525-4cd6f36fe057', '1672640770474-e1d8a28fd0d2'],
  'disaster-relief': ['1710093072228-8c3129f27357', '1593113616828-6f22bca04804', '1727475806600-ff8dc5d2cbfd', '1793266651801-49d99002e673'],
  'arts-culture': ['1594051081684-2aef06f92655', '1632267071031-1cda764f851f', '1574521355290-c7bfcafd5c9d', '1787013297320-7ec1e54029a1'],
};

const photoUrl = (id, width = 800) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${width}&q=70`;

/** n-th photo (round robin) for a category slug; unknown slugs fall back to the environment pool. */
function imageUrlFor(slug, n = 0, width = 800) {
  const list = POOL[slug] || POOL.environment;
  return photoUrl(list[Math.abs(n) % list.length], width);
}

module.exports = { POOL, photoUrl, imageUrlFor };
