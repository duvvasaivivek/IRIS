# IRIS

**Investment Research and Intelligence System**

PromptWaves · **Signal in the noise** · Investment research for first-time retail investors

IRIS is an educational research desk that turns company filings, price history, and market reports into cited forecasts and a risk-managed paper portfolio. It works on a frozen market so readers can see what evidence was available when a forecast was made and what changed after a verified update.

**[Open the live demo](https://iris-o4pd.onrender.com)** · [Sample forecasts (JSON)](outputs/forecasts.json) · [Sample forecasts (CSV)](outputs/forecasts.csv) · [Sample paper portfolio](outputs/portfolio.json)

## Try the demo

The public desk uses a **synthetic market** and runs in deterministic replay mode. It needs no account or API key.

1. Select **Company E12** in the **Research desk**. The baseline forecast is a **62% chance** of beating the benchmark over **28 days**. Open a citation to read the source passage.
2. In **Market Shock**, add **Verified rate hike** and select **Rerun analysis**. E12's filing identifies floating-rate borrowing. The forecast falls to **49%**, E12's target paper allocation goes from **10% to 0%**, and portfolio cash rises from **50% to 60%**.
3. Add **Unverified fraud allegation** and **Suspicious document**. In **Feed decisions**, the allegation is held and the suspicious document is blocked. Another rerun leaves E12's forecast unchanged.
4. Open **Paper portfolio** to see target holdings, risk limits, and stress tests. In **Run history**, open an earlier forecast to compare it with the latest analysis.

The public instance shares demo state across visitors. For a repeatable walkthrough, use a fresh local data directory.

![IRIS Research Desk showing the market chart, a benchmark-relative forecast, and cited findings](docs/research-desk.png)

## Run locally

Use **Node.js 22 or later** and npm.

```sh
npm ci
npm run build
npm start
```

Open [localhost:4173](http://localhost:4173). Without an imported market, IRIS seeds the synthetic baseline forecasts at startup. The price chart has a keyboard-operable date control, and the holdings table can be scrolled with a keyboard.

## How IRIS works

```mermaid
flowchart LR
    F["Frozen market"] --> S["Evidence screening"]
    M["Market Shock feed"] --> S
    S --> D["Bull, Bear, and Risk"]
    D --> C["Forecast and receipt"]
    C --> P["Paper portfolio"]
```

1. **Select evidence at the cutoff.** IRIS validates company codes, dates, price observations, and documents on import. Each passage receives a stable ID, and the desk retrieves evidence for the selected company and the wider market.
2. **Screen the feed.** Unsupported news and social posts are held. Rules flag suspicious instructions and promotional patterns. To corroborate a custom item, supply the exact passage text and its primary-source document ID. Only new, organizer-confirmed evidence within the company's scope can trigger a shock. Reposts of frozen passages and duplicate live items leave the evidence set unchanged.
3. **Compare the research perspectives.** Replay uses deterministic rules to illustrate Bull, Bear, and Risk positions. In hosted mode, the three roles produce positions and rebuttals, then a judge weighs them. A hosted factual claim must include a verbatim quote from an eligible passage and pass a separate entailment check.
4. **Record the forecast.** The event is whether the company beats its benchmark over the configured horizon after the cutoff. Completed forecasts store the event, evidence version, and SHA-256 receipt. Reruns keep prior snapshots. When evidence is insufficient, IRIS records an abstention. Failed runs stay out of forecast exports.
5. **Allocate a paper portfolio.** IRIS ranks eligible companies above 50%, applies position and sector caps, and holds unallocated weight in cash. If observed drawdown reaches the configured limit, IRIS freezes new buys and retains existing paper holdings within those caps. Stress tests show estimated losses and projected drawdown for a broad selloff, a sector selloff, and a rate shock.

### Use a hosted model

Copy [`.env.example`](.env.example) to `.env`. Set `MODEL_MODE=hosted`, `MODEL_NAME`, `MODEL_API_KEY`, and a strong `DESK_ACCESS_TOKEN`. Set `MODEL_BASE_URL` to an OpenAI-compatible endpoint that supports JSON responses if you use a different provider. Set `ORGANIZER_TOKEN` for judges who need to authenticate new live evidence.

```sh
node --env-file=.env server/index.mjs
```

Sign in as `iris` with the desk token as the password. Sign-in protects the app, research endpoints, and exports. Use HTTPS for remote access and store credentials in your host's secret settings. When every stage uses evidence, a hosted run makes ten model requests per company. The position and rebuttal rounds each run their three roles in parallel.

## Run on the organizer's frozen market

With the server stopped, import the organizer's pre-cutoff data.

```sh
npm run data:import -- path/to/market.json
```

The importer validates the data, reports record counts, and writes `market.json` to `DATA_DIR` (default `runtime/`). Use the same data directory when starting the desk. Keep the organizer's company codes and shifted dates.

The importer expects a JSON object with four fields.

- `manifest` contains `id`, `cutoff`, and `synthetic`. Optional `event` sets `benchmark` and `horizonDays`. Optional `limits` sets fractional `position`, `sector`, and `drawdown` caps. Optional `paperEquity` is a date-sorted array of `{ date, value }` with positive values. Optional `paperHoldings` contains `{ company, weight }` for existing exposure at the cutoff.
- `companies` contains `{ code, name, sector }`.
- `documents` contains `{ id, kind, title, company, observedAt, passages }`. Supported kinds are `filing`, `earnings`, `price`, `macro`, `news`, and `social`. Provide passages as strings and use `company: null` for market-wide documents.
- `prices` contains `{ company, observedAt, close, volume }`. Use the event's benchmark code for benchmark rows. Dates use `YYYY-MM-DD`.

Start the desk and generate baseline forecasts before adding any live Market Shock items.

```sh
npm run research:market
```

The batch analyzes one company at a time, reports coverage and abstentions, and prints the export URLs. Rerunning skips companies with saved analyses. Supply a server URL after `--` to target another desk. For a protected desk, run `node --env-file=.env scripts/research-market.mjs` and pass the HTTPS URL as the first argument for remote access.

## Verify and score offline

```sh
npm test
npm run build
npm run smoke
npm run demo:export -- runtime/sample-exports
```

The tests cover input validation, citation verification, repeated and suspicious feed items, forecast receipts, portfolio risk limits, and resumable batch runs. The release smoke test runs an isolated synthetic desk, checks the built assets, and exercises the rate shock, run history, and export routes.

### Try the scorers with synthetic inputs

Run both evaluators against the checked-in sample exports and the [example outcomes](docs/examples/synthetic-outcomes.json) and [price marks](docs/examples/synthetic-marks.json).

```sh
npm run evaluate -- outputs/forecasts.json docs/examples/synthetic-outcomes.json
npm run evaluate:portfolio -- outputs/portfolio.json docs/examples/synthetic-marks.json
```

The example uses invented post-cutoff prices. Each outcome records whether the company beat the benchmark over 28 days. Expect **5 of 5 forecast matches** and a **Brier score of 0.2318**. The portfolio scorer uses three complete sessions and skips July 10 because one holding has no mark for that date.

### Score against sealed outcomes

Use the desk's saved forecast and portfolio exports for scoring when sealed judge data becomes available.

```sh
npm run evaluate -- path/to/forecasts.json sealed/outcomes.json
npm run evaluate:portfolio -- path/to/portfolio.json sealed/marks.json
```

- **Forecast scoring** checks forecast receipts and scores the earliest completed forecast for each dataset, company, event, and cohort. It reports Brier score, coverage, unmatched forecasts, and unscored runs. Each outcome supplies `datasetId`, `company`, `event: { type, benchmark, horizonDays, from }`, optional `cohort` (default `baseline`), and binary `outcome`.
- **Portfolio scoring** values the fixed exported weights on each complete session and reports return, Sharpe ratio, and drawdown. The marks file supplies `{ date, company, close }` rows, including cutoff closes for every holding. The evaluator reports skipped sessions with missing marks.

Use sealed inputs only for offline scoring. The sample exports checked into the repository are synthetic.

The desk serves research exports at `/api/exports/forecasts.json`, `/api/exports/forecasts.csv`, and `/api/exports/portfolio.json`. Hosted mode requires the desk sign-in for these routes.

## Deploy with Docker

```sh
docker build -t iris .
docker volume create iris-data
docker run --rm -p 127.0.0.1:4173:4173 -v iris-data:/data -e MODEL_MODE=replay iris
```

The Docker image serves the built UI and API from one Node.js process. For a hosted instance, place the service behind HTTPS and mount persistent storage at `/data` if run history must survive restarts. Keep organizer files and sealed outcomes outside the public image and deployment.

The public Render demo uses its Free plan. After inactivity, the first request may need to wake the service. Local feed and run changes reset when the instance restarts. Check the deployed service at [`/api/health`](https://iris-o4pd.onrender.com/api/health).

## Assumptions and limits

- Replay uses hand-set rules for recent relative momentum, cited upside and downside, and rate sensitivity. The sample probabilities illustrate the workflow. Measuring calibration requires the organizer's sealed outcomes.
- Exact corroboration and pattern-based screening can miss paraphrased reporting or obfuscated manipulation. Hosted citation checks depend on the configured provider.
- Paper portfolio Sharpe uses 252 trading sessions per year and a zero risk-free rate. Allocations and stress scenarios are simulated for research and education.

## Code map

- [Research and citations](server/research.mjs) · [Feed verification](server/feed.mjs) · [Dataset validation](server/data.mjs)
- [Paper portfolio and scoring](server/portfolio.mjs) · [Forecast receipts](server/commitment.mjs)
- [React interface](src/main.jsx) · [Node.js API](server/index.mjs) · [Tests](test/iris.test.mjs)

Built with React, Vite, and Node.js. The public demo runs on Render. Codex assisted with writing and testing the application.
