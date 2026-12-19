// One plain-English sentence for an alert, built from the decision's own fields. Shared by the Jira
// panel, the MCP tools and the Rovo action output, so every surface says the same thing.
// Pure: no Forge, no network. Decision text is data and is only quoted, never interpreted.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "2026-08-28" -> "28 Aug 2026"; anything else is returned as given, and empty as ''.
export function niceDate(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m && MONTHS[Number(m[2]) - 1] ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : String(iso || '');
}

// The rejected option named in a receipt's evidence: "Rejected option: X (why)" -> { name, reason }.
export function rejectedOptionOf(evidence) {
  const m = String(evidence || '').match(/^Rejected option: (.+?)(?: \((.*)\))?$/);
  return m ? { name: m[1], reason: m[2] || '' } : null;
}

const strip = (s) => String(s || '').replace(/[.\s]+$/, '');

export function summarize(view, sample = false) {
  const d = view.decision;
  if (!d) return null;
  const what = sample ? 'a sample decision' : 'a team decision';
  const who = sample ? 'the sample decision' : 'the team';
  const on = d.date ? `On ${niceDate(d.date)} ${who} chose` : `${sample ? 'The sample decision' : 'The team'} chose`;
  const owner = d.owner && d.owner !== 'Unknown' ? d.owner : null;
  const ask = owner ? `${owner} made this call, so check with them before starting.` : 'Check with the decision owner before starting.';
  if (view.classification === 'ALREADY_DECIDED') {
    return `This was already decided. ${on} ${strip(d.chosen)}. ${owner ? `Reuse that decision, or check with ${owner} before reopening it.` : 'Reuse that decision, or check with the owner before reopening it.'}`;
  }
  if (view.rule === 'constraint') {
    const rule = strip(String(view.evidence || '').replace(/^Constraint:\s*/, ''));
    return `This work breaks a rule in ${what}. ${d.id} says: ${rule}. ${ask}`;
  }
  if (view.rule === 'reverses-chosen') {
    return `This work moves away from ${what}. ${on} ${strip(d.chosen)}. ${ask}`;
  }
  const opt = rejectedOptionOf(view.evidence);
  const instead = opt ? ` instead of ${opt.name}${opt.reason ? ` (${opt.reason})` : ''}` : '';
  return `This work goes against ${what}. ${on} ${strip(d.chosen)}${instead}. ${ask}`;
}

// UI label for the alert.
export const alertLabel = (classification, sample = false) => (classification === 'ALREADY_DECIDED' ? 'Already decided' : `Goes against a ${sample ? 'sample' : 'team'} decision`);
