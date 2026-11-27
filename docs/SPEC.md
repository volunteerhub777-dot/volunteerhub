# VolunteerHub — Technical Specification (source of truth)

All builders MUST follow this file. If something is unspecified, choose the simplest option that is consistent with it.

## 1. Architecture

```
Browser (static HTML/CSS/vanilla JS served by Express from /frontend)
  ├─ Supabase JS client (CDN, UMD) → Supabase Auth: sign up, login, email verification, password reset, sessions
  └─ fetch('/api/...') with header  Authorization: Bearer <Supabase access token>
Express API (backend/, Node 24)
  ├─ middleware/auth.js verifies the token with Supabase (supabase.auth.getUser(token)) — official mechanism
  ├─ loads the MongoDB User by supabaseId, applies role checks
  └─ controllers → Mongoose models → MongoDB (mongodb://127.0.0.1:27017/volunteerhub)
```

- One origin: Express serves `frontend/` as static files AND `/api/*`. App URL: `http://localhost:4000`.
- Supabase is ONLY for authentication. No passwords in MongoDB. All app data in MongoDB.
- Frontend never sees secret keys. The public Supabase URL + publishable key live in `backend/.env` and are delivered to the browser by `GET /api/config` (plain HTML cannot read env vars).
- The role is NEVER taken from the frontend request body. At profile creation the role comes from the Supabase user's `user_metadata.account_type` read server-side, and only `volunteer` or `organization` is accepted. `admin` is only granted by an existing admin (API) or by the CLI script `npm run make-admin -- <email>`.

## 2. Environment (backend/.env, template in backend/.env.example)

```
PORT=4000
MONGODB_URI=mongodb://127.0.0.1:27017/volunteerhub
APP_URL=http://localhost:4000
SUPABASE_URL=https://YOUR-PROJECT.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_xxx      # public, sent to browser (legacy "anon" key also works)
SUPABASE_SECRET_KEY=sb_secret_xxx                # backend only (legacy "service_role" also works)
SEED_DEMO_PASSWORD=VolunteerHub#2026             # demo accounts created by seed when secret key is set
```
If SUPABASE_URL/keys are missing the server must still start (log a clear warning); protected routes then return 503 `AUTH_NOT_CONFIGURED`.

## 3. API conventions

- Success: `{ "success": true, "data": ... }` (lists: `data: { items, page, limit, total, totalPages }`)
- Error: `{ "success": false, "error": { "code": "SOME_CODE", "message": "Human readable", "details": [ { "field", "message" } ]? } }`
- Status codes: 400 VALIDATION_ERROR, 401 UNAUTHORIZED / TOKEN_EXPIRED, 403 FORBIDDEN / EMAIL_NOT_VERIFIED / ACCOUNT_SUSPENDED, 404 NOT_FOUND / PROFILE_NOT_FOUND, 409 DUPLICATE_APPLICATION / OPPORTUNITY_FULL / OPPORTUNITY_CLOSED / CONFLICT, 503 AUTH_NOT_CONFIGURED, 500 SERVER_ERROR.
- Invalid ObjectId in params → 404 NOT_FOUND (not 500).
- Pagination query: `page` (default 1), `limit` (default 12, max 50).
- Dates are ISO strings.

## 4. Collections (Mongoose models, backend/models/)

### User
| field | type | notes |
|---|---|---|
| supabaseId | String, required, unique, index | Supabase auth UUID (seed users without auth: `seed-<slug>`) |
| email | String, required, lowercase, unique | |
| fullName | String, required, 2–80 | |
| role | enum volunteer/organization/admin, default volunteer | |
| status | enum active/suspended, default active | |
| phone | String | |
| bio | String ≤ 600 | |
| location | embedded `{ city, country }` | |
| skills | [String] (lowercased, trimmed, max 20) | |
| interests | [String] — category slugs or free text, max 20 | |
| availability | enum weekdays/weekends/evenings/flexible | |
| avatarUrl | String | |
| organization | ObjectId → Organization | only for role organization |
| totalHours | Number, default 0 | denormalized cache, recomputed when hours change |
| lastLoginAt | Date | |
| timestamps | | |

