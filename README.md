# VolunteerHub

A volunteer management platform built for a university **NoSQL databases** course. Organizations publish volunteering opportunities, volunteers apply and log hours, and admins moderate the platform. All application data lives in **MongoDB** (modelled with Mongoose); **Supabase is used only for authentication** (sign-up, email verification, login, password reset, sessions). No passwords are ever stored in MongoDB.

- App URL (local): **http://localhost:4000** (the Express server serves both the static frontend and the `/api/*` REST API from one origin)
- Database: MongoDB 9 at `mongodb://127.0.0.1:27017`, database `volunteerhub`

---

## Table of contents

1. [Overview and features](#1-overview-and-features)
2. [Tech stack](#2-tech-stack)
3. [Architecture and auth flow](#3-architecture-and-auth-flow)
4. [Database design](#4-database-design)
5. [Project structure](#5-project-structure)
6. [Setup step by step](#6-setup-step-by-step)
7. [Testing guide](#7-testing-guide)
8. [REST API reference](#8-rest-api-reference)
9. [Security notes](#9-security-notes)
10. [Troubleshooting](#10-troubleshooting)

---

## 1. Overview and features

VolunteerHub connects **volunteers** with **organizations** that need help, under the supervision of **admins**.

| Role | What they can do |
|---|---|
| **Volunteer** | Register and verify email; browse and filter opportunities (keyword, one or several categories, city, dates, skills, remote, featured, sort); see requirements and share an opportunity; earn achievements (hours, events, categories); view opportunity details; apply with a message; duplicate applications are prevented; cancel a pending/accepted application before the event starts (re-applying reuses the same application); personal dashboard (hours, upcoming events, recommended opportunities); history by category; edit profile (skills, interests, availability); notifications (acceptance/rejection, reminders 24 h before an event, announcements, hours recorded); delete own account. |
| **Organization** | Register as an organization (an Organization document is created automatically); edit organization profile (mission, contact, location, focus areas); create, edit and delete opportunities; see applications per opportunity; **accept / reject** applicants (capacity enforced atomically); record **attendance and hours** per accepted volunteer; send **announcements** to accepted volunteers; list accepted volunteers with hours; dashboard with counts and recent applications. |
| **Admin** | Platform overview (totals, applications by status, opportunities by category, 6-month trend, top organizations); manage users (change role, suspend/activate, delete); verify or reject organizations (owner is notified); moderate opportunities (change status, feature them, delete); manage categories (create, edit, deactivate, delete if unused); browse all applications; read the **activity log** (audit trail); read and triage **messages** sent through the public contact form. |

Background jobs (hourly, in the server process): send event reminders to accepted volunteers 24 h before start (once, guarded by `reminderSent`) and mark open opportunities whose `endDate` has passed as `completed`.

---

## 2. Tech stack

| Layer | Technology |
|---|---|
| Runtime | Node.js 24 |
| Web framework | Express 5 |
| Database | MongoDB 9 (local Windows service) |
| ODM | Mongoose 9 (`sanitizeFilter` enabled) |
| Authentication | Supabase Auth (`@supabase/supabase-js`) - sign-up, email verification, login, password reset, JWT sessions |
| Validation | express-validator (server) plus client-side checks |
| Security middleware | helmet (CSP), cors, express-rate-limit, custom NoSQL-operator sanitizer |
| Logging | morgan (dev only) |
| Frontend | Static HTML, CSS and vanilla JavaScript (no build step); Supabase JS client loaded from jsDelivr CDN; Google Fonts (Fraunces, Inter); photos hotlinked from Unsplash (credited in the footer) |

---

## 3. Architecture and auth flow

```
 +--------------------------------------------------------------+
 |                         Browser                              |
 |  static HTML / CSS / vanilla JS  (served by Express)         |
 |                                                              |
 |   Supabase JS client             fetch('/api/...')           |
 |   (sign up / login / reset)      Authorization: Bearer <JWT> |
 +-------------+----------------------------+-------------------+
               |                            |
               | HTTPS                      | HTTP (same origin, :4000)
               v                            v
 +---------------------------+   +-----------------------------------------------+
 |      Supabase Auth        |   |               Express API (backend/)          |
 |  users, passwords,        |   |  helmet -> cors -> rate limit -> json(100kb)  |
 |  email verification,      |   |  -> sanitize -> routes                        |
 |  password reset, sessions |   |                                               |
 |  (NO application data)    |<--+  middleware/auth.js                           |
 +---------------------------+   |    authenticate:  supabase.auth.getUser(token)|
        ^  getUser(token)        |    requireProfile: Mongo user by supabaseId   |
        |  (cached 60 s)         |    requireRole('volunteer'|'organization'|..) |
        |                        |  controllers -> services -> Mongoose models   |
        |                        +-----------------------+-----------------------+
        |                                                |
        +------------------------------------------------+
                                                         v
                                        +--------------------------------+
                                        |   MongoDB  (volunteerhub db)   |
                                        |   all application data         |
                                        +--------------------------------+
```

### Request and authentication flow

1. **The browser authenticates with Supabase directly** (`signUp`, `signInWithPassword`, `resetPasswordForEmail`, ...). Supabase stores the credentials, sends the verification and reset emails, and issues a signed JWT *access token*. The Supabase client keeps the session (localStorage) and refreshes tokens.
2. **Every API call carries the token**: the frontend wrapper (`frontend/js/core/api.js`) attaches `Authorization: Bearer <access token>`.
3. **`authenticate` middleware** (`backend/middleware/auth.js`) verifies the token with Supabase (`supabase.auth.getUser(token)`, the official mechanism). Verified tokens are cached in memory for at most 60 seconds (never beyond the token's own `exp`) to save a network round trip. It rejects unconfirmed emails (`403 EMAIL_NOT_VERIFIED`), expired tokens (`401 TOKEN_EXPIRED`) and missing/invalid tokens (`401 UNAUTHORIZED`). If Supabase keys are missing it answers `503 AUTH_NOT_CONFIGURED`.
4. **The MongoDB profile is loaded by `supabaseId`** (`User.findOne({ supabaseId })`). `requireProfile` returns `404 PROFILE_NOT_FOUND` if no profile exists yet and `403 ACCOUNT_SUSPENDED` for suspended users.
5. **`requireRole(...)` guards the route.** The role is read from the **MongoDB user document**, never from the request.
6. **Ownership checks** in the services then confirm the caller may touch that specific record (for example an organization may only manage opportunities whose `organization` equals its own).

`POST /api/auth/sync` runs after verification/login. It is idempotent: it creates the MongoDB profile on first login (plus the Organization document for organization accounts), updates `lastLoginAt`, and returns `{ user, organization }`. The frontend then redirects by role (volunteer, organization or admin dashboard).

### Why the role is never trusted from the frontend

Anything the browser sends can be forged. Therefore:

- The role is **never read from a request body**. On first sync it is derived server-side from the Supabase user's `user_metadata.account_type`, and **only `volunteer` or `organization`** are accepted; any other value becomes `volunteer`.
- `PUT /api/users/me` uses a whitelist (`fullName, phone, bio, location, skills, interests, availability, avatarUrl`); `role`, `status` and `email` can never be changed through it.
- **`admin` cannot be obtained through registration or sync.** It is granted only by:
  - the CLI: `npm run make-admin -- someone@example.com` (run on the machine that hosts the database), or
  - an existing admin using the admin panel (`PATCH /api/admin/users/:id` with `{ "role": "admin" }`). An admin cannot change their own role or status.

---

## 4. Database design

MongoDB database `volunteerhub`, **9 collections** (Mongoose model name -> collection):

| Model | Collection | Purpose |
|---|---|---|
| User | `users` | Profile of every account (volunteer, organization owner, admin); linked to Supabase by `supabaseId` |
| Organization | `organizations` | Organization profile (1:1 with its owner user) |
| Category | `categories` | Admin-managed reference data (about 8 documents) |
| Opportunity | `opportunities` | A volunteering opportunity published by an organization |
| Application | `applications` | A volunteer's application to an opportunity (resolves the many-to-many) |
| VolunteerHours | `volunteerhours` | One attendance/hours record per application per day |
| Notification | `notifications` | Per-user notification stream |
| ActivityLog | `activitylogs` | Append-only audit trail for admin monitoring |
| ContactMessage | `contactmessages` | Messages from the public contact form, triaged by admins (new / read / archived) |

### Fields summary

**users** - `supabaseId` (unique), `email` (unique, lowercase), `fullName`, `role` (volunteer/organization/admin), `status` (active/suspended), `phone`, `bio`, `location{city,country}` *(embedded)*, `skills[]`, `interests[]` *(embedded arrays, max 20)*, `availability`, `avatarUrl`, `organization` *(ref -> organizations)*, `totalHours` *(denormalized)*, `lastLoginAt`, timestamps.

**organizations** - `owner` *(ref -> users, unique)*, `name`, `description`, `mission`, `logoUrl`, `website`, `focusAreas[]` *(refs -> categories)*, `contact{email,phone,website}` *(embedded)*, `location{address,city,country}` *(embedded)*, `verificationStatus` (pending/verified/rejected), timestamps.

**categories** - `name` (unique), `slug` (unique, generated from the name), `description`, `icon`, `color` (hex), `isActive`, timestamps.

**opportunities** - `title`, `description`, `category` *(ref)*, `organization` *(ref, indexed)*, `createdBy` *(ref)*, `location{type onsite|remote, address, city, country}` *(embedded)*, `startDate`, `endDate`, `durationHours`, `applicationDeadline`, `requiredSkills[]`, `requirements[]` *(max 10 short checklist items, embedded)*, `volunteersNeeded`, `acceptedCount` *(denormalized, atomic)*, `status` (draft/open/closed/completed/cancelled), `isFeatured`, `imageUrl`, timestamps. Virtuals (computed, not stored): `spotsLeft`, `isFull`, `isAcceptingApplications`.

**applications** - `volunteer` *(ref)*, `opportunity` *(ref)*, `organization` *(ref, denormalized copy)*, `message`, `status` (pending/accepted/rejected/cancelled), `statusHistory[{status, changedAt, changedBy, note}]` *(embedded, append-only)*, `appliedAt`, `decidedAt`, `reminderSent`, timestamps.

**volunteerhours** - `volunteer`, `opportunity`, `organization`, `application` *(refs)*, `opportunitySnapshot{title, organizationName, categoryName}` *(embedded snapshot)*, `date`, `hours` (0-24), `attendanceStatus` (present/absent/late/excused), `notes`, `recordedBy`, timestamps. Only `present` and `late` count towards totals.

**notifications** - `user` *(ref)*, `title`, `message`, `type` (application_status/event_reminder/announcement/system), `link` (relative URL), `isRead`, `readAt`, timestamps.

**activitylogs** - `actor` *(ref -> users)*, `action` (e.g. `application.accepted`), `targetType`, `targetId` *(polymorphic, no ref)*, `summary` (human sentence), `createdAt`.

**contactmessages** - `name`, `email`, `subject`, `message`, `status` (new/read/archived, default new), `user` *(optional ref -> users, only when the sender was logged in)*, timestamps. Not embedded in anything: it is an unbounded, append-mostly inbox that admins page through and triage by status.

### Relationships

```
                         +--------------+
                         |   Category   |<--------------------------+
                         +--------------+                           |
                          ^           ^                             |
              focusAreas[]|           |category                     |
                          |           |                             |
  +---------+ 1     0..1 +--------------+ 1       0..* +-------------------+
  |  User   |<---------->| Organization |<-------------|    Opportunity    |
  | (role)  | owner /    +--------------+ organization | acceptedCount     |
  +---------+ organization       ^                     +-------------------+
   |  ^  |                       | organization (denormalized)   ^   ^
   |  |  |                       |                               |   |
   |  |  |        +--------------------------------+             |   |
   |  |  +------->|          Application           |-------------+   |
   |  |  volunteer| UNIQUE(volunteer, opportunity) | opportunity     |
   |  |           | statusHistory[] (embedded)     |                 |
   |  |           +--------------------------------+                 |
   |  |                         ^                                    |
   |  |                         | application                        |
   |  |           +--------------------------------+  opportunity    |
   |  +-----------|        VolunteerHours          |- - - - - - - - -+ (may dangle)
   |    volunteer | opportunitySnapshot (embedded) |
   |              | UNIQUE(application, date)      |
   |              +--------------------------------+
   |
   +--> Notification (user)            +--> ActivityLog (actor; target = polymorphic type+id)

  Volunteer  --< Application >--  Opportunity    = many-to-many resolved by a collection
  Organization 1 --< Opportunity                 = unbounded one-to-many (child holds the reference)
  User 1 -- 1 Organization                       = one-to-one (reference kept on both sides)
```

### Reference vs embed - reasoning

The guiding rule used throughout: **embed** data that is a small, bounded *value object* always read together with its parent and never queried or shared on its own; **reference** data that has its own identity or lifecycle, can grow without bound, is shared between documents, or is queried from several directions.

#### What is embedded, and why

| Embedded data | Where | Why embedding is right |
|---|---|---|
| `location {city, country}` | `users` | Value object without identity; always loaded with the user, never queried alone -> no join, self-contained profile. |
| `contact {email, phone, website}` and `location {address, city, country}` | `organizations` | Same reasoning; one read returns the whole public profile. |
| `location {type, address, city, country}` | `opportunities` | Always shown with the opportunity and **filtered on** (`location.city` has an index), so it must live in the same document to be indexable and fast. |
| `skills[]`, `interests[]`, `requiredSkills[]` | `users`, `opportunities` | Small bounded arrays of strings (max 20 / 15, enforced by validators) -> bounded document growth. `requiredSkills` is also covered by the text index. |
| `statusHistory[{status, changedAt, changedBy, note}]` | `applications` | A small, strictly bounded, append-only audit trail that is only ever read together with its application (at most a handful of status changes). Atomically appended with `$push` in the same update that changes `status`. |
| `opportunitySnapshot {title, organizationName, categoryName}` | `volunteerhours` | **Snapshot pattern.** Hours are a permanent record (a volunteer's CV/certificate). If the opportunity or organization is later deleted, the history stays readable. This is the one place where duplicating data is deliberate. The `opportunity` reference may dangle by design. |

#### What is referenced, and why

| Reference | Why a reference (not an embed) |
|---|---|
| `Organization.owner -> User` (unique) and `User.organization -> Organization` | An organization is its own entity with its own lifecycle (verification, many opportunities). A 1:1 link stored on **both** sides because the auth middleware starts from the user while public pages start from the organization. |
| `Opportunity.organization -> Organization` (indexed) | An organization can publish an unbounded number of opportunities (16 MB document limit!), and each opportunity is searched, paginated and edited independently. The child holds the foreign key; the parent stores no array. |
| `Opportunity.category`, `Organization.focusAreas[] -> Category` | Categories are shared, admin-managed reference data. Storing ids means renaming or recolouring a category is one write and stays consistent everywhere; names are resolved with `populate`. |
| `Application.volunteer`, `.opportunity` | **Many-to-many** between volunteers and opportunities. Instead of two ever-growing id arrays (one in each parent) the relationship becomes its own collection, because it carries data of its own (message, status, history, dates) and must be queried from three directions (by volunteer, organization and opportunity). |
| `Notification.user` | High-volume, append-mostly stream; embedding in `users` would create unbounded growth and rewrite a huge user document on every mark-as-read. Each notification is a small independent document. |
| `ActivityLog.targetType + targetId` | **Polymorphic reference** (no `ref`) because a log entry can point at a document in any collection; `summary` is captured at write time so entries stay meaningful even after the target is deleted. |

#### Deliberate denormalization (and the trade-off)

| Denormalized field | Source of truth | Why / how it is kept correct |
|---|---|---|
| `Opportunity.acceptedCount` | count of `applications` with status `accepted` | Makes "is it full?" and `spotsLeft` an O(1) read, and enables an atomic capacity check (below). Changed **only** with `$inc` guarded by a condition; never below 0. |
| `User.totalHours` | sum of `volunteerhours.hours` where attendance is `present` or `late` | O(1) reads for dashboards and leaderboards. Recomputed by aggregation (`services/hoursService.js`) every time hours are created, updated or deleted. |
| `Application.organization` | `Opportunity.organization` | Copied at creation (it never changes afterwards). Organizations can list/count their applications with **one indexed query** (`{organization, status, createdAt}`) instead of finding their opportunity ids first and joining. |
| `VolunteerHours.opportunitySnapshot` and `.organization` | opportunity, organization, category | Historical snapshot (see above). |

Derived values that are cheap to compute (`spotsLeft`, `isFull`, `isAcceptingApplications`) are **virtuals**, not stored fields, so they can never drift out of sync.

The trade-off is a little redundancy and extra write logic in exchange for much cheaper reads - the usual NoSQL choice for read-heavy dashboards.

#### Indexes

| Collection | Index | Purpose |
|---|---|---|
| users | `{supabaseId: 1}` **unique** | Every authenticated request looks the profile up by it |
| users | `{email: 1}` **unique**, `{role: 1}`, `{fullName: 1}`, `{createdAt: -1}` | Identity constraint, admin filters, sorting |
| organizations | `{owner: 1}` **unique**, `{verificationStatus: 1}`, `{name: 1}` | One organization per owner, admin moderation filter |
| categories | `{name: 1}` **unique**, `{slug: 1}` **unique** | No duplicate categories; stable filter key |
| opportunities | **text index** `opportunity_text` on `title`, `description`, `requiredSkills` (weights 10 / 1 / 5) | Keyword search with stemming and relevance weighting (`$text`), with a regex fallback for partial words |
| opportunities | `{status: 1, startDate: 1}` | Default listing: open and upcoming, soonest first |
| opportunities | `{category: 1}`, `{'location.city': 1}`, `{organization: 1}` | Filters and "my opportunities" |
| applications | `{volunteer: 1, opportunity: 1}` **unique** | **Duplicate applications are impossible at database level**, even under concurrent requests. The service checks first (for a friendly 409), and also maps Mongo error `E11000` to `DUPLICATE_APPLICATION`. |
| applications | `{opportunity: 1, status: 1}`, `{organization: 1, status: 1, createdAt: -1}`, `{volunteer: 1, status: 1}` | The three query directions: by opportunity, by organization (dashboard) and by volunteer ("my applications") |
| volunteerhours | `{application: 1, date: 1}` **unique, sparse** | One record per application per day |
| volunteerhours | `{volunteer: 1, date: -1}`, `{organization: 1, date: -1}`, `{opportunity: 1}`, `{volunteer: 1}` | History timeline, organization reports |
| notifications | `{user: 1, isRead: 1, createdAt: -1}` | Serves both "latest notifications" and "unread count" with one index |
| activitylogs | `{createdAt: -1}`, `{action: 1, createdAt: -1}` | Admin activity feed and filtering |
| contactmessages | `{status: 1, createdAt: -1}` | Admin inbox tabs (new / read / archived), newest first |

#### Atomic capacity update (no check-then-write race)

Accepting a volunteer is a classic race: two organizers could both read "1 spot left" and both accept. The service avoids it with **one atomic single-document update** whose filter contains the capacity condition (`services/applicationService.js`):

```js
Opportunity.findOneAndUpdate(
  { _id: opportunityId, $expr: { $lt: ['$acceptedCount', '$volunteersNeeded'] } },
  { $inc: { acceptedCount: 1 } },
  { returnDocument: 'after' }
);
// null result  ->  409 OPPORTUNITY_FULL
```

MongoDB applies filter and update atomically on one document, so the counter can never exceed `volunteersNeeded`. Leaving the accepted state (reject after accept, cancel, deletion) does `$inc: -1` guarded by `acceptedCount > 0`. Applications are changed with the same optimistic pattern (`findOneAndUpdate({_id, status: previous}, ...)`); if another request changed the status first, the reserved spot is released and the API answers 409.

Other rules enforced in the data layer: `endDate >= startDate`, `applicationDeadline <= startDate` (schema validators), enumerations on every status field, and `mongoose.set('sanitizeFilter', true)`.

---

## 5. Project folder structure

```
weeb lecture/
├── README.md
├── docs/
│   └── SPEC.md                    # technical specification (source of truth)
├── backend/
│   ├── .env.example               # configuration template (copy to .env)
│   ├── package.json
│   ├── server.js                  # entry point: connect Mongo, listen, hourly jobs
│   ├── app.js                     # Express app: helmet/CSP, cors, rate limits, routes, static frontend
│   ├── config/
│   │   ├── env.js                 # loads and normalizes environment variables
│   │   ├── db.js                  # Mongoose connection (sanitizeFilter on)
│   │   └── supabase.js            # server-side Supabase client (auth only)
│   ├── middleware/
│   │   ├── auth.js                # authenticate, optionalAuth, requireProfile, requireRole
│   │   ├── validate.js            # express-validator result handler, ObjectId param check
│   │   ├── sanitize.js            # strips $-keys and dotted keys from req.body
│   │   └── errorHandler.js        # central JSON error handler, API 404
│   ├── models/                    # the 9 Mongoose models (with design-reasoning comments)
│   │   ├── User.js  Organization.js  Category.js  Opportunity.js
│   │   ├── Application.js  VolunteerHours.js  Notification.js  ActivityLog.js  ContactMessage.js
│   │   └── index.js
│   ├── routes/                    # URL -> middleware -> controller wiring
│   │   ├── index.js  auth.js  users.js  organizations.js  opportunities.js
│   │   ├── applications.js  hours.js  notifications.js  categories.js  contact.js
│   │   └── stats.js  admin.js
│   ├── controllers/               # HTTP layer (one file per area, plus config/stats)
│   ├── services/                  # business logic: applicationService, hoursService,
│   │                              #   opportunityService, authService, notificationService,
│   │                              #   activityService, permissions, userService, jobs
│   ├── utils/                     # ApiError, asyncHandler, response, pagination, populate, slugify, helpers
│   └── scripts/
│       ├── seed.js                # wipe + recreate demo data (npm run seed)
│       ├── seed-images.js         # Unsplash photo ids per category (kept in sync with frontend/js/core/images.js)
│       ├── make-admin.js          # promote a user to admin (npm run make-admin)
│       ├── smoke-test.js          # service/model-level test (npm run test:smoke)
│       └── api-test.js            # HTTP integration test with auth stub (npm run test:api)
└── frontend/                      # static site served by Express
    ├── index.html  login.html  register.html  forgot-password.html
    ├── reset-password.html  verify-email.html  about.html  contact.html
    ├── opportunities.html  opportunity-details.html  organization.html
    ├── volunteer-dashboard.html  volunteer-profile.html  my-applications.html  notifications.html
    ├── organization-dashboard.html  organization-profile.html  create-opportunity.html
    ├── manage-applications.html  volunteers.html
    ├── admin-dashboard.html
    ├── css/                       # base, components, layout, pages (public site) + dashboard, volunteer, organization, admin
    ├── assets/                    # logo (+ white variant), favicon, empty-state SVGs
    └── js/
        ├── core/                  # config.js (Supabase client), images.js (Unsplash photo pools), api.js, auth.js, ui.js
        └── pages/                 # one script per page (admin/ holds the admin panel sections)
```

---

## 6. Setup step by step

All commands are for **Windows PowerShell**.

### a. Prerequisites

| Requirement | Notes |
|---|---|
| Node.js 24 | Check with `node --version` |
| MongoDB 9 | Installed as a Windows service named `MongoDB`, listening on `127.0.0.1:27017`. Check with `Get-Service MongoDB` |
| mongosh (optional, for inspecting data) | `$env:LOCALAPPDATA\Programs\mongosh\mongosh.exe` |
| A Supabase account | Free tier is enough (steps below) |
| Free port 4000 | Ports 3000 and 5000 are used by other projects on this machine, which is why the app uses 4000 |

### b. Install backend dependencies

```powershell
cd "C:\weeb lecture\backend"
npm install
```

### c. Create the Supabase project

1. Go to **https://supabase.com** and click **Start your project** / **Sign in**. Sign up (GitHub or email). Confirm your own email if asked.
2. In the dashboard click **New project** (create an organization first if prompted).
3. Fill in the form:
   - **Name**: `volunteerhub`
   - **Database Password**: click *Generate a password* and store it somewhere safe. It is only used by Supabase's own Postgres database, which this project does **not** use for data; you will not need it in `.env`.
   - **Region**: pick the one closest to you.
   - Click **Create new project**.
4. Wait 1-2 minutes until provisioning finishes (the dashboard stops showing the setup spinner).
5. Open **Project Settings** (gear icon, bottom left) -> **API Keys**. Copy:
   - **Project URL** - shown at the top of **Project Settings -> API** / **Data API** (looks like `https://abcdxyz.supabase.co`).
   - **Publishable key** (`sb_publishable_...`) - safe for the browser.
   - **Secret key** (`sb_secret_...`) - click *Reveal* / *Create new API keys* if none exists.
   - Older projects show **Legacy API Keys** instead (`anon` and `service_role`). They work too: the `anon` key goes into `SUPABASE_PUBLISHABLE_KEY` and `service_role` into `SUPABASE_SECRET_KEY`.

> **Never put the secret key (or `service_role`) in frontend code, in chat, or in a git commit.** It bypasses all security rules. In this project it lives only in `backend/.env`, which is git-ignored and is read only by the server.

### d. Configure Authentication

1. **Authentication -> Sign In / Providers** (older dashboards: *Authentication -> Providers*): make sure **Email** is **enabled** and **Confirm email** is **ON** (the backend rejects unverified emails).
2. **Authentication -> URL Configuration**:
   - **Site URL**: `http://localhost:4000`
   - **Redirect URLs** -> *Add URL*:
     - `http://localhost:4000/verify-email.html`
     - `http://localhost:4000/reset-password.html`
     - (or simply `http://localhost:4000/**`)
   - Click **Save**. If the redirect URL used by the app is not on this list, links in emails will not return to the app.
3. *(Optional)* **Authentication -> Emails** (older: *Email Templates*): customize the *Confirm sign up* and *Reset password* templates. Keep the `{{ .ConfirmationURL }}` placeholder.
4. **Email delivery limits.** Supabase's built-in email sender is meant for testing only: it is **heavily rate limited (only a few emails per hour)** and in newer projects may deliver **only to addresses of your Supabase organization's team members**. For real registration tests either:
   - configure **custom SMTP** at **Authentication -> Emails -> SMTP Settings** (for example Resend, Brevo, or a Gmail address with an *app password*), **or**
   - skip emails and use the **seeded demo accounts**, which are created already confirmed (step f).
5. *(Optional)* **Continue with Google.** The login and register pages (volunteer accounts only) have a *Continue with Google* button. To make it work enable **Authentication -> Sign In / Providers -> Google** and paste a Google OAuth client id and secret (create them in the Google Cloud console and add the callback URL that Supabase shows you as an *Authorized redirect URI*). The app sends users back to `/verify-email.html`, which signs them in like an email confirmation. Until the provider is enabled, the button shows a friendly "not set up yet" message.

### e. Create and fill `backend\.env`

```powershell
cd "C:\weeb lecture\backend"
Copy-Item .env.example .env
notepad .env
```

| Variable | Default / example | Public or secret | Meaning |
|---|---|---|---|
| `PORT` | `4000` | public | Port Express listens on |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/volunteerhub` | private | MongoDB connection string and database name |
| `APP_URL` | `http://localhost:4000` | public | Public base URL; used for CORS, email redirects and the CSP/HTTPS decision |
| `SUPABASE_URL` | `https://YOUR-PROJECT.supabase.co` | public | Supabase Project URL (sent to the browser via `GET /api/config`) |
| `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_...` | **public** | Browser-safe key (legacy `anon` also works); sent to the browser via `GET /api/config` |
| `SUPABASE_SECRET_KEY` | `sb_secret_...` | **SECRET** | Backend only: deletes auth users and seeds demo accounts (legacy `service_role` also works). Never exposed by the API |
| `SEED_DEMO_PASSWORD` | `"VolunteerHub#2026"` | secret-ish | Password given to the 3 demo accounts created by `npm run seed` (change it if you like; must satisfy Supabase's password rules). **Keep the double quotes** — in `.env` files an unquoted `#` starts a comment, so without quotes the password would be cut off at the `#`. |

If the Supabase variables are missing (or still contain the `YOUR-PROJECT` / `xxx` placeholders) the server **still starts** and prints a warning, but protected routes answer `503 AUTH_NOT_CONFIGURED`.

### f. Seed the database

```powershell
npm run seed
```

`seed.js` **wipes all 9 collections and recreates** realistic sample data: 8 categories, 6 organizations, volunteers, opportunities (upcoming and past, dates relative to "now", each with a photo and a requirements checklist), applications in every status, hour records, notifications, activity logs and 4 sample contact messages. Run it again any time to reset the data.

If `SUPABASE_URL` and `SUPABASE_SECRET_KEY` are configured, it also creates (or updates) **three pre-confirmed demo login accounts** in Supabase, all with the password from `SEED_DEMO_PASSWORD`:

| Role | Email | Notes |
|---|---|---|
| Volunteer | `demo.volunteer@volunteerhub.test` | Lina Haddad, rich application and hours history |
| Organization | `demo.org@volunteerhub.test` | Omar Khalil, owner of "Green Jordan Initiative" (verified) |
| Admin | `demo.admin@volunteerhub.test` | Demo Admin |

Other seeded people have `supabaseId` values starting with `seed-` and **cannot log in** (they only populate lists). If a real account is later registered with a seeded email, its profile is adopted instead of duplicated.

### g. Start the server

```powershell
npm start          # node server.js
# or, with auto-restart on file changes:
npm run dev        # node --watch server.js
```

Open **http://localhost:4000**. The console should show `[mongo] connected to 127.0.0.1/volunteerhub` and `[server] VolunteerHub listening on http://localhost:4000`. A quick check: `http://localhost:4000/api/health`.

### h. Make yourself an admin

1. Register your own account in the app, verify the email, and **log in once** (this creates your MongoDB profile).
2. Promote it:

```powershell
cd "C:\weeb lecture\backend"
npm run make-admin -- you@example.com
```

3. Reload the app (log out and in again if the dashboard does not switch). You are redirected to `/admin-dashboard.html`.

Once you are admin you can promote other users from **Admin dashboard -> Users**. (For a quick start without email you can also just log in as `demo.admin@volunteerhub.test`.)

---

## 7. Testing guide

### Automated tests

```powershell
cd "C:\weeb lecture\backend"
npm run test:smoke
npm run test:api
```

| Script | What it does |
|---|---|
| `npm run test:smoke` | Exercises the business logic (services and models) **directly**, without HTTP or Supabase: applying, duplicate prevention, capacity limits, atomic accept/reject/cancel counters, hours and `totalHours` recomputation, deletions, jobs, input sanitizing. It runs against a throw-away database `volunteerhub_smoketest` that is dropped at the end, so your seeded data is untouched. |
| `npm run test:api` | An **HTTP integration test** (now also covering requirements, the multi-category filter, `/opportunities/cities`, the contact form + rate limit, the admin inbox and dashboard achievements): starts the real Express app in-process and calls the REST endpoints with `fetch`, using an **in-process auth stub** instead of Supabase so no network, keys or emails are needed. It checks the status codes, role guards, validation and error codes of the API. Like the smoke test it uses a separate temporary database. |

Both should end with every check passing and a non-zero exit code on failure.

### Manual walkthroughs

Start the server (`npm start`) and open http://localhost:4000.

**1. Registration and email verification** *(needs working email delivery, see 6d)*
1. Click **Register**, choose *Volunteer* (or *Organization*), fill in the form and submit. A "check your email" message appears.
2. Open the confirmation email and click the link. It opens `verify-email.html`, which syncs your profile and redirects to your dashboard.
3. Try the **Resend email** button on the verify page. Try logging in *before* verifying: you get "Email not confirmed" with a resend option.

**2. Login, role redirect, "keep me signed in"**
1. Log in as `demo.volunteer@volunteerhub.test` -> lands on the volunteer dashboard. Repeat with the org and admin accounts -> organization / admin dashboards.
2. Log in with **Keep me signed in** checked, close the browser and reopen the site: still signed in. Log in with it **unchecked**, close the browser completely and reopen: you are signed out.
3. Open a protected page while logged out (for example `/my-applications.html`): you are sent to login and returned to the page afterwards (`?next=`).

**3. Forgot / reset password**
1. **Login -> Forgot password**, enter the email, submit. Open the email link -> `reset-password.html`.
2. Enter a new password and log in with it. An expired or reused link shows an error asking you to request a new one.

**4. Logout** - use the menu **Log out**; you return to the home page and protected pages require login again.

**5. Volunteer flow** (log in as the demo volunteer)
1. **Opportunities**: search by keyword (for example `tree`), filter by category, city, date range, skills and "remote", and change the sort order.
2. Open an opportunity you have not applied to -> **Apply** with a message. The button changes to your status, and the organization receives a notification.
3. Reload or open the same opportunity again: you **cannot apply twice** (`DUPLICATE_APPLICATION` / the button is disabled).
4. **My applications** -> **Cancel** a pending application, then apply again (the same application document is reused).
5. Check the dashboard (hours, upcoming events, recommendations), profile editing and the notifications page.

**6. Organization flow** (log in as `demo.org@volunteerhub.test`)
1. **Create opportunity**: fill in the form (try invalid input first: short title, end date before start date) and publish.
2. Open **Manage applications** for an opportunity; **accept** one applicant and **reject** another. When the number of accepted volunteers reaches `volunteersNeeded`, further accepts return `OPPORTUNITY_FULL`.
3. For an accepted volunteer on an event that has started or just ended, **record hours** (date, hours, attendance). The volunteer's `totalHours` updates.
4. Send an **announcement** to the accepted volunteers; log in as that volunteer and see the notification.
5. **Volunteers** page: accepted volunteers with their hours; **Organization profile**: edit mission, contact, location.

**7. Admin flow** (log in as `demo.admin@volunteerhub.test`)
1. **Overview**: totals and charts. **Users**: search, change a role, suspend/activate a user (a suspended user gets `ACCOUNT_SUSPENDED`).
2. **Organizations**: verify/reject (the owner is notified). **Opportunities**: feature, close, delete. **Categories**: add, edit, deactivate; deleting a category in use is refused (409). **Applications** and **Activity** show the audit trail.

### Inspecting the data in mongosh

```powershell
& "$env:LOCALAPPDATA\Programs\mongosh\mongosh.exe" "mongodb://127.0.0.1:27017/volunteerhub"
```

```javascript
show collections

// accepted applications with their status history
db.applications.find({ status: 'accepted' }, { volunteer: 1, opportunity: 1, statusHistory: 1 }).limit(3)

// how many applications per status
db.applications.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }])

// total counted hours per volunteer (present + late), joined with the user
db.volunteerhours.aggregate([
  { $match: { attendanceStatus: { $in: ['present', 'late'] } } },
  { $group: { _id: '$volunteer', hours: { $sum: '$hours' } } },
  { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'v' } },
  { $unwind: '$v' },
  { $project: { _id: 0, volunteer: '$v.fullName', hours: 1, cachedTotalHours: '$v.totalHours' } },
  { $sort: { hours: -1 } }
])

// full-text search (uses the weighted text index)
db.opportunities.find({ $text: { $search: 'tree planting' } }, { title: 1, score: { $meta: 'textScore' } }).sort({ score: { $meta: 'textScore' } })

// indexes, including the unique { volunteer, opportunity } constraint
db.applications.getIndexes()
db.opportunities.getIndexes()

// the unique index makes duplicates impossible even from the shell (E11000):
var a = db.applications.findOne();
db.applications.insertOne({ volunteer: a.volunteer, opportunity: a.opportunity, organization: a.organization })

// does a query use an index?
db.opportunities.find({ status: 'open' }).sort({ startDate: 1 }).explain('executionStats').queryPlanner.winningPlan
```

---

## 8. REST API reference

Base path `/api`. Success: `{ "success": true, "data": ... }` (lists: `data: { items, page, limit, total, totalPages }`). Error: `{ "success": false, "error": { "code", "message", "details"? } }`. Pagination: `page` (default 1), `limit` (default 12, max 50). Protected routes need `Authorization: Bearer <Supabase access token>`.

Common error codes: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED / TOKEN_EXPIRED`, `403 FORBIDDEN / EMAIL_NOT_VERIFIED / ACCOUNT_SUSPENDED`, `404 NOT_FOUND / PROFILE_NOT_FOUND` (an invalid ObjectId is also a 404), `409 DUPLICATE_APPLICATION / OPPORTUNITY_FULL / OPPORTUNITY_CLOSED / CONFLICT`, `429 RATE_LIMITED`, `503 AUTH_NOT_CONFIGURED / AUTH_UNAVAILABLE`.

"Auth" column: *public* = no login, *optional* = works anonymously but adds data when logged in, *user* = any logged-in user with a profile.

### Public

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/config` | public | Public Supabase URL and publishable key, app URL, `authConfigured` |
| GET | `/health` | public | Server and database status |
| GET | `/stats/public` | public | Homepage counters (volunteers, organizations, opportunities, hours) |
| GET | `/categories` | public | Active categories with the number of open opportunities |
| GET | `/organizations/:id` | public | Public organization profile with its open opportunities |
| POST | `/contact` | optional | Send a contact-form message `{ name, email, subject, message }` (name 2-80, subject 3-120, message 10-2000). Own rate limit: 5 accepted messages per 15 minutes per IP (`RATE_LIMIT_CONTACT`). Logs `contact.received`; links the sender when logged in |

### Auth and profile

| Method | Path | Role | Description |
|---|---|---|---|
| POST | `/auth/sync` | any verified Supabase user | Create/update the MongoDB profile (idempotent); returns `{ user, organization }` |
| GET | `/auth/me` | user | Current user and organization |
| PUT | `/users/me` | user | Update profile (whitelisted fields only) |
| DELETE | `/users/me` | user | Delete own account and related data |
| GET | `/users/:id` | user | Volunteer profile with hours summary (self, admin, or an organization the volunteer applied to) |

### Opportunities

| Method | Path | Role | Description |
|---|---|---|---|
| GET | `/opportunities` | optional | Search/list: `q`, `category` (one slug/id **or a comma-separated list**), `city`, `dateFrom`, `dateTo`, `skills`, `remote`, `featured`, `sort` (soonest/newest/spots), `page`, `limit` |
| GET | `/opportunities/cities` | public | Distinct cities of open, upcoming on-site opportunities (sorted array of strings, feeds the Location filter) |
| GET | `/opportunities/:id` | optional | Detail with organization, category and the caller's `myApplication` |
| POST | `/opportunities` | organization | Create an opportunity (optional `requirements`: up to 10 strings of at most 120 characters) |
| PUT | `/opportunities/:id` | organization (owner) / admin | Update |
| DELETE | `/opportunities/:id` | organization (owner) / admin | Delete (also deletes its applications and notifies applicants; hours are kept) |
| GET | `/opportunities/:id/applications` | organization (owner) / admin | Applications for the opportunity (`status` filter) |
| GET | `/opportunities/:id/hours` | organization (owner) / admin | Hours recorded for the opportunity |
| POST | `/opportunities/:id/announcements` | organization (owner) / admin | Notify all accepted volunteers; returns the count |

### Applications

| Method | Path | Role | Description |
|---|---|---|---|
| POST | `/applications` | volunteer | Apply `{ opportunityId, message }` |
| GET | `/applications/me` | volunteer | Own applications (`status` filter) |
| PATCH | `/applications/:id/cancel` | volunteer (owner) | Cancel own pending/accepted application before the event starts |
| PATCH | `/applications/:id/status` | organization (owner) / admin | Accept or reject `{ status: 'accepted'|'rejected', note? }` |

### Volunteer dashboard and hours

| Method | Path | Role | Description |
|---|---|---|---|
| GET | `/users/me/dashboard` | volunteer | Stats (incl. `eventsJoined`), recommendations, latest applications, upcoming events, notifications and `achievements[{ key, title, description, earned, progress, target }]` (First Step, Helping Hand, Dedicated, Champion, Explorer, Reliable) computed from real data |
| GET | `/users/me/history` | volunteer | Hour records, total, hours by category, past events |
| GET | `/hours/me` | volunteer | Own hour records |
| POST | `/hours` | organization / admin | Record hours `{ applicationId, date, hours, attendanceStatus, notes }` |
| PUT | `/hours/:id` | organization / admin | Update a record (ownership checked) |
| DELETE | `/hours/:id` | organization / admin | Delete a record (ownership checked) |

### Organization (own organization = "me")

| Method | Path | Role | Description |
|---|---|---|---|
| GET | `/organizations/me` | organization | Own organization |
| PUT | `/organizations/me` | organization | Update name, description, mission, logo, website, contact, location, focus areas |
| GET | `/organizations/me/dashboard` | organization | Statistics, latest opportunities and applications |
| GET | `/organizations/me/opportunities` | organization | Own opportunities with application counts (`status` filter) |
| GET | `/organizations/me/volunteers` | organization | Accepted volunteers with hours |

### Notifications

| Method | Path | Role | Description |
|---|---|---|---|
| GET | `/notifications` | user | List (`unread=true`, `page`, `limit`) |
| GET | `/notifications/unread-count` | user | `{ count }` |
| PATCH | `/notifications/read-all` | user | Mark all as read |
| PATCH | `/notifications/:id/read` | user (owner) | Mark one as read |
| DELETE | `/notifications/:id` | user (owner) | Delete |

### Admin and categories

| Method | Path | Role | Description |
|---|---|---|---|
| GET | `/admin/stats` | admin | Totals, applications by status, opportunities by category, monthly trend, top organizations |
| GET | `/admin/users` | admin | List users (`role`, `status`, `q`) |
| PATCH | `/admin/users/:id` | admin | Change `role` and/or `status` (not your own) |
| DELETE | `/admin/users/:id` | admin | Delete a user and their data (and the Supabase auth user when the secret key is set) |
| GET | `/admin/organizations` | admin | List organizations (`verificationStatus`, `q`) |
| PATCH | `/admin/organizations/:id` | admin | Set `verificationStatus` (owner notified) |
| GET | `/admin/opportunities` | admin | All opportunities, all statuses |
| PATCH | `/admin/opportunities/:id` | admin | Change `status` and/or `isFeatured` |
| GET | `/admin/applications` | admin | All applications (`status`) |
| GET | `/admin/activity` | admin | Activity log |
| GET | `/admin/messages` | admin | Contact-form inbox (`status`, `page`, `limit`) with `counts: { new, read, archived }` |
| PATCH | `/admin/messages/:id` | admin | Set `status` to new / read / archived |
| DELETE | `/admin/messages/:id` | admin | Delete a message |
| GET | `/admin/categories` | admin | All categories including inactive, with counts |
| POST | `/categories` | admin | Create a category |
| PUT | `/categories/:id` | admin | Update a category |
| DELETE | `/categories/:id` | admin | Delete (409 if used by opportunities - deactivate instead) |

---

## 9. Security notes

- **Authentication is delegated to Supabase**; MongoDB stores no passwords. Sessions are held by the Supabase client in the browser; the API is stateless and verifies the JWT on every request (60 s cache).
- **Secrets stay on the server.** `SUPABASE_SECRET_KEY` exists only in `backend/.env` (git-ignored). The frontend receives only the public URL and publishable key through `GET /api/config`.
- **Role and ownership are enforced server-side**: `requireRole` plus per-record ownership checks (`services/permissions.js`) - an organization can only manage its own opportunities, a volunteer only their own applications and notifications. Role/status/email can never be set through profile updates.
- **Helmet with a strict Content-Security-Policy**: `default-src 'self'`, scripts only from `'self'` and `cdn.jsdelivr.net`, inline event handlers forbidden (`script-src-attr 'none'`), `connect-src` limited to the app and the configured Supabase host, `frame-ancestors 'none'`, `object-src 'none'`. No inline scripts exist in the HTML.
- **Rate limiting**: 300 requests / 15 min on `/api`, and 30 / 15 min on `/api/auth`.
- **NoSQL injection defence in depth**: `req.body` is stripped of keys starting with `$` or containing `.`; the query parser is `simple` (flat strings only, so `?a[$ne]=x` cannot become an object); `mongoose.set('sanitizeFilter', true)` rewrites operator objects in filters to `$eq` unless the server explicitly trusts them.
- **Validation on both sides**: express-validator on every write route (types, lengths, enums, ISO dates, ObjectIds, URLs) and matching Mongoose schema validators and unique indexes at the database level; the browser validates forms too. Request bodies are limited to 100 kb.
- **CORS** accepts only the app's own origin (`APP_URL`). Error responses never include stack traces in production.
- **Race conditions and integrity** are handled in the database (unique indexes, atomic conditional `$inc`), not just in application code.

---

## 10. Troubleshooting

| Problem | Cause and fix |
|---|---|
| `EADDRINUSE` / "port 4000 already in use" | Another process uses the port. Find it: `Get-NetTCPConnection -LocalPort 4000 \| Select OwningProcess` then `Stop-Process -Id <pid>`, or set another `PORT` (and `APP_URL`) in `.env`. Ports 3000/5000 are used by other projects here. If you change the port, also update the Supabase Site URL and Redirect URLs. |
| `[server] startup failed: connect ECONNREFUSED 127.0.0.1:27017` / `MongooseServerSelectionError` | MongoDB service is not running. `Get-Service MongoDB`, then `Start-Service MongoDB` (run PowerShell as Administrator if it asks for permission). |
| API returns `503 AUTH_NOT_CONFIGURED` (or the console warns "Supabase is NOT configured") | `SUPABASE_URL` or the keys in `backend/.env` are missing, empty or still the `YOUR-PROJECT` / `xxx` placeholders. Fill them in and restart the server. |
| Registration/verification email never arrives | Supabase's built-in sender is rate limited (a few emails per hour) and may only deliver to your team's addresses. Check spam, wait, configure custom SMTP (Authentication -> Emails -> SMTP Settings), or use the seeded demo accounts. |
| Login shows "Email not confirmed" | Click the link in the confirmation email, or use **Resend**. For test users you can confirm them manually in Supabase **Authentication -> Users**. The API also rejects unverified tokens with `EMAIL_NOT_VERIFIED`. |
| Email link opens an error page or the wrong site ("redirect URL not allowed") | The Redirect URLs list in Authentication -> URL Configuration does not contain `http://localhost:4000/verify-email.html` / `reset-password.html` (or `http://localhost:4000/**`), or the Site URL differs from `APP_URL`. Fix it and request a new email (old links keep the old redirect). |
| Password-reset or verification link says it expired | Links are single-use and short-lived. Request a new one. |
| Kicked back to login / `TOKEN_EXPIRED` | The session expired or you chose not to stay signed in. Log in again. |
| Demo accounts cannot log in | Run `npm run seed` with `SUPABASE_URL` and `SUPABASE_SECRET_KEY` set; check the `[seed] demo logins` lines say `OK`. The password is `SEED_DEMO_PASSWORD` from `.env` at the time you seeded. |
| `npm run make-admin` says "No user with email ..." | The profile is created on first login. Register, verify, log in once, then run the command again. |
| `PROFILE_NOT_FOUND` | Authenticated in Supabase but no MongoDB profile yet; the frontend normally calls `POST /api/auth/sync` automatically. Log out and in again. |
| Changes in `.env` have no effect | Restart the server (`Ctrl+C`, then `npm start`); `npm run dev` only restarts on code changes. |
| `429 RATE_LIMITED` while testing | Too many requests in 15 minutes; wait or restart the server (counters are in memory). |
