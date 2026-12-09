# IRIS

**PromptWaves vertical — Investment research for first-time retail investors.** IRIS is an educational research desk for a frozen, anonymized market. It screens source passages, runs Bull, Bear, and Risk positions and rebuttals, and produces a judge's probability that a company will beat its benchmark. Readers can open the passage behind each factual finding and see how the forecast affects a simulated portfolio.

The default demo uses a synthetic market and deterministic replay. It requires no API key. Use hosted mode to run the agent and judge workflow with an OpenAI-compatible model. Run against the organizer's anonymized data and sealed outcomes to measure challenge performance.

## Run locally

Requires Node.js 22 or later. Run these commands from the repository root.

```sh
npm ci
npm run build
npm start
```

Open **http://localhost:4173**. In a fresh synthetic desk, select **Company E12** and open a citation in **Research thesis**. In **Market Shock**, add **Verified rate hike** and select **Rerun analysis**. E12's forecast moves from 62% to 49%, its target drops from 10% to zero, and portfolio cash rises from 50% to 60%. Then add the fraud allegation and suspicious document and inspect **Feed decisions**. Rerunning with those items leaves the forecast unchanged. The market price chart includes a keyboard-operable date control.

To use a hosted model, copy `.env.example` to `.env`, set `MODEL_MODE=hosted`, `MODEL_NAME`, `MODEL_API_KEY`, and a strong `DESK_ACCESS_TOKEN`, then run `node --env-file=.env server/index.mjs`. Sign in to the browser as `iris` using the desk token as the password. The token protects research runs, source passages, and exports. The optional `MODEL_BASE_URL` points to an OpenAI-compatible endpoint that accepts JSON response format. Hosted mode runs three parallel positions, verifies the citations, runs three parallel rebuttals, verifies again, then judges and verifies the result. With evidence in every stage, that uses ten model requests per company. Measure actual token cost and latency with your provider.

After a run, open **What the agents disagreed on** to compare the competing cited findings. Open **Forecast receipt** in **Run history** to find the run ID, cutoff, evidence version, and SHA-256 digest. Every completed rerun gets a new receipt. The digest covers the complete forecast snapshot and is checked during offline scoring. It detects changes to an exported snapshot relative to its receipt. Failed attempts have their own run status and stay out of forecast exports.

## Import the frozen market

```sh
npm run data:import -- path/to/market.json
```

Run the importer while the server is stopped and restart the server when it completes. The importer reports record counts and writes the normalized dataset to `DATA_DIR/market.json` (default `runtime/market.json`). If organizer files use another format, map them to this contract using their supplied company codes and shifted dates.

With the server running, start the baseline batch before adding Market Shock items.

```sh
npm run research:market
```

This command uses the same evidence, debate, receipt, and portfolio pipeline as the browser. It analyzes one company at a time and prints links for the forecast and portfolio exports. It reports abstentions and skips companies with a saved analysis, so you can rerun it after a provider interruption. Pass `-- http://127.0.0.1:4173` to specify the server URL. In hosted mode, budget up to ten model requests per company that still needs an analysis.

For a protected desk, run `node --env-file=.env scripts/research-market.mjs` to load the desk token from your local environment file. For remote access, pass the desk's HTTPS URL as the first argument.

| Field | Shape |
| --- | --- |
| `manifest` | `{ id, cutoff, synthetic, event?, limits?, paperEquity?, paperHoldings? }`. Use date-only ISO strings. The demo event is outperforming `INDEX` over 28 days. Optional limits are fractional `position`, `sector`, and `drawdown` caps. Optional paper equity observations are sorted `{ date, value }` objects with positive values. Optional paper holdings are `{ company, weight }` objects describing existing exposure at the cutoff. |
| `companies` | Array of `{ code, name, sector }`. Do not add real identities or data from outside the supplied market. |
| `documents` | Array of `{ id, kind, title, company, observedAt, passages }`. Supported kinds are `filing`, `earnings`, `price`, `macro`, `news`, and `social`. Passages are text strings. Use `company: null` for market-wide documents. |
| `prices` | Array of `{ company, observedAt, close, volume }`. Use the manifest's benchmark code for index prices. |

When reviewing a custom feed item, enter the exact supporting text and the primary-source document ID. A match verifies the report against the frozen market. An authorized organizer can enter the token configured in `ORGANIZER_TOKEN` to provide live evidence. Only new organizer passages in the selected company's scope can trigger a shock run. Copies of frozen passages and repeated organizer items leave the evidence set unchanged. Use HTTPS on a hosted instance. The Evidence screen lists corroborated and excluded reports. Screening uses fixed rules for suspicious instructions and promotional patterns, which can miss obfuscated manipulation. Hosted claims require a verbatim quote and a separate entailment check.

Paper portfolio targets rank probabilities greater than 50%, apply position and sector limits, and hold the rest in cash. A drawdown at the configured threshold blocks new buys. If the dataset includes existing paper holdings, IRIS preserves them up to the caps, moving any excess weight to cash. Stress tests show the assumed declines, estimated losses, and projected drawdown. Historical replay uses fixed target weights and visible closes, with annualized Sharpe under the daily-return and zero risk-free-rate assumptions.

Replay starts at 50% and adjusts for recent relative price momentum, bullish and bearish passages, and rate sensitivity during a verified rate hike. It abstains when it lacks two aligned price observations or cited findings. These hand-set adjustments support a repeatable demo. Their calibration depends on scoring against sealed outcomes. The Market Shock comparison links to the new passage and preserves earlier run comparisons.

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

For public deployment, run one container behind the hosting provider's HTTPS endpoint and mount persistent storage at `/data`. Run the public demo in replay mode with the built-in synthetic dataset. For a hosted-model instance, set the model, desk, and organizer credentials through the hosting provider's secret settings. Use HTTPS to protect the browser sign-in and organizer token. Keep official and sealed data out of the image. After deployment, check `/api/health` and rehearse the [Market Shock walkthrough](#run-locally) with a fresh data volume.

Each participant submits their own non-forked repository and LinkedIn profile on Hack2Skill. For the Devfolio final, include the deployed HTTPS URL, GitHub repository, screenshots, and working demo video. Confirm the repository includes this README and both synthetic sample exports.

IRIS uses React, Vite, Node.js, and an optional OpenAI-compatible inference provider. Codex assisted in writing and testing the application. The default demo uses local deterministic replay.