### Organization
| field | type |
|---|---|
| owner | ObjectId → User, required, unique |
| name | String required 2–120 |
| description | String ≤ 2000 |
| mission | String ≤ 300 |
| logoUrl, website | String |
| focusAreas | [ObjectId → Category] |
| contact | embedded `{ email, phone, website }` |
| location | embedded `{ address, city, country }` |
| verificationStatus | enum pending/verified/rejected, default pending |
| timestamps | |

### Category
`name` (unique, required), `slug` (unique, auto from name), `description`, `icon` (single emoji), `color` (hex), `isActive` (default true), timestamps.

### Opportunity
| field | type |
|---|---|
| title | String required 5–120 |
| description | String required 20–4000 |
| category | ObjectId → Category, required |
| organization | ObjectId → Organization, required, index |
| createdBy | ObjectId → User |
| location | embedded `{ type: enum onsite/remote, default onsite; address; city; country }` |
| startDate, endDate | Date required; endDate ≥ startDate |
| durationHours | Number 0.5–24 (hours per session/day) |
| applicationDeadline | Date optional (≤ startDate) |
| requiredSkills | [String] lowercased, max 15 |
| volunteersNeeded | Number int 1–1000 |
| acceptedCount | Number default 0 (denormalized, changed atomically) |
| status | enum draft/open/closed/completed/cancelled, default open |
| isFeatured | Boolean default false |
| imageUrl | String (seeded opportunities use hotlinked Unsplash photos; the frontend falls back to a per-category photo when empty) |
| requirements | [String] trimmed, max 10 items, each ≤ 120 chars (checklist shown on the details page) |
| timestamps | |
Virtuals (toJSON virtuals:true): `spotsLeft = max(0, volunteersNeeded - acceptedCount)`, `isFull`, `isAcceptingApplications` (status open && not full && now < (applicationDeadline || startDate)).
Indexes: text index on title, description, requiredSkills; `{status:1,startDate:1}`; `{category:1}`; `{'location.city':1}`.

### Application
| field | type |
|---|---|
| volunteer | ObjectId → User required |
| opportunity | ObjectId → Opportunity required |
| organization | ObjectId → Organization required (denormalized for org queries) |
| message | String ≤ 1000 |
| status | enum pending/accepted/rejected/cancelled, default pending |
| statusHistory | embedded array `[{ status, changedAt, changedBy (User ref), note }]` |
| appliedAt | Date default now |
| decidedAt | Date |
| reminderSent | Boolean default false |
| timestamps | |
UNIQUE compound index `{ volunteer:1, opportunity:1 }` (prevents duplicates at DB level). If a cancelled application exists and the volunteer re-applies, reuse the same document (set pending, push history).

### VolunteerHours
| field | type |
|---|---|
| volunteer | ObjectId → User required, index |
| opportunity | ObjectId → Opportunity (may later point to a deleted doc) |
| organization | ObjectId → Organization |
| application | ObjectId → Application |
| opportunitySnapshot | embedded `{ title, organizationName, categoryName }` — history survives deletion |
| date | Date required |
| hours | Number 0–24 (0 allowed when absent) |
| attendanceStatus | enum present/absent/late/excused |
| notes | String ≤ 500 |
| recordedBy | ObjectId → User |
| timestamps | |
Unique index `{ application:1, date:1 }`. Hours count toward totals only when attendanceStatus is present or late.

### Notification
`user` (ref User, required, index), `title`, `message` (required), `type` enum application_status/event_reminder/announcement/system, `link` (relative URL e.g. `/opportunity-details.html?id=...`), `isRead` default false, `readAt`, `createdAt` (timestamps). Index `{user:1, isRead:1, createdAt:-1}`.

### ActivityLog (8th, for admin monitoring)
`actor` (ref User), `action` (String, e.g. `application.created`, `application.accepted`, `opportunity.created`, `opportunity.deleted`, `user.registered`, `hours.recorded`, `user.role_changed`, `category.created`, `contact.received`), `targetType`, `targetId`, `summary` (human sentence), `createdAt`.

