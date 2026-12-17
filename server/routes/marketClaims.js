/* Partial claims on a market offer, with negotiation.

   A colleague can ask for part of an open offer - two hours out of eight - and say
   what they give back. The poster accepts, declines, or counters with different
   hours; the other side answers. The whole thread is kept on the claim. When both
   agree they confirm exactly like a normal market swap, and only the claimed slice
   moves on the roster; the rest of the offer stays open for someone else. */
const express = require('express');
const mongoose = require('mongoose');
const Offer = require('../models/MarketOffer');
const Claim = require('../models/MarketClaim');
const Shift = require('../models/Shift');
const User = require('../models/User');
const Swap = require('../models/SwapRequest');
const Audit = require('../models/ScheduleAudit');
const { protect, managerOnly } = require('../middleware/auth');
const { LEAVE_TYPES, offerBlockReason, assertCanTake } = require('../services/dayRules');
const { cairoStart, notify } = require('../services/notificationService');

const router = express.Router();
router.use(protect);

const MAX_ROUNDS = 6;
const TARGET = 43;

function range(s) { const day = new Date(s.date).getTime(); const min = t => { const [h, m] = String(t).split(':').map(Number); return (h * 60 + m) * 60000; }; const a = day + min(s.startTime); let b = day + min(s.endTime); if (b <= a) b += 86400000; return [a, b]; }
function wall(v) { if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:00$/.test(v)) throw new Error('Times must be on the hour, for example 2026-12-21T10:00.'); const n = Date.parse(v + 'Z'); if (!Number.isFinite(n)) throw new Error('Invalid date/time.'); return n; }
function week(n) { const d = new Date(n); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return +d; }
function hoursInWeek(r, w) { return Math.max(0, Math.min(r[1], w + 7 * 86400000) - Math.max(r[0], w)) / 3600000; }
function hh(n) { return Math.round(n * 10) / 10; }
function piece(start, end, s) { const d = new Date(start); return { user: s.user, date: d.toISOString().slice(0, 10), startTime: d.toISOString().slice(11, 16), endTime: new Date(end).toISOString().slice(11, 16), department: s.department, type: s.type, workMode: s.workMode, importBatch: s.importBatch, notes: s.notes, status: 'Confirmed' }; }
function who(id, users) { return (users.find(u => String(u._id) === String(id)) || {}).name || 'Your colleague'; }

/* What each side's week looks like before and after this exact claim. */
async function impact(claim, session) {
  const offer = await Offer.findById(claim.offer).session(session || null).lean();
  if (!offer) return null;
  const ownerShifts = await Shift.find({ user: claim.owner, type: { $nin: LEAVE_TYPES } }).session(session || null).lean();
  const claimShifts = await Shift.find({ user: claim.claimant, type: { $nin: LEAVE_TYPES } }).session(session || null).lean();
  const takeH = (claim.takeEnd - claim.takeStart) / 3600000;
  const giveH = (claim.giveEnd - claim.giveStart) / 3600000;
  const out = [];
  for (const [userId, shifts, give, take, at] of [
    [claim.owner, ownerShifts, takeH, giveH, claim.takeStart],
    [claim.claimant, claimShifts, giveH, takeH, claim.giveStart]
  ]) {
    const w = week(at);
    const before = shifts.reduce((n, s) => n + hoursInWeek(range(s), w), 0);
    const after = before - give + take;
    out.push({ user: String(userId), weekStart: new Date(w).toISOString().slice(0, 10), before: hh(before), after: hh(after), under43: after < TARGET });
  }
  return out;
}

