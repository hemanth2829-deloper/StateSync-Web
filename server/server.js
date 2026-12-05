const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
require('dotenv').config();

const User = require('./User');
const Workspace = require('./Workspace');
const Version = require('./Version');

const app = express();

app.use(cors());
app.use(express.json({ limit: '2mb' }));

const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  throw new Error('JWT_SECRET is missing from .env');
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_VERSIONS_PER_USER = 50;
const AUTOSAVE_SNAPSHOT_INTERVAL_MS = 20_000;
const AUTOSAVE_CHAR_DELTA = 50;
const MAX_OPERATIONAL_STATE_BYTES = 500_000;

const sanitizeDevice = (device) => {
  if (typeof device !== 'string' || !device.trim()) {
    return 'Web Browser';
  }
  return device.trim().slice(0, 120);
};

const stableStringify = (value) => {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
};

const normalizeOperationalState = (input) => {
  if (input === undefined) return undefined;
  if (input === null) return null;
  if (typeof input !== 'object' || Array.isArray(input)) {
    return null;
  }
  return input;
};

const isSameWorkspacePayload = (existing, { note, title, operationalState }) => {
  const sameNote = (existing.note || '') === note;
  const sameTitle =
    typeof title !== 'string' || !title.trim() || title.trim().slice(0, 120) === (existing.title || 'My Workspace');
  const nextOp = operationalState === undefined ? existing.operationalState ?? null : operationalState;
  const sameOp = stableStringify(existing.operationalState ?? null) === stableStringify(nextOp);
  return sameNote && sameTitle && sameOp;
};

const serializeWorkspace = (workspace) => ({
  id: workspace._id,
  title: workspace.title || 'My Workspace',
  note: workspace.note || '',
  operationalState: workspace.operationalState ?? null,
  version: workspace.version || 1,
  lastDevice: workspace.lastDevice || 'Web Browser',
  lastSyncedAt: workspace.lastSyncedAt || workspace.updatedAt || new Date(),
  updatedAt: workspace.updatedAt || new Date(),
});

const serializeVersion = (entry) => ({
  id: entry._id,
  note: entry.note,
  operationalState: entry.operationalState ?? null,
  version: entry.version,
  source: entry.source,
  device: entry.device,
  charCount: entry.charCount ?? entry.note.length,
  createdAt: entry.createdAt,
});

const fetchUserVersions = async (userId) => {
  const versions = await Version.find({ userId })
    .sort({ createdAt: -1 })
    .limit(MAX_VERSIONS_PER_USER);
  return versions.map(serializeVersion);
};

const pruneOldVersions = async (userId) => {
  const excess = await Version.find({ userId })
    .sort({ createdAt: -1 })
    .skip(MAX_VERSIONS_PER_USER)
    .select('_id');

  if (excess.length > 0) {
    await Version.deleteMany({ _id: { $in: excess.map((doc) => doc._id) } });
  }
};

const recordVersionSnapshot = async ({
  userId,
  workspaceId,
  note,
  operationalState = null,
  version,
  source = 'autosave',
  device = 'Web Browser',
  force = false,
}) => {
  const latest = await Version.findOne({ userId }).sort({ createdAt: -1 });

  if (
    latest &&
    latest.note === note &&
    stableStringify(latest.operationalState ?? null) === stableStringify(operationalState ?? null) &&
    source !== 'restore'
  ) {
    return null;
  }

  const isImportantSource = source !== 'autosave' || force;

  if (!isImportantSource && latest) {
    const elapsed = Date.now() - new Date(latest.createdAt).getTime();
    const charDiff = Math.abs((latest.note || '').length - note.length);
    const opChanged =
      stableStringify(latest.operationalState ?? null) !== stableStringify(operationalState ?? null);

    if (elapsed < AUTOSAVE_SNAPSHOT_INTERVAL_MS && charDiff < AUTOSAVE_CHAR_DELTA && !opChanged) {
      return null;
    }
  }

  const entry = await Version.create({
    userId,
    workspaceId,
    note,
    operationalState: operationalState ?? null,
    version,
    source,
    device: sanitizeDevice(device),
    charCount: note.length,
  });

  await pruneOldVersions(userId);
  return entry;
};

const getOrCreateWorkspace = async (userId) => {
  let workspace = await Workspace.findOne({ userId });
  if (!workspace) {
    workspace = await Workspace.create({
      userId,
      note: '',
      version: 1,
      lastSyncedAt: new Date(),
    });
  } else if (!workspace.version) {
    workspace.version = 1;
    await workspace.save();
  }
  return workspace;
};