### ContactMessage (9th, public contact form)
| field | type | notes |
|---|---|---|
| name | String required 2–80 | copied from the form, not tied to a User |
| email | String required, lowercase | |
| subject | String required 3–120 | |
| message | String required 10–2000 | |
| status | enum new/read/archived, default new | only field that changes after creation |
| user | ObjectId → User, optional | set only when the sender was logged in (optionalAuth) |
| timestamps | | |
Index `{ status:1, createdAt:-1 }`. Not embedded anywhere: an unbounded inbox that admins triage.

## 5. Business rules
1. Only role volunteer can apply. Apply allowed only if opportunity `status === 'open'`, not full, and now < (applicationDeadline || startDate). Otherwise 409 OPPORTUNITY_CLOSED / OPPORTUNITY_FULL.
2. Duplicate active application → 409 DUPLICATE_APPLICATION (check + unique index; also map Mongo E11000 to this).
3. Accepting: atomic `findOneAndUpdate({_id, $expr:{$lt:['$acceptedCount','$volunteersNeeded']}}, {$inc:{acceptedCount:1}})`; if null → 409 OPPORTUNITY_FULL. Leaving accepted (reject after accept, cancel, delete) → `$inc -1` (never below 0).
4. Volunteer may cancel own application when pending or accepted and the event has not started.
5. Organization may manage only opportunities where `opportunity.organization === req.user.organization`. Admin may manage everything. Otherwise 403 FORBIDDEN.
6. Hours can be recorded only for an application with status accepted on the org's own opportunity, date within [startDate − 1 day, endDate + 1 day] and not in the future. After create/update/delete recompute `User.totalHours` by aggregation.
7. Notifications created: application received (→ org owner), accepted/rejected (→ volunteer), cancelled by volunteer (→ org owner), opportunity updated date/cancelled/deleted (→ pending+accepted applicants), hours recorded (→ volunteer), announcement (→ accepted volunteers of an opportunity), event reminder (→ accepted volunteer, 24h before start; hourly job in server using `reminderSent`), welcome on profile creation.
8. Hourly job also sets open opportunities with endDate < now to `completed`.
9. Deleting an opportunity: delete its applications (notify applicants), keep VolunteerHours (snapshot). Deleting a user: volunteer → delete their applications (decrement accepted counts), notifications, hours; organization → delete organization, its opportunities (as above); also delete the Supabase auth user via admin API when secret key configured. Admin cannot delete themselves via admin route.
10. Write ActivityLog entries for main actions.

## 6. Auth flow
- **Sign up (frontend)**: `supabase.auth.signUp({ email, password, options: { emailRedirectTo: APP_URL + '/verify-email.html', data: { full_name, account_type: 'volunteer'|'organization', organization_name?, organization_city?, organization_country?, organization_description? } } })`. Then show "check your email".
- **Verify**: link opens `verify-email.html`; Supabase client detects session from URL; page calls `POST /api/auth/sync`, then redirects to the role dashboard. Page also offers "resend email" (`supabase.auth.resend({type:'signup', email})`).
- **Login**: `signInWithPassword`; if error "Email not confirmed" show resend option. Then `POST /api/auth/sync` (idempotent) → redirect by role: volunteer → `/volunteer-dashboard.html`, organization → `/organization-dashboard.html`, admin → `/admin-dashboard.html`. Respect `?next=` if same-origin relative path.
- **Remember me**: Supabase session is persisted in localStorage by the official client (session only — no app data). If "Keep me signed in" is unchecked set `localStorage.vh_remember='0'` and `sessionStorage.vh_session_alive='1'`; on every page load, if `vh_remember==='0'` and no `vh_session_alive` → `signOut()`.
- **Forgot password**: `resetPasswordForEmail(email, { redirectTo: APP_URL + '/reset-password.html' })`. Reset page waits for `PASSWORD_RECOVERY` event / session, then `updateUser({ password })`.
- **Logout**: `supabase.auth.signOut()` → redirect `/index.html`.
- **Backend middleware** (`backend/middleware/auth.js`):
  - `authenticate`: read Bearer token → `supabaseAdmin.auth.getUser(token)`; failure → 401 TOKEN_EXPIRED/UNAUTHORIZED; `email_confirmed_at` missing → 403 EMAIL_NOT_VERIFIED; sets `req.authUser`; loads `req.user` (Mongo) by supabaseId (may be null). Cache verified tokens in memory for 60s to reduce latency (key = token, respect token exp).
  - `requireProfile`: 404 PROFILE_NOT_FOUND if no Mongo user; 403 ACCOUNT_SUSPENDED if suspended.
  - `requireRole(...roles)`: 403 FORBIDDEN.
  - `optionalAuth`: like authenticate but never fails (used on public opportunity detail to add `myApplication`).

