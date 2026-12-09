import { forecastCommitment } from './commitment.mjs';
import { prepareEvidence } from './feed.mjs';

const weightUnits = 1e9;
const round = value => Math.round(value * weightUnits) / weightUnits;
const budget = value => Math.floor(value * weightUnits);

export function metrics(equity) {
  if (equity.length < 2) return null;
  let peak = equity[0], drawdown = 0;
  const returns = equity.slice(1).map((value, index) => {
    peak = Math.max(peak, value);
    drawdown = Math.max(drawdown, 1 - value / peak);
    return value / equity[index] - 1;
  });
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
    Math.max(1, returns.length - 1);
  return {
    drawdown: round(drawdown), currentDrawdown: round(1 - equity.at(-1) / peak),
    sharpe: returns.length > 1 && variance > 0 ? round(Math.sqrt(252) * mean / Math.sqrt(variance)) : null,
    totalReturn: round(equity.at(-1) / equity[0] - 1),
  };
}

function replay(market, holdings, cash) {
  if (!holdings.length) return null;
  const timeline = Map.groupBy(market.prices, row => row.observedAt);
  const aligned = [...timeline.entries()].flatMap(([date, prices]) => {
    const byCode = new Map(prices.map(row => [row.company, row.close]));
    return holdings.every(item => byCode.has(item.company)) ? [{ date, byCode }] : [];
  });
  if (aligned.length < 2) return null;
  const origin = aligned[0].byCode;
  const equity = aligned.map(({ date, byCode }) => ({ date, value: round(cash +
    holdings.reduce((sum, item) => sum + item.weight * byCode.get(item.company) / origin.get(item.company), 0)) }));
  return { equity, ...metrics(equity.map(point => point.value)), kind: 'historical replay' };
}

export function makePortfolio(market, runs, observedEquity = market.manifest.paperEquity ?? []) {
  const { limits, cutoff, event } = market.manifest;
  const observed = metrics(observedEquity.map(point => point.value));
  const blocked = (observed?.currentDrawdown ?? 0) >= limits.drawdown;
  const eligible = new Map();
  for (const run of runs) {
    if (run.datasetId === market.manifest.id && run.event?.from === cutoff &&
      (run.event.type ?? 'outperform') === (event.type ?? 'outperform') &&
      run.event.benchmark === event.benchmark && run.event.horizonDays === event.horizonDays) {
      eligible.set(run.company, run);
    }
  }
  const ranked = [...eligible.values()].filter(item => item.status === 'complete' &&
    Number.isFinite(item.probability) && item.probability > 0.5 && item.probability <= 1)
    .sort((a, b) => b.probability - a.probability || a.company.localeCompare(b.company));
  const candidates = blocked ? (market.manifest.paperHoldings ?? []).map(item => ({
    ...eligible.get(item.company), ...item,
  })).sort((a, b) => b.weight - a.weight || a.company.localeCompare(b.company)) : ranked;
  const holdings = [], bySector = new Map();
  let cashUnits = weightUnits;
  for (const run of candidates) {
    const company = market.companies.find(item => item.code === run.company);
    if (!company) continue;
    const exposure = bySector.get(company.sector) || 0;
    const units = Math.min(cashUnits, budget(limits.position), budget(limits.sector) - exposure,
      blocked ? budget(run.weight) : weightUnits);
    if (units <= 0) continue;
    holdings.push({ company: run.company, sector: company.sector, probability: run.probability ?? null,
      runId: run.id ?? null, weight: units / weightUnits });
    cashUnits -= units;
    bySector.set(company.sector, exposure + units);
  }
  const cash = cashUnits / weightUnits;
  const sectors = Object.fromEntries([...bySector].map(([sector, units]) => [sector, units / weightUnits]));
  const mostExposed = Object.entries(sectors).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const rateSources = holdings.flatMap(item => {
    const documents = market.documents.filter(doc => doc.company === item.company && ['filing', 'earnings'].includes(doc.kind));
    const { eligible } = prepareEvidence(documents, [], item.company);
    for (const document of eligible) {
      const passage = document.passages.find(p => /\b(?:floating.rate|rate.sensitive)\b/i.test(p.text));
      if (passage) return [{ company: item.company, weight: item.weight, documentId: document.id, passageId: passage.id }];
    }
    return [];
  });
  const rateExposure = round(rateSources.reduce((sum, item) => sum + item.weight, 0));
  const stress = [
    { name: 'Broad selloff', assumption: 'All equities fall 10%', loss: round((1 - cash) * 0.10) },
    { name: 'Sector selloff', assumption: (mostExposed?.[0] || 'Largest sector') + ' falls 20%',
      loss: round((mostExposed?.[1] ?? 0) * 0.20) },
    { name: 'Rate shock', assumption: 'Equities with documented rate sensitivity fall 12%, other equities fall 3%',
      loss: round(rateExposure * 0.12 + (1 - cash - rateExposure) * 0.03) },
  ].map(scenario => {
    const currentDrawdown = observed?.currentDrawdown ?? 0;
    const projectedDrawdown = round(currentDrawdown + (1 - currentDrawdown) * scenario.loss);
    return { ...scenario, projectedDrawdown, breachesLimit: projectedDrawdown >= limits.drawdown };
  });
  return {
    datasetId: market.manifest.id, synthetic: market.manifest.synthetic, cutoff, limits, cash, holdings, blocked,
    sectors, observed, stress, rateExposure, rateSources, replay: replay(market, holdings, cash),
  };
}