// Authentication middleware
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Please login first',
    });
  }

  jwt.verify(token, JWT_SECRET, (error, payload) => {
    if (error || !payload?.userId) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired token',
      });
    }

    req.user = payload;
    next();
  });
};

// Registration
app.post('/api/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please fill in all fields',
      });
    }

    const trimmedName = String(name).trim();
    const normalizedEmail = String(email).toLowerCase().trim();

    if (trimmedName.length < 2 || trimmedName.length > 80) {
      return res.status(400).json({
        success: false,
        message: 'Name must be between 2 and 80 characters',
      });
    }

    if (!EMAIL_REGEX.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid email address',
      });
    }

    if (String(password).length < 8) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 8 characters',
      });
    }

    const existingUser = await User.findOne({ email: normalizedEmail });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: 'Email already registered',
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await User.create({
      name: trimmedName,
      email: normalizedEmail,
      password: hashedPassword,
    });

    await Workspace.create({
      userId: user._id,
      note: '',
      version: 1,
      lastSyncedAt: new Date(),
    });

    const token = jwt.sign({ userId: user._id }, JWT_SECRET, { expiresIn: '7d' });

    res.status(201).json({
      success: true,
      message: 'Registration successful!',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
      },
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({
      success: false,
      message: 'Registration failed',
    });
  }
});

// Login
app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please enter email and password',
      });
    }

    const user = await User.findOne({
      email: String(email).toLowerCase().trim(),
    });

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password',
      });
    }

    const isMatch = await bcrypt.compare(String(password), user.password);

    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password',
      });
    }

    const token = jwt.sign({ userId: user._id }, JWT_SECRET, { expiresIn: '7d' });

    res.json({
      success: true,
      message: 'Login successful!',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({
      success: false,
      message: 'Login failed',
    });
  }
});

// Verify current session
app.get('/api/me', authenticateToken, async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('-password');
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'User account not found',
      });
    }

    res.json({
      success: true,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
      },
    });
  } catch (error) {
    console.error('Session verify error:', error);
    res.status(500).json({
      success: false,
      message: 'Could not verify session',
    });
  }
});

// Home route
app.get('/', (req, res) => {
  res.send('StateSync server is running!');
});

// Health route
app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    message: 'StateSync API is working!',
    databaseConnected: mongoose.connection.readyState === 1,
    timestamp: new Date().toISOString(),
  });
});

// Get logged-in user's workspace
app.get('/api/workspace', authenticateToken, async (req, res) => {
  try {
    const workspace = await getOrCreateWorkspace(req.user.userId);

    res.json({
      success: true,
      ...serializeWorkspace(workspace),
    });
  } catch (error) {
    console.error('Workspace load error:', error);
    res.status(500).json({
      success: false,
      message: 'Could not load workspace',
    });
  }
});

