import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

export const readJson = async path => JSON.parse(await readFile(path, 'utf8'));

export async function writeJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = path + '.' + randomUUID() + '.tmp';
  await writeFile(temporary, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  await rename(temporary, path);
}

const code = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const kinds = new Set(['filing', 'earnings', 'price', 'macro', 'news', 'social']);
const date = value => typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
  new Date(value).toJSON()?.slice(0, 10) === value;
const hasText = value => typeof value === 'string' && value.trim().length > 0;
const safeCode = value => typeof value === 'string' && code.test(value);
function requireField(condition, message) {
  if (!condition) throw new Error(message);
}

export function normalizeMarket(raw) {
  const { manifest, companies, documents, prices } = raw ?? {};
  requireField(manifest && safeCode(manifest.id) && date(manifest.cutoff) &&
    typeof manifest.synthetic === 'boolean', 'Manifest requires id, cutoff (YYYY-MM-DD) and synthetic.');
  const event = manifest.event ?? { benchmark: 'INDEX', horizonDays: 28 };
  requireField(safeCode(event.benchmark) && Number.isInteger(event.horizonDays) &&
    event.horizonDays > 0, 'Event requires a benchmark code and positive horizonDays.');
  requireField(event.type === undefined || event.type === 'outperform', 'Supported forecast event type: outperform.');
  requireField(Array.isArray(companies) && companies.length && Array.isArray(documents) &&
    Array.isArray(prices), 'Provide companies, documents and prices arrays.');
  const codes = new Set();
  const cleanCompanies = companies.map(({ code: symbol, name, sector }) => {
    requireField(safeCode(symbol) && !codes.has(symbol) && symbol !== event.benchmark &&
      hasText(name) && hasText(sector), 'Invalid or duplicate company: ' + symbol);
    codes.add(symbol);
    return { code: symbol, name, sector };
  });
  const documentIds = new Set();
  const cleanDocuments = documents.map(({ id, kind, title, company, observedAt, passages }) => {
    requireField(safeCode(id) && !documentIds.has(id) && kinds.has(kind) && hasText(title) &&
      (company === null || codes.has(company)), 'Invalid or duplicate document: ' + id);
    requireField(date(observedAt) && observedAt <= manifest.cutoff, 'Document date exceeds cutoff or is invalid: ' + id);
    requireField(Array.isArray(passages) && passages.length && passages.every(hasText), 'Document needs passages: ' + id);
    documentIds.add(id);
    return { id, kind, title, company, observedAt, passages: passages.map((text, index) => ({
      id: id + ':' + (index + 1), text: text.trim(),
    })) };
  });
  const observations = new Set();
  const cleanPrices = prices.map(({ company, observedAt, close, volume }) => {
    const key = company + ':' + observedAt;
    requireField((codes.has(company) || company === event.benchmark) && date(observedAt) &&
      observedAt <= manifest.cutoff && Number.isFinite(close) && close > 0 &&
      Number.isFinite(volume) && volume >= 0 && !observations.has(key), 'Invalid, duplicate or after-cutoff price: ' + key);
    observations.add(key);
    return { company, observedAt, close, volume };
  }).sort((a, b) => a.observedAt.localeCompare(b.observedAt) || a.company.localeCompare(b.company));
  const limits = manifest.limits ?? { position: 0.1, sector: 0.25, drawdown: 0.1 };
  requireField(['position', 'sector', 'drawdown'].every(key => Number.isFinite(limits[key]) &&
    limits[key] > 0 && limits[key] <= 1), 'Risk limits must be positive fractions up to 1.');
  const paperEquity = manifest.paperEquity ?? [];
  requireField(Array.isArray(paperEquity) && paperEquity.every((point, index) =>
    date(point.date) && point.date <= manifest.cutoff && (!index || point.date > paperEquity[index - 1].date) &&
    Number.isFinite(point.value) && point.value > 0), 'Paper equity must be positive, sorted and observable by cutoff.');
  const paperHoldings = manifest.paperHoldings ?? [];
  requireField(Array.isArray(paperHoldings) && paperHoldings.every(item =>
    item && codes.has(item.company) && Number.isFinite(item.weight) && item.weight > 0) &&
    new Set(paperHoldings.map(item => item.company)).size === paperHoldings.length &&
    paperHoldings.reduce((sum, item) => sum + item.weight, 0) <= 1 + Number.EPSILON,
  'Paper holdings must contain unique company codes and positive weights totaling at most one.');
  return { manifest: { id: manifest.id, cutoff: manifest.cutoff, synthetic: manifest.synthetic, paperEquity,
    ...(paperHoldings.length ? { paperHoldings: paperHoldings.map(({ company, weight }) => ({ company, weight })) } : {}),
    event: { benchmark: event.benchmark, horizonDays: event.horizonDays,
      ...(event.type ? { type: event.type } : {}) },
    limits: { position: limits.position, sector: limits.sector, drawdown: limits.drawdown } },
    companies: cleanCompanies, documents: cleanDocuments, prices: cleanPrices };
}

export function companyEvidence(market, company) {
  const scoped = market.documents.filter(doc => doc.company === company || doc.company === null);
  const prices = market.prices.filter(row => row.company === company);
  const benchmark = market.prices.filter(row => row.company === market.manifest.event.benchmark);
  function priceDocument(rows, suffix) {
    const id = 'series:' + company + ':' + suffix;
    return {
      id, kind: 'price', title: suffix === 'company' ? company + ' price and volume' : 'Benchmark price and volume',
      company, observedAt: market.manifest.cutoff,
      passages: rows.slice(-12).map(row => ({ id: id + ':' + row.observedAt,
        text: row.observedAt + ' · Close ' + row.close.toFixed(2) + ' · Volume ' + row.volume })),
    };
  }
  return [...scoped, priceDocument(prices, 'company'), priceDocument(benchmark, 'benchmark')]
    .filter(doc => doc.passages.length);
}
