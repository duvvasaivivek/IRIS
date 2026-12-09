import { setTimeout as delay } from 'node:timers/promises';

async function runMarket(url) {
  const origin = new URL(url);
  const token = process.env.DESK_ACCESS_TOKEN;
  if (token && origin.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)) {
    throw new Error('Use an HTTPS URL when signing into a remote desk.');
  }
  const headers = token ? { authorization: 'Basic ' + Buffer.from('iris:' + token).toString('base64') } : {};
  async function request(path, data) {
    const options = { signal: AbortSignal.timeout(15000), headers: { ...headers }, redirect: 'error' };
    if (data !== undefined) {
      options.method = 'POST';
      options.headers['content-type'] = 'application/json';
      options.body = JSON.stringify(data);
    }
    const response = await fetch(new URL('/api' + path, origin), options);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `HTTP ${response.status} at ${path}`);
    return result;
  }

  const { manifest, companies, runs } = await request('/state?summary');
  const analyzed = new Set(runs.map(run => run.company));
  let complete = runs.filter(run => run.status === 'complete').length;
  let insufficient = runs.filter(run => run.status === 'insufficient').length;
  console.log(`${manifest.id}: ${companies.length} companies, ${analyzed.size} already analyzed`);

  for (const { code } of companies) {
    if (analyzed.has(code)) continue;
    try {
      const { id } = await request('/runs', { company: code });
      const deadline = Date.now() + 240000;
      let run = await request('/runs/' + id);
      while (run.status === 'running' && Date.now() < deadline) {
        await delay(500);
        run = await request('/runs/' + id);
      }
      if (run.status === 'complete') complete++;
      else if (run.status === 'insufficient') insufficient++;
      else throw new Error(run.error || `Run ${id} has status ${run.status}.`);
      console.log(`${code}: ${run.status}`);
    } catch (error) {
      throw new Error(`${code}: ${error.message} Completed analyses are saved.`, { cause: error });
    }
  }

  console.log(`Forecast coverage ${complete}/${companies.length} (${insufficient} with insufficient evidence)`);
  for (const file of ['forecasts.json', 'forecasts.csv', 'portfolio.json']) {
    console.log(new URL('/api/exports/' + file, origin).href);
  }
}

try {
  await runMarket(process.argv[2] || `http://127.0.0.1:${process.env.PORT || 4173}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
