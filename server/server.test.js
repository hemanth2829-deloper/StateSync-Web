const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-for-unit-tests';

const User = require('./User');
const Workspace = require('./Workspace');
const Version = require('./Version');
const { app } = require('./server');

const stores = {
  users: [],
  workspaces: [],
  versions: [],
};

function makeId() {
  return new mongoose.Types.ObjectId();
}

function matchesQuery(doc, query) {
  return Object.entries(query).every(([key, value]) => {
    if (key === '$or' && Array.isArray(value)) {
      return value.some((sub) => matchesQuery(doc, sub));
    }
    if (value && typeof value === 'object' && '$exists' in value) {
      return value.$exists ? doc[key] !== undefined : doc[key] === undefined;
    }
    return String(doc[key]) === String(value);
  });
}

function wrapWorkspace(doc) {
  return {
    ...doc,
    async save() {
      doc.updatedAt = new Date();
      return this;
    },
  };
}

function installModelStubs() {
  User.findOne = async (query) => stores.users.find((u) => matchesQuery(u, query)) || null;
  User.findById = (id) => ({
    select: async () => stores.users.find((u) => String(u._id) === String(id)) || null,
  });
  User.create = async (data) => {
    const doc = { _id: makeId(), ...data, createdAt: new Date(), updatedAt: new Date() };
    stores.users.push(doc);
    return doc;
  };

  Workspace.findOne = async (query) => {
    const found = stores.workspaces.find((w) => matchesQuery(w, query));
    return found ? wrapWorkspace(found) : null;
  };
  Workspace.create = async (data) => {
    const doc = {
      _id: makeId(),
      title: 'My Workspace',
      note: '',
      operationalState: null,
      version: 1,
      lastDevice: 'Web Browser',
      lastSyncedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      ...data,
    };
    stores.workspaces.push(doc);
    return wrapWorkspace(doc);
  };
  Workspace.findOneAndUpdate = async (query, update) => {
    const found = stores.workspaces.find((w) => matchesQuery(w, query));
    if (!found) return null;
    if (update?.$set) {
      Object.assign(found, update.$set, { updatedAt: new Date() });
    }
    return wrapWorkspace(found);
  };

  Version.findOne = (query) => {
    const resolveMatch = () => {
      const filtered = stores.versions
        .filter((v) => matchesQuery(v, query))
        .sort((a, b) => b.createdAt - a.createdAt);
      return filtered[0] || null;
    };
    return {
      sort: async () => resolveMatch(),
      then: (resolve, reject) => Promise.resolve(resolveMatch()).then(resolve, reject),
    };
  };
  Version.find = (query) => {
    let items = stores.versions
      .filter((v) => matchesQuery(v, query))
      .sort((a, b) => b.createdAt - a.createdAt);
    const chain = {
      sort() {
        return chain;
      },
      skip(n) {
        items = items.slice(n);
        return chain;
      },
      limit(n) {
        items = items.slice(0, n);
        return Promise.resolve(items);
      },
      select() {
        return Promise.resolve(items);
      },
    };
    return chain;
  };
  Version.create = async (data) => {
    const doc = {
      _id: makeId(),
      createdAt: new Date(Date.now() + stores.versions.length),
      updatedAt: new Date(),
      ...data,
    };
    stores.versions.push(doc);
    return doc;
  };
  Version.deleteMany = async (query) => {
    if (query?._id?.$in) {
      const ids = new Set(query._id.$in.map(String));
      stores.versions = stores.versions.filter((v) => !ids.has(String(v._id)));
    }
  };
}

