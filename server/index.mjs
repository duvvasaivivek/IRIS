import { createServer } from 'node:http';
import { resolve, join, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { demo, demoScenarios } from '../fixtures/demo.mjs';
import { normalizeMarket, companyEvidence, readJson, writeJson } from './data.mjs';
import { classifyItem } from './feed.mjs';
import { hostedModel, research } from './research.mjs';
import { compareRunImpact, forecastsCsv, makePortfolio } from './portfolio.mjs';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const idPattern = /^[a-f0-9-]{36}$/;
const approved = (provided, expected) => Boolean(expected && typeof provided === 'string' &&
  timingSafeEqual(createHash('sha256').update(provided).digest(), createHash('sha256').update(expected).digest()));
const fits = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
const entryOrder = (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
const runSummary = ({ id, company, probability, createdAt, cohort, status }) =>
  ({ id, company, probability, createdAt, cohort, status });

function output(res, status, value, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY', ...headers });
  res.end(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value));
}

async function body(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw Object.assign(new Error('Use application/json.'), { status: 415 });
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > 20000) throw Object.assign(new Error('Request too large.'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString());
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error();
    return value;
  } catch {
    throw Object.assign(new Error('Expected a JSON object.'), { status: 400 });
  }
}

async function optionalJson(path, fallback) {
  try { return await readJson(path); } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function loadEntries(dir) {
  const entries = await readdir(dir).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const values = await Promise.all(entries.filter(name => name.endsWith('.json')).map(name => readJson(join(dir, name))));
  return values.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function createDesk({ dataDir = process.env.DATA_DIR || './runtime', market: suppliedMarket,
  model = hostedModel(), organizerToken = process.env.ORGANIZER_TOKEN,
  accessToken = process.env.DESK_ACCESS_TOKEN, seedDemo = true } = {}) {
  if (model && !accessToken) throw new Error('Hosted mode requires DESK_ACCESS_TOKEN.');
  const accessCredential = accessToken && Buffer.from('iris:' + accessToken).toString('base64');
  const imported = suppliedMarket ? normalizeMarket(suppliedMarket) :
    await optionalJson(join(dataDir, 'market.json'), null);
  const market = imported ?? normalizeMarket(demo);
  const fingerprint = createHash('sha256').update(JSON.stringify(market)).digest('hex').slice(0, 20);
  const location = join(dataDir, fingerprint, model ? 'hosted' : 'replay');
  const runDir = join(location, 'runs'), feedDir = join(location, 'feed'), jobDir = join(location, 'jobs');
  const [runs, feed, savedJobs] = await Promise.all([loadEntries(runDir), loadEntries(feedDir), loadEntries(jobDir)]);
  feed.sort(entryOrder);
  const runsById = new Map(runs.map(run => [run.id, run]));
  const jobs = new Map(savedJobs.filter(job => !runsById.has(job.id)).map(job => [job.id,
    job.status === 'running' ? { ...job, status: 'failed', error: 'The server restarted before research finished. Retry the run.' } : job]));
  let running = false;
  if (seedDemo && !imported && !model && !runs.length) {
    for (const { code } of market.companies) {
      const snapshot = await research({ market, company: code });
      await writeJson(join(runDir, snapshot.id + '.json'), snapshot);
      runs.push(snapshot);
      runsById.set(snapshot.id, snapshot);
    }
  }
  const companyKnown = code => market.companies.some(item => item.code === code);
  const evidenceFor = code => code ? companyEvidence(market, code) :
    market.documents.filter(doc => doc.company === null);
  let portfolio = makePortfolio(market, runs);

  async function startRun(company) {
    const id = randomUUID();
    running = true;
    const jobPath = join(jobDir, id + '.json');
    const job = { id, company, status: 'running', stage: 'evidence', createdAt: new Date().toISOString() };
    try { await writeJson(jobPath, job); }
    catch (error) { running = false; throw error; }
    jobs.set(id, job);
    const snapshot = [...feed];
    void (async () => {
      try {
        const run = await research({ market, company, feed: snapshot, model, id, onStage: stage => { job.stage = stage; } });
        job.stage = 'saving';
        const nextPortfolio = makePortfolio(market, [...runs, run]);
        await writeJson(join(runDir, id + '.json'), run);
        runs.push(run);
        runsById.set(id, run);
        portfolio = nextPortfolio;
        jobs.delete(id);
      } catch (error) {
        console.error('Research failed:', error.message);
        const failed = { ...job, status: 'failed', error: 'Research did not finish. Check the provider and retry.' };
        try { await writeJson(jobPath, failed); }
        catch (saveError) { console.error('Could not save research failure:', saveError.message); }
        jobs.set(id, failed);
      } finally { running = false; }
    })();
    return job;
  }

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://iris.local');
      const { pathname, searchParams } = url;
      const { method } = req;
      if (method === 'GET' && pathname === '/api/health') {
        return output(res, 200, { ok: true, ...(accessCredential ? {} : { model: model?.name ?? 'replay' }) });
      }
      if (accessCredential && !approved(/^Basic ([A-Za-z0-9+/=]+)$/i.exec(req.headers.authorization ?? '')?.[1], accessCredential)) {
        return output(res, 401, { error: 'Research desk sign-in required.' },
          { 'www-authenticate': 'Basic realm="IRIS", charset="UTF-8"' });
      }
      if (method === 'GET') {
        if (pathname === '/api/state') {
          const latest = new Map();
          for (const run of runs) latest.set(run.company, run);
          if (searchParams.has('summary')) return output(res, 200, {
            manifest: market.manifest, companies: market.companies, runs: [...latest.values()].map(runSummary),
          });
          const company = searchParams.has('company') ? searchParams.get('company') || market.companies[0].code : null;
          if (company && !companyKnown(company)) return output(res, 404, { error: 'Select a known company.' });
          const selected = company && latest.get(company);
          const history = company ? runs.filter(run => run.company === company) : runs;
          return output(res, 200, {
            ...(company ? { company } : {}), manifest: market.manifest, companies: market.companies,
            prices: company ? market.prices.filter(row => row.company === company ||
              row.company === market.manifest.event.benchmark) : market.prices,
            sourceCount: market.documents.length, feed: [...feed].reverse(),
            runs: company ? (selected ? [selected] : []) : [...latest.values()],
            history: history.slice(-40).reverse().map(runSummary),
            portfolio, model: model?.name ?? 'Deterministic replay',
            mode: model ? 'hosted' : 'replay', scenarios: market.manifest.synthetic && !imported ?
              Object.entries(demoScenarios).map(([id, item]) => ({ id, title: item.title })) : [],
          });
        }
        const impactMatch = pathname.match(/^\/api\/runs\/([a-f0-9-]{36})\/impact$/);
        if (impactMatch) {
          const index = runs.findIndex(item => item.id === impactMatch[1]);
          return index < 0 ? output(res, 404, { error: 'No completed run to compare.' }) :
            output(res, 200, compareRunImpact(market, runs, index));
        }
        const runId = pathname.startsWith('/api/runs/') && pathname.slice('/api/runs/'.length);
        if (runId && idPattern.test(runId)) {
          const run = runsById.get(runId) || jobs.get(runId);
          return output(res, run ? 200 : 404, run || { error: 'Unknown run.' });
        }
        const file = {
          '/api/exports/forecasts.json': () => runs,
          '/api/exports/forecasts.csv': () => forecastsCsv(runs),
          '/api/exports/portfolio.json': () => portfolio,
        }[pathname];
        if (file) return output(res, 200, file(), {
          'content-disposition': 'attachment; filename="' + pathname.split('/').at(-1) + '"',
          ...(pathname.endsWith('.csv') ? { 'content-type': 'text/csv; charset=utf-8' } : {}),
        });
        if (!pathname.startsWith('/api/')) {
          const path = resolve(dist, '.' + decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
          if (!path.startsWith(resolve(dist) + sep)) return output(res, 404, { error: 'Not found.' });
          const content = await readFile(path).catch(error => {
            if (error.code === 'ENOENT' || error.code === 'EISDIR') return null;
            throw error;
          });
          if (content) return output(res, 200, content, { 'content-type': mime[extname(path)] ?? 'application/octet-stream',
            'content-security-policy': "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" });
          if (pathname === '/') return output(res, 503, { error: 'Build the frontend with npm run build.' });
        }
      }
      if (method === 'POST' && pathname === '/api/runs') {
        const { company } = await body(req);
        if (!companyKnown(company)) return output(res, 400, { error: 'Select a known company.' });
        if (running) return output(res, 409, { error: 'A research run is already in progress.' });
        return output(res, 202, await startRun(company));
      }
      if (method === 'POST' && pathname === '/api/feed/items') {
        const input = await body(req);
        const scenario = !imported && market.manifest.synthetic && Object.hasOwn(demoScenarios, input.scenario) ?
          demoScenarios[input.scenario] : null;
        if (input.scenario && !scenario) return output(res, 400, { error: 'Unknown demo scenario.' });
        const { title, text, company = null, sourceId } = scenario ?? input;
        if (!fits(title, 140) || !fits(text, 3500) || (company !== null && !companyKnown(company))) {
          return output(res, 400, { error: 'Enter a title, item text and a valid company scope.' });
        }
        const id = randomUUID();
        const trusted = scenario?.organizer || approved(req.headers['x-organizer-token'], organizerToken);
        const document = trusted ? {
          id: 'organizer:' + id, kind: 'macro', title: title.trim(), company, observedAt: market.manifest.cutoff,
          passages: [{ id: 'organizer:' + id + ':1', text: text.trim() }],
        } : null;
        const decision = classifyItem({ title, text, sourceId: document?.id ?? sourceId },
          document ? [document] : evidenceFor(company));
        const verified = decision.status === 'verified';
        const reason = verified && !document ?
          'Matched to an existing primary-source passage in the frozen market.' : decision.reason;
        const item = { id, createdAt: new Date().toISOString(), title: title.trim(), text: text.trim(), company,
          ...decision, reason, ...(verified && document ? { document } : {}) };
        await writeJson(join(feedDir, id + '.json'), item);
        feed.push(item);
        feed.sort(entryOrder);
        return output(res, 201, item);
      }
      return output(res, 404, { error: 'Not found.' });
    } catch (error) {
      if (!error.status) console.error(error.message);
      if (!res.headersSent) output(res, error.status || 500, { error: error.status ? error.message : 'Request failed.' });
      else res.end();
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = await createDesk();
  const port = Number(process.env.PORT || 4173);
  app.listen(port, process.env.HOST || '127.0.0.1', () => console.log('IRIS listening on port ' + port));
}
