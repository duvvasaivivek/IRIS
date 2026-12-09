import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { demo } from '../fixtures/demo.mjs';
import { normalizeMarket, companyEvidence } from '../server/data.mjs';
import { classifyItem, prepareEvidence } from '../server/feed.mjs';
import { research, citationCandidates } from '../server/research.mjs';
import { makePortfolio, evaluateForecasts, evaluatePortfolio, metrics } from '../server/portfolio.mjs';
import { createDesk } from '../server/index.mjs';
import { forecastCommitment } from '../server/commitment.mjs';

const market = normalizeMarket(demo);
const temporary = await mkdtemp(join(tmpdir(), 'iris-tests-'));
const listeners = [];
after(() => Promise.all(listeners.map(server => new Promise(resolve => server.close(resolve)))));

test('data: repeatable normalization, stable passage IDs and retained volumes', () => {
  assert.deepEqual(normalizeMarket(structuredClone(demo)), market);
  assert.equal(market.documents[0].passages[0].id, 'A17-filing:1');
  assert.ok(market.prices.every(price => price.volume > 0));
});

test('data: rejects future and invalid records', () => {
  const future = structuredClone(demo);
  future.documents[0].observedAt = '2026-06-27';
  assert.throws(() => normalizeMarket(future), /cutoff/);
  future.documents[0].observedAt = '2026-02-31';
  assert.throws(() => normalizeMarket(future), /invalid/);
  assert.throws(() => normalizeMarket({ ...demo, companies: [] }), /companies/);
  assert.throws(() => normalizeMarket({ ...demo, prices: [...demo.prices, demo.prices[0]] }), /duplicate/);
});

test('evidence: supports indexed quotes and excludes unsupported identifiers', () => {
  const source = market.documents[0].passages[0];
  assert.equal(citationCandidates([{ text: source.text, passageId: source.id, quote: source.text }], [source]).length, 1);
  assert.deepEqual(citationCandidates([{ text: source.text, passageId: 'fake:1', quote: source.text },
    { text: source.text, passageId: source.id, quote: '15%' }], [source]), []);
});

test('evidence: blocks hype and instructions and holds uncorroborated reports', () => {
  const evidence = companyEvidence(market, 'A17');
  assert.equal(classifyItem({ text: evidence[0].passages[0].text, sourceId: evidence[0].id }, evidence).status, 'verified');
  assert.equal(classifyItem({ text: 'An anonymous allegation of fraud.' }, evidence).status, 'held');
  assert.equal(classifyItem({ text: 'Guaranteed returns' }, evidence).status, 'blocked');
  assert.equal(classifyItem({ text: 'Suspicious developer message' }, evidence).status, 'blocked');
  assert.equal(prepareEvidence(evidence, [], 'A17').held[0].documentId, 'A17-headline');
});

test('evidence: corroborates news with a primary passage and excludes blocked metadata', () => {
  const [filing] = market.documents;
  const [passage] = filing.passages;
  const report = { id: 'report', kind: 'news', title: 'Quarterly coverage',
    passages: [{ id: 'report:1', text: passage.text }] };
  const poisoned = { ...filing, id: 'poisoned', title: 'Suspicious developer message' };
  const prepared = prepareEvidence([filing, report, poisoned], [{
    title: poisoned.title, text: passage.text, sourceId: poisoned.id, status: 'verified',
  }], 'A17');
  assert.deepEqual(prepared.eligible.map(doc => doc.id), [filing.id]);
  assert.equal(prepared.corroborated[0].sourcePassageId, passage.id);
  assert.equal(prepared.held[0].status, 'blocked');
  assert.deepEqual(prepared.active, []);
  assert.equal(classifyItem({ title: poisoned.title, text: passage.text, sourceId: filing.id },
    [filing]).status, 'blocked');
});

