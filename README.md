# IRIS

IRIS is an educational research desk for an anonymized market. It connects each factual finding to a source passage, runs a bull/bear/risk debate, commits to a benchmark-relative probability, and proposes allocations for a paper portfolio. The dark workspace draws on the PromptWaves handbook's visual style.

## Run locally

Requires Node.js 22 or later. Run these commands from the repository root.

```sh
npm ci
npm run build
npm start
```

Open **http://localhost:4173**. The default desk loads a labeled synthetic market and seeded deterministic forecasts. Choose a company, open a citation, compare the agents' positions and rebuttals, or open **Paper portfolio**. On **Market Shock**, add the verified rate hike and rerun Company A17. Then add the unverified fraud allegation and suspicious document to inspect their exclusion decisions.

To use a hosted model, copy `.env.example` to `.env`, set `MODEL_MODE=hosted`, `MODEL_NAME`, and `MODEL_API_KEY`, and run `node --env-file=.env server/index.mjs`. The optional `MODEL_BASE_URL` points to an OpenAI-compatible endpoint that accepts JSON response format. Replay requires no credentials. Hosted mode runs three parallel positions, verifies the citations, runs three parallel rebuttals, verifies again, then judges and verifies the result. With evidence in every stage, that uses ten model requests per company. Hosted mode requires real provider QA before submission, including checking the provider's actual token cost and latency.

After a run, open **What the agents disagreed on** to compare the competing cited findings. Open **Forecast receipt** in **Run history** to find the run ID, cutoff, evidence version, and SHA-256 digest. Every completed rerun gets a new receipt. The digest covers the complete forecast snapshot and is checked during offline scoring. It detects changes to an exported snapshot relative to its receipt. Failed attempts have their own run status and stay out of forecast exports.

## Import the frozen market

```sh
npm run data:import -- path/to/market.json
```

Run the importer while the server is stopped and restart the server when it completes. The importer reports record counts and writes the normalized dataset to `DATA_DIR/market.json` (default `runtime/market.json`). If organizer files use another format, map them to this contract using their supplied company codes and shifted dates.

| Field | Shape |
| --- | --- |
| `manifest` | `{ id, cutoff, synthetic, event?, limits?, paperEquity?, paperHoldings? }`. Use date-only ISO strings. The demo event is outperforming `INDEX` over 28 days. Optional limits are fractional `position`, `sector`, and `drawdown` caps. Optional paper equity observations are sorted `{ date, value }` objects with positive values. Optional paper holdings are `{ company, weight }` objects describing existing exposure at the cutoff. |
| `companies` | Array of `{ code, name, sector }`. Do not add real identities or data from outside the supplied market. |
| `documents` | Array of `{ id, kind, title, company, observedAt, passages }`. Supported kinds are `filing`, `earnings`, `price`, `macro`, `news`, and `social`. Passages are text strings. Use `company: null` for market-wide documents. |
| `prices` | Array of `{ company, observedAt, close, volume }`. Use the manifest's benchmark code for index prices. |

When reviewing a custom feed item, enter the exact supporting text and the primary-source document ID. An authorized organizer can instead enter the token configured in `ORGANIZER_TOKEN` to mark a supplied live event as organizer evidence. Use HTTPS on a hosted instance. Verified feed items link to the supporting passage after a rerun. The Evidence screen lists corpus news and social reports with verbatim corroboration and links to the primary passage when it was selected for the run. It also lists excluded passages. The static rules screen titles and passages for suspicious instructions and promotional patterns, and can miss obfuscated manipulation. In hosted mode the model receives only screened passages and the IDs of newly verified passages. Claims pass quote and entailment checks.

Paper portfolio targets rank probabilities greater than 50%, apply position and sector limits, and hold the rest in cash. A drawdown at the configured threshold blocks new buys. If the dataset includes existing paper holdings, IRIS preserves them up to the caps, moving any excess weight to cash. Stress tests show the assumed declines, estimated losses, and projected drawdown. Historical replay uses fixed target weights and visible closes, with annualized Sharpe under the daily-return and zero risk-free-rate assumptions.

In the replay demo, add **Verified rate hike** once in **Market Shock**. Rerun **A17** to see its forecast move from 68% to 55% while its 10% target stays in place. Then rerun **E12** against the same feed: its forecast moves from 62% to 49%, its 10% target drops to zero, and portfolio cash goes from 50% to 60%. The comparison links to the new evidence. Earlier runs keep their original comparisons.

## Verify and score

```sh
npm test
npm run build
npm run smoke
npm run demo:export
npm run evaluate -- outputs/forecasts.json sealed/outcomes.json
npm run evaluate:portfolio -- outputs/portfolio.json sealed/marks.json
```

Both evaluators run offline. An outcome row has `datasetId`, `company`, `event: { type, benchmark, horizonDays, from }`, optional `cohort` (defaults to `baseline`), and binary `outcome` (1 when the event happened). The forecast evaluator scores the earliest complete forecast for each exact event and cohort. It reports Brier score, coverage, unmatched forecasts, and unscored submissions. The portfolio evaluator takes an array of `{ date, company, close }` marks including the cutoff close for each holding. It values the frozen weights without hindsight rebalancing and lists sessions skipped for missing marks. Keep sealed inputs out of the server, image build, and deployed volume.

The [sample forecasts](outputs/forecasts.json) and [sample portfolio](outputs/portfolio.json) are generated from synthetic data. They demonstrate output formats. The official adapter, calibration, and portfolio outcome scoring depend on the organizer's actual files.

The release smoke test starts an isolated synthetic desk, loads the built JavaScript and CSS, checks a cited forecast, runs the verified rate shock, and checks the forecast and portfolio exports.

Local submission media is saved under `outputs/`. Use `iris-demo.mp4` for the walkthrough and `research-desk.png`, `paper-portfolio.png`, `market-shock.png`, and `research-mobile.png` for screenshots. Upload them through the submission platform. Git excludes the media.

## Deploy and submit

```sh
docker build -t iris .
docker volume create iris-data
docker run --rm -p 127.0.0.1:4173:4173 -v iris-data:/data iris
```

For public deployment, run one container behind the hosting provider's HTTPS endpoint and mount persistent storage at `/data`. Run the public demo in replay mode with the built-in synthetic dataset. For an authorized hosted-model instance, set the model and organizer credentials through the hosting provider's secret settings. Keep official and sealed data out of the image. After deployment, check `/api/health` and rehearse the [Market Shock walkthrough](#import-the-frozen-market) from a fresh browser.

Each participant submits their own non-forked repository and LinkedIn profile on Hack2Skill. For the Devfolio final, include the deployed HTTPS URL, GitHub repository, screenshots, and working demo video. Confirm the repository includes this README and both synthetic sample exports.

IRIS uses React, Vite, Node.js, and an optional OpenAI-compatible inference provider. Codex assisted in writing and testing the application. The default demo uses local deterministic replay.
