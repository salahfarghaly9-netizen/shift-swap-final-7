const express = require('express');
const mongoose = require('mongoose');
const { protect } = require('../middleware/auth');
const { search } = require('../services/icd10Search');

const router = express.Router();

// The bundled list is the WHO ICD-10 (2019) code list, loaded once from a pinned
// public copy and kept in the app's own database. No code is ever generated.
const SOURCE_URL = 'https://raw.githubusercontent.com/fendis0709/icd-10/master/master_icd_x.json';
const SOURCE_LABEL = 'WHO ICD-10 (2019 revision) code list';

let cache = null;
let loading = null;

function collection() {
  return mongoose.connection.db.collection('icd10codes');
}

async function loadList() {
  if (cache) return cache;
  if (loading) return loading;
  loading = (async function () {
    const col = collection();
    let rows = await col.find({}, { projection: { _id: 0, code: 1, en: 1 } }).limit(20000).toArray();
    if (!rows.length) {
      const res = await fetch(SOURCE_URL);
      if (!res.ok) throw new Error('ICD-10 list could not be loaded (' + res.status + ')');
      const raw = await res.json();
      rows = raw
        .map(function (r) { return { code: String(r.kode_icd || '').trim(), en: String(r.nama_icd || '').trim() }; })
        .filter(function (r) { return r.code && r.en; });
      if (!rows.length) throw new Error('ICD-10 list is empty');
      await col.insertMany(rows, { ordered: false });
      await col.createIndex({ code: 1 }).catch(function () {});
    }
    cache = rows;
    return cache;
  })();
  try { return await loading; } finally { loading = null; }
}

router.get('/meta', protect, async function (req, res) {
  try {
    const list = await loadList();
    res.json({ success: true, source: SOURCE_LABEL, codes: list.length, note: 'Codes come from the bundled list; the app never generates a code.' });
  } catch (err) {
    res.status(503).json({ success: false, message: err.message });
  }
});

router.get('/search', protect, async function (req, res) {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.status(400).json({ success: false, message: 'Type a diagnosis or a code.' });
    const list = await loadList();
    const out = search(list, q, req.query.limit);
    res.json({
      success: true,
      query: q,
      mode: out.mode,
      arabicTerms: out.arabicTerms,
      total: out.total,
      results: out.results,
      source: SOURCE_LABEL
    });
  } catch (err) {
    res.status(503).json({ success: false, message: err.message });
  }
});

module.exports = router;
