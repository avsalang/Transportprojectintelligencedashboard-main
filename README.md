
# CRS Transport Dashboard

This dashboard started from a Figma-generated code bundle and is currently isolated to the CRS transport dashboard for static hosting and review.

Main source data:
- `../crs_transport_dashboard_ready.csv`

Generated app data files:
- `src/app/data/crsData.ts`
- `public/data/crs-records/index.json`
- `public/data/crs-records/chunk-*.json`

## Run locally

1. Install dependencies

```powershell
npm install
```

2. Regenerate the CRS app data layer from the latest CSV

```powershell
python build_crs_dashboard_data.py
```

3. Start the dev server

```powershell
npm run dev
```

If you want a fixed host/port for easy local viewing:

```powershell
npm run dev:host
```

4. Build a production bundle

```powershell
npm run build
```

5. Preview the production build locally

```powershell
npm run preview
```

Or preview on a fixed host/port:

```powershell
npm run preview:host
```

Production output goes to:
- `dist/`

## AI analyst proof of concept

The dashboard can stay on GitHub Pages. The chat UI is static React code, and the AI call runs through a separate Cloudflare Worker so the API key is never exposed in the browser.

The optimized proof of concept does not send dashboard data to the AI. Instead, the static build publishes:

- `public/data/analyst-schema.json`, a schema/data catalog for planning. It includes field definitions, aliases, valid dictionary values, query kinds, metric semantics, examples, and guardrails.
- `public/data/analyst-mart.json`, a compact browser-queryable data mart.

The Worker asks the AI for a safe JSON query plan, the browser executes that plan locally against `analyst-mart.json`, and the Worker asks the AI to interpret only the small computed result table. If `AI_DISABLED=true`, the Worker uses a heuristic planner and deterministic interpretation so the flow can be tested without spending tokens. Supported query types now include totals, rankings, bottom rankings, regular aggregates, shares, before/after comparisons, concentration/bulk analyses, disbursement-to-commitment ratios, and average commitment/disbursement per CRS record.

Files added for the PoC:
- `src/app/components/DataAnalystChat.tsx` adds the floating chat interface.
- `scripts/build-analyst-mart.mjs` creates `public/data/analyst-mart.json` and `public/data/analyst-schema.json` from the CRS decade record shards.
- `workers/analyst-chat-worker.js` is the serverless AI planning and interpretation backend.
- `wrangler.toml` configures the Worker.
- `.env.example` and `.dev.vars.example` show the local environment variables.

Local test flow:

```powershell
# Make sure the compact data mart exists
npm run build:analyst-mart

# Terminal 1: backend
Copy-Item .dev.vars.example .dev.vars
# Edit .dev.vars and set OPENAI_API_KEY, or set AI_DISABLED=true for a no-AI deterministic test
npx.cmd wrangler dev --port 8787
```

```powershell
# Terminal 2: dashboard frontend
$env:VITE_ANALYST_API_URL="http://localhost:8787"
npm run dev:host
```

Deploy the Worker backend:

```powershell
npx.cmd wrangler secret put OPENAI_API_KEY
npx.cmd wrangler deploy
```

Before deployment, update `wrangler.toml`:

```text
ALLOWED_ORIGINS = "https://YOUR-GITHUB-USERNAME.github.io"
ANALYST_DATA_URL = "https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPO/data/analyst-mart.json"
ANALYST_SCHEMA_URL = "https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPO/data/analyst-schema.json"
```

If this is a user/organization Pages site rather than a project Pages site, omit `YOUR-REPO/` from the data URL.

After the Worker is deployed, set the GitHub repository variable `VITE_ANALYST_API_URL` to the Worker base URL, for example:

```text
https://ato-dashboard-analyst.YOUR-SUBDOMAIN.workers.dev
```

Then rerun the GitHub Pages workflow. The frontend uses that public URL at build time, while the secret `OPENAI_API_KEY` remains only in Cloudflare.

The Worker can be tested without spending AI tokens by setting this in `.dev.vars`:

```text
AI_DISABLED=true
```

For basic PoC cost control, the Worker rejects POST requests that do not include a browser `Origin` header, applies `RATE_LIMIT_PER_MINUTE` per client, and rejects unrelated or prompt-injection-style questions before any AI call. For a wider public launch, add Cloudflare-side rate limiting, budget alerts, and/or Turnstile.

Recommended Cloudflare hardening before a public launch:

- Add a WAF custom rule for the Worker route with a rate limit, for example 30 requests per IP per minute or lower.
- Add OpenAI project budget alerts and a monthly hard cap for the API key used by the Worker.
- Consider Cloudflare Turnstile if the chat will be available to anonymous public traffic.

## Notes

- The current app is static and client-side, which makes it easy to host on GitHub Pages or any static file host.
- Routing uses URL hashes so the built app works cleanly on static hosts without extra server rewrites.
- The generated TypeScript data file is large because it includes the CRS aggregate fact table.
- The deep-dive explorer now lazy-loads a sharded CRS record store from `public/data/crs-records/` instead of one monolithic JSON file, which keeps individual files below GitHub’s 100 MB limit.
- If the source CSV changes, rerun `python build_crs_dashboard_data.py` before rebuilding the app.

## GitHub Pages

If you push this folder to a GitHub repository, the included workflow can build and publish the CRS dashboard to GitHub Pages automatically.

1. Push the project to GitHub
2. In GitHub repo settings, enable Pages with GitHub Actions
3. Push to `main` or manually run the workflow
  
