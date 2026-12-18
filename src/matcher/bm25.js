import { BM25 } from './config.js';

// Okapi BM25 over pre-tokenised documents.
// score(D, Q) = sum over query terms q of
//   IDF(q) * f(q, D) * (k1 + 1) / (f(q, D) + k1 * (1 - b + b * |D| / avgdl))
// IDF uses the "+1" variant so it never goes negative on tiny corpora.
export function buildIndex(docs) {
  // docs: [{ id, tokens: string[] }]
  const N = docs.length;
  const df = new Map();
  const tf = docs.map((d) => {
    const m = new Map();
    for (const t of d.tokens) m.set(t, (m.get(t) || 0) + 1);
    for (const t of m.keys()) df.set(t, (df.get(t) || 0) + 1);
    return m;
  });
  const avgdl = docs.reduce((s, d) => s + d.tokens.length, 0) / Math.max(N, 1);
  const idf = new Map();
  for (const [t, n] of df) idf.set(t, Math.log(1 + (N - n + 0.5) / (n + 0.5)));
  return { docs, tf, idf, df, avgdl, N };
}

export function search(index, queryTokens, k = 3) {
  const { k1, b } = BM25;
  const q = [...new Set(queryTokens)];
  const scored = index.docs.map((d, i) => {
    let score = 0;
    const len = d.tokens.length;
    for (const t of q) {
      const f = index.tf[i].get(t);
      if (!f) continue;
      score += index.idf.get(t) * (f * (k1 + 1)) / (f + k1 * (1 - b + (b * len) / index.avgdl));
    }
    return { id: d.id, score };
  });
  return scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, k);
}