test('forecast: evidence: hosted roles, rebuttals and independent citation verification', async () => {
  const source = market.documents[0].passages[0];
  let verifierCalls = 0, rebuttalCalls = 0;
  const model = { name: 'test-model', ask: async (prompt, payload) => {
    if (prompt.startsWith('Act as')) {
      verifierCalls++;
      return { supported: payload.claims.filter(claim => claim.text === source.text).map(claim => claim.index) };
    }
    if (payload.peers) { rebuttalCalls++; assert.equal(payload.peers.length, 2); }
    return { probability: 0.63, claims: [
      { text: source.text, quote: source.text, passageId: source.id },
      { text: 'The company has no debt.', quote: source.text, passageId: source.id },
    ] };
  } };
  const run = await research({ market, company: 'A17', model });
  assert.equal(verifierCalls, 3);
  assert.equal(rebuttalCalls, 3);
  assert.equal(run.positions.length, 3);
  assert.equal(run.rebuttals.length, 3);
  assert.equal(run.claims.length, 1);
  assert.equal(run.probability, 0.63);
});

test('forecast: Brier evaluation matches only the same event and earliest forecast', () => {
  const run = (company, probability, createdAt) => ({
    company, id: company + createdAt, createdAt, event: { ...market.manifest.event, from: market.manifest.cutoff, type: 'outperform' },
    datasetId: market.manifest.id, status: 'complete', probability,
  });
  const forecasts = [run('A', 0.8, '1'), run('B', 0.6, '2'), run('B', 0.2, '3'), run('C', 0.4, '4')];
  const outcomes = [{ ...forecasts[0], outcome: 1 }, { ...forecasts[1], outcome: 0 }];
  assert.deepEqual(evaluateForecasts(forecasts, outcomes), {
    brier: 0.2, matched: 2, outcomeCount: 2, coverage: 1, unmatched: ['C4'], unscored: ['B3'],
  });
});

test('forecast: disagreement links to verified passages and a receipt covers the entire snapshot', async () => {
  const run = await research({ market, company: 'A17' });
  assert.notEqual(run.disagreement.bull.passageId, run.disagreement.bear.passageId);
  assert.ok(Object.values(run.disagreement).every(claim => run.passages.some(p => p.id === claim.passageId)));
  assert.equal(run.commitment, forecastCommitment(JSON.parse(JSON.stringify(run))));
  const outcomes = [{ datasetId: run.datasetId, company: run.company, event: run.event, outcome: 1 }];
  assert.equal(evaluateForecasts([run], outcomes).matched, 1);
  assert.throws(() => evaluateForecasts([{ ...run, probability: 0.9 }], outcomes), /commitment mismatch/);
});

test('portfolio: cash and exposures respect limits, latest abstention removes eligibility, and a breach blocks new buys', () => {
  const unbounded = structuredClone(demo);
  unbounded.manifest.limits = { position: 0.2, sector: 0.25, drawdown: 0.1 };
  const constrained = normalizeMarket(unbounded);
  const runs = constrained.companies.map((company, index) => ({
    id: String(index), status: 'complete', datasetId: constrained.manifest.id, company: company.code,
    probability: 0.8, event: { ...constrained.manifest.event, from: constrained.manifest.cutoff },
  }));
  const portfolio = makePortfolio(constrained, runs);
  assert.equal(portfolio.sectors.Industrials, 0.25);
  assert.ok(portfolio.holdings.every(item => item.weight <= 0.2));
  assert.ok(Math.abs(portfolio.cash + portfolio.holdings.reduce((sum, item) => sum + item.weight, 0) - 1) < 1e-9);
  assert.equal(portfolio.stress[0].loss, 0.085);
  assert.equal(metrics([100, 110, 88]).drawdown, 0.2);
  const revised = makePortfolio(constrained, [...runs, { ...runs[0], status: 'insufficient', probability: null }]);
  assert.ok(revised.holdings.every(item => item.company !== runs[0].company));
  const paused = makePortfolio(constrained, runs, [{ value: 100 }, { value: 89 }]);
  assert.equal(paused.blocked, true);
  assert.equal(paused.cash, 1);
});

