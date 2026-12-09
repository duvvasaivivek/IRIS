import { join } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { demo } from '../fixtures/demo.mjs';
import { readJson, normalizeMarket, writeJson } from './data.mjs';
import { research } from './research.mjs';
import { forecastCommitment } from './commitment.mjs';
import { evaluateForecasts, evaluatePortfolio, forecastsCsv, makePortfolio } from './portfolio.mjs';

const [command, path, secondary] = process.argv.slice(2);
try {
  if (command === 'import' && path) {
    const market = normalizeMarket(await readJson(path));
    const destination = join(process.env.DATA_DIR || 'runtime', 'market.json');
    await writeJson(destination, market);
    const sourceCounts = Object.fromEntries([...Map.groupBy(market.documents, doc => doc.kind)]
      .map(([kind, documents]) => [kind, documents.length]));
    console.log(JSON.stringify({ destination, manifest: market.manifest, companies: market.companies.length,
      sources: sourceCounts, prices: market.prices.length }, null, 2));
  } else if (command === 'evaluate' && path && secondary) {
    console.log(JSON.stringify(evaluateForecasts(await readJson(path), await readJson(secondary)), null, 2));
  } else if (command === 'evaluate-portfolio' && path && secondary) {
    console.log(JSON.stringify(evaluatePortfolio(await readJson(path), await readJson(secondary)), null, 2));
  } else if (command === 'demo') {
    const destination = path || 'outputs';
    const market = normalizeMarket(demo);
    const snapshots = await Promise.all(market.companies.map(({ code }) => research({
      market, company: code, id: 'demo-' + code,
    })));
    const runs = snapshots.map(run => {
      const snapshot = { ...run, createdAt: market.manifest.cutoff + 'T00:00:00.000Z' };
      if (snapshot.commitment) snapshot.commitment = forecastCommitment(snapshot);
      return snapshot;
    });
    await mkdir(destination, { recursive: true });
    await Promise.all([
      writeJson(join(destination, 'forecasts.json'), runs),
      writeFile(join(destination, 'forecasts.csv'), forecastsCsv(runs)),
      writeJson(join(destination, 'portfolio.json'), makePortfolio(market, runs)),
    ]);
    console.log('Synthetic replay exports saved in ' + destination);
  } else throw new Error('Use import, evaluate, evaluate-portfolio, or demo. See README.md for arguments.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