// Save / synchronize logged-in user's workspace with optimistic conflict detection
const handleWorkspaceSync = async (req, res) => {
  try {
    const {
      note,
      title,
      operationalState: rawOperationalState,
      baseVersion,
      forceOverwrite = false,
      device,
      saveSnapshot = false,
      source = 'autosave',
    } = req.body;

    if (typeof note !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'Note content must be a string',
      });
    }

    if (note.length > 1_000_000) {
      return res.status(413).json({
        success: false,
        message: 'Note exceeds maximum allowed size',
      });
    }

    if (
      rawOperationalState !== undefined &&
      rawOperationalState !== null &&
      (typeof rawOperationalState !== 'object' || Array.isArray(rawOperationalState))
    ) {
      return res.status(400).json({
        success: false,
        message: 'operationalState must be an object or null',
      });
    }

    const operationalState = normalizeOperationalState(rawOperationalState);

    if (operationalState && JSON.stringify(operationalState).length > MAX_OPERATIONAL_STATE_BYTES) {
      return res.status(413).json({
        success: false,
        message: 'operationalState exceeds maximum allowed size',
      });
    }

    const parsedBaseVersion =
      baseVersion !== undefined && baseVersion !== null ? Number(baseVersion) : null;

    if (parsedBaseVersion !== null && (!Number.isInteger(parsedBaseVersion) || parsedBaseVersion < 1)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid baseVersion',
      });
    }

    const existing = await getOrCreateWorkspace(req.user.userId);
    const currentVersion = existing.version || 1;
    const cleanDevice = sanitizeDevice(device);
    const now = new Date();
    const resolvedOperationalState =
      operationalState === undefined ? existing.operationalState ?? null : operationalState;

    if (!forceOverwrite && parsedBaseVersion !== null && parsedBaseVersion !== currentVersion) {
      if (isSameWorkspacePayload(existing, { note, title, operationalState: resolvedOperationalState })) {
        return res.json({
          success: true,
          message: 'Workspace already in sync',
          ...serializeWorkspace(existing),
        });
      }

      return res.status(409).json({
        success: false,
        conflict: true,
        message: 'Conflict detected: workspace was updated from another device.',
        cloudWorkspace: serializeWorkspace(existing),
      });
    }

    if (
      forceOverwrite &&
      !isSameWorkspacePayload(existing, { note, title, operationalState: resolvedOperationalState }) &&
      (existing.note.length > 0 || existing.operationalState)
    ) {
      await recordVersionSnapshot({
        userId: req.user.userId,
        workspaceId: existing._id,
        note: existing.note,
        operationalState: existing.operationalState ?? null,
        version: currentVersion,
        source: 'conflict-backup',
        device: existing.lastDevice || 'Cloud',
        force: true,
      });
    }

    const contentChanged = !isSameWorkspacePayload(existing, {
      note,
      title,
      operationalState: resolvedOperationalState,
    });

    if (!contentChanged && !saveSnapshot) {
      existing.lastSyncedAt = now;
      await existing.save();

      return res.json({
        success: true,
        message: 'All changes synced',
        ...serializeWorkspace(existing),
      });
    }

    const nextVersion = contentChanged ? currentVersion + 1 : currentVersion;
    const updateQuery =
      !forceOverwrite && parsedBaseVersion !== null
        ? {
            userId: req.user.userId,
            $or: [{ version: parsedBaseVersion }, { version: { $exists: false } }],
          }
        : { userId: req.user.userId };

    const updateFields = {
      note,
      operationalState: resolvedOperationalState,
      version: nextVersion,
      lastDevice: cleanDevice,
      lastSyncedAt: now,
    };

    if (typeof title === 'string' && title.trim()) {
      updateFields.title = title.trim().slice(0, 120);
    }

    const updatedWorkspace = await Workspace.findOneAndUpdate(
      updateQuery,
      { $set: updateFields },
      { new: true, runValidators: true }
    );

    if (!updatedWorkspace) {
      const latestWorkspace = await getOrCreateWorkspace(req.user.userId);
      if (isSameWorkspacePayload(latestWorkspace, { note, title, operationalState: resolvedOperationalState })) {
        return res.json({
          success: true,
          message: 'Workspace already in sync',
          ...serializeWorkspace(latestWorkspace),
        });
      }

      return res.status(409).json({
        success: false,
        conflict: true,
        message: 'Conflict detected during synchronization.',
        cloudWorkspace: serializeWorkspace(latestWorkspace),
      });
    }

    const validSource = ['autosave', 'manual', 'restore', 'conflict-backup'].includes(source)
      ? source
      : 'autosave';

    const createdSnapshot = await recordVersionSnapshot({
      userId: req.user.userId,
      workspaceId: updatedWorkspace._id,
      note: updatedWorkspace.note,
      operationalState: updatedWorkspace.operationalState ?? null,
      version: updatedWorkspace.version,
      source: saveSnapshot ? 'manual' : validSource,
      device: cleanDevice,
      force: Boolean(saveSnapshot || forceOverwrite),
    });

    res.json({
      success: true,
      message: 'Workspace saved to MongoDB!',
      ...serializeWorkspace(updatedWorkspace),
      snapshotCreated: Boolean(createdSnapshot),
    });
  } catch (error) {
    console.error('Workspace save error:', error);
    res.status(500).json({
      success: false,
      message: 'Could not save workspace',
    });
  }
};

app.post('/api/workspace', authenticateToken, handleWorkspaceSync);
app.put('/api/workspace/sync', authenticateToken, handleWorkspaceSync);

// Fetch version history for logged-in user
app.get('/api/workspace/versions', authenticateToken, async (req, res) => {
  try {
    const versions = await fetchUserVersions(req.user.userId);
    res.json({
      success: true,
      versions,
    });
  } catch (error) {
    console.error('Version history load error:', error);
    res.status(500).json({
      success: false,
      message: 'Could not load version history',
    });
  }
});