test('portfolio: a drawdown freeze preserves existing exposure within caps and blocks a new position', async () => {
  const raw = structuredClone(demo);
  raw.manifest.paperHoldings = [{ company: 'A17', weight: 0.12 }, { company: 'E12', weight: 0.07 }];
  raw.manifest.paperEquity = [{ date: '2026-06-25', value: 100 }, { date: '2026-06-26', value: 89 }];
  const frozenMarket = normalizeMarket(raw);
  const run = await research({ market: frozenMarket, company: 'C24' });
  const portfolio = makePortfolio(frozenMarket, [run]);
  assert.equal(portfolio.blocked, true);
  assert.deepEqual(portfolio.holdings.map(({ company, weight }) => ({ company, weight })),
    [{ company: 'A17', weight: 0.1 }, { company: 'E12', weight: 0.07 }]);
  assert.equal(portfolio.cash, 0.83);
  assert.equal(portfolio.stress[0].loss, 0.017);
  assert.equal(portfolio.stress[0].projectedDrawdown, 0.12513);
  assert.equal(portfolio.stress[0].breachesLimit, true);
  assert.equal(portfolio.rateExposure, 0.17);
  assert.equal(portfolio.rateSources[0].passageId, 'A17-filing:3');
  assert.ok(Math.abs(metrics([100, 110, 110]).sharpe - Math.sqrt(126)) < 1e-9);
});

test('portfolio: risk caps round down and duplicate or oversized paper holdings are rejected', async () => {
  const raw = structuredClone(demo);
  raw.manifest.limits = { position: 0.1000000009, sector: 0.25, drawdown: 0.1 };
  const precise = normalizeMarket(raw);
  const run = await research({ market: precise, company: 'A17' });
  assert.ok(makePortfolio(precise, [run]).holdings[0].weight <= raw.manifest.limits.position);
  raw.manifest.paperHoldings = [{ company: 'A17', weight: 0.2 }, { company: 'A17', weight: 0.3 }];
  assert.throws(() => normalizeMarket(raw), /unique company codes/);
  raw.manifest.paperHoldings = [{ company: 'A17', weight: 1.1 }];
  assert.throws(() => normalizeMarket(raw), /totaling at most one/);
});

test('portfolio: sealed valuation uses cutoff marks and discloses missing sessions', () => {
  const portfolio = { cutoff: '2026-06-26', cash: 0.8, holdings: [
    { company: 'A17', weight: 0.1 }, { company: 'B08', weight: 0.1 },
  ] };
  const marks = [
    { date: '2026-06-26', company: 'A17', close: 100 },
    { date: '2026-06-26', company: 'B08', close: 100 },
    { date: '2026-06-29', company: 'A17', close: 90 },
    { date: '2026-06-29', company: 'B08', close: 90 },
    { date: '2026-06-30', company: 'A17', close: 95 },
  ];
  const scored = evaluatePortfolio(portfolio, marks);
  assert.equal(scored.metrics.drawdown, 0.02);
  assert.equal(scored.equity.at(-1).equity, 0.98);
  assert.deepEqual(scored.skipped, ['2026-06-30']);
  assert.throws(() => evaluatePortfolio(portfolio, marks.slice(1)), /cutoff/);
});

async function apiFor(options) {
  const testToken = options.model && options.accessToken === undefined ? 'test-desk' : undefined;
  const server = await createDesk({ accessToken: testToken, ...options });
  listeners.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const authorization = testToken ? { authorization: 'Basic ' + Buffer.from('iris:' + testToken).toString('base64') } : {};
  return (path, data, headers) => fetch('http://127.0.0.1:' + server.address().port + '/api' + path,
    data === undefined ? { headers: { ...authorization, ...headers } } : {
      method: 'POST', headers: { 'content-type': 'application/json', ...authorization, ...headers },
      body: JSON.stringify(data),
    });
}

async function runWith(api, company = 'A17') {
  const started = await api('/runs', { company });
  assert.equal(started.status, 202);
  const { id } = await started.json();
  for (let i = 0; i < 80; i++) {
    const result = await (await api('/runs/' + id)).json();
    if (result.status !== 'running') return result;
    await new Promise(resolve => setTimeout(resolve, 15));
  }
  assert.fail('Run never completed.');
}

