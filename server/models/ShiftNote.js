const mongoose = require('mongoose');

/* An incident on a shift, written by that shift's leader (or the manager).
   It is open until somebody marks it resolved, so the next shift can pick it up. */
const CATEGORIES = ['System outage', 'Outlook', 'Lag', 'Staff issue', 'Shift handover', 'Other'];
const noteItemSchema = new mongoose.Schema({
  content:   { type: String, required: true, maxlength: 1000 },
  author:    { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  category:  { type: String, enum: CATEGORIES, default: 'Other' },
  action:    { type: String, maxlength: 1000, default: '' },
  status:    { type: String, enum: ['open', 'resolved'], default: 'open' },
  resolvedAt:{ type: Date, default: null },
  /* when it stopped: the person's own until time, or the moment it was resolved */
  untilAt:   { type: Date, default: null },
  resolvedBy:{ type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  /* a small picture kept with the note itself, so it survives a redeploy */
  photo:     { type: String, default: '' },
  isUrgent:  { type: Boolean, default: false },
  isPinned:  { type: Boolean, default: false },
  editHistory: [{
    content:   String,
    editedAt:  { type: Date, default: Date.now }
  }],
  /* When it happened, which the person can correct; createdAt stays as when it
     was written. A note is typed mid-shift on a phone, so this defaults to now. */
  happenedAt:{ type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const shiftNoteSchema = new mongoose.Schema({
  shift: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Shift',
    required: true,
    unique: true
  },
  notes: [noteItemSchema],
  signatures: [{
    user:     { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    signedAt: { type: Date, default: Date.now }
  }],
  lastUpdated: { type: Date, default: Date.now }
}, { timestamps: true });

// Index for fast lookup by shift
shiftNoteSchema.index({ shift: 1 });

module.exports = mongoose.model('ShiftNote', shiftNoteSchema);
