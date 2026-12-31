# Deploy Checklist

Run this before every production deploy, including routine ones. Copy the checklist into the release
PR or issue and tick it there.

> Hosting is not chosen yet (no production environment exists as of 2026-12-13). Choosing it needs an
> ADR. The steps below apply to any container host; where Vercel is used for `apps/web`, use the
> Vercel skills/CLI for env vars, preview deployments and rollbacks.

## Deploy Checklist: <release / version>
**Date:** <date> | **Deployer:** <name> | **Commit:** <sha>

### Pre-deploy
- [ ] CI green on the release commit: web lint + build, api typecheck + build, engine compile + golden tests (and API tests once added)
- [ ] Every PR in the release ran `/code-review` and `/security-review`; findings fixed or recorded in `docs/TECH_DEBT.md`
- [ ] No open Critical/High security findings for code in this release
- [ ] `npm audit --omit=dev` has no critical/high findings without an accepted exception
- [ ] **Migrations:** listed in the release notes; `prisma migrate deploy` tested on a fresh DB and on a copy of production; `migrate diff` shows no drift; destructive changes (drop/rename/type change) are split into expand → migrate data → contract across releases
- [ ] Database backup / point-in-time restore point taken right before the deploy
- [ ] **Production env vars set** (missing ones make the API refuse to start, which is intended):
  - [ ] `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET` (random, ≥ 64 hex chars)
  - [ ] `CORS_ORIGINS` = the web origin(s) only
  - [ ] `TELEMETRY_ENCRYPTION_KEY` (≥ 32 chars, different from `JWT_SECRET`); `TELEMETRY_ENCRYPTION_KEY_PREVIOUS` only during a key rotation
  - [ ] `DEMO_SEED_ENABLED` unset or `false`; `PUBLIC_DEMO_ENABLED` set deliberately
  - [ ] `DEMO_MODE` unset on the web app: it gives every visitor the sample session ([`docs/live-demo.md`](live-demo.md))
  - [ ] `TRUST_PROXY_HOPS` matches the load-balancer setup
  - [ ] Provider keys (`OPENAI_API_KEY`, `OPENCAGE_API_KEY`, `OPENWEATHER_API_KEY`) present, with spending limits at the vendor. Without a working `OPENCAGE_API_KEY` a site's country stays unknown, so no regulatory rule can bind in Battery ROI (ADR-0009)
  - [ ] Email alerts (optional): `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM`, and `WEB_APP_URL` = the public web origin. The host must allow outgoing SMTP ([ADR-0015](adr/0015-production-alerts-by-email.md))
  - [ ] `NEXT_PUBLIC_API_BASE_URL` points to the production API; no secret in any `NEXT_PUBLIC_*`
- [ ] **Local-testing settings removed:** production `.env` comes from the hosting provider's secrets, never a copy of a dev `.env`. `PVOUTPUT_API_BASE_URL` is unset or `https://pvoutput.org` (not the dev simulator `http://127.0.0.1:8095`; the API refuses to start with a non-https value), the PVOutput simulator (`npm run sim:pvoutput`) is not part of any deploy, and `DEMO_SEED_ENABLED` is off ([`docs/local-testing.md`](local-testing.md))
- [ ] Images built from production Dockerfiles (non-root, no dev server) — blocked until debt M5 is done
- [ ] Rollback plan written: previous image tags for web/api/engine, and whether the migration is backward compatible with the previous API version
- [ ] Release notes / changelog drafted

### Deploy
- [ ] Apply migrations first (`npm --workspace @sip/api run prisma:migrate:deploy`) — only backward-compatible migrations go before the new code
- [ ] Deploy engine → API → web (consumers last)
- [ ] Deploy to staging/preview first and run the smoke tests:
  - [ ] `GET /api/v1/health` and engine `GET /health` return OK
  - [ ] Register → onboarding → dashboard with real providers
  - [ ] Logged-out demo dashboard renders (if `PUBLIC_DEMO_ENABLED`)
  - [ ] Cross-user check: user B cannot open user A's site URL (404)
  - [ ] AI insight renders, and falls back cleanly with the key removed
  - [ ] Security headers present (helmet), CORS rejects a foreign origin
- [ ] Promote to production
- [ ] Watch errors, latency, 429/5xx rates and provider failures for 15 minutes

### Post-deploy
- [ ] Metrics nominal; no new error types in logs
- [ ] Telemetry sync ran once successfully (if inverter connections exist)
- [ ] Provider/OpenAI spend looks normal after one hour
- [ ] Update release notes; move fixed items to *Done* in `docs/TECH_DEBT.md`
- [ ] Remove `TELEMETRY_ENCRYPTION_KEY_PREVIOUS` once a rotation has re-encrypted all credentials

### Rollback triggers (decide before deploying)
- API 5xx rate above 2% for 5 minutes, or any spike of 401/403 for logged-in users
- p95 latency of `GET /dashboard/site/:siteId` above 3s for 10 minutes
- Register, login or dashboard smoke test fails
- Any sign of cross-user data exposure → roll back immediately and treat as an incident
- Migration fails or leaves the schema in a partial state → stop, restore from the backup taken above

**Rollback steps:** redeploy the previous image tags (web, api, engine). Roll back the database only
if the migration is not backward compatible, by restoring the pre-deploy backup.
