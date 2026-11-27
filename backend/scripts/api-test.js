'use strict';

/**
 * HTTP integration test - `npm run test:api`
 *
 * Starts the REAL Express app on an ephemeral port and drives it over HTTP with `fetch`.
 * Supabase is replaced by an in-process test double: the already-constructed client's
 * `auth.getUser` / `auth.admin.deleteUser` are monkeypatched (no network, no fake auth server),
 * so every authenticated route can be exercised without real Supabase keys.
 *
 * Uses a throw-away database (volunteerhub_apitest) that is dropped at start and end.
 * The seeded `volunteerhub` database is never touched.
 */

const TEST_DB = 'volunteerhub_apitest';
process.env.NODE_ENV = 'test';
process.env.SUPABASE_URL = 'https://test-project.supabase.co';
process.env.SUPABASE_PUBLISHABLE_KEY = 'test-publishable';
process.env.SUPABASE_SECRET_KEY = 'test-secret';
process.env.MONGODB_URI = `mongodb://127.0.0.1:27017/${TEST_DB}`;
// The test fires several hundred requests from one IP: lift the per-window limits (app.js reads these via config/env.js).
process.env.RATE_LIMIT_API = '1000000';
process.env.RATE_LIMIT_AUTH = '1000000';
process.env.RATE_LIMIT_CONTACT = '5'; // the contact form keeps its own (strict) limit: it is exercised below

const crypto = require('crypto');
const mongoose = require('mongoose');
const { supabase } = require('../config/supabase');
const { connectDB, disconnectDB } = require('../config/db');
const models = require('../models');
const app = require('../app');

const { User, Organization, Category, Opportunity, Application, VolunteerHours, Notification, ActivityLog, ContactMessage } = models;

// ---------------------------------------------------------------------------------------------
// Supabase test double
// ---------------------------------------------------------------------------------------------
const uuid = () => crypto.randomUUID();
const AUTH = {}; // token -> fake Supabase user
const deletedAuthUsers = []; // recorder for auth.admin.deleteUser

function defUser(token, email, meta, { confirmed = true } = {}) {
  AUTH[token] = {
    id: uuid(),
    email,
    email_confirmed_at: confirmed ? new Date().toISOString() : null,
    user_metadata: meta,
  };
  return AUTH[token];
}
const vol = (n) => defUser(`tok-vol${n}`, `vol${n}@test.local`, { full_name: `Volunteer ${n}`, account_type: 'volunteer' });
for (let n = 1; n <= 8; n += 1) vol(n);
defUser('tok-orgA', 'orga@test.local', {
  full_name: 'Org A Owner',
  account_type: 'organization',
  organization_name: 'Green Org A',
  organization_city: 'Amman',
  organization_country: 'Jordan',
  organization_description: 'We do green things',
});
defUser('tok-orgB', 'orgb@test.local', { full_name: 'Org B Owner', account_type: 'organization', organization_name: 'Blue Org B' });
defUser('tok-admin', 'admin@test.local', { full_name: 'The Admin', account_type: 'volunteer' });
defUser('tok-adminmeta', 'sneaky@test.local', { full_name: 'Sneaky Admin', account_type: 'admin' });
defUser('tok-unverified', 'unverified@test.local', { full_name: 'Unverified', account_type: 'volunteer' }, { confirmed: false });

supabase.auth.getUser = async (token) => {
  if (token === 'tok-expired') return { data: { user: null }, error: { message: 'invalid JWT: token is expired', status: 401 } };
  const user = AUTH[token];
  if (!user) return { data: { user: null }, error: { message: 'invalid JWT: unable to parse or verify signature', status: 401 } };
  return { data: { user }, error: null };
};
supabase.auth.admin.deleteUser = async (id) => {
  deletedAuthUsers.push(id);
  return { data: null, error: null };
};