// Create a manual snapshot in version history
app.post('/api/workspace/versions', authenticateToken, async (req, res) => {
  try {
    const workspace = await getOrCreateWorkspace(req.user.userId);
    const noteToSave = typeof req.body.note === 'string' ? req.body.note : workspace.note;
    const opToSave =
      req.body.operationalState !== undefined
        ? normalizeOperationalState(req.body.operationalState)
        : workspace.operationalState ?? null;
    const cleanDevice = sanitizeDevice(req.body.device);

    let activeWorkspace = workspace;
    if (!isSameWorkspacePayload(workspace, { note: noteToSave, operationalState: opToSave })) {
      activeWorkspace = await Workspace.findOneAndUpdate(
        { userId: req.user.userId },
        {
          $set: {
            note: noteToSave,
            operationalState: opToSave,
            version: (workspace.version || 1) + 1,
            lastDevice: cleanDevice,
            lastSyncedAt: new Date(),
          },
        },
        { new: true }
      );
    }

    const entry = await Version.create({
      userId: req.user.userId,
      workspaceId: activeWorkspace._id,
      note: noteToSave,
      operationalState: opToSave,
      version: activeWorkspace.version || 1,
      source: 'manual',
      device: cleanDevice,
      charCount: noteToSave.length,
    });

    await pruneOldVersions(req.user.userId);
    const versions = await fetchUserVersions(req.user.userId);

    res.status(201).json({
      success: true,
      message: 'Snapshot saved to version history',
      versionEntry: serializeVersion(entry),
      workspace: serializeWorkspace(activeWorkspace),
      versions,
    });
  } catch (error) {
    console.error('Manual snapshot error:', error);
    res.status(500).json({
      success: false,
      message: 'Could not create snapshot',
    });
  }
});

// Restore a previous version
app.post('/api/workspace/versions/:versionId/restore', authenticateToken, async (req, res) => {
  try {
    const { versionId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(versionId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid version ID',
      });
    }

    const targetVersion = await Version.findOne({
      _id: versionId,
      userId: req.user.userId,
    });

    if (!targetVersion) {
      return res.status(404).json({
        success: false,
        message: 'Version not found',
      });
    }

    const workspace = await getOrCreateWorkspace(req.user.userId);
    const cleanDevice = sanitizeDevice(req.body?.device);
    const currentVersion = workspace.version || 1;
    const restoredText = targetVersion.note || '';
    const restoredOperationalState = targetVersion.operationalState ?? null;

    // Preserve current state before replacing it so restore is always non-destructive
    if (
      !isSameWorkspacePayload(workspace, {
        note: restoredText,
        operationalState: restoredOperationalState,
      })
    ) {
      await recordVersionSnapshot({
        userId: req.user.userId,
        workspaceId: workspace._id,
        note: workspace.note,
        operationalState: workspace.operationalState ?? null,
        version: currentVersion,
        source: 'autosave',
        device: workspace.lastDevice || cleanDevice,
        force: true,
      });
    }

    const nextVersion = currentVersion + 1;
    const updatedWorkspace = await Workspace.findOneAndUpdate(
      { userId: req.user.userId },
      {
        $set: {
          note: restoredText,
          operationalState: restoredOperationalState,
          version: nextVersion,
          lastDevice: cleanDevice,
          lastSyncedAt: new Date(),
        },
      },
      { new: true }
    );

    await Version.create({
      userId: req.user.userId,
      workspaceId: updatedWorkspace._id,
      note: restoredText,
      operationalState: restoredOperationalState,
      version: nextVersion,
      source: 'restore',
      device: cleanDevice,
      charCount: restoredText.length,
    });

    await pruneOldVersions(req.user.userId);
    const versions = await fetchUserVersions(req.user.userId);

    res.json({
      success: true,
      message: 'Previous version restored!',
      ...serializeWorkspace(updatedWorkspace),
      versions,
    });
  } catch (error) {
    console.error('Restore version error:', error);
    res.status(500).json({
      success: false,
      message: 'Could not restore version',
    });
  }
});

const startServer = async () => {
  const PORT = process.env.PORT || 5000;

  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI is missing from .env');
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log('MongoDB Atlas connected successfully!');

  return app.listen(PORT, () => {
    console.log(`StateSync server running on port ${PORT}`);
  });
};

if (require.main === module) {
  startServer().catch((error) => {
    console.error('MongoDB connection error:', error.message);
    process.exit(1);
  });
}

module.exports = { app, startServer };
