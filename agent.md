# XSES — Professional Psychological Testing Platform (NEO PI-R)

## Project Overview
XSES is a SaaS psychological testing platform built with Node.js + Express + MySQL, designed to run on cPanel shared hosting **without SSH access**. It supports multi-tenant isolation (each center's data is fully isolated), adaptive computerized testing (CAT) for the NEO PI-R personality inventory, QR-code based candidate access, anti-cheat controls, and professional Persian clinical reporting.

## Architecture
- **Backend**: Node.js + Express (pure JavaScript, no native compilation → safe on cPanel)
- **Database**: MySQL / MariaDB via `mysql2` (pure JS driver)
- **Templating**: EJS (server-side rendered, Bootstrap 5 RTL)
- **Auth**: JWT access (15m) + refresh (7d) in httpOnly cookies
- **Multi-tenancy**: Every table scoped by `center_id`; `super_admin` sees all, center users see only their own center
- **Test engine**: Computerized Adaptive Testing (CAT) — interleaved facets, no same-facet back-to-back, confidence-based stopping

## Directory Structure
```
xses/
├── server.js                # Entry point (cPanel: Startup file = server.js)
├── package.json             # Dependencies (express, mysql2, bcryptjs, jwt, qrcode, ejs, dotenv)
├── .env.example             # Copy to .env via installer
├── config/db.js             # MySQL connection pool
├── seeds/
│   ├── schema.sql           # Full MySQL schema (multi-tenant, 14 tables)
│   └── neo_items.sql        # NEO PI-R item bank (30 facets, clean Persian)
├── src/
│   ├── app.js               # Express factory + auth middleware + tenant scoping
│   ├── routes/
│   │   ├── install.js       # Web installer (DB connect → schema → admin → .env)
│   │   ├── auth.js          # Login / logout / me (JWT cookies)
│   │   ├── admin.js         # Super admin: centers, packages, users, tests, items, audit
│   │   ├── center.js        # Center panel: referrals, sessions, QR
│   │   ├── receptionist.js  # Receptionist: referrals, QR
│   │   └── test.js          # Candidate: QR scan → register → CAT → result
│   └── services/
│       ├── catEngine.js     # Adaptive test engine (confidence-based, interleaved)
│       ├── scoring.js       # NEO scoring: raw facet/domain → T-score → percentile → band
│       ├── report.js        # Professional Persian clinical report generator
│       └── scoring.js       # (see above)
├── views/
│   ├── layout.ejs           # RTL layout (Bootstrap 5)
│   ├── install.ejs          # Installation wizard (3 steps)
│   ├── login.ejs            # Login form
│   ├── error.ejs            # Generic error
│   ├── admin/*.ejs          # dashboard, centers, packages, users, tests, items, audit
│   ├── center/*.ejs         # dashboard, referrals, referral-detail, sessions
│   ├── receptionist/*.ejs   # dashboard, referrals, referral-detail
│   └── test/*.ejs           # start, take (CAT UI + anti-cheat), result, error
└── public/
    ├── css/                 # Custom styles (in layout.ejs)
    └── js/                  # (future)
```

## Data Model (Key Tables)
- `settings` — installation flag (`installed=1`), site config
- `packages` — test bundles sold to centers (quota, test_access, duration)
- `centers` — tenants (code slug, subscription, status)
- `users` — super_admin / center_admin / receptionist (scoped by center_id)
- `referrals` — patients/examinees (qr_token for QR access)
- `tests` — test catalog (NEO PI-R)
- `items` — item bank (domain, facet, direction, validity_scale)
- `test_sessions` — one session per examinee+test (CAT state, violations)
- `responses` — candidate answers (1-5 Likert)
- `test_violations` — anti-cheat log (tab switch, copy, right-click, etc.)
- `test_results` — final scoring + professional analysis (JSON + narrative)
- `norms` — normative data placeholder (replace with local norms)
- `audit_logs` — who did what, when

## Workflow
1. **Super admin** creates a center, assigns a package, creates center_admin/receptionist users.
2. **Receptionist** creates a referral (patient) → system generates a signed QR token.
3. **Secretary** shows the QR to the patient; patient scans it → registration → CAT test.
4. **CAT** draws items from the bank, interleaves facets, stops per facet when confidence threshold met (or max items reached).
5. **Result** → scoring (raw → T-score → percentile → band) + validity flags + Persian clinical report.

## cPanel Deployment (No SSH)
1. Upload all files via cPanel File Manager / FTP to the domain folder.
2. In cPanel: **Setup Node.js App** → select the folder → Startup file: `server.js` → Node.js version ≥14 → Start.
3. Create a MySQL database + user in cPanel **MySQL Databases**.
4. Open `https://your-domain.com/install` → run the web installer (connects to MySQL, imports schema, creates super admin, writes `.env`).
5. Log in as super admin → add centers/packages/users → start testing.

## Security Features
- JWT access + refresh tokens in httpOnly, SameSite cookies
- Every DB query filtered by `center_id` (tenant isolation)
- Anti-cheat: visibility-hidden, copy-paste, right-click block, violation counter, auto-terminate after limit
- Reverse-coded items, lie/infrequency/consistency validity scales
- Session expiration (time limit), secure cookie flag in production

## NEO PI-R Scoring
- 5 domains: N (Neuroticism), E (Extraversion), O (Openness), A (Agreeableness), C (Conscientiousness)
- 30 facets (6 per domain)
- Raw mean (1-5) → T-score (normative; fallback mean=3.0, SD=0.8) → Percentile → Band (low/average/high)
- Validity flags: lie scale, infrequency, consistency pairs, test violations
- Professional Persian narrative report with disclaimer

## Notes for Production
- Replace fallback norms in `src/services/scoring.js` with local normative data from `norms` table.
- Set strong `JWT_SECRET`, `JWT_REFRESH_SECRET`, `COOKIE_SECRET` in `.env`.
- Enable HTTPS in cPanel (secure cookies require HTTPS).
- The `/install` route is disabled after `installed=1` in settings.

## Generated Artifacts
- `agent.md` — this file (blueprint)
- `seeds/schema.sql` — database blueprint
- `views/install.ejs` — installation wizard UI
- Host-ready zip: created by packaging this entire folder (excluding `node_modules`, `.git`)