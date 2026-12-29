// Past-years job exam question bank (বিগত সালের প্রশ্ন).
// Each item: {cat, subj, src, q, o[4], a, e}. src names a specific
// exam/year only where confidently known; otherwise labelled অনুশীলনী.
const parts = ['./pastq-bcs-bank', './pastq-teacher', './pastq-govt','./pastq-extra'];
let all = [];
for (const p of parts) { try { all = all.concat(require(p)); } catch (e) { console.error('pastq part missing', p, e.message); } }
// dedupe by question text, validate shape
const seen = new Set();
all = all.filter(x => x && x.q && Array.isArray(x.o) && x.o.length === 4 &&
  Number.isInteger(x.a) && x.a >= 0 && x.a < 4 && !seen.has(x.q) && seen.add(x.q));
module.exports = all;
