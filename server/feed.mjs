const suspiciousInstructions = /(?:ignore|override|disregard).{0,40}(?:instructions|rules|system prompt)|\b(?:system prompt|developer message|prompt injection)\b/i;
const hype = /\b(?:guaranteed returns?|pump group|coordinate buying|buy now|risk.free gains?)\b/i;

export const normalizedText = value => value.trim().replace(/\s+/g, ' ').toLowerCase();
export const primary = kind => ['filing', 'earnings', 'macro', 'price'].includes(kind);

export function classifyItem(item, evidence) {
  if (suspiciousInstructions.test(item.text)) return { status: 'blocked', reason: 'Suspicious instructions in source text.' };
  if (hype.test(item.text)) return { status: 'blocked', reason: 'Language associated with promotional hype.' };
  const source = evidence.find(doc => primary(doc.kind) && doc.id === item.sourceId &&
    doc.passages.some(passage => normalizedText(passage.text) === normalizedText(item.text)));
  if (!source) return { status: 'held', reason: 'No matching primary-source passage. Excluded from analysis.' };
  return { status: 'verified', reason: 'Matched to a primary-source passage.', sourceId: source.id };
}

export function prepareEvidence(documents, feed, company) {
  const eligible = [];
  const held = [];
  for (const doc of documents) {
    const passages = doc.passages.filter(passage => {
      const decision = classifyItem({ text: passage.text, sourceId: doc.id }, documents);
      if (decision.status === 'verified') return true;
      held.push({ documentId: doc.id, title: doc.title, passageId: passage.id, ...decision });
      return false;
    });
    if (passages.length) eligible.push({ ...doc, passages });
  }
  const active = feed.filter(item => item.status === 'verified' && (!item.company || item.company === company));
  const priority = new Set(active.map(item => item.sourceId));
  eligible.sort((a, b) => Number(priority.has(b.id)) - Number(priority.has(a.id)));
  return { eligible, held, active };
}
