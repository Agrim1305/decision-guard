// Receipt layer: turn the engine's internal tokens ("selfhost", "transcription") back into the
// words the user actually wrote ("self-hosted", "STT"). Reads the matcher's config, never changes it.
import { PHRASES } from '../matcher/config.js';
import { canonical } from '../matcher/normalize.js';

// token -> first original wording in `text`. Phrases are located first and blanked out,
// so "self-hosted" is reported whole instead of as "self" and "hosted".
function surfaceForms(text) {
  const forms = new Map();
  const lower = String(text || '').toLowerCase(); // ASCII lowercase keeps indices aligned
  let rest = lower;
  for (const [phrase, tok] of PHRASES) {
    for (let i = rest.indexOf(phrase); i >= 0; i = rest.indexOf(phrase, i + phrase.length)) {
      const t = canonical(tok.trim());
      if (!forms.has(t)) forms.set(t, { at: i, text: String(text).slice(i, i + phrase.length) });
      rest = rest.slice(0, i) + ' '.repeat(phrase.length) + rest.slice(i + phrase.length);
    }
  }
  for (const w of rest.matchAll(/[a-z0-9]+/g)) {
    const t = canonical(w[0]);
    if (!forms.has(t)) forms.set(t, { at: w.index, text: String(text).slice(w.index, w.index + w[0].length) });
  }
  return forms;
}

// Matched tokens -> the ticket's own words, in the order they appear. Tokens the ticket never
// wrote (the engine adds broader concepts such as "database") are dropped, not shown raw.
export function originalTerms(text, tokens = []) {
  const forms = surfaceForms(text);
  return [...new Set(tokens)]
    .map((t) => forms.get(t))
    .filter(Boolean)
    .sort((a, b) => a.at - b.at)
    .map((f) => f.text);
}

// engine receipt -> same receipt with `matched` in the user's own words.
export const withOriginalTerms = (receipt, text) => (
  receipt.matched ? { ...receipt, matched: originalTerms(text, receipt.matched) } : receipt);