describe('StateSync Backend API', () => {
  let server;
  let baseUrl;

  before(async () => {
    installModelStubs();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    stores.users = [];
    stores.workspaces = [];
    stores.versions = [];
  });

  async function request(path, { method = 'GET', token = null, body = undefined } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  it('rejects unauthenticated workspace access with 401', async () => {
    const { status } = await request('/api/workspace');
    assert.equal(status, 401);
  });

  it('registers, logs in, syncs, detects conflict, resolves with backup, and restores versions', async () => {
    // 1. Register user
    const reg = await request('/api/register', {
      method: 'POST',
      body: { name: 'Alice Sync', email: 'alice@example.com', password: 'password123' },
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.data.token);
    const token = reg.data.token;

    // 2. Duplicate registration returns 409
    const dup = await request('/api/register', {
      method: 'POST',
      body: { name: 'Alice', email: 'alice@example.com', password: 'password123' },
    });
    assert.equal(dup.status, 409);

    // 3. Login works
    const login = await request('/api/login', {
      method: 'POST',
      body: { email: 'alice@example.com', password: 'password123' },
    });
    assert.equal(login.status, 200);
    assert.ok(login.data.token);

    // 4. Fetch initial workspace (v1)
    const ws1 = await request('/api/workspace', { token });
    assert.equal(ws1.status, 200);
    assert.equal(ws1.data.version, 1);
    assert.equal(ws1.data.note, '');

    // 5. Device A saves note from baseVersion 1 -> becomes v2
    const syncA = await request('/api/workspace/sync', {
      method: 'PUT',
      token,
      body: { note: 'Draft from laptop', baseVersion: 1, device: 'Windows · Chrome' },
    });
    assert.equal(syncA.status, 200);
    assert.equal(syncA.data.version, 2);
    assert.equal(syncA.data.note, 'Draft from laptop');

    // 6. Device B still has stale baseVersion 1 and tries to sync conflicting edit -> 409
    const syncB = await request('/api/workspace/sync', {
      method: 'PUT',
      token,
      body: { note: 'Offline edit from phone', baseVersion: 1, device: 'iOS · Safari' },
    });
    assert.equal(syncB.status, 409);
    assert.equal(syncB.data.conflict, true);
    assert.equal(syncB.data.cloudWorkspace.note, 'Draft from laptop');
    assert.equal(syncB.data.cloudWorkspace.version, 2);

    // 7. Resolve conflict by keeping Device B's edit (forceOverwrite: true) -> creates conflict-backup + becomes v3
    const resolve = await request('/api/workspace/sync', {
      method: 'PUT',
      token,
      body: {
        note: 'Offline edit from phone',
        forceOverwrite: true,
        saveSnapshot: true,
        device: 'iOS · Safari',
      },
    });
    assert.equal(resolve.status, 200);
    assert.equal(resolve.data.version, 3);

    // 8. Check Version History contains both backup and manual/resolved snapshot
    const hist = await request('/api/workspace/versions', { token });
    assert.equal(hist.status, 200);
    assert.ok(hist.data.versions.length >= 2);
    const laptopVersion = hist.data.versions.find((v) => v.note === 'Draft from laptop');
    assert.ok(laptopVersion);

    // 9. Another user cannot restore Alice's version
    const bobReg = await request('/api/register', {
      method: 'POST',
      body: { name: 'Bob User', email: 'bob@example.com', password: 'password123' },
    });
    const forbiddenRestore = await request(`/api/workspace/versions/${laptopVersion.id}/restore`, {
      method: 'POST',
      token: bobReg.data.token,
      body: { device: 'macOS · Chrome' },
    });
    assert.equal(forbiddenRestore.status, 404);

    // 10. Alice restores her earlier laptop version -> becomes v4
    const restore = await request(`/api/workspace/versions/${laptopVersion.id}/restore`, {
      method: 'POST',
      token,
      body: { device: 'Windows · Chrome' },
    });
    assert.equal(restore.status, 200);
    assert.equal(restore.data.note, 'Draft from laptop');
    assert.equal(restore.data.version, 4);
  });

  it('syncs, detects conflicts, and restores full operationalState across devices', async () => {
    const reg = await request('/api/register', {
      method: 'POST',
      body: { name: 'Dev User', email: 'dev@example.com', password: 'password123' },
    });
    const token = reg.data.token;

    const laptopState = {
      navigation: { activeMode: 'dashboard', activeFilter: 'active' },
      workflow: { stageIndex: 2, stageName: 'Rules & Permissions', completedStages: [0, 1] },
      selectedWidgetId: 'kpi-revenue',
      calculations: { baseRevenue: 125000, growthPct: 18 },
      permissions: { role: 'editor', canEditWidgets: true, canPublish: false },
      pendingActions: [{ id: 'act-1', label: 'Deploy Revenue Widget', progress: 65, status: 'in_progress' }],
      uiPosition: { dashboardScrollTop: 180, editorSelectionStart: 12 },
    };

    const sync1 = await request('/api/workspace/sync', {
      method: 'PUT',
      token,
      body: {
        note: 'Dashboard design notes',
        operationalState: laptopState,
        baseVersion: 1,
        device: 'Laptop A · Chrome',
      },
    });
    assert.equal(sync1.status, 200);
    assert.equal(sync1.data.version, 2);
    assert.equal(sync1.data.operationalState.workflow.stageIndex, 2);
    assert.equal(sync1.data.operationalState.selectedWidgetId, 'kpi-revenue');

    // Device B tries to sync a different operationalState from stale baseVersion 1 -> 409 conflict
    const tabletState = {
      ...laptopState,
      workflow: { stageIndex: 3, stageName: 'Review & Publish', completedStages: [0, 1, 2] },
    };
    const conflictRes = await request('/api/workspace/sync', {
      method: 'PUT',
      token,
      body: {
        note: 'Dashboard design notes',
        operationalState: tabletState,
        baseVersion: 1,
        device: 'Tablet B · Safari',
      },
    });
    assert.equal(conflictRes.status, 409);
    assert.equal(conflictRes.data.conflict, true);
    assert.equal(conflictRes.data.cloudWorkspace.operationalState.workflow.stageIndex, 2);

    // Save a manual snapshot of Tablet B state with forceOverwrite, then restore Laptop A snapshot
    const overwriteRes = await request('/api/workspace/sync', {
      method: 'PUT',
      token,
      body: {
        note: 'Dashboard design notes',
        operationalState: tabletState,
        forceOverwrite: true,
        saveSnapshot: true,
        device: 'Tablet B · Safari',
      },
    });
    assert.equal(overwriteRes.status, 200);
    assert.equal(overwriteRes.data.version, 3);

    const hist = await request('/api/workspace/versions', { token });
    const stage2Snap = hist.data.versions.find(
      (v) => v.operationalState?.workflow?.stageIndex === 2
    );
    assert.ok(stage2Snap);

    const restored = await request(`/api/workspace/versions/${stage2Snap.id}/restore`, {
      method: 'POST',
      token,
      body: { device: 'Tablet B · Safari' },
    });
    assert.equal(restored.status, 200);
    assert.equal(restored.data.operationalState.workflow.stageIndex, 2);
    assert.equal(restored.data.operationalState.calculations.baseRevenue, 125000);
  });
});