export function compareRunImpact(market, runs, index) {
  const run = runs[index];
  const earlier = runs.slice(0, index);
  const previous = earlier.findLast(item => item.company === run.company);
  const before = makePortfolio(market, earlier);
  const after = makePortfolio(market, runs.slice(0, index + 1));
  const previousWeights = new Map(before.holdings.map(item => [item.company, item.weight]));
  const nextWeights = new Map(after.holdings.map(item => [item.company, item.weight]));
  const weights = [...new Set([...previousWeights.keys(), ...nextWeights.keys(), run.company])].sort().map(company =>
    ({ company, before: previousWeights.get(company) ?? 0, after: nextWeights.get(company) ?? 0 }));
  const earlierSources = new Set(previous?.feed?.map(item => item.sourcePassageId ?? item.document?.passages[0]?.id));
  return {
    runId: run.id, previousRunId: previous?.id ?? null, previousProbability: previous?.probability ?? null,
    newEvidence: [...new Set((run.feed ?? []).map(item => item.sourcePassageId ?? item.document?.passages[0]?.id))]
      .filter(id => id && !earlierSources.has(id) && run.passages.some(passage => passage.id === id)),
    cash: { before: before.cash, after: after.cash },
    selectedWeight: weights.find(item => item.company === run.company),
    changedHoldings: weights.filter(item => item.before !== item.after),
    drawdownBlocked: after.blocked,
  };
}