function shape(c, users) {
  return {
    id: String(c._id), offer: String(c.offer), owner: who(c.owner, users), claimant: who(c.claimant, users),
    isOwner: null, status: c.status, turn: c.turn, rounds: c.rounds, note: c.note || '',
    take: { start: c.takeStart, end: c.takeEnd, hours: hh((c.takeEnd - c.takeStart) / 3600000) },
    give: { start: c.giveStart, end: c.giveEnd, hours: hh((c.giveEnd - c.giveStart) / 3600000) },
    confirmations: (c.confirmations || []).map(String),
    history: (c.history || []).map(h => ({ at: h.at, by: who(h.by, users), action: h.action, takeStart: h.takeStart, takeEnd: h.takeEnd, giveStart: h.giveStart, giveEnd: h.giveEnd, note: h.note || '' })),
    createdAt: c.createdAt
  };
}

async function usersFor(claims) {
  const ids = new Set();
  for (const c of claims) { ids.add(String(c.owner)); ids.add(String(c.claimant)); (c.history || []).forEach(h => h.by && ids.add(String(h.by))); }
  return User.find({ _id: { $in: [...ids] } }).select('name').lean();
}


/* One person cannot hold two shifts at the same time. Before a claim is sent or
   answered, check that the hours each side receives do not land on hours that side
   still works after the slice moves. Without this the database refuses the final
   confirm with a raw duplicate-key error, long after the mistake was made. */
const hitWindow = (a, b) => a[0] < b[1] && b[0] < a[1];
async function dayRanges(userId, dateStr, excludeIds, session) {
  const list = await Shift.find({ user: userId, date: new Date(dateStr + 'T00:00:00Z'), _id: { $nin: excludeIds || [] } }).session(session || null).lean();
  return list.map(range);
}
async function fitProblem(offer, claimantShiftId, takeStart, takeEnd, giveStart, giveEnd, session) {
  const os = await Shift.findById(offer.shift).session(session || null).lean();
  const cs = await Shift.findById(claimantShiftId).session(session || null).lean();
  if (!os || !cs) return 'One of the shifts is gone.';
  const [oStart, oEnd] = range(os);
  const [cStart, cEnd] = range(cs);
  const keptOwner = [];
  if (oStart < takeStart) keptOwner.push([oStart, takeStart]);
  if (takeEnd < oEnd) keptOwner.push([takeEnd, oEnd]);
  const keptClaimant = [];
  if (cStart < giveStart) keptClaimant.push([cStart, giveStart]);
  if (giveEnd < cEnd) keptClaimant.push([giveEnd, cEnd]);
  const ownerDays = [...new Set([dstr(giveStart)])];
  const claimantDays = [...new Set([dstr(takeStart)])];
  const ownerOther = await dayRanges(offer.owner, ownerDays[0], [os._id], session);
  const claimantOther = await dayRanges(reqUserOf(claimantShiftId, cs), claimantDays[0], [cs._id], session);
  const ownerClash = keptOwner.some(r => hitWindow(r, [giveStart, giveEnd])) || ownerOther.some(r => hitWindow(r, [giveStart, giveEnd]));
  if (ownerClash) return 'The hours given back, ' + hhmm(giveStart) + '-' + hhmm(giveEnd) + ', land on hours the other person already works. Choose hours that fit around their shift.';
  const claimantClash = keptClaimant.some(r => hitWindow(r, [takeStart, takeEnd])) || claimantOther.some(r => hitWindow(r, [takeStart, takeEnd]));
  if (claimantClash) return 'The hours you take, ' + hhmm(takeStart) + '-' + hhmm(takeEnd) + ', overlap the rest of your own shift. Pick hours that fit around it.';
  return null;
}
function reqUserOf(_id, shift) { return shift.user; }

/* ---- read ---- */
router.get('/offer/:offerId', async (req, res, next) => {
  try {
    const offer = await Offer.findById(req.params.offerId).lean();
    if (!offer) return res.status(404).json({ success: false, message: 'Offer not found.' });
    const claims = await Claim.find({ offer: offer._id, status: { $nin: ['Withdrawn'] } }).sort({ createdAt: 1 }).lean();
    const users = await usersFor(claims);
    const me = String(req.user._id);
    res.json({
      success: true,
      claims: claims.map(c => ({ ...shape(c, users), isOwner: String(c.owner) === me, mine: String(c.claimant) === me })),
      offer: { id: String(offer._id), start: offer.start, end: offer.end, hours: hh((offer.end - offer.start) / 3600000), status: offer.status, owner: String(offer.owner) }
    });
  } catch (e) { next(e); }
});

