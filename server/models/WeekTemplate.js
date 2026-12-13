const mongoose = require('mongoose');

const entrySchema = new mongoose.Schema({
  day: Number,
  startTime: String,
  endTime: String,
  type: String,
  workMode: String,
  leaveKind: { type: String, default: '' }
}, { _id: false });

const personSchema = new mongoose.Schema({
  name: String,
  hrCode: String,
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  entries: [entrySchema]
}, { _id: false });

const schema = new mongoose.Schema({
  name: { type: String, required: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  sourceWeek: { type: String },
  people: [personSchema]
}, { timestamps: true });

module.exports = mongoose.model('WeekTemplate', schema);
