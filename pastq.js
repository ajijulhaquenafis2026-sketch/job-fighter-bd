// Past-years job exam question bank (বিগত সালের প্রশ্ন).
// Each item: {cat, subj, src, q, o[4], a, e}. src names a specific
// exam/year only where confidently known; otherwise labelled অনুশীলনী.
// Static requires (not a dynamic loop) so Vercel's file tracing bundles
// every part into the serverless function — dynamic require(p) left the
// live bank empty (total 0) even though the files were in the repo.
let all = [];
for (const part of [
  require('./pastq-bcs-bank'),
  require('./pastq-teacher'),
  require('./pastq-govt'),
  require('./pastq-extra'),
]) all = all.concat(part);
// dedupe by question text, validate shape
const seen = new Set();
all = all.filter(x => x && x.q && Array.isArray(x.o) && x.o.length === 4 &&
  Number.isInteger(x.a) && x.a >= 0 && x.a < 4 && !seen.has(x.q) && seen.add(x.q));
module.exports = all;