router.get('/mine', async (req, res, next) => {
  try {
    const me = String(req.user._id);
    const claims = await Claim.find({ $or: [{ owner: me }, { claimant: me }], status: { $nin: ['Withdrawn', 'Declined'] } }).sort({ updatedAt: -1 }).limit(40).lean();
    const users = await usersFor(claims);
    const withImpact = [];
    for (const c of claims) {
      const offer = await Offer.findById(c.offer).lean();
      const cs = await Shift.findById(c.claimantShift).lean();
      const bounds = offer && cs ? { offerStart: offer.start, offerEnd: offer.end, shiftStart: range(cs)[0], shiftEnd: range(cs)[1] } : null;
      withImpact.push({ ...shape(c, users), isOwner: String(c.owner) === me, mine: String(c.claimant) === me, impact: await impact(c), bounds });
    }
    res.json({ success: true, claims: withImpact });
  } catch (e) { next(e); }
});

/* Preview both sides' weeks before anything is sent. */
router.get('/preview', async (req, res, next) => {
  try {
    const offer = await Offer.findById(req.query.offerId).lean();
    if (!offer) return res.status(404).json({ success: false, message: 'Offer not found.' });
    const ts = wall(req.query.takeStart), te = wall(req.query.takeEnd), gs = wall(req.query.giveStart), ge = wall(req.query.giveEnd);
    if (te <= ts || ge <= gs) return res.status(400).json({ success: false, message: 'Each period needs a "to" after its "from".' });
    const fake = { offer: offer._id, owner: offer.owner, claimant: req.user._id, takeStart: ts, takeEnd: te, giveStart: gs, giveEnd: ge };
    const users = await User.find({ _id: { $in: [offer.owner, req.user._id] } }).select('name').lean();
    const rows = await impact(fake);
    res.json({ success: true, impact: rows.map(r => ({ ...r, name: who(r.user, users) })), offerHours: hh((offer.end - offer.start) / 3600000), takeHours: hh((te - ts) / 3600000), giveHours: hh((ge - gs) / 3600000) });
  } catch (e) { res.status(409).json({ success: false, message: e.message }); }
});

