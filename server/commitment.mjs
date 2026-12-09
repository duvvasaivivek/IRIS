import { createHash } from 'node:crypto';

// Sort object keys so formatting and key order in a downloaded file do not affect verification.
function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function forecastCommitment({ commitment, ...snapshot }) {
  return createHash('sha256').update(canonicalJson(snapshot)).digest('hex');
}