## 7. REST API (all under /api)

Public
- `GET /config` → `{ supabaseUrl, supabasePublishableKey, appUrl, authConfigured }`
- `GET /health`
- `GET /stats/public` → `{ volunteers, organizations, opportunities, hours }`
- `GET /categories` → active categories with `opportunityCount` (open ones)
- `GET /opportunities?q&category(slug or id, or a comma-separated list of them)&city&dateFrom&dateTo&skills(comma)&remote(true)&featured(true)&sort(soonest|newest|spots)&page&limit` → only status open and endDate ≥ now unless admin. Populate organization (name, logoUrl, verificationStatus, location) and category (name, slug, icon, color). Unknown slugs in a list are ignored; if none match the page is empty (not an error).
- `GET /opportunities/cities` → sorted array of distinct `location.city` strings of open, upcoming, non-remote opportunities (declared before `/:id`).
- `POST /contact` (optionalAuth, validated, own limiter: 5 accepted requests / 15 min / IP, configurable with `RATE_LIMIT_CONTACT`; invalid requests do not count) `{ name 2–80, email, subject 3–120, message 10–2000 }` → 201 `{ received: true, id }`. Stores a ContactMessage (with `user` when logged in) and writes ActivityLog `contact.received`.
- `GET /opportunities/:id` (optionalAuth) → opportunity + populated org + category + `myApplication` (status, _id) when caller is a volunteer.
- `GET /organizations/:id` → public org profile + its open opportunities.

Auth/profile (authenticate)
- `POST /auth/sync` → create profile if missing (role from metadata, org created for organization accounts using metadata), update lastLoginAt; returns `{ user, organization }`. Logs `user.registered` + welcome notification on create.
- `GET /auth/me` (requireProfile) → `{ user, organization }`
- `PUT /users/me` → whitelist: fullName, phone, bio, location, skills, interests, availability, avatarUrl. Never role/status/email.
- `DELETE /users/me` → delete account (rule 9).
- `GET /users/:id` → volunteer profile; allowed for self, admin, or an organization that has an application from this volunteer. Includes hours summary.

Volunteer (requireRole volunteer)
- `GET /users/me/dashboard` → `{ user, stats:{ totalHours, eventsJoined (accepted applications), activeApplications, upcomingEvents, completedEvents }, recommended:[≤6 opps matching skills/interests, excluding applied], applications:[latest 5 pending/accepted], upcoming:[accepted with startDate ≥ now, sorted], notifications:[latest 5], achievements:[{ key, title, description, earned, progress, target }] }`. Achievements are computed on every request from real data (never stored): `first-step` 1 completed event, `helping-hand` 10 hours, `dedicated` 25 hours, `champion` 50 hours, `explorer` volunteered in 3 categories (counted hour records), `reliable` present at 5 events (distinct applications with a `present` record). `progress` is capped at `target`.
- `GET /users/me/history` → `{ hours:[VolunteerHours sorted desc], totalHours, byCategory:[{name,hours}], pastEvents:[accepted apps whose opp ended] }`
- `POST /applications` `{ opportunityId, message }`
- `GET /applications/me?status` → populated opportunity (+org, category)
- `PATCH /applications/:id/cancel`