export function evaluateForecasts(runs, outcomes) {
  if (!Array.isArray(outcomes)) throw new Error('Outcomes must be an array.');
  const key = row => JSON.stringify([row.datasetId, row.company, row.event?.type, row.event?.benchmark,
    row.event?.horizonDays, row.event?.from, row.cohort ?? 'baseline']);
  const realized = new Map();
  for (const row of outcomes) {
    if (realized.has(key(row)) || ![0, 1].includes(row.outcome) || !row.datasetId ||
      !row.company || !row.event?.from || !row.event?.benchmark || !row.event?.type ||
      !Number.isInteger(row.event.horizonDays)) throw new Error('Invalid or duplicate sealed outcome.');
    realized.set(key(row), row.outcome);
  }
  // Commit the earliest complete forecast per company/event/cohort. Reruns cannot replace it.
  const earliest = new Map();
  const unscored = [];
  for (const run of [...runs].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))) {
    if (run.status !== 'complete' || !Number.isFinite(run.probability) || run.probability < 0 || run.probability > 1) {
      unscored.push(run.id);
    } else {
      if (Object.hasOwn(run, 'commitment') && run.commitment !== forecastCommitment(run)) {
        throw new Error('Forecast commitment mismatch: ' + run.id);
      }
      if (earliest.has(key(run))) unscored.push(run.id);
      else earliest.set(key(run), run);
    }
  }
  let squaredError = 0, matched = 0;
  const unmatched = [];
  for (const [eventKey, run] of earliest) {
    if (!realized.has(eventKey)) unmatched.push(run.id);
    else {
      squaredError += (run.probability - realized.get(eventKey)) ** 2;
      matched++;
    }
  }
  return {
    brier: matched ? round(squaredError / matched) : null,
    matched, outcomeCount: realized.size, coverage: realized.size ? round(matched / realized.size) : null,
    unmatched, unscored,
  };
}

export function evaluatePortfolio(portfolio, marks) {
  if (!Array.isArray(marks) || !Array.isArray(portfolio?.holdings) || !portfolio.cutoff ||
    !Number.isFinite(portfolio.cash) || portfolio.cash < 0 || portfolio.cash > 1) {
    throw new Error('Provide a portfolio export and an array of sealed price marks.');
  }
  const codes = new Set(portfolio.holdings.map(item => item.company));
  const totalWeight = portfolio.cash + portfolio.holdings.reduce((sum, item) => sum + item.weight, 0);
  if (codes.size !== portfolio.holdings.length || !Number.isFinite(totalWeight) ||
    Math.abs(totalWeight - 1) > 1e-8 || portfolio.holdings.some(item => item.weight <= 0)) {
    throw new Error('Portfolio weights must be positive, unique and sum to one with cash.');
  }
  const dateFormat = /^\d{4}-\d{2}-\d{2}$/;
  const days = new Map();
  for (const { date, company, close } of marks) {
    if (typeof date !== 'string' || !dateFormat.test(date) ||
      new Date(date).toJSON()?.slice(0, 10) !== date ||
      date < portfolio.cutoff || typeof company !== 'string' || !Number.isFinite(close) || close <= 0) {
      throw new Error('Marks need a valid date on or after cutoff, company code and positive close.');
    }
    if (!days.has(date)) days.set(date, new Map());
    if (days.get(date).has(company)) throw new Error('Duplicate sealed close: ' + date + ' ' + company);
    days.get(date).set(company, close);
  }
  const origin = days.get(portfolio.cutoff);
  if (!origin || [...codes].some(code => !origin.has(code))) throw new Error('Missing cutoff marks for portfolio valuation.');
  const included = [], skipped = [];
  for (const [date, closes] of [...days].sort(([a], [b]) => a.localeCompare(b))) {
    if ([...codes].some(code => !closes.has(code))) { skipped.push(date); continue; }
    const equity = portfolio.holdings.reduce((value, item) => value +
      item.weight * closes.get(item.company) / origin.get(item.company), portfolio.cash);
    included.push({ date, equity: round(equity) });
  }
  return {
    valuation: 'Fixed holdings scored against sealed marks', equity: included, skipped,
    metrics: metrics(included.map(point => point.equity)),
  };
}

export function forecastsCsv(runs) {
  const header = ['id', 'datasetId', 'company', 'type', 'benchmark', 'from', 'horizonDays', 'probability',
    'direction', 'status', 'cohort', 'createdAt', 'evidenceVersion', 'commitment'];
  const field = value => {
    const str = String(value ?? '');
    return '"' + str.replace(/"/g, '""') + '"';
  };
  const entries = runs.map(run => header.map(key => field(run[key] ?? run.event?.[key])).join(','));
  return [header.join(','), ...entries].join('\r\n') + '\r\n';
}
