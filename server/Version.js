const mongoose = require('mongoose');

const versionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    note: {
      type: String,
      default: '',
    },
    operationalState: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    version: {
      type: Number,
      required: true,
    },
    source: {
      type: String,
      enum: ['autosave', 'manual', 'restore', 'conflict-backup'],
      default: 'autosave',
    },
    device: {
      type: String,
      default: 'Web Browser',
      trim: true,
      maxlength: 120,
    },
    charCount: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

versionSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('Version', versionSchema);