/* ---- create ---- */
router.post('/', async (req, res, next) => {
  try {
    const { offerId, takeStart, takeEnd, giveStart, giveEnd, claimantShiftId, note } = req.body;
    const offer = await Offer.findById(offerId);
    if (!offer || offer.status !== 'Open') return res.status(409).json({ success: false, message: 'That offer is not open any more.' });
    if (String(offer.owner) === String(req.user._id)) return res.status(400).json({ success: false, message: 'That is your own offer.' });
    if (String(offer.department).toLowerCase() !== String(req.user.department).toLowerCase()) return res.status(403).json({ success: false, message: 'That offer is in another department.' });
    const shift = await Shift.findOne({ _id: claimantShiftId, user: req.user._id, status: 'Confirmed' });
    if (!shift) return res.status(400).json({ success: false, message: 'Choose one of your own confirmed shifts to give hours from.' });
    const block = offerBlockReason(shift.type); if (block) return res.status(400).json({ success: false, message: block });

    const ts = wall(takeStart), te = wall(takeEnd), gs = wall(giveStart), ge = wall(giveEnd);
    if (te <= ts) return res.status(400).json({ success: false, message: 'The hours you want: "to" must be after "from".' });
    if (ge <= gs) return res.status(400).json({ success: false, message: 'The hours you give: "to" must be after "from".' });
    if (ts < offer.start || te > offer.end) return res.status(400).json({ success: false, message: 'Choose hours inside the offer: ' + new Date(offer.start).toISOString().slice(11, 16) + '-' + new Date(offer.end).toISOString().slice(11, 16) + '.' });
    const [rs, re] = range(shift);
    if (gs < rs || ge > re) return res.status(400).json({ success: false, message: 'The hours you give must sit inside the shift you picked.' });
    if (ts <= Date.now() || gs <= Date.now()) return res.status(400).json({ success: false, message: 'Both periods must be in the future.' });
    if (await Claim.exists({ offer: offer._id, claimant: req.user._id, status: { $in: ['Proposed', 'Countered', 'Agreed'] } })) return res.status(409).json({ success: false, message: 'You already have an open claim on this offer.' });
    const fit = await fitProblem(offer, shift._id, ts, te, gs, ge, null);
    if (fit) return res.status(400).json({ success: false, message: fit });
    await assertCanTake(offer.owner, gs, ge, null, 'The offer owner');
    await assertCanTake(req.user._id, ts, te, null, 'You');

    const claim = await Claim.create({
      offer: offer._id, owner: offer.owner, claimant: req.user._id, claimantShift: shift._id,
      department: offer.department, takeStart: ts, takeEnd: te, giveStart: gs, giveEnd: ge,
      note: String(note || '').slice(0, 300), turn: 'owner',
      history: [{ at: new Date(), by: req.user._id, action: 'proposed', takeStart: ts, takeEnd: te, giveStart: gs, giveEnd: ge, note: String(note || '').slice(0, 300) }]
    });
    const me = await User.findById(req.user._id).select('name').lean();
    await notify(claim.owner, 'market_claim', 'Someone wants part of your offer',
      me.name + ' asked for ' + hh((te - ts) / 3600000) + ' h of your offer and gives ' + hh((ge - gs) / 3600000) + ' h back. Open the Swap page to accept, decline, or counter.',
      null, null, null, null, String(offer._id));
    res.status(201).json({ success: true, claim: shape(claim.toObject(), await usersFor([claim])) });
  } catch (e) { res.status(409).json({ success: false, message: e.message }); }
});

/* ---- negotiate ---- */
function mine(c, user) { return String(c.owner) === String(user._id) || String(c.claimant) === String(user._id); }

router.post('/:id/counter', async (req, res, next) => {
  try {
    const c = await Claim.findById(req.params.id);
    if (!c || !mine(c, req.user)) return res.status(404).json({ success: false, message: 'Claim not found.' });
    if (!['Proposed', 'Countered'].includes(c.status)) return res.status(409).json({ success: false, message: 'This claim is already settled.' });
    const meIsOwner = String(c.owner) === String(req.user._id);
    if ((c.turn === 'owner') !== meIsOwner) return res.status(409).json({ success: false, message: 'It is the other side’s turn to answer.' });
    if (c.rounds >= MAX_ROUNDS) return res.status(409).json({ success: false, message: 'You have gone back and forth ' + MAX_ROUNDS + ' times. Accept or decline now.' });

    const ts = wall(req.body.takeStart), te = wall(req.body.takeEnd), gs = wall(req.body.giveStart), ge = wall(req.body.giveEnd);
    if (te <= ts || ge <= gs) return res.status(400).json({ success: false, message: 'Each period needs a "to" after its "from".' });
    const offer = await Offer.findById(c.offer).lean();
    if (!offer) return res.status(409).json({ success: false, message: 'The offer is gone.' });
    if (ts < offer.start || te > offer.end) return res.status(400).json({ success: false, message: 'The hours must stay inside the offer.' });
    const shift = await Shift.findById(c.claimantShift).lean();
    if (!shift) return res.status(409).json({ success: false, message: 'The shift offered in return is gone.' });
    const [rs, re] = range(shift);
    if (gs < rs || ge > re) return res.status(400).json({ success: false, message: 'The hours given must stay inside that shift.' });
    const fitC = await fitProblem(offer, c.claimantShift, ts, te, gs, ge, null);
    if (fitC) return res.status(400).json({ success: false, message: fitC });

    c.takeStart = ts; c.takeEnd = te; c.giveStart = gs; c.giveEnd = ge;
    c.status = 'Countered'; c.turn = meIsOwner ? 'claimant' : 'owner'; c.rounds += 1;
    c.note = String(req.body.note || '').slice(0, 300);
    c.history.push({ at: new Date(), by: req.user._id, action: 'countered', takeStart: ts, takeEnd: te, giveStart: gs, giveEnd: ge, note: c.note });
    await c.save();
    const other = meIsOwner ? c.claimant : c.owner;
    await notify(other, 'market_claim', 'A counter-offer on the swap',
      (await User.findById(req.user._id).select('name').lean()).name + ' countered: ' + hh((te - ts) / 3600000) + ' h for you, ' + hh((ge - gs) / 3600000) + ' h back. Open the Swap page to answer.',
      null, null, null, null, String(c.offer));
    res.json({ success: true, claim: shape(c.toObject(), await usersFor([c])) });
  } catch (e) { res.status(409).json({ success: false, message: e.message }); }
});

