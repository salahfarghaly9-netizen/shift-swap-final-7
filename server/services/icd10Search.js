// ICD-10 lookup: ranking over the bundled WHO ICD-10 code list.
// Codes and English descriptions always come from the bundled list; nothing here invents a code.
const arabicIndex = require('../data/icd10Arabic');

const AR_DIACRITICS = /[\u064B-\u0652\u0670\u0640]/g;

const englishSynonyms = {
  'dm': ['diabetes mellitus'],
  't1dm': ['insulin-dependent diabetes mellitus'],
  't2dm': ['non-insulin-dependent diabetes mellitus'],
  'htn': ['hypertension'],
  'uti': ['urinary tract infection'],
  'uri': ['upper respiratory infection'],
  'mi': ['myocardial infarction'],
  'ckd': ['chronic kidney disease'],
  'copd': ['chronic obstructive pulmonary disease'],
  'gord': ['gastro-oesophageal reflux disease'],
  'gerd': ['gastro-oesophageal reflux disease'],
  'af': ['atrial fibrillation'],
  'cva': ['cerebral infarction'],
  'dvt': ['deep phlebothrombosis'],
  'pe': ['pulmonary embolism']
};

function normalizeArabic(s) {
  return String(s || '')
    .replace(AR_DIACRITICS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0621-\u064A0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeEnglish(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const arabicTerms = Object.keys(arabicIndex).map(function (term) {
  return { term: term, norm: normalizeArabic(term), words: arabicIndex[term] };
});

function isArabic(s) { return /[\u0600-\u06FF]/.test(String(s || '')); }
function looksLikeCode(s) { return /^[A-Za-z]\d{2}(\.[0-9A-Za-z]{1,2})?$/.test(String(s || '').trim()); }

function expandArabic(query) {
  const norm = normalizeArabic(query);
  const words = norm.split(' ').filter(Boolean);
  const hits = [];
  arabicTerms.forEach(function (entry) {
    if (!entry.norm) return;
    const hit = entry.norm === norm || words.indexOf(entry.norm) >= 0 ||
      (norm.length > 3 && norm.indexOf(entry.norm) >= 0);
    if (hit) hits.push(entry);
  });
  hits.sort(function (a, b) { return b.norm.length - a.norm.length; });
  return hits;
}

function phraseScore(desc, words, phrase) {
  let score = 0;
  let matched = 0;
  words.forEach(function (t) {
    if (!t) return;
    let best = 0;
    const parts = desc.split(' ');
    for (let i = 0; i < parts.length; i++) {
      const w = parts[i];
      if (w === t) { best = Math.max(best, 5); break; }
      if (w.indexOf(t) === 0) best = Math.max(best, 3);
      else if (t.length > 3 && w.indexOf(t) > 0) best = Math.max(best, 2);
    }
    if (best > 0) matched++;
    score += best;
  });
  if (matched === 0) return 0;
  if (matched === words.length) score += 6; else score = score * 0.35;
  if (phrase && desc.indexOf(phrase) === 0) score += 4;
  else if (phrase && phrase.indexOf(' ') > 0 && desc.indexOf(phrase) > 0) score += 3;
  return score;
}

function scoreEntry(entry, groups) {
  const desc = normalizeEnglish(entry.en);
  let best = 0;
  groups.forEach(function (g) {
    const s = phraseScore(desc, g.words, g.phrase);
    if (s > best) best = s;
  });
  if (best === 0) return 0;
  const wordCount = desc.split(' ').filter(Boolean).length;
  best -= wordCount * 0.4;
  if (/^[A-Z]\d\d$/.test(entry.code)) best += 5;
  return best;
}

function groupOf(phrase) {
  const norm = normalizeEnglish(phrase);
  return { phrase: norm, words: norm.split(' ').filter(Boolean) };
}

function search(list, query, limit) {
  const q = String(query || '').trim();
  const max = Math.min(Math.max(Number(limit) || 20, 1), 50);
  if (!q) return { results: [], total: 0, mode: 'empty', arabicTerms: [] };

  if (looksLikeCode(q)) {
    const codeQuery = q.toUpperCase();
    const results = list
      .filter(function (e) { return e.code.toUpperCase().indexOf(codeQuery) === 0; })
      .sort(function (a, b) { return a.code.length - b.code.length || a.code.localeCompare(b.code); })
      .slice(0, max)
      .map(function (r) { return { code: r.code, en: r.en }; });
    return { results: results, total: results.length, mode: 'code', arabicTerms: [] };
  }

  const groups = [];
  const codeBoosts = [];
  let arabicHits = [];
  let mode = 'english';

  if (isArabic(q)) {
    mode = 'arabic';
    arabicHits = expandArabic(q);
    groups.push(groupOf(q));
    arabicHits.forEach(function (h) {
      h.words.forEach(function (w) {
        if (String(w).charAt(0) === '#') codeBoosts.push(String(w).slice(1).toUpperCase());
        else groups.push(groupOf(w));
      });
    });
  } else {
    const normQ = normalizeEnglish(q);
    groups.push(groupOf(normQ));
    const padded = ' ' + normQ + ' ';
    const words = normQ.split(' ');
    Object.keys(englishSynonyms).forEach(function (k) {
      const hit = k.indexOf(' ') > 0 ? padded.indexOf(' ' + k + ' ') >= 0 : words.indexOf(k) >= 0;
      if (hit) englishSynonyms[k].forEach(function (w) { groups.push(groupOf(w)); });
    });
    if (/\btype\s*2\b/.test(normQ) && normQ.indexOf('diabet') >= 0) groups.push(groupOf('non-insulin-dependent diabetes mellitus'));
    if (/\btype\s*1\b/.test(normQ) && normQ.indexOf('diabet') >= 0) groups.push(groupOf('insulin-dependent diabetes mellitus'));
  }

  const scored = [];
  list.forEach(function (e) {
    let s = scoreEntry(e, groups);
    if (s > 0) {
      for (let b = 0; b < codeBoosts.length; b++) {
        if (e.code.toUpperCase().indexOf(codeBoosts[b]) === 0) { s += 14; break; }
      }
      scored.push({ code: e.code, en: e.en, score: s });
    }
  });
  scored.sort(function (a, b) { return b.score - a.score || a.code.length - b.code.length || a.code.localeCompare(b.code); });
  return {
    results: scored.slice(0, max).map(function (r) { return { code: r.code, en: r.en }; }),
    total: scored.length,
    mode: mode,
    arabicTerms: arabicHits.map(function (h) { return h.term; })
  };
}

module.exports = { search: search, normalizeArabic: normalizeArabic, normalizeEnglish: normalizeEnglish };