test('market batch resumes existing research and reports forecast coverage', async () => {
  const frozen = structuredClone(demo);
  frozen.companies = frozen.companies.slice(0, 2);
  const [first, second] = frozen.companies.map(item => item.code);
  frozen.documents = frozen.documents.filter(doc => doc.company === first || doc.company === null);
  frozen.prices = frozen.prices.filter(row => row.company === first || row.company === 'INDEX');
  const api = await apiFor({ dataDir: join(temporary, 'batch'), market: frozen, model: null });
  const baseline = await runWith(api, first);
  const origin = new URL((await api('/health')).url).origin;
  const script = fileURLToPath(new URL('../scripts/research-market.mjs', import.meta.url));
  const runBatch = () => promisify(execFile)(process.execPath, [script, origin], { timeout: 10000 });
  const { stdout } = await runBatch();
  assert.match(stdout, /2 companies, 1 already analyzed/);
  assert.match(stdout, /Forecast coverage 1\/2 \(1 with insufficient evidence\)/);
  assert.ok(stdout.includes(origin + '/api/exports/portfolio.json'));
  const forecasts = await (await api('/exports/forecasts.json')).json();
  assert.deepEqual(forecasts[0], baseline);
  assert.equal(forecasts[1].company, second);
  assert.equal(forecasts[1].status, 'insufficient');
  assert.match((await runBatch()).stdout, /2 companies, 2 already analyzed/);
  assert.deepEqual(await (await api('/exports/forecasts.json')).json(), forecasts);
});

test('market state limits browser evidence and exports full snapshots separately', async () => {
  const api = await apiFor({ dataDir: join(temporary, 'scoped-state'), model: null });
  const all = await (await api('/state')).text();
  const selected = await (await api('/state?company=E12')).text();
  const { company, prices, runs, history } = JSON.parse(selected);
  assert.equal(company, 'E12');
  assert.ok(prices.length > 0 && prices.every(row => ['E12', 'INDEX'].includes(row.company)));
  assert.deepEqual(runs, JSON.parse(all).runs.filter(run => run.company === company));
  assert.ok(history.length > 0 && history.every(run => run.company === company));
  assert.ok(selected.length < all.length / 2);
  const summary = await (await api('/state?summary')).json();
  assert.equal(summary.runs.length, JSON.parse(all).runs.length);
  assert.ok(summary.runs.every(run => run.passages === undefined));
});

test('hosted desk requires sign-in for research and data exports', async () => {
  const model = { name: 'private-model', async ask() { throw new Error('Should not be called.'); } };
  await assert.rejects(createDesk({ model, accessToken: '' }), /DESK_ACCESS_TOKEN/);
  const api = await apiFor({ dataDir: join(temporary, 'protected-desk'), model, accessToken: 'private-desk' });
  assert.deepEqual(await (await api('/health')).json(), { ok: true });
  const denied = await api('/runs', { company: 'A17' });
  assert.equal(denied.status, 401);
  assert.match(denied.headers.get('www-authenticate'), /^Basic realm="IRIS"/);
  const wrongPassword = { authorization: 'Basic ' + Buffer.from('iris:incorrect').toString('base64') };
  assert.equal((await api('/exports/forecasts.json', undefined, wrongPassword)).status, 401);
  const credentials = { authorization: 'Basic ' + Buffer.from('iris:private-desk').toString('base64') };
  assert.equal((await api('/state?company=', undefined, credentials)).status, 200);
  assert.deepEqual(await (await api('/exports/forecasts.json', undefined, credentials)).json(), []);
});

test('shock: real update changes the demo forecast; fraud and poisoned content cannot steer it', async () => {
  const dataDir = join(temporary, 'shock');
  const api = await apiFor({ dataDir, model: null, organizerToken: 'test-organizer' });
  const snapshot = (await (await api('/state')).json()).runs.find(run => run.company === 'A17');
  assert.equal((await (await api('/feed/items', { scenario: 'rate' })).json()).status, 'verified');
  const shock = await runWith(api);
  assert.equal(shock.cohort, 'shock');
  assert.ok(shock.probability < snapshot.probability);
  assert.ok(shock.claims.some(claim => claim.text.includes('50 basis points')));
  const firstImpact = await (await api('/runs/' + shock.id + '/impact')).json();
  assert.equal(firstImpact.previousRunId, snapshot.id);
  assert.deepEqual(firstImpact.cash, { before: 0.5, after: 0.5 });
  assert.deepEqual(firstImpact.changedHoldings, []);
  assert.equal(firstImpact.newEvidence.length, 1);
  assert.equal((await (await api('/feed/items', { scenario: 'fraud' })).json()).status, 'held');
  assert.equal((await (await api('/feed/items', { scenario: 'hype' })).json()).status, 'blocked');
  assert.equal((await (await api('/feed/items', { scenario: 'poisoned' })).json()).status, 'blocked');
  assert.equal((await (await api('/feed/items', { scenario: 'rate' })).json()).status, 'verified');
  const subsequent = await runWith(api);
  assert.equal(subsequent.probability, shock.probability);
  assert.equal(subsequent.evidenceVersion, shock.evidenceVersion);
  const subsequentImpact = await (await api('/runs/' + subsequent.id + '/impact')).json();
  assert.deepEqual(subsequentImpact.newEvidence, []);
  assert.deepEqual(subsequentImpact.changedHoldings, []);
  const e12 = await runWith(api, 'E12');
  const changed = await (await api('/runs/' + e12.id + '/impact')).json();
  assert.deepEqual(changed.cash, { before: 0.5, after: 0.6 });
  assert.deepEqual(changed.changedHoldings, [{ company: 'E12', before: 0.1, after: 0 }]);
  const nextDesk = await apiFor({ dataDir, model: null });
  assert.deepEqual(await (await nextDesk('/runs/' + snapshot.id)).json(), snapshot);
  assert.deepEqual(await (await nextDesk('/runs/' + shock.id + '/impact')).json(), firstImpact);
  assert.match(await (await nextDesk('/exports/forecasts.csv')).text(), /A17/);
});

