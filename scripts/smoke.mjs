import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDesk } from '../server/index.mjs';

const directory = await mkdtemp(join(tmpdir(), 'iris-release-'));
let server;
try {
  server = await createDesk({ dataDir: directory, model: null });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  async function request(path, data) {
    const response = await fetch(origin + path, {
      ...(data === undefined ? {} : {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
      }),
      signal: AbortSignal.timeout(5000),
    });
    assert.ok(response.ok, path + ' returned HTTP ' + response.status);
    return response;
  }

  const page = await (await request('/')).text();
  const assets = [...page.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(match => match[1]);
  assert.ok(assets.some(asset => asset.endsWith('.js')) && assets.some(asset => asset.endsWith('.css')),
    'Production HTML must reference built CSS and JavaScript.');
  for (const asset of assets) assert.ok((await (await request(asset)).arrayBuffer()).byteLength > 0);
  assert.deepEqual(await (await request('/api/health')).json(), { ok: true, model: 'replay' });

  const state = await (await request('/api/state')).json();
  const baseline = state.runs.find(run => run.company === 'E12');
  assert.equal(state.manifest.synthetic, true);
  assert.equal(baseline.probability, 0.62);
  assert.ok(baseline.passages.some(passage => passage.id === baseline.claims[0].passageId));
  assert.equal((await (await request('/api/feed/items', { scenario: 'rate' })).json()).status, 'verified');

  const { id } = await (await request('/api/runs', { company: 'E12' })).json();
  let run;
  for (let attempt = 0; attempt < 60; attempt++) {
    run = await (await request('/api/runs/' + id)).json();
    if (run.status !== 'running') break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(run.status, 'complete');
  assert.equal(run.probability, 0.49);
  assert.match(run.commitment, /^[a-f0-9]{64}$/);
  const impact = await (await request('/api/runs/' + id + '/impact')).json();
  assert.deepEqual(impact.cash, { before: 0.5, after: 0.6 });
  const forecasts = await (await request('/api/exports/forecasts.json')).json();
  assert.deepEqual(forecasts.find(run => run.id === baseline.id), baseline);
  assert.match(await (await request('/api/exports/forecasts.csv')).text(), /commitment/);
  const portfolio = await (await request('/api/exports/portfolio.json')).json();
  assert.equal(portfolio.cash, 0.6);
  assert.ok(portfolio.holdings.every(holding => holding.company !== 'E12'));
  console.log('Release smoke check passed for built assets, citations, live shock, run history, and both exports.');
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await rm(directory, { recursive: true, force: true });
}
