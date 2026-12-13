/* Your record: plain, private counts of what you actually swapped.
   No score, no ranking, no strikes. Absences, sick leave and declined offers
   are never counted here. Visible to the person, and to the manager as the
   same plain numbers per person. */
const express = require('express');
const MarketOffer = require('../models/MarketOffer');
const Swap = require('../models/SwapRequest');
const Trade = require('../models/SwapTrade');
const User = require('../models/User');
const { protect, managerOnly } = require('../middleware/auth');

const router = express.Router();
router.use(protect);

function hours(ms) { return Math.round(((ms || 0) / 3600000) * 10) / 10; }

async function recordFor(userId) {
  const offers = await MarketOffer.find({ owner: userId }).select('status start end partner').lean();
  const approved = offers.filter(o => o.status === 'Approved');
  const partnerIds = approved.map(o => o.partner).filter(Boolean);
  const partners = partnerIds.length ? await MarketOffer.find({ _id: { $in: partnerIds } }).select('start end').lean() : [];
  const given = approved.reduce((n, o) => n + hours(o.end - o.start), 0);
  const taken = partners.reduce((n, o) => n + hours(o.end - o.start), 0);
  const requests = await Swap.find({ requester: userId, status: 'Completed' }).select('_id').lean();
  const trades = await Trade.find({ giver: userId, status: 'completed' }).select('_id').lean();
  return {
    swapsCompleted: approved.length + requests.length + trades.length,
    hoursGiven: given,
    hoursTaken: taken,
    offersPosted: offers.length,
    openOffers: offers.filter(o => o.status === 'Open' || o.status === 'Matched').length
  };
}

router.get('/me', async (req, res, next) => {
  try { res.json({ success: true, record: await recordFor(req.user._id) }); } catch (e) { next(e); }
});

router.get('/team', managerOnly, async (req, res, next) => {
  try {
    const people = await User.find({ isActive: true, $or: [{ role: 'manager' }, { membership: 'approved' }] })
      .select('name department').sort({ name: 1 }).lean();
    const rows = [];
    for (const p of people) rows.push({ name: p.name, department: p.department, ...(await recordFor(p._id)) });
    res.json({ success: true, people: rows });
  } catch (e) { next(e); }
});

module.exports = router;