Organization (requireRole organization) — "me" = req.user.organization
- `GET /organizations/me`, `PUT /organizations/me` (name, description, mission, logoUrl, website, contact, location, focusAreas)
- `GET /organizations/me/dashboard` → `{ organization, stats:{ totalOpportunities, openOpportunities, totalApplications, pendingApplications, acceptedVolunteers, totalHours }, opportunities:[latest 5 with applicationCounts], recentApplications:[latest 8 populated], applicationsByStatus:{pending,accepted,rejected,cancelled} }`
- `GET /organizations/me/opportunities?status` → all own opportunities with `applicationCounts {pending,accepted,rejected,cancelled}`
- `GET /organizations/me/volunteers` → accepted applications grouped per volunteer: `[{ volunteer:{_id,fullName,email,skills,totalHours}, opportunities:[{_id,title,startDate}], hoursWithOrg }]`
- `POST /opportunities` (organization) ; `PUT /opportunities/:id` (owner/admin) ; `DELETE /opportunities/:id` (owner/admin)
- `GET /opportunities/:id/applications?status` (owner/admin) → applications populated with volunteer (fullName, email, phone, skills, bio, location, totalHours) + hours recorded per application
- `PATCH /applications/:id/status` `{ status: 'accepted'|'rejected', note? }` (owner/admin)
- `POST /opportunities/:id/announcements` `{ title, message }` → notifies accepted volunteers, returns count
- `GET /opportunities/:id/hours` (owner/admin)
- `POST /hours` `{ applicationId, date, hours, attendanceStatus, notes }` ; `PUT /hours/:id` ; `DELETE /hours/:id` (owner org/admin)
- `GET /hours/me` (volunteer) → own records

Notifications (requireProfile)
- `GET /notifications?unread=true&page&limit`, `GET /notifications/unread-count` → `{ count }`, `PATCH /notifications/:id/read`, `PATCH /notifications/read-all`, `DELETE /notifications/:id` (own only)

Admin (requireRole admin)
- `GET /admin/stats` → `{ totals:{users,volunteers,organizations,admins,opportunities,openOpportunities,applications,hours}, applicationsByStatus, opportunitiesByCategory:[{name,count,color}], monthly:[{month:'2026-06', users, opportunities, applications}] (last 6 months), topOrganizations:[{name, opportunities, volunteers}] }`
- `GET /admin/users?role&status&q&page&limit` ; `PATCH /admin/users/:id` `{ role?, status? }` (cannot change own role/status) ; `DELETE /admin/users/:id`
- `GET /admin/organizations?verificationStatus&q&page` ; `PATCH /admin/organizations/:id` `{ verificationStatus }` (notifies owner)
- `GET /admin/opportunities?status&q&page` (all statuses) ; `PATCH /admin/opportunities/:id` `{ status?, isFeatured? }` ; delete via `DELETE /opportunities/:id`
- `POST /categories`, `PUT /categories/:id`, `DELETE /categories/:id` (409 CONFLICT if used by opportunities → suggest deactivate) ; `GET /admin/categories` (incl. inactive, with counts)
- `GET /admin/applications?status&page` ; `GET /admin/activity?page&limit`
- `GET /admin/messages?status&page&limit` → `{ items, page, limit, total, totalPages, counts:{ new, read, archived } }` (counts are global, items are filtered by `status`) ; `PATCH /admin/messages/:id` `{ status: new|read|archived }` ; `DELETE /admin/messages/:id`

## 8. Security
helmet with CSP: default-src 'self'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self' <SUPABASE_URL> (https and wss). NO inline scripts or inline event handlers in HTML (all JS in files). cors same-origin; express-rate-limit on /api (300/15min) and stricter on /api/auth (30/15min); body limit 100kb; `mongoose.set('sanitizeFilter', true)` and strip keys starting with `$` or containing `.` from req.body; express-validator on every write route; central error handler (no stack traces to client in production).

