## Summary

<!-- What changes and why. One concern per PR. -->

Tech-debt / audit IDs: <!-- e.g. D1, M3, or "none" -->

## Type of change

- [ ] Bug fix
- [ ] Security fix
- [ ] Feature
- [ ] Refactor / tech debt
- [ ] Docs / tooling

## How was this tested

<!-- Commands actually run and their result. New behavior or fixes need a new test. -->

- [ ] New/updated tests: …
- [ ] `npm run lint:web && npm run build:web`
- [ ] `npm run lint:api && npm run build:api`
- [ ] `python apps/engine/tests/run_golden.py` (engine or contract changes)
- [ ] Migration applied on a fresh DB and `prisma migrate diff` is empty (schema changes)

## Review

- [ ] Ran `/code-review` on the diff and addressed findings
- [ ] Ran `/security-review` on the diff and addressed findings
- [ ] Docs updated where needed (`CLAUDE.md`, `API_CONTRACTS.md`, `DB_SCHEMA.md`, ADR)
- [ ] Unfixed findings added to `docs/TECH_DEBT.md`

## Deploy notes

<!-- New env vars, migrations, flags, ordering, rollback concerns. "None" if none. -->
