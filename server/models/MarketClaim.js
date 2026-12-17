/* A claim is one person asking for part of an open market offer, and what they
   give back for it. It is a negotiation: the poster accepts, declines, or
   counters, and the claim keeps the whole back-and-forth so both sides can see it. */
const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  offer:        { type: mongoose.Schema.Types.ObjectId, ref: 'MarketOffer', required: true },
  owner:        { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  claimant:     { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  claimantShift:{ type: mongoose.Schema.Types.ObjectId, ref: 'Shift', required: true },
  department:   String,
  /* the slice of the offered window the claimant wants */
  takeStart:    Number, takeEnd: Number,
  /* what they give back, a slice of their own shift */
  giveStart:    Number, giveEnd: Number,
  status:       { type: String, enum: ['Proposed', 'Countered', 'Agreed', 'Declined', 'Withdrawn', 'Completed'], default: 'Proposed' },
  /* whose turn it is to answer */
  turn:         { type: String, enum: ['owner', 'claimant'], default: 'owner' },
  rounds:       { type: Number, default: 0 },
  note:         { type: String, maxlength: 300 },
  history: [{
    at: Date, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, action: String,
    takeStart: Number, takeEnd: Number, giveStart: Number, giveEnd: Number, note: String
  }],
  confirmations:[{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  snapshot:     mongoose.Schema.Types.Mixed,
  completedAt:  Date
}, { timestamps: true });
schema.index({ offer: 1, status: 1 });
schema.index({ owner: 1, status: 1 });
schema.index({ claimant: 1, status: 1 });
module.exports = mongoose.model('MarketClaim', schema);