// ---------------------------------------------------------------------------------------------
// Tiny test harness
// ---------------------------------------------------------------------------------------------
let passed = 0;
let failed = 0;
const short = (v) => {
  let s;
  try {
    s = JSON.stringify(v);
  } catch {
    s = String(v);
  }
  return s && s.length > 400 ? `${s.slice(0, 400)}...` : s;
};
function check(name, condition, extra) {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL  ${name}${extra !== undefined ? ` -> ${short(extra)}` : ''}`);
  }
}
const section = (t) => console.log(`\n== ${t}`);
const brief = (r) => ({ status: r.status, body: r.body ?? r.text?.slice(0, 200) });

/** Response must be an error with the given status (+ optional error code). */
function expectErr(name, r, status, code) {
  const okStatus = r.status === status;
  const okCode = !code || r.body?.error?.code === code;
  check(`${name} -> ${status}${code ? ` ${code}` : ''}`, okStatus && okCode && r.body?.success === false, brief(r));
}
/** Response must be a success with the given status. */
function expectOk(name, r, status = 200) {
  check(`${name} -> ${status}`, r.status === status && r.body?.success === true, brief(r));
}

// ---------------------------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------------------------
let base;
async function call(method, path, { token, body, raw, headers } = {}) {
  const h = { ...(headers || {}) };
  if (token) h.Authorization = `Bearer ${token}`;
  let payload;
  if (raw !== undefined) {
    payload = raw;
    h['Content-Type'] = 'application/json';
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    h['Content-Type'] = 'application/json';
  }
  const res = await fetch(base + path, { method, headers: h, body: payload });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, body: json, text, headers: res.headers };
}
const get = (path, token) => call('GET', path, { token });
const post = (path, token, body) => call('POST', path, { token, body: body ?? {} });
const put = (path, token, body) => call('PUT', path, { token, body: body ?? {} });
const patch = (path, token, body) => call('PATCH', path, { token, body: body ?? {} });
const del = (path, token) => call('DELETE', path, { token });

const DAY = 24 * 60 * 60 * 1000;
const iso = (days) => new Date(Date.now() + days * DAY).toISOString();
const dayStr = (days) => iso(days).slice(0, 10);

const hasDetail = (r, field) => Array.isArray(r.body?.error?.details) && r.body.error.details.some((d) => d.field === field);
const idOf = (r) => r.body?.data?._id;

const oppPayload = (o = {}) => ({
  title: 'Beach cleanup morning',
  description: 'Join us to clean the beach and sort recyclables together.',
  category: String(ctx.catA._id),
  location: { type: 'onsite', address: '1 Beach Road', city: 'Aqaba', country: 'Jordan' },
  startDate: iso(10),
  endDate: iso(11),
  durationHours: 4,
  applicationDeadline: iso(9),
  requiredSkills: ['First Aid', 'Cooking'],
  volunteersNeeded: 2,
  ...o,
});

const ctx = {}; // shared state between sections

// ---------------------------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------------------------
async function publicAndMisc() {
  section('0. Public endpoints, headers, misc');
  let r = await get('/api/health');
  expectOk('GET /health', r);
  r = await get('/api/config');
  check('GET /config reports authConfigured + never leaks the secret key', r.status === 200 && r.body.data.authConfigured === true && !r.text.includes('test-secret'), brief(r));
  r = await get('/api/stats/public');
  expectOk('GET /stats/public', r);
  r = await get('/api/this-route-does-not-exist');
  expectErr('unknown /api route', r, 404, 'NOT_FOUND');
  r = await call('POST', '/api/auth/sync', { token: 'tok-vol1', raw: '{"broken json' });
  expectErr('malformed JSON body', r, 400, 'VALIDATION_ERROR');
  r = await call('POST', '/api/auth/sync', { token: 'tok-vol1', raw: JSON.stringify({ junk: 'x'.repeat(150 * 1024) }) });
  expectErr('body over 100kb', r, 413, 'PAYLOAD_TOO_LARGE');
  r = await get('/index.html');
  const csp = r.headers.get('content-security-policy') || '';
  check('static index.html served with CSP (script-src self + jsdelivr, no inline scripts)', r.status === 200 && /script-src 'self' https:\/\/cdn\.jsdelivr\.net/.test(csp) && !/script-src[^;]*unsafe-inline/.test(csp), csp);
  check('CSP has no style-src-attr unsafe-inline', !/style-src-attr[^;]*unsafe-inline/.test(csp), csp);
  check('CSP connect-src includes the Supabase host', /connect-src[^;]*https:\/\/test-project\.supabase\.co/.test(csp), csp);
  check('rate-limit headers present', Boolean(r.headers.get('ratelimit') || r.headers.get('ratelimit-policy') || (await get('/api/health')).headers.get('ratelimit-policy')));
  r = await get('/nope.html');
  check('unknown static page -> 404', r.status === 404);
}

async function authSection() {
  section('1. Authentication');
  let r = await get('/api/auth/me');
  expectErr('no token', r, 401, 'UNAUTHORIZED');
  r = await call('GET', '/api/auth/me', { headers: { Authorization: 'Basic abc' } });
  expectErr('non-bearer scheme', r, 401, 'UNAUTHORIZED');
  r = await get('/api/auth/me', 'tok-expired');
  expectErr('expired token', r, 401, 'TOKEN_EXPIRED');
  r = await get('/api/auth/me', 'tok-garbage');
  expectErr('unknown/invalid token', r, 401, 'UNAUTHORIZED');
  r = await get('/api/auth/me', 'tok-unverified');
  expectErr('unverified email (me)', r, 403, 'EMAIL_NOT_VERIFIED');
  r = await post('/api/auth/sync', 'tok-unverified');
  expectErr('unverified email (sync)', r, 403, 'EMAIL_NOT_VERIFIED');
  check('unverified user got no profile', (await User.countDocuments({ email: 'unverified@test.local' })) === 0);

  r = await get('/api/auth/me', 'tok-vol1');
  expectErr('/auth/me before sync', r, 404, 'PROFILE_NOT_FOUND');
  r = await get('/api/notifications', 'tok-vol1');
  expectErr('protected route before sync', r, 404, 'PROFILE_NOT_FOUND');

  // body role must be ignored
  r = await post('/api/auth/sync', 'tok-vol1', { role: 'admin', account_type: 'admin', status: 'active' });
  check('sync creates volunteer (body role:admin ignored)', r.status === 200 && r.body.data.user.role === 'volunteer' && r.body.data.organization === null, brief(r));
  ctx.vol1Id = r.body.data.user._id;
  const first = r.body.data.user;
  r = await post('/api/auth/sync', 'tok-vol1');
  check('sync is idempotent (same _id, one document)', r.status === 200 && r.body.data.user._id === first._id && (await User.countDocuments({ email: 'vol1@test.local' })) === 1, brief(r));
  check('lastLoginAt set', Boolean(r.body.data.user.lastLoginAt));
  r = await get('/api/auth/me', 'tok-vol1');
  expectOk('/auth/me after sync', r);
  check('/auth/me returns the profile', r.body.data.user.email === 'vol1@test.local' && r.body.data.user.fullName === 'Volunteer 1', brief(r));
  check('welcome notification created exactly once', (await Notification.countDocuments({ user: ctx.vol1Id, title: /Welcome/ })) === 1);
  check('user.registered logged', (await ActivityLog.countDocuments({ action: 'user.registered' })) === 1);

  r = await post('/api/auth/sync', 'tok-adminmeta');
  check('sync with metadata account_type "admin" -> volunteer (no escalation)', r.status === 200 && r.body.data.user.role === 'volunteer', brief(r));

  r = await post('/api/auth/sync', 'tok-orgA');
  check('org sync creates an organization account', r.status === 200 && r.body.data.user.role === 'organization' && r.body.data.organization?.name === 'Green Org A', brief(r));
  check('org gets city/country/description from metadata', r.body.data.organization?.location?.city === 'Amman' && r.body.data.organization?.location?.country === 'Jordan' && r.body.data.organization?.description === 'We do green things', r.body.data.organization);
  check('user.organization links to the org', r.body.data.user.organization === r.body.data.organization._id);
  ctx.orgAUserId = r.body.data.user._id;
  ctx.orgAId = r.body.data.organization._id;
  r = await post('/api/auth/sync', 'tok-orgA');
  check('org sync idempotent (still one organization)', r.status === 200 && r.body.data.organization._id === ctx.orgAId && (await Organization.countDocuments({ owner: ctx.orgAUserId })) === 1, brief(r));

  r = await post('/api/auth/sync', 'tok-orgB');
  ctx.orgBUserId = r.body.data.user._id;
  ctx.orgBId = r.body.data.organization._id;
  check('second organization created', r.status === 200 && r.body.data.organization.name === 'Blue Org B');

  for (const n of [2, 3, 4, 5, 6, 7, 8]) {
    const s = await post('/api/auth/sync', `tok-vol${n}`);
    ctx[`vol${n}Id`] = s.body?.data?.user?._id;
  }
  r = await post('/api/auth/sync', 'tok-admin');
  ctx.adminId = r.body.data.user._id;
  // The ONLY way to become admin: a direct DB change (what `npm run make-admin` does).
  await User.updateOne({ _id: ctx.adminId }, { $set: { role: 'admin' } });
  r = await get('/api/auth/me', 'tok-admin');
  check('promoted admin is recognised', r.status === 200 && r.body.data.user.role === 'admin', brief(r));

  // PUT /users/me whitelist
  r = await put('/api/users/me', 'tok-vol1', {
    role: 'admin',
    status: 'suspended',
    email: 'hacker@evil.test',
    supabaseId: 'x',
    totalHours: 9999,
    fullName: 'Volunteer One Renamed',
    phone: '+962 7 1234',
    skills: ['Cooking', ' first aid ', 'cooking'],
    interests: ['environment'],
    availability: 'weekends',
    location: { city: 'Amman', country: 'Jordan' },
  });
  expectOk('PUT /users/me', r);
  const u = await User.findById(ctx.vol1Id);
  check('PUT /users/me ignores role/status/email/supabaseId/totalHours', u.role === 'volunteer' && u.status === 'active' && u.email === 'vol1@test.local' && u.supabaseId === AUTH['tok-vol1'].id && u.totalHours === 0, u);
  check('PUT /users/me updates whitelisted fields (skills normalised)', u.fullName === 'Volunteer One Renamed' && u.skills.join() === 'cooking,first aid' && u.location.city === 'Amman' && u.availability === 'weekends', u);
  r = await put('/api/users/me', 'tok-vol1', { fullName: 'x' });
  expectErr('PUT /users/me short name', r, 400, 'VALIDATION_ERROR');
  check('validation error carries details[] with the field', hasDetail(r, 'fullName'), brief(r));
  r = await put('/api/users/me', 'tok-vol1', { availability: 'whenever', avatarUrl: 'javascript:alert(1)' });
  expectErr('PUT /users/me bad availability / avatar url', r, 400, 'VALIDATION_ERROR');
  check('both bad fields reported', hasDetail(r, 'availability') && hasDetail(r, 'avatarUrl'), brief(r));
}

async function roleGuards() {
  section('2. Role guards');
  expectErr('volunteer -> GET /admin/stats', await get('/api/admin/stats', 'tok-vol1'), 403, 'FORBIDDEN');
  expectErr('organization -> GET /admin/stats', await get('/api/admin/stats', 'tok-orgA'), 403, 'FORBIDDEN');
  expectErr('anonymous -> GET /admin/stats', await get('/api/admin/stats'), 401, 'UNAUTHORIZED');
  expectErr('volunteer -> POST /opportunities', await post('/api/opportunities', 'tok-vol1', oppPayload()), 403, 'FORBIDDEN');
  expectErr('anonymous -> POST /opportunities', await post('/api/opportunities', undefined, oppPayload()), 401);
  expectErr('organization -> POST /applications', await post('/api/applications', 'tok-orgA', { opportunityId: String(ctx.catA._id) }), 403, 'FORBIDDEN');
  expectErr('admin -> POST /applications', await post('/api/applications', 'tok-admin', { opportunityId: String(ctx.catA._id) }), 403, 'FORBIDDEN');
  expectErr('organization -> GET /users/me/dashboard', await get('/api/users/me/dashboard', 'tok-orgA'), 403, 'FORBIDDEN');
  expectErr('volunteer -> GET /organizations/me', await get('/api/organizations/me', 'tok-vol1'), 403, 'FORBIDDEN');
  expectErr('volunteer -> GET /organizations/me/dashboard', await get('/api/organizations/me/dashboard', 'tok-vol1'), 403, 'FORBIDDEN');
  expectErr('organization -> GET /hours/me', await get('/api/hours/me', 'tok-orgA'), 403, 'FORBIDDEN');
  expectErr('volunteer -> POST /categories', await post('/api/categories', 'tok-vol1', { name: 'Nope' }), 403, 'FORBIDDEN');
  expectErr('organization -> POST /categories', await post('/api/categories', 'tok-orgA', { name: 'Nope' }), 403, 'FORBIDDEN');
  expectErr('volunteer -> POST /hours', await post('/api/hours', 'tok-vol1', {}), 403, 'FORBIDDEN');
  expectErr('volunteer -> PATCH /applications/:id/status', await patch(`/api/applications/${ctx.catA._id}/status`, 'tok-vol1', { status: 'accepted' }), 403, 'FORBIDDEN');
}

async function opportunities() {
  section('3. Opportunities (CRUD, validation, ownership)');
  let r = await post('/api/opportunities', 'tok-orgA', oppPayload());
  expectOk('orgA creates opportunity M', r, 201);
  const m = r.body.data;
  ctx.M = m._id;
  check('M has populated org/category, lowercase skills, acceptedCount 0, status open', m.organization?.name === 'Green Org A' && m.category?.slug && m.requiredSkills.join() === 'first aid,cooking' && m.acceptedCount === 0 && m.status === 'open' && m.spotsLeft === 2 && m.isAcceptingApplications === true, m);

  // validation matrix
  const bad = async (name, over, field) => {
    const res = await post('/api/opportunities', 'tok-orgA', oppPayload(over));
    check(`create rejects ${name} (400 + details.${field})`, res.status === 400 && res.body?.error?.code === 'VALIDATION_ERROR' && hasDetail(res, field), brief(res));
  };
  await bad('short title', { title: 'abc' }, 'title');
  await bad('short description', { description: 'too short' }, 'description');
  await bad('missing category', { category: undefined }, 'category');
  await bad('malformed category id', { category: 'xyz' }, 'category');
  await bad('invalid startDate', { startDate: 'not-a-date' }, 'startDate');
  await bad('invalid endDate', { endDate: 'tomorrow-ish' }, 'endDate');
  await bad('end before start', { startDate: iso(10), endDate: iso(9) }, 'endDate');
  await bad('volunteersNeeded 0', { volunteersNeeded: 0 }, 'volunteersNeeded');
  await bad('volunteersNeeded fractional-ish string', { volunteersNeeded: 'many' }, 'volunteersNeeded');
  await bad('duration 100h', { durationHours: 100 }, 'durationHours');
  await bad('deadline after start', { applicationDeadline: iso(12) }, 'applicationDeadline');
  await bad('bad imageUrl', { imageUrl: 'ftp://nope' }, 'imageUrl');
  await bad('bad status', { status: 'completed' }, 'status');
  await bad('too many skills', { requiredSkills: Array.from({ length: 16 }, (_, i) => `skill${i}`) }, 'requiredSkills');
  await bad('on-site without city', { location: { type: 'onsite', address: 'x' } }, 'location');

  let res = await post('/api/opportunities', 'tok-orgA', oppPayload({ startDate: iso(-1), endDate: iso(1), applicationDeadline: undefined }));
  check('create rejects start date in the past (400 + details.startDate)', res.status === 400 && hasDetail(res, 'startDate'), brief(res));
  res = await post('/api/opportunities', 'tok-orgA', oppPayload({ category: String(new mongoose.Types.ObjectId()) }));
  check('create rejects unknown category (400 + details.category)', res.status === 400 && hasDetail(res, 'category'), brief(res));
  res = await post('/api/opportunities', 'tok-orgA', oppPayload({ location: { type: 'remote' } }));
  check('remote opportunity needs no city', res.status === 201 && res.body.data.location.type === 'remote', brief(res));
  ctx.remoteOpp = idOf(res);
  res = await post('/api/opportunities', 'tok-orgA', oppPayload({ isFeatured: true, acceptedCount: 99, organization: ctx.orgBId, title: 'Mass assignment attempt' }));
  const ma = res.body?.data;
  check('mass assignment ignored (isFeatured/acceptedCount/organization)', res.status === 201 && ma.isFeatured === false && ma.acceptedCount === 0 && ma.organization._id === ctx.orgAId, ma);
  ctx.massOpp = ma?._id;

  // draft visibility
  res = await post('/api/opportunities', 'tok-orgA', oppPayload({ title: 'Secret draft opportunity', status: 'draft' }));
  expectOk('orgA creates a draft', res, 201);
  ctx.draft = idOf(res);
  expectErr('draft hidden from anonymous', await get(`/api/opportunities/${ctx.draft}`), 404, 'NOT_FOUND');
  expectErr('draft hidden from another org', await get(`/api/opportunities/${ctx.draft}`, 'tok-orgB'), 404, 'NOT_FOUND');
  expectOk('draft visible to its org', await get(`/api/opportunities/${ctx.draft}`, 'tok-orgA'));
  expectOk('draft visible to admin', await get(`/api/opportunities/${ctx.draft}`, 'tok-admin'));

  // read
  res = await get(`/api/opportunities/${ctx.M}`);
  check('GET /opportunities/:id anonymous -> myApplication null', res.status === 200 && res.body.data.myApplication === null && res.body.data.organization?.name === 'Green Org A', brief(res));
  res = await get(`/api/opportunities/${ctx.M}`, 'tok-vol1');
  check('GET /opportunities/:id as volunteer -> myApplication null before applying', res.status === 200 && res.body.data.myApplication === null, brief(res));
  res = await get(`/api/opportunities/${ctx.M}`, 'tok-expired');
  check('optionalAuth ignores a bad token instead of failing', res.status === 200, brief(res));
  expectErr('malformed id -> 404', await get('/api/opportunities/not-an-id'), 404, 'NOT_FOUND');
  expectErr('unknown id -> 404', await get(`/api/opportunities/${new mongoose.Types.ObjectId()}`), 404, 'NOT_FOUND');

  // list / filters
  res = await get('/api/opportunities');
  check('public list has M, hides draft', res.status === 200 && res.body.data.items.some((o) => o._id === ctx.M) && !res.body.data.items.some((o) => o._id === ctx.draft), brief(res).status);
  check('list payload shape', ['items', 'page', 'limit', 'total', 'totalPages'].every((k) => k in res.body.data) && res.body.data.limit === 12 && res.body.data.page === 1);
  res = await get('/api/opportunities?limit=1&page=1');
  check('pagination limit=1', res.body.data.items.length === 1 && res.body.data.total >= 3 && res.body.data.totalPages >= 3);
  res = await get('/api/opportunities?limit=9999');
  check('limit capped at 50', res.body.data.limit === 50);
  res = await get(`/api/opportunities?category=${ctx.catA.slug}`);
  check('filter by category slug', res.status === 200 && res.body.data.items.length >= 1 && res.body.data.items.every((o) => o.category.slug === ctx.catA.slug), brief(res).status);
  res = await get('/api/opportunities?category=does-not-exist');
  check('unknown category slug -> empty list', res.status === 200 && res.body.data.items.length === 0 && res.body.data.total === 0);
  res = await get('/api/opportunities?city=aqaba');
  check('filter by city (case-insensitive)', res.body.data.items.length >= 1 && res.body.data.items.every((o) => o.location.city === 'Aqaba'));
  res = await get('/api/opportunities?remote=true');
  check('filter remote=true', res.body.data.items.length === 1 && res.body.data.items[0]._id === ctx.remoteOpp, brief(res).status);
  res = await get('/api/opportunities?skills=cooking');
  check('filter by skills', res.body.data.items.some((o) => o._id === ctx.M));
  res = await get(`/api/opportunities?dateFrom=${dayStr(20)}`);
  check('dateFrom in the far future -> empty', res.body.data.items.length === 0);
  res = await get(`/api/opportunities?dateFrom=${dayStr(9)}&dateTo=${dayStr(12)}`);
  check('dateFrom/dateTo window includes M', res.body.data.items.some((o) => o._id === ctx.M));
  res = await get('/api/opportunities?q=beach');
  check('keyword search (text index)', res.body.data.items.some((o) => o._id === ctx.M));
  res = await get('/api/opportunities?q=beac');
  check('keyword search (partial-word fallback)', res.body.data.items.some((o) => o._id === ctx.M));
  for (const sort of ['soonest', 'newest', 'spots']) {
    res = await get(`/api/opportunities?sort=${sort}`);
    check(`sort=${sort}`, res.status === 200 && res.body.data.items.length >= 3, brief(res).status);
  }
  res = await get('/api/opportunities?featured=true');
  check('featured filter (none featured yet)', res.status === 200 && res.body.data.items.length === 0);
  res = await get('/api/opportunities?status=draft', 'tok-vol1');
  check('non-admin cannot list drafts via ?status', res.status === 200 && !res.body.data.items.some((o) => o._id === ctx.draft));
  res = await get('/api/opportunities?status=draft', 'tok-admin');
  check('admin can list drafts via ?status=draft', res.status === 200 && res.body.data.items.some((o) => o._id === ctx.draft), brief(res).status);

  // update + ownership
  res = await put(`/api/opportunities/${ctx.M}`, 'tok-orgA', { title: 'Beach cleanup morning (updated)', volunteersNeeded: 2 });
  check('owner PUT updates', res.status === 200 && res.body.data.title === 'Beach cleanup morning (updated)', brief(res));
  expectErr('org B cannot PUT org A opportunity', await put(`/api/opportunities/${ctx.M}`, 'tok-orgB', { title: 'Hijacked title here' }), 403, 'FORBIDDEN');
  expectErr('org B cannot DELETE org A opportunity', await del(`/api/opportunities/${ctx.M}`, 'tok-orgB'), 403, 'FORBIDDEN');
  expectErr('volunteer cannot PUT', await put(`/api/opportunities/${ctx.M}`, 'tok-vol1', { title: 'Hijacked title here' }), 403, 'FORBIDDEN');
  check('opportunity untouched by forbidden attempts', (await Opportunity.findById(ctx.M)).title === 'Beach cleanup morning (updated)');
  res = await put(`/api/opportunities/${ctx.M}`, 'tok-admin', { title: 'Beach cleanup morning', isFeatured: true });
  check('admin can PUT any opportunity (and set isFeatured)', res.status === 200 && res.body.data.title === 'Beach cleanup morning' && res.body.data.isFeatured === true, brief(res));
  res = await put(`/api/opportunities/${ctx.M}`, 'tok-orgA', { isFeatured: false, title: 'Beach cleanup morning' });
  check('org PUT cannot change isFeatured', res.status === 200 && res.body.data.isFeatured === true, brief(res));
  await Opportunity.updateOne({ _id: ctx.M }, { $set: { isFeatured: false } });
  res = await put(`/api/opportunities/${ctx.M}`, 'tok-orgA', { title: 'abc' });
  check('PUT validation (short title)', res.status === 400 && hasDetail(res, 'title'), brief(res));
  res = await put(`/api/opportunities/${ctx.M}`, 'tok-orgA', { startDate: iso(10), endDate: iso(9) });
  check('PUT validation (end < start in body)', res.status === 400 && hasDetail(res, 'endDate'), brief(res));
  res = await put(`/api/opportunities/${ctx.M}`, 'tok-orgA', { endDate: iso(5) });
  check('PUT with only endDate before the stored startDate -> 400', res.status === 400, brief(res));
  res = await put(`/api/opportunities/${ctx.M}`, 'tok-orgA', { applicationDeadline: iso(20) });
  check('PUT with only deadline after the stored startDate -> 400', res.status === 400, brief(res));
  expectErr('PUT unknown id', await put(`/api/opportunities/${new mongoose.Types.ObjectId()}`, 'tok-orgA', { title: 'Does not exist at all' }), 404, 'NOT_FOUND');

  // clearing optional fields with null (Task 2.4)
  res = await put(`/api/opportunities/${ctx.M}`, 'tok-orgA', { applicationDeadline: null, durationHours: null });
  check('PUT applicationDeadline:null + durationHours:null -> 200', res.status === 200 && res.body.success === true, brief(res));
  const cleared = await Opportunity.findById(ctx.M).lean();
  check('both optional fields are cleared in the DB', (cleared.applicationDeadline == null) && (cleared.durationHours == null), { d: cleared.applicationDeadline, h: cleared.durationHours });
  res = await get(`/api/opportunities/${ctx.M}`);
  check('cleared fields read back as empty', res.body.data.applicationDeadline == null && res.body.data.durationHours == null, res.body.data);
  res = await put(`/api/opportunities/${ctx.M}`, 'tok-orgA', { applicationDeadline: iso(9), durationHours: 3 });
  check('optional fields can be set again', res.status === 200 && res.body.data.durationHours === 3 && Boolean(res.body.data.applicationDeadline), brief(res));
  res = await put(`/api/opportunities/${ctx.M}`, 'tok-orgA', { applicationDeadline: '', durationHours: '' });
  check('empty strings also clear them (form submit)', res.status === 200 && (await Opportunity.findById(ctx.M).lean()).durationHours == null, brief(res));

  // delete (owner + admin)
  res = await post('/api/opportunities', 'tok-orgA', oppPayload({ title: 'Throwaway opportunity one' }));
  const t1 = idOf(res);
  res = await post('/api/opportunities', 'tok-orgA', oppPayload({ title: 'Throwaway opportunity two' }));
  const t2 = idOf(res);
  res = await del(`/api/opportunities/${t1}`, 'tok-orgA');
  check('owner can DELETE', res.status === 200 && res.body.data.deleted === true && (await Opportunity.countDocuments({ _id: t1 })) === 0, brief(res));
  res = await del(`/api/opportunities/${t2}`, 'tok-admin');
  check('admin can DELETE any opportunity', res.status === 200 && (await Opportunity.countDocuments({ _id: t2 })) === 0, brief(res));
  expectErr('DELETE already deleted -> 404', await del(`/api/opportunities/${t1}`, 'tok-orgA'), 404, 'NOT_FOUND');
}

async function applications() {
  section('4. Applications');
  const M = ctx.M;
  let r = await post('/api/applications', 'tok-vol1', { opportunityId: M, message: 'I would love to help' });
  check('vol1 applies -> pending', r.status === 201 && r.body.data.status === 'pending' && r.body.data.opportunity?.title && r.body.data.message === 'I would love to help', brief(r));
  ctx.app1 = idOf(r);
  expectErr('duplicate application', await post('/api/applications', 'tok-vol1', { opportunityId: M }), 409, 'DUPLICATE_APPLICATION');
  check('still exactly one application', (await Application.countDocuments({ volunteer: ctx.vol1Id, opportunity: M })) === 1);
  r = await post('/api/applications', 'tok-vol2', { opportunityId: M });
  ctx.app2 = idOf(r);
  r = await post('/api/applications', 'tok-vol3', { opportunityId: M, message: null });
  check('apply with message:null is accepted', r.status === 201, brief(r));
  ctx.app3 = idOf(r);

  r = await get(`/api/opportunities/${M}`, 'tok-vol1');
  check('opportunity detail shows myApplication for the applicant', r.body.data.myApplication?.status === 'pending' && r.body.data.myApplication._id === ctx.app1, brief(r));
  r = await get(`/api/opportunities/${M}`, 'tok-vol4');
  check('...and null for others', r.body.data.myApplication === null);

  expectErr('apply: invalid opportunityId', await post('/api/applications', 'tok-vol4', { opportunityId: 'nope' }), 400, 'VALIDATION_ERROR');
  expectErr('apply: missing opportunityId', await post('/api/applications', 'tok-vol4', {}), 400, 'VALIDATION_ERROR');
  expectErr('apply: unknown opportunity', await post('/api/applications', 'tok-vol4', { opportunityId: String(new mongoose.Types.ObjectId()) }), 404, 'NOT_FOUND');
  r = await post('/api/applications', 'tok-vol4', { opportunityId: M, message: 'x'.repeat(1001) });
  expectErr('apply: message too long', r, 400, 'VALIDATION_ERROR');

  // closed / draft / expired deadline
  r = await post('/api/opportunities', 'tok-orgA', oppPayload({ title: 'Closed opportunity test' }));
  const closed = idOf(r);
  r = await put(`/api/opportunities/${closed}`, 'tok-orgA', { status: 'closed' });
  check('org can close an opportunity', r.status === 200 && r.body.data.status === 'closed', brief(r));
  expectErr('apply to closed', await post('/api/applications', 'tok-vol4', { opportunityId: closed }), 409, 'OPPORTUNITY_CLOSED');
  expectErr('apply to draft', await post('/api/applications', 'tok-vol4', { opportunityId: ctx.draft }), 409, 'OPPORTUNITY_CLOSED');
  r = await post('/api/opportunities', 'tok-orgA', oppPayload({ title: 'Deadline passed test', startDate: iso(5), endDate: iso(6), applicationDeadline: iso(-1) }));
  expectOk('create opportunity whose application deadline already passed', r, 201);
  expectErr('apply after application deadline', await post('/api/applications', 'tok-vol4', { opportunityId: idOf(r) }), 409, 'OPPORTUNITY_CLOSED');

  // org listing + access
  r = await get(`/api/opportunities/${M}/applications`, 'tok-orgA');
  check('orgA lists applications of M', r.status === 200 && r.body.data.items.length === 3 && r.body.data.items[0].volunteer?.fullName && 'hoursRecorded' in r.body.data.items[0] && r.body.data.opportunity?.volunteersNeeded === 2, brief(r));
  r = await get(`/api/opportunities/${M}/applications?status=pending`, 'tok-orgA');
  check('...filtered by status', r.status === 200 && r.body.data.items.length === 3);
  r = await get(`/api/opportunities/${M}/applications?status=accepted`, 'tok-orgA');
  check('...filtered by status (none accepted yet)', r.status === 200 && r.body.data.items.length === 0);
  expectErr('org B cannot list org A applications', await get(`/api/opportunities/${M}/applications`, 'tok-orgB'), 403, 'FORBIDDEN');
  expectErr('volunteer cannot list applications', await get(`/api/opportunities/${M}/applications`, 'tok-vol1'), 403, 'FORBIDDEN');
  expectOk('admin can list applications', await get(`/api/opportunities/${M}/applications`, 'tok-admin'));

  // decisions
  expectErr('org B cannot accept', await patch(`/api/applications/${ctx.app1}/status`, 'tok-orgB', { status: 'accepted' }), 403, 'FORBIDDEN');
  expectErr('volunteer cannot accept', await patch(`/api/applications/${ctx.app1}/status`, 'tok-vol1', { status: 'accepted' }), 403, 'FORBIDDEN');
  expectErr('invalid status value', await patch(`/api/applications/${ctx.app1}/status`, 'tok-orgA', { status: 'pending' }), 400, 'VALIDATION_ERROR');
  expectErr('missing status', await patch(`/api/applications/${ctx.app1}/status`, 'tok-orgA', {}), 400, 'VALIDATION_ERROR');
  expectErr('unknown application', await patch(`/api/applications/${new mongoose.Types.ObjectId()}/status`, 'tok-orgA', { status: 'accepted' }), 404, 'NOT_FOUND');
  r = await patch(`/api/applications/${ctx.app1}/status`, 'tok-orgA', { status: 'accepted', note: 'Welcome aboard' });
  check('accept vol1', r.status === 200 && r.body.data.status === 'accepted' && r.body.data.volunteer?.fullName, brief(r));
  check('M.acceptedCount === 1', (await Opportunity.findById(M)).acceptedCount === 1);
  expectErr('accept twice', await patch(`/api/applications/${ctx.app1}/status`, 'tok-orgA', { status: 'accepted' }), 409, 'CONFLICT');
  expectOk('accept vol2 (capacity 2)', await patch(`/api/applications/${ctx.app2}/status`, 'tok-orgA', { status: 'accepted' }));
  check('M.acceptedCount === 2', (await Opportunity.findById(M)).acceptedCount === 2);
  expectErr('accept vol3 beyond capacity', await patch(`/api/applications/${ctx.app3}/status`, 'tok-orgA', { status: 'accepted' }), 409, 'OPPORTUNITY_FULL');
  check('M.acceptedCount still 2 and vol3 still pending', (await Opportunity.findById(M)).acceptedCount === 2 && (await Application.findById(ctx.app3)).status === 'pending');
  expectErr('apply to a full opportunity', await post('/api/applications', 'tok-vol4', { opportunityId: M }), 409, 'OPPORTUNITY_FULL');
  r = await get(`/api/opportunities/${M}`);
  check('detail reports isFull / spotsLeft 0', r.body.data.isFull === true && r.body.data.spotsLeft === 0 && r.body.data.isAcceptingApplications === false);
  r = await patch(`/api/applications/${ctx.app3}/status`, 'tok-orgA', { status: 'rejected', note: 'Not this time' });
  check('reject vol3 (with note)', r.status === 200 && r.body.data.status === 'rejected', brief(r));
  expectErr('cancelled/decided: reject again', await patch(`/api/applications/${ctx.app3}/status`, 'tok-orgA', { status: 'rejected' }), 409, 'CONFLICT');
  const a3 = await Application.findById(ctx.app3);
  check('statusHistory recorded (pending -> rejected, with note)', a3.statusHistory.length === 2 && a3.statusHistory[1].status === 'rejected' && a3.statusHistory[1].note === 'Not this time', a3.statusHistory);

  // volunteer side
  r = await get('/api/applications/me', 'tok-vol1');
  check('GET /applications/me returns populated opportunity', r.status === 200 && r.body.data.items.length === 1 && r.body.data.items[0].opportunity?.title && r.body.data.items[0].opportunity.organization?.name, brief(r));
  r = await get('/api/applications/me?status=accepted', 'tok-vol1');
  check('GET /applications/me?status=accepted', r.body.data.items.length === 1);
  r = await get('/api/applications/me?status=rejected', 'tok-vol1');
  check('GET /applications/me?status=rejected (none)', r.body.data.items.length === 0);
  r = await get('/api/applications/me?status=rejected', 'tok-vol3');
  check('vol3 sees own rejected application', r.body.data.items.length === 1);

  expectErr('vol1 cannot cancel vol3 application', await patch(`/api/applications/${ctx.app3}/cancel`, 'tok-vol1'), 403, 'FORBIDDEN');
  expectErr('org cannot use the volunteer cancel route', await patch(`/api/applications/${ctx.app2}/cancel`, 'tok-orgA'), 403, 'FORBIDDEN');
  expectErr('cancel a rejected application', await patch(`/api/applications/${ctx.app3}/cancel`, 'tok-vol3'), 409, 'CONFLICT');
  r = await patch(`/api/applications/${ctx.app2}/cancel`, 'tok-vol2');
  check('vol2 cancels own accepted application', r.status === 200 && r.body.data.status === 'cancelled', brief(r));
  check('cancelling an accepted application frees a spot (acceptedCount 1)', (await Opportunity.findById(M)).acceptedCount === 1);
  expectErr('cancel twice', await patch(`/api/applications/${ctx.app2}/cancel`, 'tok-vol2'), 409, 'CONFLICT');
  expectErr('cancel unknown application', await patch(`/api/applications/${new mongoose.Types.ObjectId()}/cancel`, 'tok-vol2'), 404, 'NOT_FOUND');
  expectErr('accept a cancelled application', await patch(`/api/applications/${ctx.app2}/status`, 'tok-orgA', { status: 'accepted' }), 409, 'CONFLICT');
  r = await post('/api/applications', 'tok-vol4', { opportunityId: M, message: 'Taking the freed spot' });
  check('freed spot can be applied for', r.status === 201, brief(r));
  ctx.app4 = idOf(r);
  r = await post('/api/applications', 'tok-vol2', { opportunityId: M, message: 'Re-applying' });
  check('vol2 re-applies after cancelling (same document reused, back to pending)', r.status === 201 && r.body.data._id === ctx.app2 && r.body.data.status === 'pending', brief(r));
  check('...and only one application document exists for vol2/M', (await Application.countDocuments({ volunteer: ctx.vol2Id, opportunity: M })) === 1);

  // org B cannot see org A's application statuses through hours etc. (covered below)
}

async function hours() {
  section('5. Volunteer hours');
  // Opportunity H: created in the future (API refuses past starts), then moved into the past directly in the DB.
  let r = await post('/api/opportunities', 'tok-orgA', oppPayload({ title: 'Hours tracking event', startDate: iso(2), endDate: iso(3), applicationDeadline: undefined, volunteersNeeded: 5 }));
  ctx.H = idOf(r);
  const H = ctx.H;
  const apps = {};
  for (const n of [1, 2, 5]) {
    r = await post('/api/applications', `tok-vol${n}`, { opportunityId: H });
    apps[n] = idOf(r);
  }
  ctx.hApps = apps;
  expectOk('accept vol1 for H', await patch(`/api/applications/${apps[1]}/status`, 'tok-orgA', { status: 'accepted' }));
  expectOk('accept vol5 for H', await patch(`/api/applications/${apps[5]}/status`, 'tok-orgA', { status: 'accepted' }));
  // vol2 stays pending
  await Opportunity.updateOne({ _id: H }, { $set: { startDate: new Date(Date.now() - 3 * DAY), endDate: new Date(Date.now() - 1 * DAY) } });

  r = await patch(`/api/applications/${apps[1]}/cancel`, 'tok-vol1');
  expectErr('cancel after the event started', r, 409, 'CONFLICT');
  r = await put(`/api/opportunities/${H}`, 'tok-orgA', { volunteersNeeded: 1 });
  check('cannot lower volunteersNeeded below acceptedCount', r.status === 400 && hasDetail(r, 'volunteersNeeded'), brief(r));

  const rec = (n, over) => post('/api/hours', 'tok-orgA', { applicationId: apps[n], date: dayStr(-2), hours: 3, attendanceStatus: 'present', notes: 'Great work', ...over });
  expectErr('record hours for a PENDING application', await rec(2), 409, 'CONFLICT');
  expectErr('org B cannot record hours', await post('/api/hours', 'tok-orgB', { applicationId: apps[1], date: dayStr(-2), hours: 3 }), 403, 'FORBIDDEN');
  expectErr('missing applicationId', await post('/api/hours', 'tok-orgA', { date: dayStr(-2), hours: 3 }), 400, 'VALIDATION_ERROR');
  expectErr('future date', await rec(1, { date: dayStr(2) }), 400, 'VALIDATION_ERROR');
  expectErr('date far outside the opportunity window', await rec(1, { date: dayStr(-30) }), 400, 'VALIDATION_ERROR');
  expectErr('invalid date', await rec(1, { date: 'garbage' }), 400, 'VALIDATION_ERROR');
  expectErr('hours > 24', await rec(1, { hours: 25 }), 400, 'VALIDATION_ERROR');
  expectErr('negative hours', await rec(1, { hours: -1 }), 400, 'VALIDATION_ERROR');
  expectErr('present with 0 hours', await rec(1, { hours: 0 }), 400, 'VALIDATION_ERROR');
  expectErr('bad attendance status', await rec(1, { attendanceStatus: 'maybe' }), 400, 'VALIDATION_ERROR');
  expectErr('unknown application', await post('/api/hours', 'tok-orgA', { applicationId: String(new mongoose.Types.ObjectId()), date: dayStr(-2), hours: 3 }), 404, 'NOT_FOUND');
  check('failed attempts created no hours', (await VolunteerHours.countDocuments()) === 0);

  r = await rec(1);
  check('record 3h present for accepted vol1', r.status === 201 && r.body.data.hours === 3 && r.body.data.opportunitySnapshot?.title === 'Hours tracking event' && r.body.data.opportunitySnapshot?.organizationName === 'Green Org A', brief(r));
  ctx.hr1 = idOf(r);
  check('User.totalHours updated to 3', (await User.findById(ctx.vol1Id)).totalHours === 3);
  r = await get('/api/auth/me', 'tok-vol1');
  check('/auth/me exposes totalHours 3', r.body.data.user.totalHours === 3);
  expectErr('duplicate record same application + day', await rec(1), 409, 'CONFLICT');
  r = await rec(1, { date: dayStr(-3), hours: 0, attendanceStatus: 'absent' });
  check('absent with 0 hours accepted, not counted', r.status === 201 && (await User.findById(ctx.vol1Id)).totalHours === 3, brief(r));
  r = await rec(1, { date: dayStr(-3), hours: 6, attendanceStatus: 'excused' });
  expectErr('second record same day (even excused)', r, 409, 'CONFLICT');
  r = await rec(1, { date: dayStr(-1), hours: 2, attendanceStatus: 'late' });
  check('late counts toward the total (3 + 2 = 5)', r.status === 201 && (await User.findById(ctx.vol1Id)).totalHours === 5, brief(r));
  ctx.hrLate = idOf(r);
  r = await rec(5, { hours: 2 });
  check('record 2h for vol5', r.status === 201 && (await User.findById(ctx.vol5Id)).totalHours === 2, brief(r));

  r = await put(`/api/hours/${ctx.hrLate}`, 'tok-orgA', { hours: 1 });
  check('PUT /hours/:id updates hours (total 4)', r.status === 200 && r.body.data.hours === 1 && (await User.findById(ctx.vol1Id)).totalHours === 4, brief(r));
  expectErr('org B cannot PUT hours', await put(`/api/hours/${ctx.hrLate}`, 'tok-orgB', { hours: 5 }), 403, 'FORBIDDEN');
  expectErr('org B cannot DELETE hours', await del(`/api/hours/${ctx.hrLate}`, 'tok-orgB'), 403, 'FORBIDDEN');
  expectErr('PUT unknown hours', await put(`/api/hours/${new mongoose.Types.ObjectId()}`, 'tok-orgA', { hours: 1 }), 404, 'NOT_FOUND');
  r = await del(`/api/hours/${ctx.hrLate}`, 'tok-orgA');
  check('DELETE /hours/:id recomputes total (3)', r.status === 200 && (await User.findById(ctx.vol1Id)).totalHours === 3, brief(r));

  r = await get('/api/hours/me', 'tok-vol1');
  check('GET /hours/me', r.status === 200 && r.body.data.items.length === 2 && r.body.data.totalHours === 3, brief(r));
  r = await get('/api/hours/me', 'tok-vol2');
  check('GET /hours/me only returns own records', r.status === 200 && r.body.data.items.length === 0);
  r = await get(`/api/opportunities/${H}/hours`, 'tok-orgA');
  check('org lists hours of its opportunity', r.status === 200 && r.body.data.items.length === 3 && r.body.data.items[0].volunteer?.fullName, brief(r));
  expectErr('org B cannot list hours of org A opportunity', await get(`/api/opportunities/${H}/hours`, 'tok-orgB'), 403, 'FORBIDDEN');
  r = await get(`/api/opportunities/${H}/applications`, 'tok-orgA');
  const row1 = r.body.data.items.find((a) => a._id === apps[1]);
  check('applications list shows hoursRecorded per application', row1 && row1.hoursRecorded === 3 && row1.hoursEntries === 2, row1);
}

async function notifications() {
  section('6. Notifications + announcements');
  let r = await get('/api/notifications', 'tok-vol1');
  check('vol1 notifications list', r.status === 200 && r.body.data.items.length >= 2 && typeof r.body.data.unreadCount === 'number', brief(r).status);
  const accepted = r.body.data.items.find((n) => n.title === 'Application accepted');
  check('vol1 received the "accepted" notification (type application_status, link to opportunity)', accepted && accepted.type === 'application_status' && accepted.link.startsWith('/opportunity-details.html?id=') && accepted.isRead === false, accepted);
  check('vol1 received the hours-recorded notification', r.body.data.items.some((n) => /hours recorded/i.test(n.title)));
  r = await get('/api/notifications', 'tok-orgA');
  check('orgA received "New application received"', r.body.data.items.some((n) => n.title === 'New application received'));
  check('orgA received "Application cancelled"', r.body.data.items.some((n) => n.title === 'Application cancelled'));
  r = await get('/api/notifications', 'tok-vol3');
  check('vol3 received the rejection notice with the note', r.body.data.items.some((n) => /not accepted/.test(n.message) && /Not this time/.test(n.message)));

  r = await get('/api/notifications/unread-count', 'tok-vol1');
  const before = r.body.data.count;
  check('unread-count returns { count }', r.status === 200 && typeof before === 'number' && before >= 2, brief(r));
  r = await get('/api/notifications?unread=true', 'tok-vol1');
  check('?unread=true lists only unread', r.body.data.items.length === before && r.body.data.items.every((n) => !n.isRead));
  r = await get('/api/notifications?limit=1', 'tok-vol1');
  check('notifications pagination', r.body.data.items.length === 1 && r.body.data.total >= 2);

  const target = accepted._id;
  expectErr('vol2 cannot mark vol1 notification read', await patch(`/api/notifications/${target}/read`, 'tok-vol2'), 404, 'NOT_FOUND');
  expectErr('vol2 cannot delete vol1 notification', await del(`/api/notifications/${target}`, 'tok-vol2'), 404, 'NOT_FOUND');
  check('notification still exists and is unread', (await Notification.findById(target)).isRead === false);
  expectErr('malformed notification id', await patch('/api/notifications/xyz/read', 'tok-vol1'), 404, 'NOT_FOUND');
  r = await patch(`/api/notifications/${target}/read`, 'tok-vol1');
  check('mark one read', r.status === 200 && r.body.data.isRead === true && Boolean(r.body.data.readAt), brief(r));
  r = await get('/api/notifications/unread-count', 'tok-vol1');
  check('unread-count decremented', r.body.data.count === before - 1, brief(r));

  // announcements (to accepted volunteers of M: only vol1)
  expectErr('org B cannot announce on org A opportunity', await post(`/api/opportunities/${ctx.M}/announcements`, 'tok-orgB', { title: 'Hello team', message: 'Bring water please' }), 403, 'FORBIDDEN');
  expectErr('volunteer cannot announce', await post(`/api/opportunities/${ctx.M}/announcements`, 'tok-vol1', { title: 'Hello team', message: 'Bring water please' }), 403, 'FORBIDDEN');
  expectErr('announcement validation', await post(`/api/opportunities/${ctx.M}/announcements`, 'tok-orgA', { title: 'x', message: 'y' }), 400, 'VALIDATION_ERROR');
  r = await post(`/api/opportunities/${ctx.M}/announcements`, 'tok-orgA', { title: 'Meeting point', message: 'We meet at the north gate at 8am.' });
  check('announcement reaches accepted volunteers only (count 1)', r.status === 200 && r.body.data.count === 1, brief(r));
  r = await get('/api/notifications', 'tok-vol1');
  check('vol1 got the announcement', r.body.data.items.some((n) => n.type === 'announcement' && n.title === 'Meeting point'));
  r = await get('/api/notifications', 'tok-vol4');
  check('pending applicant did not get the announcement', !r.body.data.items.some((n) => n.type === 'announcement'));

  r = await patch('/api/notifications/read-all', 'tok-vol1');
  check('read-all', r.status === 200 && r.body.data.updated >= 1, brief(r));
  r = await get('/api/notifications/unread-count', 'tok-vol1');
  check('unread-count is 0 after read-all', r.body.data.count === 0, brief(r));
  check('other users unaffected by read-all', (await Notification.countDocuments({ user: ctx.vol4Id, isRead: false })) > 0);
  r = await del(`/api/notifications/${target}`, 'tok-vol1');
  check('delete own notification', r.status === 200 && (await Notification.countDocuments({ _id: target })) === 0, brief(r));
  expectErr('delete it again', await del(`/api/notifications/${target}`, 'tok-vol1'), 404, 'NOT_FOUND');
}

async function dashboards() {
  section('7. Dashboards, history, organization endpoints, profile access');
  let r = await get('/api/users/me/dashboard', 'tok-vol1');
  check('volunteer dashboard shape', r.status === 200 && r.body.data.stats && Array.isArray(r.body.data.recommended) && Array.isArray(r.body.data.applications) && Array.isArray(r.body.data.upcoming) && Array.isArray(r.body.data.notifications), brief(r).status);
  const s = r.body.data.stats;
  check('stats: totalHours 3, upcoming 1 (M), completed 1 (H)', s.totalHours === 3 && s.upcomingEvents === 1 && s.completedEvents === 1 && s.activeApplications === 1, s);
  check('recommended excludes opportunities already applied to', !r.body.data.recommended.some((o) => [ctx.M, ctx.H].includes(o._id)) && r.body.data.recommended.length <= 6);
  r = await get('/api/users/me/dashboard', 'tok-vol8');
  check('dashboard works for a brand-new volunteer (recommendations present)', r.status === 200 && r.body.data.recommended.length > 0 && r.body.data.stats.totalHours === 0, brief(r).status);

  r = await get('/api/users/me/history', 'tok-vol1');
  check('volunteer history', r.status === 200 && r.body.data.hours.length === 2 && r.body.data.totalHours === 3 && r.body.data.byCategory.length === 1 && r.body.data.byCategory[0].hours === 3 && r.body.data.pastEvents.length === 1, brief(r));

  r = await get('/api/organizations/me', 'tok-orgA');
  check('GET /organizations/me', r.status === 200 && r.body.data.name === 'Green Org A', brief(r));
  r = await put('/api/organizations/me', 'tok-orgA', {
    name: 'Green Org A',
    mission: 'Greener cities',
    contact: { email: 'hello@orga.test', phone: '123', website: 'https://orga.test' },
    location: { city: 'Amman', country: 'Jordan', address: 'Main St 1' },
    focusAreas: [String(ctx.catA._id), String(new mongoose.Types.ObjectId())],
    verificationStatus: 'verified',
    owner: ctx.adminId,
  });
  check('PUT /organizations/me updates profile (unknown focus area dropped)', r.status === 200 && r.body.data.mission === 'Greener cities' && r.body.data.focusAreas.length === 1 && r.body.data.contact.email === 'hello@orga.test', brief(r));
  const orgDoc = await Organization.findById(ctx.orgAId);
  check('PUT /organizations/me cannot change verificationStatus / owner', orgDoc.verificationStatus === 'pending' && String(orgDoc.owner) === ctx.orgAUserId, orgDoc);
  expectErr('PUT /organizations/me validation', await put('/api/organizations/me', 'tok-orgA', { name: 'x', logoUrl: 'nope' }), 400, 'VALIDATION_ERROR');
  r = await get(`/api/organizations/${ctx.orgAId}`);
  check('public organization profile + open opportunities (anonymous)', r.status === 200 && r.body.data.name === 'Green Org A' && Array.isArray(r.body.data.opportunities) && r.body.data.opportunities.length >= 1 && !('owner' in r.body.data), brief(r).status);
  expectErr('unknown organization', await get(`/api/organizations/${new mongoose.Types.ObjectId()}`), 404, 'NOT_FOUND');

  r = await get('/api/organizations/me/dashboard', 'tok-orgA');
  const st = r.body.data?.stats;
  check('org dashboard shape', r.status === 200 && st && r.body.data.organization && Array.isArray(r.body.data.opportunities) && Array.isArray(r.body.data.recentApplications) && r.body.data.applicationsByStatus, brief(r).status);
  check('org dashboard stats are consistent', st.acceptedVolunteers === 2 && st.totalHours === 5 && st.pendingApplications === 3 && st.totalApplications === 7 && r.body.data.applicationsByStatus.rejected === 1, { st, byStatus: r.body.data.applicationsByStatus });
  check('dashboard opportunities carry applicationCounts', r.body.data.opportunities.every((o) => o.applicationCounts && 'pending' in o.applicationCounts));
  r = await get('/api/organizations/me/opportunities', 'tok-orgA');
  const mRow = r.body.data.items?.find((o) => o._id === ctx.M);
  check('org opportunities list with applicationCounts', r.status === 200 && mRow && mRow.applicationCounts.accepted === 1 && mRow.applicationCounts.pending === 2 && mRow.applicationCounts.rejected === 1, mRow);
  check('org opportunities list includes drafts', r.body.data.items.some((o) => o._id === ctx.draft));
  r = await get('/api/organizations/me/opportunities?status=draft', 'tok-orgA');
  check('org opportunities ?status=draft', r.body.data.items.length === 1 && r.body.data.items[0]._id === ctx.draft);
  r = await get('/api/organizations/me/opportunities', 'tok-orgB');
  check('org B sees none of org A opportunities', r.status === 200 && r.body.data.items.length === 0, brief(r));
  r = await get('/api/organizations/me/volunteers', 'tok-orgA');
  const v1 = r.body.data.items?.find((v) => v.volunteer._id === ctx.vol1Id);
  check('org volunteers: accepted volunteers grouped, hoursWithOrg', r.status === 200 && r.body.data.items.length === 2 && v1 && v1.opportunities.length === 2 && v1.hoursWithOrg === 3 && !('supabaseId' in v1.volunteer), brief(r));

  // volunteer profile access
  r = await get(`/api/users/${ctx.vol1Id}`, 'tok-vol1');
  check('GET /users/:id self', r.status === 200 && r.body.data.user.email === 'vol1@test.local' && r.body.data.hoursSummary.totalHours === 3, brief(r));
  r = await get(`/api/users/${ctx.vol1Id}`, 'tok-orgA');
  check('GET /users/:id by org with an application from them (limited fields)', r.status === 200 && r.body.data.user.fullName && !('supabaseId' in r.body.data.user) && !('status' in r.body.data.user), brief(r));
  expectErr('GET /users/:id by an unrelated org', await get(`/api/users/${ctx.vol1Id}`, 'tok-orgB'), 403, 'FORBIDDEN');
  expectErr('GET /users/:id by another volunteer', await get(`/api/users/${ctx.vol1Id}`, 'tok-vol2'), 403, 'FORBIDDEN');
  expectOk('GET /users/:id by admin', await get(`/api/users/${ctx.vol1Id}`, 'tok-admin'));
  expectErr('GET /users/:id unknown', await get(`/api/users/${new mongoose.Types.ObjectId()}`, 'tok-admin'), 404, 'NOT_FOUND');
}

async function admin() {
  section('8. Admin');
  let r = await get('/api/admin/stats', 'tok-admin');
  const d = r.body.data;
  check('stats shape', r.status === 200 && d.totals && d.applicationsByStatus && Array.isArray(d.opportunitiesByCategory) && d.monthly?.length === 6 && Array.isArray(d.topOrganizations), brief(r).status);
  check('stats totals', d.totals.users === 12 && d.totals.admins === 1 && d.totals.organizations === 2 && d.totals.volunteers === 9 && d.totals.hours === 5, d.totals);
  check('stats: this month is counted in monthly', d.monthly[5].users === 12 && d.monthly[5].opportunities > 0 && d.monthly[5].applications > 0, d.monthly[5]);
  check('stats: topOrganizations entries include _id (for organization.html?id=), name, counts', d.topOrganizations.length >= 1 && d.topOrganizations.every((o) => typeof o._id === 'string' && /^[a-f\d]{24}$/i.test(o._id) && o.name && typeof o.opportunities === 'number' && typeof o.volunteers === 'number'), d.topOrganizations);
  check('stats: top org is Green Org A with 2 accepted volunteers', d.topOrganizations[0]?.name === 'Green Org A' && d.topOrganizations[0]._id === ctx.orgAId && d.topOrganizations[0].volunteers === 2, d.topOrganizations[0]);
  check('stats: opportunitiesByCategory has name/count', d.opportunitiesByCategory.every((c) => c.name && typeof c.count === 'number'));

  // users
  r = await get('/api/admin/users', 'tok-admin');
  check('GET /admin/users', r.status === 200 && r.body.data.total === 12 && r.body.data.items.length === 12, brief(r).status);
  const totalUsers = r.body.data.total;
  r = await get('/api/admin/users?role=organization', 'tok-admin');
  check('filter role=organization', r.body.data.total === 2 && r.body.data.items.every((u) => u.role === 'organization' && u.organization?.name));
  r = await get('/api/admin/users?q=volunteer%205', 'tok-admin');
  check('search q=', r.body.data.total === 1 && r.body.data.items[0].email === 'vol5@test.local', brief(r).status);
  r = await get('/api/admin/users?limit=5&page=2', 'tok-admin');
  check('users pagination', r.body.data.items.length === 5 && r.body.data.page === 2 && r.body.data.totalPages === 3);
  r = await get('/api/admin/users?status=suspended', 'tok-admin');
  check('filter status=suspended (none yet)', r.body.data.total === 0);
  ctx.totalUsers = totalUsers;

  // change role / status
  expectErr('admin cannot change own role', await patch(`/api/admin/users/${ctx.adminId}`, 'tok-admin', { role: 'volunteer' }), 403, 'FORBIDDEN');
  expectErr('admin cannot change own status', await patch(`/api/admin/users/${ctx.adminId}`, 'tok-admin', { status: 'suspended' }), 403, 'FORBIDDEN');
  expectErr('invalid role value', await patch(`/api/admin/users/${ctx.vol6Id}`, 'tok-admin', { role: 'superuser' }), 400, 'VALIDATION_ERROR');
  expectErr('empty patch', await patch(`/api/admin/users/${ctx.vol6Id}`, 'tok-admin', {}), 400, 'VALIDATION_ERROR');
  expectErr('unknown user', await patch(`/api/admin/users/${new mongoose.Types.ObjectId()}`, 'tok-admin', { role: 'volunteer' }), 404, 'NOT_FOUND');
  expectErr('non-admin cannot PATCH users', await patch(`/api/admin/users/${ctx.vol6Id}`, 'tok-orgA', { role: 'admin' }), 403, 'FORBIDDEN');
  r = await patch(`/api/admin/users/${ctx.vol6Id}`, 'tok-admin', { role: 'organization' });
  check('admin changes vol6 to organization (organization profile auto-created)', r.status === 200 && r.body.data.role === 'organization' && Boolean(r.body.data.organization), brief(r));
  r = await get('/api/organizations/me', 'tok-vol6');
  check('vol6 now passes organization guards immediately', r.status === 200 && Boolean(r.body.data?._id), brief(r));
  r = await get('/api/applications/me', 'tok-vol6');
  expectErr('...and no longer volunteer guards', r, 403, 'FORBIDDEN');
  r = await patch(`/api/admin/users/${ctx.vol6Id}`, 'tok-admin', { role: 'volunteer' });
  check('admin changes vol6 back to volunteer', r.status === 200 && r.body.data.role === 'volunteer', brief(r));
  r = await patch(`/api/admin/users/${ctx.vol4Id}`, 'tok-admin', { status: 'suspended' });
  check('admin suspends vol4', r.status === 200 && r.body.data.status === 'suspended', brief(r));
  expectErr('suspended user: GET /notifications', await get('/api/notifications', 'tok-vol4'), 403, 'ACCOUNT_SUSPENDED');
  expectErr('suspended user: GET /auth/me', await get('/api/auth/me', 'tok-vol4'), 403, 'ACCOUNT_SUSPENDED');
  expectErr('suspended user: POST /applications', await post('/api/applications', 'tok-vol4', { opportunityId: ctx.M }), 403, 'ACCOUNT_SUSPENDED');
  expectErr('suspended user: PUT /users/me', await put('/api/users/me', 'tok-vol4', { fullName: 'Still Here' }), 403, 'ACCOUNT_SUSPENDED');
  expectErr('suspended user: POST /auth/sync', await post('/api/auth/sync', 'tok-vol4'), 403, 'ACCOUNT_SUSPENDED');
  r = await get(`/api/opportunities/${ctx.M}`, 'tok-vol4');
  check('suspended user: public pages still readable (anonymous-like)', r.status === 200, brief(r).status);
  r = await get('/api/admin/users?status=suspended', 'tok-admin');
  check('filter status=suspended finds vol4', r.body.data.total === 1 && r.body.data.items[0]._id === ctx.vol4Id);
  r = await patch(`/api/admin/users/${ctx.vol4Id}`, 'tok-admin', { status: 'active' });
  check('admin reactivates vol4', r.status === 200 && r.body.data.status === 'active', brief(r));
  expectOk('reactivated user can use the API again', await get('/api/notifications', 'tok-vol4'));
  r = await patch(`/api/admin/users/${ctx.vol4Id}`, 'tok-admin', { role: 'volunteer', status: 'active' });
  check('no-op patch is fine', r.status === 200);

  // organizations
  r = await get('/api/admin/organizations', 'tok-admin');
  check('GET /admin/organizations (with opportunityCount, owner)', r.status === 200 && r.body.data.total === 3 && r.body.data.items.every((o) => typeof o.opportunityCount === 'number' && o.owner?.email), brief(r).status);
  r = await get('/api/admin/organizations?verificationStatus=verified', 'tok-admin');
  check('filter verificationStatus=verified (none yet)', r.body.data.total === 0);
  r = await get('/api/admin/organizations?q=green', 'tok-admin');
  check('organization search', r.body.data.total === 1);
  expectErr('invalid verificationStatus', await patch(`/api/admin/organizations/${ctx.orgAId}`, 'tok-admin', { verificationStatus: 'great' }), 400, 'VALIDATION_ERROR');
  expectErr('non-admin cannot verify', await patch(`/api/admin/organizations/${ctx.orgAId}`, 'tok-orgA', { verificationStatus: 'verified' }), 403, 'FORBIDDEN');
  r = await patch(`/api/admin/organizations/${ctx.orgAId}`, 'tok-admin', { verificationStatus: 'verified' });
  check('admin verifies org A', r.status === 200 && r.body.data.verificationStatus === 'verified', brief(r));
  r = await get('/api/notifications', 'tok-orgA');
  check('org A owner notified of verification', r.body.data.items.some((n) => n.title === 'Organization verification update' && /verified/.test(n.message)));
  r = await get(`/api/opportunities/${ctx.M}`);
  check('public opportunity shows organization verificationStatus', r.body.data.organization.verificationStatus === 'verified');
  r = await patch(`/api/admin/organizations/${ctx.orgBId}`, 'tok-admin', { verificationStatus: 'rejected' });
  check('admin rejects org B', r.status === 200 && r.body.data.verificationStatus === 'rejected', brief(r));
  expectErr('rejected organization cannot publish', await post('/api/opportunities', 'tok-orgB', oppPayload({ title: 'Rejected org opportunity' })), 403, 'FORBIDDEN');
  await patch(`/api/admin/organizations/${ctx.orgBId}`, 'tok-admin', { verificationStatus: 'verified' });
  expectOk('verified again: org B can publish', await post('/api/opportunities', 'tok-orgB', oppPayload({ title: 'Org B first opportunity' })), 201);

  // categories
  r = await get('/api/categories');
  check('GET /categories: active only, with opportunityCount', r.status === 200 && r.body.data.length === 2 && r.body.data.find((c) => c._id === String(ctx.catA._id))?.opportunityCount >= 1, brief(r).status);
  r = await post('/api/categories', 'tok-admin', { name: 'Test Cat C', icon: '🌱', color: '#112233', description: 'Created in a test' });
  check('admin creates a category (slug auto-generated)', r.status === 201 && r.body.data.slug === 'test-cat-c' && r.body.data.isActive === true, brief(r));
  const catC = idOf(r);
  expectErr('duplicate category name', await post('/api/categories', 'tok-admin', { name: 'Test Cat C' }), 409, 'CONFLICT');
  expectErr('category: missing name', await post('/api/categories', 'tok-admin', {}), 400, 'VALIDATION_ERROR');
  r = await post('/api/categories', 'tok-admin', { name: 'Bad colour', color: 'red' });
  check('category: bad colour', r.status === 400 && hasDetail(r, 'color'), brief(r));
  r = await put(`/api/categories/${catC}`, 'tok-admin', { name: 'Test Cat C2', isActive: false });
  check('admin updates category (rename + deactivate)', r.status === 200 && r.body.data.name === 'Test Cat C2' && r.body.data.slug === 'test-cat-c2' && r.body.data.isActive === false, brief(r));
  r = await get('/api/categories');
  check('inactive category hidden from public list', !r.body.data.some((c) => c._id === catC));
  r = await get('/api/admin/categories', 'tok-admin');
  check('admin list includes inactive + totals', r.status === 200 && r.body.data.some((c) => c._id === catC && c.isActive === false) && r.body.data.find((c) => c._id === String(ctx.catA._id)).totalOpportunities >= 3, brief(r).status);
  r = await post('/api/opportunities', 'tok-orgA', oppPayload({ category: catC, title: 'Uses an inactive category' }));
  check('cannot create an opportunity in an inactive category', r.status === 400 && hasDetail(r, 'category'), brief(r));
  expectErr('DELETE a category that is in use', await del(`/api/categories/${ctx.catA._id}`, 'tok-admin'), 409, 'CONFLICT');
  check('used category still exists', (await Category.countDocuments({ _id: ctx.catA._id })) === 1);
  r = await del(`/api/categories/${catC}`, 'tok-admin');
  check('DELETE an unused category', r.status === 200 && (await Category.countDocuments({ _id: catC })) === 0, brief(r));
  expectErr('DELETE unknown category', await del(`/api/categories/${catC}`, 'tok-admin'), 404, 'NOT_FOUND');
  expectErr('volunteer cannot DELETE category', await del(`/api/categories/${ctx.catB._id}`, 'tok-vol1'), 403, 'FORBIDDEN');

  // opportunities moderation
  r = await get('/api/admin/opportunities', 'tok-admin');
  check('GET /admin/opportunities (all statuses incl. draft, populated)', r.status === 200 && r.body.data.items.some((o) => o._id === ctx.draft) && r.body.data.items.every((o) => o.category?.name && o.organization?.name), brief(r).status);
  r = await get('/api/admin/opportunities?status=draft', 'tok-admin');
  check('?status=draft', r.body.data.total === 1 && r.body.data.items[0]._id === ctx.draft);
  r = await get('/api/admin/opportunities?q=hours', 'tok-admin');
  check('?q= title search', r.body.data.total === 1 && r.body.data.items[0]._id === ctx.H);
  expectErr('non-admin: /admin/opportunities', await get('/api/admin/opportunities', 'tok-orgA'), 403, 'FORBIDDEN');
  r = await patch(`/api/admin/opportunities/${ctx.M}`, 'tok-admin', { isFeatured: true });
  check('admin PATCH isFeatured', r.status === 200 && r.body.data.isFeatured === true, brief(r));
  r = await get('/api/opportunities?featured=true');
  check('featured filter now finds M', r.body.data.items.length === 1 && r.body.data.items[0]._id === ctx.M);
  expectErr('PATCH invalid status', await patch(`/api/admin/opportunities/${ctx.M}`, 'tok-admin', { status: 'bogus' }), 400, 'VALIDATION_ERROR');
  expectErr('PATCH empty body', await patch(`/api/admin/opportunities/${ctx.M}`, 'tok-admin', {}), 400, 'VALIDATION_ERROR');
  expectErr('PATCH isFeatured not boolean', await patch(`/api/admin/opportunities/${ctx.M}`, 'tok-admin', { isFeatured: 'maybe' }), 400, 'VALIDATION_ERROR');
  r = await patch(`/api/admin/opportunities/${ctx.M}`, 'tok-admin', { isFeatured: false, status: 'cancelled' });
  check('admin cancels M (and unfeatures)', r.status === 200 && r.body.data.status === 'cancelled' && r.body.data.isFeatured === false, brief(r));
  r = await get('/api/notifications', 'tok-vol1');
  check('applicants notified of the admin cancellation', r.body.data.items.some((n) => /cancelled by an administrator/.test(n.message)));
  r = await get('/api/opportunities');
  check('cancelled opportunity vanishes from the public list', !r.body.data.items.some((o) => o._id === ctx.M));
  expectErr('cannot apply to a cancelled opportunity', await post('/api/applications', 'tok-vol5', { opportunityId: ctx.M }), 409, 'OPPORTUNITY_CLOSED');
  r = await patch(`/api/admin/opportunities/${ctx.M}`, 'tok-admin', { status: 'open' });
  check('admin reopens M', r.status === 200 && r.body.data.status === 'open', brief(r));

  // applications + activity
  r = await get('/api/admin/applications', 'tok-admin');
  check('GET /admin/applications (populated)', r.status === 200 && r.body.data.total === 7 && r.body.data.items.every((a) => a.volunteer?.fullName && a.opportunity?.title && a.organization?.name), brief(r).status);
  r = await get('/api/admin/applications?status=accepted', 'tok-admin');
  check('filter accepted', r.body.data.total === 3 && r.body.data.items.every((a) => a.status === 'accepted'), brief(r).status);
  r = await get('/api/admin/applications?status=cancelled', 'tok-admin');
  check('filter cancelled (none: vol2 re-applied)', r.body.data.total === 0);
  r = await get('/api/admin/activity', 'tok-admin');
  const actions = new Set(r.body.data.items.map((a) => a.action));
  check('GET /admin/activity (populated actors)', r.status === 200 && r.body.data.items.length > 0 && r.body.data.items.every((a) => a.summary) && r.body.data.items.some((a) => a.actor?.fullName), brief(r).status);
  r = await get('/api/admin/activity?limit=50', 'tok-admin');
  const all = new Set(r.body.data.items.map((a) => a.action));
  for (const a of ['application.created', 'application.accepted', 'opportunity.created', 'hours.recorded', 'user.role_changed', 'category.created']) {
    check(`activity log contains ${a}`, all.has(a) || actions.has(a), [...all]);
  }
  expectErr('non-admin: /admin/activity', await get('/api/admin/activity', 'tok-vol1'), 403, 'FORBIDDEN');
  expectErr('non-admin: /admin/applications', await get('/api/admin/applications', 'tok-vol1'), 403, 'FORBIDDEN');
}

async function extras() {
  section('8b. Requirements, multi-category filter, cities, contact messages, achievements');

  // --- requirements -------------------------------------------------------------------------
  let r = await post('/api/opportunities', 'tok-orgA', oppPayload({ title: 'Requirements checklist event', requirements: ['  Bring gloves  ', 'Be ready to make an impact', ''] }));
  expectOk('create opportunity with requirements', r, 201);
  const reqOpp = r.body.data;
  check('requirements are trimmed, blanks dropped and returned', Array.isArray(reqOpp.requirements) && reqOpp.requirements.join('|') === 'Bring gloves|Be ready to make an impact', reqOpp.requirements);
  r = await get('/api/opportunities/' + reqOpp._id);
  check('GET /opportunities/:id returns requirements', r.status === 200 && r.body.data.requirements.length === 2, brief(r));
  r = await get('/api/opportunities?q=Requirements+checklist');
  check('listing items carry requirements', r.status === 200 && r.body.data.items.some((o) => o._id === reqOpp._id && o.requirements.length === 2), brief(r).status);
  r = await post('/api/opportunities', 'tok-orgA', oppPayload({ title: 'Plain event without requirements' }));
  check('requirements default to an empty array', r.status === 201 && Array.isArray(r.body.data.requirements) && r.body.data.requirements.length === 0, brief(r));
  const plainId = idOf(r);
  r = await post('/api/opportunities', 'tok-orgA', oppPayload({ requirements: Array.from({ length: 11 }, (_, i) => 'Item ' + i) }));
  check('create rejects 11 requirements (400 + details.requirements)', r.status === 400 && r.body?.error?.code === 'VALIDATION_ERROR' && hasDetail(r, 'requirements'), brief(r));
  r = await post('/api/opportunities', 'tok-orgA', oppPayload({ requirements: ['x'.repeat(121)] }));
  check('create rejects a requirement longer than 120 characters', r.status === 400 && r.body?.error?.code === 'VALIDATION_ERROR', brief(r));
  r = await post('/api/opportunities', 'tok-orgA', oppPayload({ requirements: 'bring gloves' }));
  check('requirements must be an array', r.status === 400, brief(r));
  r = await put('/api/opportunities/' + reqOpp._id, 'tok-orgA', { requirements: ['Only one now'] });
  check('PUT updates requirements', r.status === 200 && r.body.data.requirements.join() === 'Only one now', brief(r));
  r = await put('/api/opportunities/' + reqOpp._id, 'tok-orgA', { title: 'Requirements checklist event' });
  check('PUT without requirements leaves them untouched', r.status === 200 && r.body.data.requirements.length === 1, brief(r));
  r = await put('/api/opportunities/' + reqOpp._id, 'tok-orgA', { requirements: [] });
  check('PUT can clear requirements', r.status === 200 && r.body.data.requirements.length === 0, brief(r));

  // --- comma-separated category filter ---------------------------------------------------------
  r = await post('/api/opportunities', 'tok-orgA', oppPayload({ title: 'Education category test event', category: String(ctx.catB._id), location: { type: 'onsite', city: 'Zarqa', country: 'Jordan' } }));
  expectOk('create opportunity in category B', r, 201);
  const catBOpp = idOf(r);
  const slugA = ctx.catA.slug, slugB = ctx.catB.slug;
  const idsOf = (res) => (res.body?.data?.items || []).map((o) => o._id);
  r = await get('/api/opportunities?category=' + slugB);
  check('category=<one slug> still works', r.status === 200 && idsOf(r).includes(catBOpp) && !idsOf(r).includes(reqOpp._id), brief(r).status);
  r = await get(['/api/opportunities?category=', slugA, ',', slugB, '&limit=50'].join(''));
  check('category=<slugA>,<slugB> returns both categories', r.status === 200 && idsOf(r).includes(catBOpp) && idsOf(r).includes(reqOpp._id), brief(r).status);
  r = await get('/api/opportunities?category=' + ctx.catA._id + ',' + ctx.catB._id + '&limit=50');
  check('category accepts a comma-separated list of ids', r.status === 200 && idsOf(r).includes(catBOpp) && idsOf(r).includes(reqOpp._id), brief(r).status);
  r = await get('/api/opportunities?category=' + slugB + ',' + ctx.catA._id + '&limit=50');
  check('category accepts slugs and ids mixed', r.status === 200 && idsOf(r).includes(catBOpp) && idsOf(r).includes(reqOpp._id), brief(r).status);
  r = await get('/api/opportunities?category=no-such-slug,' + slugB);
  check('unknown slugs in the list are ignored', r.status === 200 && idsOf(r).includes(catBOpp) && !idsOf(r).includes(reqOpp._id), brief(r).status);
  r = await get('/api/opportunities?category=no-such-slug,also-missing');
  check('only unknown slugs -> empty page (not an error)', r.status === 200 && r.body.data.items.length === 0 && r.body.data.total === 0, brief(r));
  r = await get('/api/opportunities?category[$ne]=x');
  check('category operator injection is not a 500', r.status < 500, brief(r).status);

  // --- cities ----------------------------------------------------------------------------------------
  r = await post('/api/opportunities', 'tok-orgA', oppPayload({ title: 'Remote tutoring test event', location: { type: 'remote', city: 'Remote', country: 'Online' } }));
  expectOk('create a remote opportunity', r, 201);
  const remoteOpp = idOf(r);
  r = await get('/api/opportunities/cities');
  const cities = r.body?.data;
  check('GET /opportunities/cities (public) lists distinct open on-site cities, sorted', r.status === 200 && Array.isArray(cities) && cities.includes('Aqaba') && cities.includes('Zarqa') && cities.filter((c) => c === 'Aqaba').length === 1 && cities.join() === [...cities].sort((a, b) => a.localeCompare(b)).join(), brief(r));
  check('cities excludes remote opportunities', !cities.includes('Remote'), cities);
  check('cities is not shadowed by /opportunities/:id', r.status === 200 && r.body.success === true);
  for (const id of [plainId, reqOpp._id, catBOpp, remoteOpp]) await del('/api/opportunities/' + id, 'tok-orgA');

  // --- contact messages --------------------------------------------------------------------------------
  const msg = (o = {}) => ({ name: 'Jane Visitor', email: 'jane@example.com', subject: 'Hello there', message: 'I would like to know more about volunteering.', ...o });
  const bad = async (name, over, field) => {
    const res = await post('/api/contact', undefined, msg(over));
    check('contact rejects ' + name + ' (400 + details.' + field + ')', res.status === 400 && res.body?.error?.code === 'VALIDATION_ERROR' && hasDetail(res, field), brief(res));
  };
  await bad('a 1-character name', { name: 'J' }, 'name');
  await bad('an invalid email', { email: 'not-an-email' }, 'email');
  await bad('a 2-character subject', { subject: 'Hi' }, 'subject');
  await bad('a 9-character message', { message: 'too short' }, 'message');
  await bad('a message over 2000 characters', { message: 'x'.repeat(2001) }, 'message');
  await bad('a subject over 120 characters', { subject: 'x'.repeat(121) }, 'subject');
  await bad('a missing name', { name: undefined }, 'name');
  r = await post('/api/contact', undefined, msg({ message: { $ne: null } }));
  check('contact message:{$ne} -> 400 (never 500)', r.status === 400, brief(r));
  check('invalid submissions stored nothing', (await ContactMessage.countDocuments()) === 0);

  r = await post('/api/contact', undefined, msg({ name: '  Jane Visitor  ', email: 'Jane@Example.com' }));
  check('anonymous visitor can send a message -> 201', r.status === 201 && r.body.success === true && r.body.data.received === true, brief(r));
  let doc = await ContactMessage.findOne({ email: 'jane@example.com' });
  check('message stored: trimmed, status new, no user', doc && doc.name === 'Jane Visitor' && doc.status === 'new' && !doc.user, doc);
  const anonId = String(doc._id);
  r = await post('/api/contact', 'tok-vol1', msg({ name: 'Volunteer One', email: 'vol1@test.local', subject: 'Logged in question' }));
  expectOk('logged-in user can send a message', r, 201);
  doc = await ContactMessage.findOne({ subject: 'Logged in question' });
  check('logged-in message links the user', doc && String(doc.user) === ctx.vol1Id, doc);
  r = await post('/api/contact', 'tok-garbage', msg({ subject: 'Bad token still works' }));
  expectOk('an invalid token does not block the public form', r, 201);
  check('contact.received activity logged for each message', (await ActivityLog.countDocuments({ action: 'contact.received' })) === 3);

  // --- admin inbox ----------------------------------------------------------------------------------------
  expectErr('anonymous -> GET /admin/messages', await get('/api/admin/messages'), 401, 'UNAUTHORIZED');
  expectErr('volunteer -> GET /admin/messages', await get('/api/admin/messages', 'tok-vol1'), 403, 'FORBIDDEN');
  expectErr('organization -> GET /admin/messages', await get('/api/admin/messages', 'tok-orgA'), 403, 'FORBIDDEN');
  expectErr('volunteer -> PATCH /admin/messages/:id', await patch('/api/admin/messages/' + anonId, 'tok-vol1', { status: 'read' }), 403, 'FORBIDDEN');
  expectErr('volunteer -> DELETE /admin/messages/:id', await del('/api/admin/messages/' + anonId, 'tok-vol1'), 403, 'FORBIDDEN');
  r = await get('/api/admin/messages', 'tok-admin');
  const list = r.body?.data;
  check('admin lists messages: paginated shape + counts', r.status === 200 && Array.isArray(list.items) && list.total === 3 && list.page === 1 && list.limit === 20 && list.totalPages === 1 && list.counts.new === 3 && list.counts.read === 0 && list.counts.archived === 0, brief(r));
  check('messages are newest first and carry the sender account when known', list.items[0].subject === 'Bad token still works' && list.items.find((m) => m.subject === 'Logged in question').user?.email === 'vol1@test.local', list.items.map((m) => m.subject));
  r = await get('/api/admin/messages?limit=2&page=2', 'tok-admin');
  check('messages pagination (limit 2, page 2)', r.status === 200 && r.body.data.items.length === 1 && r.body.data.totalPages === 2 && r.body.data.total === 3, brief(r));
  r = await patch('/api/admin/messages/' + anonId, 'tok-admin', { status: 'read' });
  check('PATCH /admin/messages/:id marks as read', r.status === 200 && r.body.data.status === 'read', brief(r));
  r = await patch('/api/admin/messages/' + anonId, 'tok-admin', { status: 'archived' });
  check('PATCH /admin/messages/:id archives', r.status === 200 && r.body.data.status === 'archived', brief(r));
  expectErr('PATCH message invalid status', await patch('/api/admin/messages/' + anonId, 'tok-admin', { status: 'spam' }), 400, 'VALIDATION_ERROR');
  expectErr('PATCH message missing status', await patch('/api/admin/messages/' + anonId, 'tok-admin', {}), 400, 'VALIDATION_ERROR');
  expectErr('PATCH unknown message', await patch('/api/admin/messages/' + new mongoose.Types.ObjectId(), 'tok-admin', { status: 'read' }), 404, 'NOT_FOUND');
  expectErr('PATCH malformed message id', await patch('/api/admin/messages/nope', 'tok-admin', { status: 'read' }), 404, 'NOT_FOUND');
  r = await get('/api/admin/messages?status=archived', 'tok-admin');
  check('?status=archived filters (total 1) and counts stay global', r.status === 200 && r.body.data.total === 1 && r.body.data.items[0]._id === anonId && r.body.data.counts.new === 2 && r.body.data.counts.archived === 1, brief(r));
  r = await get('/api/admin/messages?status=bogus', 'tok-admin');
  check('unknown ?status is ignored (all messages)', r.status === 200 && r.body.data.total === 3, brief(r));
  r = await del('/api/admin/messages/' + anonId, 'tok-admin');
  check('DELETE /admin/messages/:id', r.status === 200 && r.body.data.deleted === true && (await ContactMessage.countDocuments({ _id: anonId })) === 0, brief(r));
  expectErr('DELETE unknown message', await del('/api/admin/messages/' + anonId, 'tok-admin'), 404, 'NOT_FOUND');

  // rate limit: 3 messages were accepted above; two more are allowed, the sixth is refused (invalid ones never counted)
  expectOk('4th accepted message', await post('/api/contact', undefined, msg({ subject: 'Fourth message' })), 201);
  expectOk('5th accepted message', await post('/api/contact', undefined, msg({ subject: 'Fifth message' })), 201);
  r = await post('/api/contact', undefined, msg({ subject: 'Sixth message' }));
  expectErr('6th message within 15 minutes is rate limited', r, 429, 'RATE_LIMITED');
  check('rate-limited message was not stored', (await ContactMessage.countDocuments({ subject: 'Sixth message' })) === 0);
  await ContactMessage.deleteMany({});

  // --- achievements + eventsJoined -----------------------------------------------------------------------
  r = await get('/api/users/me/dashboard', 'tok-vol1');
  const d = r.body?.data;
  const keys = ['first-step', 'helping-hand', 'dedicated', 'champion', 'explorer', 'reliable'];
  check('dashboard has 6 achievements with key/title/description/earned/progress/target', r.status === 200 && Array.isArray(d.achievements) && d.achievements.map((a) => a.key).join() === keys.join() && d.achievements.every((a) => a.title && a.description && typeof a.earned === 'boolean' && typeof a.progress === 'number' && typeof a.target === 'number'), d && d.achievements);
  const ach = (data, k) => data.achievements.find((a) => a.key === k);
  check('First Step earned (1 completed event)', ach(d, 'first-step').earned === true && ach(d, 'first-step').progress === 1 && ach(d, 'first-step').target === 1, ach(d, 'first-step'));
  check('Helping Hand not earned yet: progress 3 of 10 hours', ach(d, 'helping-hand').earned === false && ach(d, 'helping-hand').progress === 3 && ach(d, 'helping-hand').target === 10, ach(d, 'helping-hand'));
  check('targets are 10 / 25 / 50 hours, 3 categories, 5 events', ach(d, 'dedicated').target === 25 && ach(d, 'champion').target === 50 && ach(d, 'explorer').target === 3 && ach(d, 'reliable').target === 5);
  check('Explorer progress counts the one category volunteered in', ach(d, 'explorer').progress === 1 && ach(d, 'explorer').earned === false, ach(d, 'explorer'));
  check('stats.eventsJoined counts accepted applications (and existing stats are kept)', d.stats.eventsJoined === 2 && d.stats.totalHours === 3 && d.stats.completedEvents === 1 && d.stats.upcomingEvents === 1 && d.stats.activeApplications === 1, d.stats);
  await User.updateOne({ _id: ctx.vol1Id }, { $set: { totalHours: 30 } });
  r = await get('/api/users/me/dashboard', 'tok-vol1');
  check('30 hours earns Helping Hand and Dedicated but not Champion', ach(r.body.data, 'helping-hand').earned && ach(r.body.data, 'dedicated').earned && !ach(r.body.data, 'champion').earned && ach(r.body.data, 'dedicated').progress === 25, r.body.data.achievements);
  await User.updateOne({ _id: ctx.vol1Id }, { $set: { totalHours: 3 } });
  r = await get('/api/users/me/dashboard', 'tok-vol8');
  check('a brand-new volunteer has nothing earned and eventsJoined 0', r.status === 200 && r.body.data.achievements.length === 6 && r.body.data.achievements.every((a) => !a.earned && a.progress === 0) && r.body.data.stats.eventsJoined === 0, brief(r));
}

async function injection() {
  section('9. NoSQL / operator injection');
  let r = await get('/api/opportunities');
  const baseTotal = r.body.data.total;
  r = await get('/api/opportunities?q[$ne]=x');
  check('?q[$ne]=x is harmless (200, filter not applied as an operator)', r.status === 200 && r.body.data.total === baseTotal, brief(r).status);
  r = await get('/api/opportunities?category[$ne]=x&city[$regex]=.*&status[$ne]=open&sort[$gt]=1');
  check('?category[$ne]&city[$regex]&status[$ne]', r.status === 200 && r.body.data.total === baseTotal, brief(r).status);
  r = await get('/api/opportunities?q=' + encodeURIComponent('{"$ne":""}'));
  check('JSON-looking q is just text', r.status === 200 && r.body.data.items.length === 0, brief(r).status);
  r = await get('/api/opportunities?city=' + encodeURIComponent('.*'));
  check('regex metacharacters in city are escaped (no match-all)', r.status === 200 && r.body.data.items.length === 0, brief(r).status);
  r = await get('/api/opportunities?q=' + encodeURIComponent('(a+)+$') + '&skills=' + encodeURIComponent('$where'));
  check('regex-bomb / $where text does not crash', r.status === 200, brief(r).status);
  r = await get('/api/opportunities?page=-5&limit=abc');
  check('garbage pagination falls back to defaults', r.status === 200 && r.body.data.page === 1 && r.body.data.limit === 12);
  r = await get('/api/admin/users?role[$ne]=admin&q[$regex]=.*', 'tok-admin');
  check('admin users: operator objects in query ignored', r.status === 200 && r.body.data.total === ctx.totalUsers, brief(r).status);
  r = await get('/api/admin/users?role=' + encodeURIComponent('{"$ne":"admin"}'), 'tok-admin');
  check('admin users: role as JSON string is not a valid role -> no filter', r.status === 200 && r.body.data.total === ctx.totalUsers);
  r = await get('/api/notifications?unread[$ne]=1', 'tok-vol1');
  check('notifications: operator in query ignored', r.status === 200);

  // request bodies
  r = await post('/api/auth/sync', 'tok-vol1', { $set: { role: 'admin' }, 'a.b': 1, nested: { $ne: 1 } });
  check('body with $ / dotted keys on /auth/sync is harmless', r.status === 200 && r.body.data.user.role === 'volunteer', brief(r));
  r = await put('/api/users/me', 'tok-vol1', { bio: { $ne: null } });
  check('PUT /users/me bio:{$ne} -> 400 (not a string), never 500', r.status === 400, brief(r));
  r = await put('/api/users/me', 'tok-vol1', { fullName: { $gt: '' } });
  check('PUT /users/me fullName:{$gt} -> 400', r.status === 400, brief(r));
  r = await put('/api/users/me', 'tok-vol1', { location: { $where: 'sleep(1000)', city: 'Zarqa' }, $set: { role: 'admin' } });
  check('PUT /users/me location with $where: key stripped, rest applied', r.status === 200 && r.body.data.location.city === 'Zarqa' && r.body.data.role === 'volunteer', brief(r));
  r = await post('/api/applications', 'tok-vol8', { opportunityId: { $ne: null } });
  check('POST /applications opportunityId:{$ne} -> 400', r.status === 400, brief(r));
  r = await post('/api/applications', 'tok-vol8', { opportunityId: ctx.M, message: { $gt: '' } });
  check('POST /applications message:{$gt} -> 400', r.status === 400, brief(r));
  r = await put(`/api/opportunities/${ctx.M}`, 'tok-orgA', { title: { $ne: 'x' } });
  check('PUT /opportunities title:{$ne} -> 400', r.status === 400, brief(r));
  r = await put(`/api/opportunities/${ctx.M}`, 'tok-orgA', { 'location.city': 'Hacked', location: { 'city.x': 1, $set: { a: 1 } } });
  check('PUT /opportunities dotted keys stripped (no 500)', r.status < 500, brief(r));
  r = await patch('/api/admin/users/' + ctx.vol8Id, 'tok-admin', { role: { $ne: 'x' } });
  check('admin PATCH role:{$ne} -> 400', r.status === 400, brief(r));
  r = await post('/api/categories', 'tok-admin', { name: { $ne: 'x' } });
  check('POST /categories name:{$ne} -> 400', r.status === 400, brief(r));
  r = await call('POST', '/api/applications', { token: 'tok-vol8', body: [{ opportunityId: ctx.M }] });
  check('array body does not crash the server', r.status === 400, brief(r));
  check('nobody was promoted to admin by any of the above', (await User.countDocuments({ role: 'admin' })) === 1);
}

async function deletion() {
  section('10. Account deletion (cascades)');
  const H = ctx.H;

  // volunteer vol5: accepted on H (+2h recorded) -> H.acceptedCount 2 -> 1
  check('precondition: H.acceptedCount === 2, vol5 has hours', (await Opportunity.findById(H)).acceptedCount === 2 && (await VolunteerHours.countDocuments({ volunteer: ctx.vol5Id })) === 1);
  const vol5AuthId = AUTH['tok-vol5'].id;
  let r = await del('/api/users/me', 'tok-vol5');
  check('DELETE /users/me (volunteer) -> 200', r.status === 200 && r.body.data.deleted === true && r.body.data.applications === 1, brief(r));
  check('applications removed', (await Application.countDocuments({ volunteer: ctx.vol5Id })) === 0);
  check('accepted count decremented (2 -> 1)', (await Opportunity.findById(H)).acceptedCount === 1);
  check('notifications + hours removed', (await Notification.countDocuments({ user: ctx.vol5Id })) === 0 && (await VolunteerHours.countDocuments({ volunteer: ctx.vol5Id })) === 0);
  check('user document removed', (await User.countDocuments({ _id: ctx.vol5Id })) === 0);
  check('Supabase admin.deleteUser called with the auth id', deletedAuthUsers.includes(vol5AuthId) && r.body.data.supabaseDeleted === true, deletedAuthUsers);
  r = await get('/api/auth/me', 'tok-vol5');
  expectErr('deleted user token no longer has a profile', r, 404, 'PROFILE_NOT_FOUND');
  r = await get(`/api/opportunities/${H}/applications`, 'tok-orgA');
  check('org no longer lists the deleted volunteer', r.status === 200 && r.body.data.items.length === 2 && !r.body.data.items.some((a) => a._id === ctx.hApps[5]), brief(r).status);

  // admin cannot self-delete
  expectErr('admin cannot DELETE /users/me', await del('/api/users/me', 'tok-admin'), 403, 'FORBIDDEN');
  expectErr('admin cannot delete self via /admin/users/:id', await del(`/api/admin/users/${ctx.adminId}`, 'tok-admin'), 403, 'FORBIDDEN');
  expectErr('non-admin cannot use /admin/users/:id', await del(`/api/admin/users/${ctx.vol8Id}`, 'tok-vol1'), 403, 'FORBIDDEN');
  expectErr('admin delete unknown user', await del(`/api/admin/users/${new mongoose.Types.ObjectId()}`, 'tok-admin'), 404, 'NOT_FOUND');

  // admin deletes vol8 through the admin route
  const vol8AuthId = AUTH['tok-vol8'].id;
  r = await del(`/api/admin/users/${ctx.vol8Id}`, 'tok-admin');
  check('admin DELETE /admin/users/:id -> 200 and Supabase deleteUser stub called', r.status === 200 && deletedAuthUsers.includes(vol8AuthId), brief(r));

  // organization B: has an opportunity (from section 8) with two applicants
  const orgBOpps = await Opportunity.find({ organization: ctx.orgBId });
  const bOpp = orgBOpps[0];
  check('precondition: org B has an opportunity', Boolean(bOpp));
  await post('/api/applications', 'tok-vol2', { opportunityId: String(bOpp._id) });
  r = await post('/api/applications', 'tok-vol3', { opportunityId: String(bOpp._id) });
  const vol3App = idOf(r);
  expectOk('org B accepts vol3', await patch(`/api/applications/${vol3App}/status`, 'tok-orgB', { status: 'accepted' }));
  check('B opportunity acceptedCount 1', (await Opportunity.findById(bOpp._id)).acceptedCount === 1);
  const orgBAuthId = AUTH['tok-orgB'].id;
  r = await del('/api/users/me', 'tok-orgB');
  check('DELETE /users/me (organization) -> 200', r.status === 200 && r.body.data.deleted === true && r.body.data.opportunities === orgBOpps.length, brief(r));
  check('organization + its opportunities removed', (await Organization.countDocuments({ _id: ctx.orgBId })) === 0 && (await Opportunity.countDocuments({ organization: ctx.orgBId })) === 0 && (await User.countDocuments({ _id: ctx.orgBUserId })) === 0);
  check('their applications removed', (await Application.countDocuments({ opportunity: bOpp._id })) === 0);
  check('Supabase deleteUser called for the org owner', deletedAuthUsers.includes(orgBAuthId));
  r = await get('/api/notifications', 'tok-vol3');
  check('applicants were told the opportunity was removed', r.body.data.items.some((n) => n.title === 'Opportunity removed'), brief(r).status);
  expectErr('org B public profile gone', await get(`/api/organizations/${ctx.orgBId}`), 404, 'NOT_FOUND');
  r = await get('/api/admin/activity?limit=50', 'tok-admin');
  check('activity log records user.deleted', r.body.data.items.some((a) => a.action === 'user.deleted'));
  r = await get('/api/admin/stats', 'tok-admin');
  check('stats reflect the deletions (users 12 -> 9, organizations 3 -> 2)', r.body.data.totals.users === 9 && r.body.data.totals.organizations === 2, r.body.data.totals);
  // Deleted volunteer's recorded hours are gone, but another volunteer's history survives an opportunity deletion:
  r = await del(`/api/opportunities/${H}`, 'tok-orgA');
  check('deleting an opportunity keeps volunteer hours (snapshot history)', r.status === 200 && (await VolunteerHours.countDocuments({ volunteer: ctx.vol1Id })) === 2, brief(r));
  r = await get('/api/users/me/history', 'tok-vol1');
  check('history still shows the hours with the snapshot title', r.status === 200 && r.body.data.hours.length === 2 && r.body.data.hours[0].opportunitySnapshot?.title === 'Hours tracking event', brief(r).status);
}

// ---------------------------------------------------------------------------------------------
async function main() {
  await connectDB();
  if (mongoose.connection.name !== TEST_DB) throw new Error(`Refusing to run: connected to "${mongoose.connection.name}", expected "${TEST_DB}"`);
  await mongoose.connection.dropDatabase();
  for (const M of Object.values(models)) await M.syncIndexes();

  ctx.catA = await Category.create({ name: 'Environment Test', icon: 'E', color: '#15803d' });
  ctx.catB = await Category.create({ name: 'Education Test', icon: 'S', color: '#175cd3' });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${server.address().port}`;
  console.log(`API test: app listening on ${base}, database ${TEST_DB}`);

  try {
    await publicAndMisc();
    await authSection();
    await roleGuards();
    await opportunities();
    await applications();
    await hours();
    await notifications();
    await dashboards();
    await admin();
    await extras();
    await injection();
    await deletion();
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.connection.dropDatabase();
    await disconnectDB();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}

main().catch(async (err) => {
  console.error('api test crashed:', err);
  try {
    await mongoose.connection.dropDatabase();
    await disconnectDB();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