router.post('/:id/accept', async (req, res, next) => {
  try {
    const c = await Claim.findById(req.params.id);
    if (!c || !mine(c, req.user)) return res.status(404).json({ success: false, message: 'Claim not found.' });
    if (!['Proposed', 'Countered'].includes(c.status)) return res.status(409).json({ success: false, message: 'This claim is already settled.' });
    const meIsOwner = String(c.owner) === String(req.user._id);
    if ((c.turn === 'owner') !== meIsOwner) return res.status(409).json({ success: false, message: 'It is the other side’s turn to answer.' });
    const offer = await Offer.findById(c.offer).lean();
    const os = offer && await Shift.findById(offer.shift).lean();
    const cs = await Shift.findById(c.claimantShift).lean();
    if (!offer || !os || !cs) return res.status(409).json({ success: false, message: 'One of the shifts is gone.' });
    const fitA = await fitProblem(offer, c.claimantShift, c.takeStart, c.takeEnd, c.giveStart, c.giveEnd, null);
    if (fitA) return res.status(409).json({ success: false, message: fitA + ' Start the claim again with hours that fit.' });
    c.status = 'Agreed'; c.turn = meIsOwner ? 'claimant' : 'owner'; c.rounds += 1;
    c.snapshot = { offer: { start: offer.start, end: offer.end }, ownerShift: { id: String(os._id), updatedAt: os.updatedAt }, claimantShift: { id: String(cs._id), updatedAt: cs.updatedAt } };
    c.history.push({ at: new Date(), by: req.user._id, action: 'accepted', takeStart: c.takeStart, takeEnd: c.takeEnd, giveStart: c.giveStart, giveEnd: c.giveEnd });
    await c.save();
    const other = meIsOwner ? c.claimant : c.owner;
    await notify(other, 'market_claim', 'Agreed - confirm the exchange',
      'Both of you agree on ' + hh((c.takeEnd - c.takeStart) / 3600000) + ' h and ' + hh((c.giveEnd - c.giveStart) / 3600000) + ' h back. Open the Swap page and confirm to move the shifts.',
      null, null, null, null, String(c.offer));
    res.json({ success: true, claim: shape(c.toObject(), await usersFor([c])), impact: await impact(c) });
  } catch (e) { res.status(409).json({ success: false, message: e.message }); }
});

