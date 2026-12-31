# Live demo

<https://solar-intelligence-demo.vercel.app/dashboard>

A partial demo with test data. The banner on every page says what works, what does not, and which
connections the full version needs ([`DemoNotice.tsx`](../apps/web/src/components/demo/DemoNotice.tsx)).
Keep that text and the README's "Live demo" section in step. Decision: [ADR-0019](adr/0019-public-live-demo.md).

## Parts

| Vercel project | Root directory | What it runs |
| --- | --- | --- |
| `solar-intelligence-demo-api` | `apps/engine` | `demo/app.py`, set as the entrypoint in `apps/engine/pyproject.toml` |
| `solar-intelligence-demo` | `apps/web` | The normal web app with the two variables below |

| Web variable | Value |
| --- | --- |
| `DEMO_MODE` | `true` |
| `API_INTERNAL_URL` | `https://solar-intelligence-demo-api.vercel.app/api/v1` |

No database, no keys and no paid service. The demo API answers reads from
`apps/engine/demo/data/site.json` with the dates moved to today, runs the upgrade and battery
calculators on what the visitor types, and refuses every other write.

`DEMO_MODE` gives every visitor the sample session. Never set it where real owners sign in.

## Run it locally

```bash
cd apps/engine && python -m uvicorn demo.app:app --port 8110
# in another terminal, from the repository root
DEMO_MODE=true API_INTERNAL_URL=http://127.0.0.1:8110/api/v1 npm run dev:web
```

## Refresh the recording

Needed when an API response the web app reads changes shape.

1. Run the full stack ([local testing](local-testing.md)) with a made-up owner and site. Never record a real one.
2. Start `node apps/engine/demo/record.mjs http://127.0.0.1:<API port> 3103`, point the web app's
   `API_INTERNAL_URL` at port 3103, sign in and open every page once.
3. If the site id changed, update `DEMO_SITE_ID` in `apps/web/src/lib/demo/demo-mode.ts`.
4. Run `python apps/engine/tests/test_demo_api.py` and `node apps/web/tests/light-mode.mjs`.
