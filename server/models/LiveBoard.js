/* The live board's two records.

   ShiftLeader: who is the shift leader for one shift window on one day. The
   manager can change it at any time; the leader is the only person besides the
   manager who may mark lateness or a no-show on that shift.

   ShiftMark: one mark on one shift - late by some minutes, or did not come.
   One mark per shift, replaced if the leader corrects it. Marks are never shown
   to the person marked: only the shift leader of that shift and the manager. */
const mongoose = require('mongoose');

const leaderSchema = new mongoose.Schema({
  department: { type: String, required: true },
  date:       { type: String, required: true },   // roster day, YYYY-MM-DD
  startTime:  { type: String, required: true },
  endTime:    { type: String, required: true },
  user:       { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  setBy:      { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });
leaderSchema.index({ department: 1, date: 1, startTime: 1, endTime: 1 }, { unique: true });

const markSchema = new mongoose.Schema({
  shift:      { type: mongoose.Schema.Types.ObjectId, ref: 'Shift', required: true, unique: true },
  user:       { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  department: { type: String, required: true },
  date:       { type: String, required: true },
  startTime:  { type: String, required: true },
  endTime:    { type: String, required: true },
  kind:       { type: String, enum: ['late', 'noshow'], required: true },
  minutes:    { type: Number, default: 0 },
  note:       { type: String, maxlength: 200, default: '' },
  markedBy:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  markedAt:   { type: Date, default: Date.now }
}, { timestamps: true });
markSchema.index({ department: 1, date: 1 });

module.exports = {
  ShiftLeader: mongoose.model('ShiftLeader', leaderSchema),
  ShiftMark:   mongoose.model('ShiftMark', markSchema)
};