router.post('/:id/decline', async (req, res, next) => {
  try {
    const c = await Claim.findById(req.params.id);
    if (!c || !mine(c, req.user)) return res.status(404).json({ success: false, message: 'Claim not found.' });
    if (['Completed', 'Declined', 'Withdrawn'].includes(c.status)) return res.status(409).json({ success: false, message: 'Already closed.' });
    const meIsOwner = String(c.owner) === String(req.user._id);
    c.status = 'Declined';
    c.history.push({ at: new Date(), by: req.user._id, action: 'declined', takeStart: c.takeStart, takeEnd: c.takeEnd, giveStart: c.giveStart, giveEnd: c.giveEnd, note: String(req.body && req.body.note || '').slice(0, 300) });
    await c.save();
    await notify(meIsOwner ? c.claimant : c.owner, 'market_claim', 'Claim declined', 'The other side declined this claim. The offer stays as it is.', null, null, null, null, String(c.offer));
    res.json({ success: true });
  } catch (e) { res.status(409).json({ success: false, message: e.message }); }
});

router.post('/:id/withdraw', async (req, res, next) => {
  try {
    const c = await Claim.findById(req.params.id);
    if (!c || String(c.claimant) !== String(req.user._id)) return res.status(404).json({ success: false, message: 'Claim not found.' });
    if (['Completed', 'Withdrawn'].includes(c.status)) return res.status(409).json({ success: false, message: 'Already closed.' });
    c.status = 'Withdrawn';
    c.history.push({ at: new Date(), by: req.user._id, action: 'withdrawn', takeStart: c.takeStart, takeEnd: c.takeEnd, giveStart: c.giveStart, giveEnd: c.giveEnd });
    await c.save();
    res.json({ success: true });
  } catch (e) { res.status(409).json({ success: false, message: e.message }); }
});

/* ---- confirm and move the slice ---- */
async function splitMove(s, sliceStart, sliceEnd, toUser, session) {
  const [start, end] = range(s);
  const pieces = [];
  if (start < sliceStart) pieces.push(piece(start, sliceStart, s));
  pieces.push({ ...piece(sliceStart, sliceEnd, s), user: toUser });
  if (sliceEnd < end) pieces.push(piece(sliceEnd, end, s));
  await Shift.deleteOne({ _id: s._id }).session(session);
  return Shift.insertMany(pieces, { session });
}

