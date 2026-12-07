# Setup

Everything here is copy-paste. If a step fails, paste the error into your AI assistant along with the step number.

## Part 1 - Lead only (do this FIRST; the whole team is waiting on it)

### 1. Tools (10 min)
Install: **Node.js 20 LTS**, **Git**, **VS Code**. Check: `node -v` (v20.x), `git --version`.

### 2. Put the kit in your folder and push (10 min)
Unzip so that `web/`, `supabase/`, `docs/` sit directly inside `Desktop/CampusBook`. Then:
```bash
cd ~/Desktop/CampusBook        # Windows: cd %USERPROFILE%\Desktop\CampusBook
git init -b main
git add .
git commit -m "chore: sprint 1 starter kit"
git tag s1-foundation
```
Create an **empty** repo on GitHub (no README/.gitignore). Make it **public** (GitHub Pages and branch protection are free on public repos; private needs a paid plan, and nothing secret is in the code - the Supabase anon key is public by design). Then:
```bash
git remote add origin https://github.com/<you>/campusbook.git
git push -u origin main --tags
```
Add the 4 teammates: repo -> Settings -> Collaborators.

### 3. Supabase project (15 min)
1. supabase.com -> New project `campusbook-dev`, region closest to Karachi, **save the DB password**.
2. Authentication -> Providers -> Email: enabled. **Turn OFF "Confirm email" for now** (dev only - Supabase's built-in email sender allows only a few emails per hour, which would block the whole team today). Turn it back ON, with custom SMTP, before the demo (see ROLLBACK.md, "Email limits").
3. SQL Editor: run these files **in order**, one at a time (copy-paste the contents), then `seed.sql`:
   `supabase/migrations/20261118000001_core_schema.sql` -> `...0002_auth_domains.sql` -> `...0003_rls.sql` -> `...0004_booking_functions.sql` -> `20261207000001_change_booking.sql` -> ... -> `20261207000026_core_grants.sql` (every file in `supabase/migrations`, in name order) -> `supabase/seed.sql`. Turn on the two extensions from "Sprint 2 database update" below first.
4. Table Editor: you should see `resources` with 7 rows and `allowed_domains` with 2.
5. Project Settings -> API: copy **Project URL** and the **anon public** key. (The `service_role` key is secret - never share or commit it.)

### 4. GitHub settings (10 min)
- Settings -> Pages -> Source: **GitHub Actions**.
- Settings -> Secrets and variables -> Actions -> add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- Settings -> Branches (or Rulesets) -> protect `main`: require a pull request, 1 approval, block force-pushes. Allow only **squash merge** (Settings -> General -> Pull Requests).
- Check the Actions tab: the first deploy should go green and give you the live URL. Then Supabase -> Auth -> URL Configuration -> set Site URL to that URL.

### 5. Run it locally and make yourself admin
```bash
cd web
cp .env.example .env.local     # Windows: copy .env.example .env.local   then paste URL + anon key
npm install
npm run dev                    # http://localhost:3000
```
Share the URL + anon key with the team in your private chat. Admin promotion (SQL Editor), after someone has registered:
```sql
update profiles set role = 'admin' where email = 'someone@iba.edu.pk';
```
(Sign-up only accepts `@khi.iba.edu.pk` = student and `@iba.edu.pk` = faculty. Fake addresses work in dev, e.g. `ali.test@khi.iba.edu.pk`.)

Post in the team chat: "Foundation is live - pull main."

## Part 2 - Everyone
```bash
git clone https://github.com/<lead>/campusbook.git
cd campusbook/web
cp .env.example .env.local     # paste URL + anon key from the lead
npm install
npm run dev
```
Open http://localhost:3000. Then read `docs/WORKFLOW.md`, and create your first branch.

## Person A only: Supabase CLI (optional)
The SQL Editor is enough today. The CLI (`npx supabase login`, `npx supabase link --project-ref <ref>`, `npx supabase db push`) is for later.

## Sprint 2 database update (lead, once, before merging Sprint 2 into `main`)

Merging to `main` deploys the site, and the new pages need the new tables. So the database goes first:

1. Supabase -> Database -> Extensions: turn on **pg_cron** (reminders, waitlist offers, no-shows) and **pg_net** (sending email).
2. SQL Editor: run `supabase/migrations/20261207000001_...sql` to `20261207000026_...sql` in order, one at a time. With the CLI instead: `npx supabase db push`. If it tries to run the four Sprint 1 files again, mark them as done first: `npx supabase migration repair --status applied 20261118000001 20261118000002 20261118000003 20261118000004`.
3. Merge and wait for the deploy. Between 2 and 3 the old site cannot register new users (no phone field yet), so do them back to back.
4. Set up email (next section), then turn "Confirm email" back ON.

## Email (lead, once)

Emails are queued in the `notifications` table and sent by the Edge Function `supabase/functions/send-notifications`. Until this is set up nothing breaks: messages still appear inside the app, and unsent ones show in Admin -> Emails.

1. **A mailbox to send from.** A Gmail account with an app password works (Google Account -> Security -> 2-Step Verification -> App passwords). Use port **465**; Supabase blocks 25 and 587.
2. **Deploy the function** (needs the Supabase CLI). Pick a long random string for `CRON_SECRET`:
   ```bash
   npx supabase login
   npx supabase link --project-ref <ref>
   npx supabase functions deploy send-notifications --no-verify-jwt
   npx supabase secrets set CRON_SECRET=<random> SMTP_HOST=smtp.gmail.com SMTP_PORT=465 SMTP_USER=<address> SMTP_PASS=<app password> MAIL_FROM="CampusBook <address>"
   ```
   `--no-verify-jwt` is safe here: the function refuses any call without the `CRON_SECRET` header.
3. **Tell the database where it is** (SQL Editor, same random string):
   ```sql
   select vault.create_secret('https://<ref>.supabase.co', 'campusbook_project_url');
   select vault.create_secret('<random>', 'campusbook_cron_secret');
   ```
4. Check the live URL in the `site_url` row of `app_settings`; links in emails start with it.

Never commit these secrets or paste them into GitHub.
