import { PHRASES, SYNONYMS, STOPWORDS, HYPERNYMS } from './config.js';

// Lowercase and collapse known multi-word phrases into single tokens.
export function prepare(text) {
  // Possessives and contractions ("app's", "don't", "we'll") lose their suffix, so the apostrophe
  // does not split a word and leave a stray one-letter token ("s"). Real one-letter terms (C, R) stay.
  let t = ` ${String(text || '').toLowerCase()} `.replace(/['\u2019](?:s|t|d|m|re|ve|ll)\b/g, '');
  for (const [phrase, token] of PHRASES) t = t.split(phrase).join(token);
  return t.replace(/\s+/g, ' ');
}

// A deliberately small suffix stemmer. Predictable beats clever here.
export function stem(word) {
  if (word.length <= 3) return word;
  if (word.length === 4) return /[^su]s$/.test(word) ? word.slice(0, -1) : word;
  if (word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (word.endsWith('ing') && word.length > 6) return word.slice(0, -3);
  if (word.endsWith('ed') && word.length > 5) return word.slice(0, -2);
  if (/(sh|ch|x|ss)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

export function canonical(word) {
  const s = stem(word);
  return SYNONYMS[word] || SYNONYMS[s] || s;
}

// Text -> array of canonical tokens (stopwords removed).
export function tokenize(text) {
  return prepare(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOPWORDS.has(w))
    .map(canonical);
}

// Token set with hypernyms added (e.g. "postgres" also counts as "database").
export function expandedSet(tokens) {
  const out = new Set(tokens);
  for (const t of tokens) for (const h of HYPERNYMS[t] || []) out.add(h);
  return out;
}
