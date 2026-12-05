const mongoose = require('mongoose');

const workspaceSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    title: {
      type: String,
      default: 'My Workspace',
      trim: true,
      maxlength: 120,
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
      default: 1,
      min: 1,
    },
    lastDevice: {
      type: String,
      default: 'Web Browser',
      trim: true,
      maxlength: 120,
    },
    lastSyncedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('Workspace', workspaceSchema);