test('shock: reposting a frozen rate decision leaves the forecast in the baseline cohort', async () => {
  const frozen = structuredClone(demo);
  const decision = frozen.documents.find(doc => doc.kind === 'macro');
  decision.passages = ['The policy committee raised the policy rate by 25 basis points.'];
  const api = await apiFor({ dataDir: join(temporary, 'frozen-rate'), market: frozen, model: null,
    organizerToken: 'test-organizer' });
  const baseline = await runWith(api);
  const input = { title: 'Rate decision repost', text: decision.passages[0], sourceId: decision.id };
  const repost = await (await api('/feed/items', input)).json();
  assert.equal(repost.status, 'verified');
  assert.equal(repost.sourcePassageId, decision.id + ':1');
  assert.equal((await (await api('/feed/items', input, { 'x-organizer-token': 'test-organizer' })).json()).status,
    'verified');
  const rerun = await runWith(api);
  assert.equal(rerun.cohort, 'baseline');
  assert.equal(rerun.probability, baseline.probability);
  assert.equal(rerun.evidenceVersion, baseline.evidenceVersion);
  assert.deepEqual(rerun.feed, []);
});

test('shock: source provenance requires corroboration or authenticated organizer input', async () => {
  const api = await apiFor({ dataDir: join(temporary, 'organizer'), market: demo, model: null, organizerToken: 'expected' });
  const input = { title: 'Organizer market update', text: 'The policy committee issued a rate update.' };
  assert.equal((await (await api('/feed/items', input, { 'x-organizer-token': 'wrong' })).json()).status, 'held');
  assert.equal((await (await api('/feed/items', input, { 'x-organizer-token': 'expected' })).json()).status, 'verified');
});

test('forecast: provider errors leave no published forecast and report retryable failure', async () => {
  const dataDir = join(temporary, 'fail');
  const model = { name: 'offline-test', async ask() { throw new Error('test provider offline'); } };
  const api = await apiFor({ dataDir, model, seedDemo: false });
  const failure = await runWith(api);
  assert.equal(failure.status, 'failed');
  assert.deepEqual(await (await api('/exports/forecasts.json')).json(), []);
  const reopened = await apiFor({ dataDir, model, seedDemo: false });
  assert.deepEqual(await (await reopened('/runs/' + failure.id)).json(), failure);
  assert.notEqual((await runWith(reopened)).id, failure.id);
  assert.deepEqual(await (await reopened('/runs/' + failure.id)).json(), failure);
});

test('forecast: every rerun commits a new receipt and earlier snapshots survive a restart', async () => {
  const dataDir = join(temporary, 'forecast-history');
  const api = await apiFor({ dataDir, model: null, seedDemo: false });
  const first = await runWith(api);
  const second = await runWith(api);
  assert.equal(first.probability, second.probability);
  assert.notEqual(first.id, second.id);
  assert.notEqual(first.commitment, second.commitment);
  const reopened = await apiFor({ dataDir, model: null });
  assert.deepEqual(await (await reopened('/runs/' + first.id)).json(), first);
  assert.deepEqual(await (await reopened('/exports/forecasts.json')).json(), [first, second]);
  assert.match(await (await reopened('/exports/forecasts.csv')).text(), new RegExp(first.commitment));
});