router.post('/:id/confirm', async (req, res, next) => {
  const session = await mongoose.startSession();
  let done = false, ids = null;
  try {
    await session.withTransaction(async () => {
      const c = await Claim.findOne({ _id: req.params.id, status: 'Agreed' }).session(session);
      if (!c || !mine(c, req.user)) throw new Error('Nothing to confirm on this claim.');
      if ((c.confirmations || []).some(x => String(x) === String(req.user._id))) throw new Error('You already confirmed.');
      const offer = await Offer.findById(c.offer).session(session);
      const os = offer && await Shift.findById(offer.shift).session(session);
      const cs = await Shift.findById(c.claimantShift).session(session);
      if (!offer || !os || !cs) throw new Error('One of the shifts is gone.');
      if (+os.updatedAt !== +new Date(c.snapshot.ownerShift.updatedAt) || +cs.updatedAt !== +new Date(c.snapshot.claimantShift.updatedAt)) throw new Error('A shift changed since you agreed. Start the claim again.');
      if (cairoStart(os) <= new Date() || cairoStart(cs) <= new Date()) throw new Error('One of the shifts has already started.');
      if (offer.status !== 'Open' && offer.status !== 'Matched') throw new Error('The offer is no longer open.');
      const block = offerBlockReason(os.type) || offerBlockReason(cs.type);
      if (block) throw new Error(block);

      c.confirmations = c.confirmations || [];
      c.confirmations.push(req.user._id);
      const both = c.confirmations.some(x => String(x) === String(c.owner)) && c.confirmations.some(x => String(x) === String(c.claimant));
      if (!both) { await c.save({ session }); return; }

      /* both confirmed: move only the claimed slice on each side */
      const ownerPieces = await splitMove(os, c.takeStart, c.takeEnd, c.claimant, session);
      const claimPieces = await splitMove(cs, c.giveStart, c.giveEnd, c.owner, session);
      ids = { ownerPieces: ownerPieces.map(p => String(p._id)), claimPieces: claimPieces.map(p => String(p._id)) };

      /* the rest of the offer stays open and matchable */
      const rest = [];
      if (offer.start < c.takeStart) rest.push([offer.start, c.takeStart]);
      if (c.takeEnd < offer.end) rest.push([c.takeEnd, offer.end]);
      const pickPiece = (a, b) => ownerPieces.find(p => { const [ps, pe] = range(p); return ps <= a && b <= pe; });
      if (!rest.length) {
        offer.status = 'Approved'; offer.reviewedAt = new Date(); offer.partner = null; offer.confirmations = [];
        await offer.save({ session });
      } else {
        const [first, ...others] = rest;
        const p0 = pickPiece(first[0], first[1]);
        offer.start = first[0]; offer.end = first[1];
        offer.partner = null; offer.confirmations = [];
        if (p0) { offer.shift = p0._id; offer.snapshot = p0.toObject(); }
        await offer.save({ session });
        for (const [a, b] of others) {
          const p = pickPiece(a, b);
          if (!p) continue;
          await Offer.create([{ autoConsent: offer.autoConsent, owner: offer.owner, shift: p._id, department: offer.department, start: a, end: b, wantStart: offer.wantStart, wantEnd: offer.wantEnd, returnOptions: offer.returnOptions, snapshot: p.toObject(), status: 'Open' }], { session });
        }
      }

      const stamp = { mode: 'Exchange', status: 'Completed', reviewedBy: null, reviewedAt: new Date(), consentAt: new Date(), reason: 'Partial hours exchange completed' };
      await Swap.create([
        Object.assign({}, stamp, { requester: c.owner, requesterShift: ownerPieces.find(p => String(p.user) === String(c.claimant))._id, acceptor: c.claimant, acceptorShift: claimPieces.find(p => String(p.user) === String(c.owner))._id }),
        Object.assign({}, stamp, { requester: c.claimant, requesterShift: claimPieces.find(p => String(p.user) === String(c.owner))._id, acceptor: c.owner, acceptorShift: ownerPieces.find(p => String(p.user) === String(c.claimant))._id })
      ], { session, ordered: true });

      c.status = 'Completed'; c.completedAt = new Date();
      c.history.push({ at: new Date(), by: req.user._id, action: 'completed', takeStart: c.takeStart, takeEnd: c.takeEnd, giveStart: c.giveStart, giveEnd: c.giveEnd });
      await c.save({ session });
      await Audit.create([{ actor: req.user._id, action: 'market_claim_completed', resource: String(c._id), after: { claim: String(c._id), offer: String(offer._id) } }], { session });
      done = true;
    });
    if (done) {
      const c = await Claim.findById(req.params.id).lean();
      const takeH = hh((c.takeEnd - c.takeStart) / 3600000), giveH = hh((c.giveEnd - c.giveStart) / 3600000);
      const line = 'Partial exchange completed: ' + takeH + ' h moved one way and ' + giveH + ' h the other. Both schedules are updated; the rest of the offer stays open.';
      await notify(c.owner, 'market_completed', 'Swap completed', line, null, null, null, null, String(c.offer));
      await notify(c.claimant, 'market_completed', 'Swap completed', line, null, null, null, null, String(c.offer));
      const mgrs = await User.find({ role: 'manager', isActive: true }).select('department').lean();
      for (const m of mgrs.filter(m => !m.department || String(m.department).toLowerCase() === String(c.department || '').toLowerCase())) {
        await notify(m._id, 'market_completed', 'Swap completed', line, null, null, null, null, String(c.offer));
      }
    }
    res.json({ success: true, complete: done, pieces: ids });
  } catch (e) {
    const dup = e && e.code === 11000;
    res.status(409).json({ success: false, message: dup ? 'These hours would put two shifts on top of each other for the same person. Nothing was changed. Start the claim again with hours that fit.' : e.message });
  } finally { await session.endSession(); }
});

module.exports = router;
