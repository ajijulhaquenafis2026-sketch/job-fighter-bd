// Enlarged model-test question pools (2027-01-01).
//
// Root cause of the repeated-question complaint: the built-in bank had
// only 55 questions per subject, so a student taking 25-question subject
// exams exhausted a subject in about two exams and the no-repeat picker
// then had to recycle the oldest questions. The picker itself was
// correct; the pool was too small.
//
// Each subject pool now merges, deduped by normalized question text
// (globally, so the same question cannot appear under two subjects):
//   1. the original built-in bank (questions.js) — unchanged, so every
//      previously seen question keeps its identity in seenQ history;
//   2. suitable past-years questions (pastq.js) mapped by subject —
//      বাংলা/ইংরেজি/গণিত directly; সাধারণ জ্ঞান, বাংলাদেশ বিষয়াবলি,
//      আন্তর্জাতিক, বিজ্ঞান, কম্পিউটার, মানসিক দক্ষতা into gk.
//      রেলওয়ে/পুলিশ/বিভাগীয় জ্ঞান stay only in the past-years section;
//   3. a large batch of new practice-style questions
//      (questions-new-*.js), answer keys checked at authoring time.
// Static requires only, so Vercel file tracing bundles every part.
const BASE = require('./questions');
const PASTQ = require('./pastq');
const NEW = {
  bangla: require('./questions-new-bangla')
    .concat(require('./questions-new-bangla2'), require('./questions-new-bangla3'), require('./questions-new-bangla4')),
  english: require('./questions-new-english')
    .concat(require('./questions-new-english2'), require('./questions-new-english3'), require('./questions-new-english4')),
  gk: require('./questions-new-gk')
    .concat(require('./questions-new-gk2'), require('./questions-new-gk3')),
  math: require('./questions-new-math')
    .concat(require('./questions-new-math2'), require('./questions-new-math3')),
};

const PASTQ_SUBJECT = {
  'বাংলা': 'bangla',
  'ইংরেজি': 'english',
  'গণিত': 'math',
  'সাধারণ জ্ঞান': 'gk',
  'বাংলাদেশ বিষয়াবলি': 'gk',
  'আন্তর্জাতিক': 'gk',
  'বিজ্ঞান': 'gk',
  'কম্পিউটার': 'gk',
  'মানসিক দক্ষতা': 'gk',
};

// Normalized identity: case/punctuation/space-insensitive, so the same
// question reworded only in punctuation still counts as the same.
const norm = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

const valid = q => q && typeof q.q === 'string' && q.q.trim() &&
  Array.isArray(q.o) && q.o.length === 4 && q.o.every(x => String(x).trim()) &&
  new Set(q.o.map(x => String(x).trim().toLowerCase())).size === 4 &&
  Number.isInteger(q.a) && q.a >= 0 && q.a < 4 && !!q.e;

const pools = { bangla: [], english: [], gk: [], math: [] };
const seenTexts = new Set();
function add(subj, q) {
  if (!valid(q)) return;
  const k = norm(q.q);
  if (!k || seenTexts.has(k)) return;
  seenTexts.add(k);
  pools[subj].push(q);
}

for (const subj of Object.keys(pools))
  for (const q of BASE[subj] || []) add(subj, q);
for (const x of PASTQ) {
  const subj = PASTQ_SUBJECT[x.subj];
  if (subj) add(subj, { q: x.q, o: x.o, a: x.a, e: x.e, src: x.src });
}
for (const subj of Object.keys(pools))
  for (const row of NEW[subj] || [])
    add(subj, { q: row[0], o: row[1], a: row[2], e: row[3] });

module.exports = pools;
