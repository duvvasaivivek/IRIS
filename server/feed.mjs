const suspiciousInstructions = /(?:ignore|override|disregard).{0,40}(?:instructions|rules|system prompt)|\b(?:system prompt|developer message|prompt injection)\b/i;
const hype = /\b(?:guaranteed returns?|pump group|coordinat(?:e|ed) buying|buy now|risk.free gains?)\b/i;

export const normalizedText = value => value.trim().replace(/\s+/g, ' ').toLowerCase();
export const primary = kind => ['filing', 'earnings', 'macro', 'price'].includes(kind);
const comparableText = value => normalizedText(value.normalize('NFKC').replace(/\p{Cf}/gu, ''));

function exclusion(value) {
  const text = comparableText(value);
  if (suspiciousInstructions.test(text)) return { status: 'blocked', reason: 'Suspicious instructions in source text.' };
  if (hype.test(text)) return { status: 'blocked', reason: 'Language associated with promotional hype.' };
  return null;
}

export function classifyItem(item, evidence) {
  const blocked = exclusion(item.title ?? '') || exclusion(item.text);
  if (blocked) return blocked;
  const source = evidence.find(doc => primary(doc.kind) && doc.id === item.sourceId && !exclusion(doc.title));
  const passage = source?.passages.find(passage => !exclusion(passage.text) &&
    normalizedText(passage.text) === normalizedText(item.text));
  if (!passage) return { status: 'held', reason: 'No matching primary-source passage. Excluded from analysis.' };
  return { status: 'verified', reason: 'Matched to a primary-source passage.',
    sourceId: source.id, sourcePassageId: passage.id };
}

export function prepareEvidence(documents, feed, company) {
  const eligible = [];
  const held = [];
  const corroborated = [];
  const knownText = new Map();
  const review = (doc, passage, decision) => ({ documentId: doc.id, title: doc.title,
    passageId: passage.id, ...decision });
  for (const doc of documents.filter(doc => primary(doc.kind))) {
    const titleBlock = exclusion(doc.title);
    const passages = doc.passages.filter(passage => {
      const blocked = titleBlock || exclusion(passage.text);
      if (blocked) {
        held.push(review(doc, passage, blocked));
        return false;
      }
      const key = normalizedText(passage.text);
      if (!knownText.has(key)) knownText.set(key, { sourceId: doc.id, sourcePassageId: passage.id });
      return true;
    });
    if (passages.length) eligible.push({ ...doc, passages });
  }
  for (const doc of documents.filter(doc => !primary(doc.kind))) {
    const titleBlock = exclusion(doc.title);
    for (const passage of doc.passages) {
      const matching = knownText.get(normalizedText(passage.text));
      const blocked = titleBlock || exclusion(passage.text);
      if (!blocked && matching) corroborated.push(review(doc, passage, { ...matching, status: 'verified',
        reason: 'The research desk cites the matching primary passage.' }));
      else held.push(review(doc, passage, blocked ??
        { status: 'held', reason: 'No matching primary-source passage. Excluded from analysis.' }));
    }
  }
  const seen = new Set(eligible.flatMap(doc => doc.passages.map(passage => comparableText(passage.text))));
  const active = [];
  for (const item of feed) {
    if (item.status !== 'verified' || !item.document || (item.company && item.company !== company)) continue;
    const key = comparableText(item.text);
    if (seen.has(key)) continue;
    const decision = classifyItem(item, [item.document]);
    if (decision.status !== 'verified') continue;
    seen.add(key);
    eligible.push(item.document);
    active.push({ ...item, ...decision });
  }
  const priority = new Set(active.map(item => item.sourceId));
  eligible.sort((a, b) => Number(priority.has(b.id)) - Number(priority.has(a.id)));
  return { eligible, held, corroborated, active };
}
