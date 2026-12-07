# Security

How CampusBook meets NFR-SEC-01 to 05, and what is still a manual setting.

| Requirement | How it is met |
|---|---|
| **NFR-SEC-01** HTTPS | GitHub Pages and Supabase serve only HTTPS. Keep "Enforce HTTPS" on under repo Settings -> Pages. |
| **NFR-SEC-01** Password hashing | Supabase Auth stores bcrypt hashes. The app never stores or logs a password. |
| **NFR-SEC-02** Server-side permissions | Row Level Security on every table. Bookings, waitlist, reviews, complaints and quotas have no write policy at all: changes go only through database functions that check the caller. Page guards in the UI are a convenience. |
| **NFR-SEC-03** Injection | No SQL is built from user input. The frontend calls functions with parameters; dynamic SQL in migrations uses fixed names. Every `security definer` function pins `search_path`. |
| **NFR-SEC-03** Cross-site scripting | React escapes all output and nothing uses `dangerouslySetInnerHTML`. `web/scripts/csp.mjs` adds a Content-Security-Policy that allows only our own scripts, by hash. Emails escape user text. |
| **NFR-SEC-03** Cross-site request forgery | There are no cookies. The session is a token in an `Authorization` header, which another site cannot send. |
| **NFR-SEC-03** Clickjacking | The app refuses to run inside a frame (GitHub Pages cannot send `frame-ancestors`). |
| **NFR-SEC-03** Failed sign-ins | Supabase Auth limits attempts per IP address. The sign-in page also makes this browser wait after 5 failures (1 minute, doubling to 15). |
| **NFR-SEC-04** Audit log | Database triggers write `audit_log`; the app cannot edit or skip it. |
| **NFR-SEC-05** Personal data | We hold name, IBA email, phone and bookings. Each user reads only their own rows; admins read more, and looking up one person's history is logged. Availability and reviews show no names. Complaint photos are in a private bucket. |

## Check before the demo (Supabase dashboard)

- Authentication -> Providers -> Email: **Confirm email ON** (FR-ACC-02), minimum password length 8.
- Authentication -> Rate limits: keep the sign-in limit on.
- Database -> Backups: confirm daily backups exist. The free plan has none; export one by hand (NFR-REL-03).

## Known limits

- The sign-in wait on the page lives in the browser, so someone can clear it. The per-IP limit on the server is the real one. A per-account lock needs a paid Supabase auth hook.
- Secrets (`service_role`, SMTP password, `CRON_SECRET`) live only in Supabase. Never put them in the frontend, GitHub or chat.
