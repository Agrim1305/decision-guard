// Decision Guard engine. Pure: no Forge, no network, no clock except for latency.
// buildEngine(decisions) -> { checkChange(text), searchDecisions(query), stats }

import { tokenize, prepare, expandedSet } from './normalize.js';
import { buildIndex, search } from './bm25.js';
import {
  FIELD_WEIGHTS, RETRIEVAL, CUES, GENERIC, CONSTRAINT_MIN_FRACTION, MATCHER_VERSION,
} from './config.js';

const ALERTS = new Set(['CONTRADICTS', 'ALREADY_DECIDED']);
const SEARCHABLE = new Set(['ACTIVE', 'UNDER_REVIEW']);

const anchorsOf = (text) => [...new Set(tokenize(text).filter((t) => !GENERIC.has(t) && t !== 'must'))];
const needed = (n) => Math.max(1, Math.ceil(n / 2));

// Decision text is untrusted data. Keep it short and never let it read as an instruction.
export function sanitize(text, max = 280) {
  const clean = String(text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  const suspicious = /(ignore (all |any )?(previous|prior) (instructions|rules)|system prompt|you are now|disregard)/i.test(clean);
  return { text: clean.length > max ? `${clean.slice(0, max - 1)}…` : clean, suspicious };
}

function prepareDecision(d) {
  const fields = {
    title: d.title, component: d.component, scope: d.scope, aliases: d.aliases.join(' '),
    chosen: d.chosen, rejected: d.rejected.map((r) => r.name).join(' '),
    constraints: d.constraints.join(' '), context: d.context,
  };
  const tokens = [];
  for (const [f, w] of Object.entries(FIELD_WEIGHTS)) {
    const t = tokenize(fields[f]);
    for (let i = 0; i < w; i++) tokens.push(...t);
  }
  const chosenAnchors = anchorsOf(d.chosen);
  return {
    d,
    tokens,
    all: new Set(tokens),
    topic: new Set(anchorsOf([d.title, d.component, d.scope, d.aliases.join(' ')].join(' ')).concat(chosenAnchors)),
    excludes: new Set(d.excludes.flatMap((e) => tokenize(e))),
    chosen: { name: d.chosen, anchors: chosenAnchors },
    rejected: d.rejected.map((r) => ({ ...r, anchors: anchorsOf(r.name) })),
    constraints: d.constraints.map((c) => ({ text: c, anchors: anchorsOf(c.replace(/^must not\s+/i, '')) })),
  };
}

// Splits the ticket into the part being moved away from and the part being moved toward.
function polarityParts(raw) {
  let m = raw.match(/\b(replace|swap|migrate|move|switch|port)\b(.*?)\b(with|to)\b(.*)$/);
  if (m) return { away: tokenize(m[2]), toward: tokenize(m[4]) };
  m = raw.match(/\breplace\b(.*)$/);
  if (m) return { away: tokenize(m[1]), toward: [] };
  return null;
}

function analyseTicket(text) {
  const raw = prepare(text);
  const tokens = tokenize(text);
  return {
    raw,
    tokens,
    set: expandedSet(tokens),
    mention: CUES.mention.some((r) => r.test(raw)),
    redecide: CUES.redecide.some((r) => r.test(raw)),
    away: CUES.away.some((r) => r.test(raw)),
    toward: CUES.toward.some((r) => r.test(raw)),
    parts: polarityParts(raw),
  };
}

const hits = (anchors, set) => anchors.filter((a) => set.has(a));

function polarityOf(anchors, t) {
  if (t.mention) return 'mention';
  if (t.parts) {
    const awaySet = new Set(t.parts.away);
    const towardSet = new Set(t.parts.toward);
    if (hits(anchors, awaySet).length >= needed(anchors.length)) return 'away';
    if (hits(anchors, towardSet).length >= needed(anchors.length)) return 'toward';
  }
  if (t.away) return 'away';
  if (t.toward) return 'toward';
  return 'neutral';
}

export function buildEngine(decisions) {
  const prepared = decisions.filter((d) => SEARCHABLE.has(d.status)).map(prepareDecision);
  const byId = new Map(prepared.map((p) => [p.d.id, p]));
  const index = buildIndex(prepared.map((p) => ({ id: p.d.id, tokens: p.tokens })));

  // How many decisions each token appears in. A matched term used by only one decision
  // is strong evidence that the ticket is about that decision's topic.
  const docFreq = new Map();
  for (const p of prepared) for (const t of p.all) docFreq.set(t, (docFreq.get(t) || 0) + 1);
  const unique = (t) => docFreq.get(t) === 1;

  function topicOK(p, t, matched, optionAnchors) {
    if (matched.some(unique)) return true;
    const exclude = new Set(optionAnchors);
    return [...p.topic].some((x) => !exclude.has(x) && t.set.has(x));
  }

  function classifyAgainst(p, t, rank) {
    const d = p.d;
    const canAlert = d.status === 'ACTIVE';
    const outOfScope = [...p.excludes].some((x) => t.set.has(x));

    // 1. Proposes a rejected option.
    for (const r of p.rejected) {
      const m = hits(r.anchors, t.set);
      if (m.length < needed(r.anchors.length)) continue;
      // The option must be named by something more specific than the decision's topic.
      // (Holdout run 1, H20: "transcription" alone matched "Google Speech-to-Text".)
      if (!m.some((x) => !p.topic.has(x))) continue;
      if (polarityOf(r.anchors, t) !== 'toward') continue;
      if (!topicOK(p, t, m, r.anchors)) continue;
      if (outOfScope) return { cls: 'RELATED', rule: 'rejected-option-out-of-scope', matched: m, option: r };
      return { cls: canAlert ? 'CONTRADICTS' : 'RELATED', rule: canAlert ? 'rejected-option' : 'under-review', matched: m, option: r };
    }
    // 2. Moves away from the chosen option.
    {
      const m = hits(p.chosen.anchors, t.set);
      if (m.length >= needed(p.chosen.anchors.length) && polarityOf(p.chosen.anchors, t) === 'away' && topicOK(p, t, m, p.chosen.anchors)) {
        return { cls: canAlert ? 'CONTRADICTS' : 'RELATED', rule: canAlert ? 'reverses-chosen' : 'under-review', matched: m };
      }
    }
    // 3. Breaks a "must not" constraint.
    for (const c of p.constraints) {
      const m = hits(c.anchors, t.set);
      if (!c.anchors.length || m.length / c.anchors.length < CONSTRAINT_MIN_FRACTION) continue;
      if (t.mention || !t.toward) continue;
      return { cls: canAlert ? 'CONTRADICTS' : 'RELATED', rule: canAlert ? 'constraint' : 'under-review', matched: m, constraint: c.text };
    }
    // 4. Re-opens a settled decision (top-ranked decision only).
    if (rank === 0 && t.redecide && !t.mention) {
      const m = [...p.topic].filter((x) => t.set.has(x));
      if (m.length) return { cls: canAlert ? 'ALREADY_DECIDED' : 'RELATED', rule: canAlert ? 'redecide' : 'under-review', matched: m };
    }
    return null;
  }

  function receipt(cls, p, hit, candidates, started) {
    const base = {
      classification: cls,
      alert: ALERTS.has(cls),
      candidates,
      matcherVersion: MATCHER_VERSION,
      latencyMs: +(performance.now() - started).toFixed(3),
    };
    if (!p) return base;
    const d = p.d;
    let evidence;
    let verify;
    if (hit?.rule === 'rejected-option' || hit?.rule === 'rejected-option-out-of-scope') {
      evidence = `Rejected option: ${hit.option.name}${hit.option.reason ? ` (${hit.option.reason})` : ''}`;
      verify = `${d.id} rejected "${hit.option.name}". Check with ${d.owner}, or propose superseding ${d.id}, before starting.`;
    } else if (hit?.rule === 'reverses-chosen') {
      evidence = `Chosen option: ${d.chosen}`;
      verify = `This moves away from "${d.chosen}", which ${d.id} chose. Propose superseding ${d.id} first.`;
    } else if (hit?.rule === 'constraint') {
      evidence = `Constraint: ${hit.constraint}`;
      verify = `${d.id} sets this constraint. Redesign the work to respect it, or ask ${d.owner} to revisit.`;
    } else if (hit?.rule === 'redecide') {
      evidence = `Already decided: ${d.chosen}`;
      verify = `${d.id} already chose "${d.chosen}"${d.date ? ` on ${d.date}` : ''}. Reuse that decision, or propose superseding it.`;
    } else if (hit?.rule === 'under-review') {
      evidence = `${d.id} is under review, so it can't trigger an alert.`;
    }
    const s = sanitize(evidence || d.title);
    return {
      ...base,
      rule: hit?.rule || 'retrieval',
      matched: hit?.matched || [],
      decision: {
        id: d.id, title: sanitize(d.title, 120).text, status: d.status, owner: d.owner,
        date: d.date, chosen: sanitize(d.chosen, 160).text, link: d.source?.url || null,
      },
      evidence: s.text,
      evidenceSuspicious: s.suspicious,
      verify: verify || null,
    };
  }

  function checkChange(text) {
    const started = performance.now();
    const t = analyseTicket(text);
    const top = search(index, t.tokens, RETRIEVAL.topK);
    const candidates = top.map((c) => ({ id: c.id, score: +c.score.toFixed(3) }));

    // Candidates come from BM25, plus any decision whose unique terms the ticket uses.
    const ids = top.map((c) => c.id);
    for (const p of prepared) {
      if (ids.includes(p.d.id)) continue;
      const optionTerms = p.rejected.flatMap((r) => r.anchors).concat(p.chosen.anchors);
      if (optionTerms.some((x) => unique(x) && t.set.has(x))) ids.push(p.d.id);
    }

    let fallback = null;
    for (let rank = 0; rank < ids.length; rank++) {
      const p = byId.get(ids[rank]);
      const hit = classifyAgainst(p, t, rank);
      if (!hit) continue;
      if (hit.cls === 'CONTRADICTS') return receipt('CONTRADICTS', p, hit, candidates, started);
      if (!fallback || (hit.cls === 'ALREADY_DECIDED' && fallback.hit.cls !== 'ALREADY_DECIDED')) fallback = { p, hit };
    }
    if (fallback) return receipt(fallback.hit.cls, fallback.p, fallback.hit, candidates, started);
    // RELATED needs a real topic overlap, not just a stray shared word from the context.
    if (top[0] && top[0].score >= RETRIEVAL.relatedMinScore) {
      const p = byId.get(top[0].id);
      if ([...p.topic].some((x) => t.set.has(x))) return receipt('RELATED', p, null, candidates, started);
    }
    return receipt('NO_MATCH', null, null, candidates, started);
  }

  function searchDecisions(query, k = 5) {
    return search(index, tokenize(query), k).map((r) => {
      const d = byId.get(r.id).d;
      return { id: d.id, title: d.title, status: d.status, chosen: d.chosen, owner: d.owner, date: d.date, score: +r.score.toFixed(3) };
    });
  }

  return { checkChange, searchDecisions, stats: { indexed: prepared.length, version: MATCHER_VERSION } };
}

// Drift signal: has this decision been contradicted often enough to need owner review?
export function driftFor(decisionId, auditEntries, now = Date.now(), windowDays = 30, threshold = 3) {
  const since = now - windowDays * 86400000;
  const count = auditEntries.filter(
    (e) => e.decisionId === decisionId && e.classification === 'CONTRADICTS' && e.at >= since,
  ).length;
  return { count, reviewSuggested: count >= threshold };
}
