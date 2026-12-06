# Garage Planner (web) — deploy guide

Standalone, publicly hostable Garage Planner with per-account layouts.
Same garage for everyone; every account's placements / custom pieces /
settings are stored separately in Postgres and scoped to that account's
session. Cloned from the Yard Planner codebase (Jonathan's order,
2026-12-05): the yard components and content were removed and replaced
with the garage room (20'-4" × 20'-7") and his seven components.

## Stack

- Next.js 15 (App Router) + React 19 + TypeScript + Tailwind CSS 3
- Postgres via `DATABASE_URL` (Neon-compatible)
- three.js for the 3D view
- Auth: email + 4-digit PIN, sessions in an httpOnly cookie

**DB library choice: plain `pg`, no ORM.** The data model is five small tables
and a dozen fixed queries. Drizzle would add codegen/migration tooling for no
benefit here; instead the schema is created idempotently
(`CREATE TABLE IF NOT EXISTS …`) the first time the app touches the database
(see `src/lib/db.ts`), so a brand-new Neon database needs **no migration
step** — just the connection string.

## Environment variables

| Name           | Required | Notes                                             |
| -------------- | -------- | ------------------------------------------------- |
| `DATABASE_URL` | yes      | Neon Postgres connection string (pooled is fine). |

That's the only one. Sessions/PIN hashing use Node's built-in crypto
(scrypt + SHA-256), no secrets to configure. Cookies are `Secure`
automatically in production.

## Deploy on Vercel (needs Jonathan's sign-in — do this part in the browser)

1. **Create the database first** (so its connection string exists):
   Vercel dashboard → Storage → Create Database → **Neon Postgres**.
   Pick a region near Texas (e.g. Washington, D.C. `iad1` is fine).
   Neon auto-creates the `DATABASE_URL` env var when the database is
   connected to the project in step 3 — or copy the connection string from
   the Neon console and paste it manually.
2. **Push this folder to the GitHub repo** `mannjon/garage-planner`
   (one app = one repo).
3. **Import the repo into Vercel**: vercel.com/new → pick the repo →
   Framework preset auto-detects Next.js → before deploying, confirm the
   Neon database is connected to the project (Storage tab) so
   `DATABASE_URL` is present → Deploy.
4. Open the deployed URL, **Sign up** with your email + a 4-digit PIN,
   place a few pieces, reload — the layout should persist. Then have
   Jonathan's wife sign up with her own email/PIN and confirm she starts
   with an empty garage (accounts are fully separate).

No build settings to change: `npm run build` / `next start` defaults.
No cron jobs, no extra services.

### Alternative: deploy from the CLI later

```bash
npm i -g vercel
vercel link        # sign-in required — Jonathan's account
vercel env pull    # after the Neon DB is connected in the dashboard
vercel --prod
```

## Local development

```bash
cp .env.example .env   # set DATABASE_URL to any Postgres
npm install
npm run dev            # http://localhost:3000
```

Any Postgres works locally (the schema auto-creates). There is no seed data:
every new account starts with the same empty garage.

## What was verified before handoff (2026-12-05)

- `npm run typecheck` and `npm run build` — see the delivery report
  for this build; the production server was smoke-tested locally
  (`/login` serves with Garage Planner branding). The full
  signed-in flow needs a `DATABASE_URL`, which is only configured
  in Vercel (same limit as the Yard Planner's local checks).

## Not verified / known limits

- **Touch gestures were not driven on a physical phone.** The gesture
  code is the Yard Planner's, cloned (see the gesture-layer contract
  comment in `src/components/Planner.tsx` and the camera notes in
  `src/components/Garage3D.tsx`), and the code compiles, but the feel
  needs Jonathan's on-device check after deploy.
- The 3D view is the cloned code's perspective orbit camera — there
  is no separate orthographic Iso camera in the cloned code.
- PIN lockout is per-email and time-based (5 failures / 15 min, stored in
  `login_attempts`). There is no password-reset flow — a forgotten PIN
  means editing the `users` row in Neon (delete the row to let them sign
  up again; that also deletes their layout via FK cascade).
- Sessions last 30 days; there is no "log out everywhere" UI (deleting the
  user's rows in `sessions` does it).