## 9. Frontend structure
```
frontend/
  index.html login.html register.html forgot-password.html reset-password.html verify-email.html
  about.html contact.html
  opportunities.html opportunity-details.html organization.html (public org profile ?id=)
  volunteer-dashboard.html volunteer-profile.html my-applications.html notifications.html
  organization-dashboard.html organization-profile.html create-opportunity.html (?id= edits)
  manage-applications.html (?opportunity=) volunteers.html (org: accepted volunteers + hours)
  admin-dashboard.html (sections via sidebar: overview, users, organizations, opportunities, categories, applications, activity, messages)
  css/ base.css components.css layout.css pages.css  (+ dashboard.css volunteer.css organization.css admin.css for dashboard pages)
  js/core/ config.js (fetch /api/config, create Supabase client → window.VH.supabase, remember-me check)
           images.js (VH.images: Unsplash photo pools per category + hero/browse/auth/about/contact photos; forOpportunity(opp) = imageUrl or a deterministic pick; loaded right after config.js)
           api.js (VH.api.get/post/put/patch/del; attaches token from supabase.auth.getSession(); on 401 → signOut + redirect login?next=; throws ApiError{status,code,message,details})
           auth.js (VH.auth.requireUser({roles}) → {user, organization}; handles PROFILE_NOT_FOUND by POST /auth/sync; wrong role → own dashboard; dashboardFor(role); logout())
           ui.js (toast, escapeHtml, formatDate, formatDateRange, skeletons, empty/error states with retry, confirm modal, button loading state, form validation helpers, debounce, qs params, renderNavbar, renderSidebar(active), unread notification badge)
  js/pages/<page>.js  (one per page)
  assets/ logo.svg, favicon.svg, hero illustration (SVG)
```
Supabase client loaded from `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js` (global `supabase.createClient`).
Every page: `<script defer>` order: supabase UMD → core/config.js → core/images.js → core/ui.js → core/api.js → core/auth.js → pages/x.js (ui.js works without images.js: cards just fall back to the category icon). Pages wait for `VH.ready` (a Promise resolved by config.js).

**Google sign-in**: login/register pages offer "Continue with Google" through `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: origin + '/verify-email.html' } })` (register shows it for the Volunteer account type only). `verify-email.html` handles the redirect exactly like an email confirmation: session from the URL → `POST /auth/sync` → role dashboard. The provider must be enabled in the Supabase project; if it is not, the page shows a friendly message instead of the raw error. Accounts created this way have no `account_type` metadata, so they become volunteers.

## 10. Design system
- Look (public pages follow the design mockup): deep forest green on warm cream, elegant serif headings, photo-driven, rounded cards, soft shadows, dark-green pill buttons with → arrows, line icons.
- Fonts (Google): "Fraunces" (headings, weight 500–600, exposed as `--font-display`) + "Inter" (body 400–700, `--font-body`). `--font-head` is kept as an alias.
- Tokens (base.css): --forest-900 #10302a, --forest-800 #173f33 (primary button), --forest-700 #1e4d3e, --forest-600 #2b6450, --sage-400 #9cc5a1, --sage-200 #cfe3d0, --sage-100 #e5efe4, --sage-50 #f1f5ee, --cream #f7f4ec (page background), --cream-200 #efe9dc, --peach-50 #f9ede7, --sand-50 #f6f0e3, --mint-50 #eaf2ec, --ink #1c2925, --muted #66716b, --line #e7e2d6, --radius-lg 20px, --shadow-card 0 10px 30px -12px rgba(16,48,42,.18); danger #b42318, warning #b54708, info #175cd3. The older --green-* / --bg / --surface names are remapped to this palette. Radius 14px cards / 999px pills; soft shadows.
- Photos: free Unsplash images hotlinked from images.unsplash.com (CSP `img-src https:`), never downloaded; "Photos: Unsplash" credit in the footer.
- Components: navbar (logo, Home/Opportunities/About/Contact with active underline, search icon, bell + avatar menu or Login + Sign Up; transparent over the home hero via `body.has-hero`; mobile drawer), footer, buttons (primary/secondary/outline/ghost/danger, loading spinner), opportunity card (photo with category pill, title, location, date + time, spots, "Join Now" button), badges for statuses (pending amber, accepted green, rejected red, cancelled gray), tables (responsive: horizontal scroll wrapper on mobile), forms with inline error text + `aria-invalid`, toasts top-right, modal, skeleton loaders, empty states with illustration, dashboard layout = left sidebar (collapsible to top drawer on < 900px) + content.
- Responsive breakpoints 640 / 900 / 1200. No horizontal scroll at 360px.
