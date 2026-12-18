// All tunable knobs live here. Change them only with `npm run eval` open,
// and only to fix dev-set errors. Never tune against eval/holdout.json.

export const MATCHER_VERSION = '0.1.2';

// Multi-word phrases collapsed to one token before tokenising.
// Longest first. Kept small and generic on purpose.
export const PHRASES = [
  ['without explicit consent', ' noconsent '],
  ['without asking', ' noconsent '],
  ['speech-to-text', ' transcription '],
  ['speech to text', ' transcription '],
  ['speech recognition', ' transcription '],
  ['text-to-speech', ' tts '],
  ['text to speech', ' tts '],
  ['on our own server', ' selfhost '],
  ['self-hosted', ' selfhost '],
  ['self hosted', ' selfhost '],
  ['self-host', ' selfhost '],
  ['on-prem', ' selfhost '],
  ['fine-tuning', ' finetune '],
  ['fine-tune', ' finetune '],
  ['fine tuning', ' finetune '],
  ['fine tune', ' finetune '],
  ['in-memory', ' inmemory '],
  ['in memory', ' inmemory '],
  ['long-lived', ' longlived '],
  ['long lived', ' longlived '],
  ['pull requests', ' pr '],
  ['pull request', ' pr '],
  ['magic links', ' magiclink '],
  ['magic link', ' magiclink '],
  ['google oauth', ' googleoauth '],
  ['sign-in', ' auth '],
  ['sign in', ' auth '],
  ['sign-up', ' auth '],
  ['sign up', ' auth '],
  ['next.js', ' nextjs '],
  ['elk stack', ' elk '],
  ['amazon polly', ' polly '],
  ['web app', ' webapp '],
];

// Single-token synonyms, applied after stemming.
export const SYNONYMS = {
  postgres: 'postgresql', pg: 'postgresql',
  db: 'database',
  mongo: 'mongodb',
  stt: 'transcription', transcrib: 'transcription', transcribe: 'transcription',
  master: 'main',
  login: 'auth', authentication: 'auth', signin: 'auth', signup: 'auth',
  summarisation: 'summary', summarization: 'summary', summari: 'summary', summaris: 'summary', summariz: 'summary',
  nuxt: 'vue',
  cach: 'cache', caching: 'cache',
  elasticsearch: 'elk', kibana: 'elk', logstash: 'elk',
  directly: 'direct',
  recording: 'record',
};

// Tokens that imply a broader concept (hypernyms) for constraint checks.
export const HYPERNYMS = {
  postgresql: ['database'], mongodb: ['database'], firestore: ['database'],
  table: ['database'], sql: ['database'],
};

export const STOPWORDS = new Set((
  'a an the and or of to in on for with by from at as is are be was were it its this that ' +
  'we our us you your they their i my me so do does did not no than then into over under ' +
  'via per all any each every can could should would will just only also more most less ' +
  'up down out about after before when while if else new old one two'
).split(' '));

// Words too generic to identify an option or constraint on their own.
export const GENERIC = new Set((
  'use using store keep add make build run user users data system service app own custom ' +
  'support allow team page time thing way able need want get set'
).split(' '));

// Ticket phrasing cues.
export const CUES = {
  // A mention without a proposal: documentation, history, explanation.
  mention: [/\bwhy we rejected\b/, /\bexplain/, /\bdocument/, /\badr\b/, /\bblog\b/, /\bwrite[- ]?up\b/, /\bpostmortem\b/],
  // Re-opening a decision.
  redecide: [/\bevaluat/, /\bcompare\b/, /\bcomparison\b/, /\bresearch\b/, /\bdecide\b/, /\bchoose\b/, /\bpick\b/, /\bspike\b/, /\binvestigate\b/, /\bwhich\b/, /\balternative/, /\bbenchmark/, /\bshortlist/, /\bbake-?off\b/],
  // Moving away from something.
  away: [/\bmigrate (off|away from)\b/, /\bmove (off|away from)\b/, /\bremove\b/, /\bdeprecate/, /\bdrop\b/, /\bstop using\b/, /\bavoid\b/, /\bsunset\b/, /\brip out\b/],
  // Proposing to adopt or do something.
  toward: [/\bswitch\b/, /\bmigrate\b/, /\bmove\b/, /\bport\b/, /\brewrite\b/, /\badopt/, /\bintroduce\b/, /\buse\b/, /\busing\b/, /\badd\b/, /\bimplement/, /\bintegrate\b/, /\bset up\b/, /\bsetup\b/, /\bstand up\b/, /\bselfhost\b/, /\brun\b/, /\benable\b/, /\ballow\b/, /\bstore\b/, /\bkeep\b/, /\bretain\b/, /\bbring back\b/, /\btry\b/, /\bswap\b/, /\bbuild\b/, /\bcreate\b/, /\brecord\b/, /\bgenerate\b/, /\blog\b/, /\bfinetune\b/, /\bpush\b/],
};

// Retrieval weights: how many times each field is repeated in the BM25 document.
export const FIELD_WEIGHTS = { title: 3, component: 2, scope: 2, aliases: 3, chosen: 2, rejected: 2, constraints: 1, context: 1 };

export const BM25 = { k1: 1.2, b: 0.75 };
export const RETRIEVAL = { topK: 3, relatedMinScore: 2.0 };

// Constraint match: fraction of the constraint's anchor terms the ticket must contain.
export const CONSTRAINT_MIN_FRACTION = 0.66;

// Drift signal: alert count over this window marks a decision for owner review.
export const DRIFT = { windowDays: 30, threshold: 3 };
