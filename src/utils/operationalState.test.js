import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildResumeSummary,
  computeDerivedMetrics,
  createDefaultOperationalState,
  isOperationalStateEqual,
  mergeOperationalStates,
  normalizeOperationalState,
} from './operationalState.js';

describe('operationalState utilities', () => {
  it('normalizes partial or invalid inputs to safe operational defaults', () => {
    const normalized = normalizeOperationalState({
      navigation: { activeMode: 'notes', activeFilter: 'invalid' },
      workflow: { stageIndex: 99, completedStages: [0, 2, 100] },
      calculations: { baseRevenue: '200000', growthPct: '25' },
    });

    assert.equal(normalized.navigation.activeMode, 'notes');
    assert.equal(normalized.navigation.activeFilter, 'all');
    assert.equal(normalized.workflow.stageIndex, 1);
    assert.deepEqual(normalized.workflow.completedStages, [0, 2]);
    assert.equal(normalized.calculations.baseRevenue, 200000);
    assert.equal(normalized.calculations.growthPct, 25);
    assert.ok(normalized.widgets.length >= 4);
  });

  it('computes derived financial and SLA metrics accurately', () => {
    const metrics = computeDerivedMetrics({
      baseRevenue: 100000,
      growthPct: 20,
      targetSla: 99.9,
      reserveRatio: 10,
    });

    assert.equal(metrics.projectedRevenue, 120000);
    assert.equal(metrics.monthlyDelta, 20000);
    assert.equal(metrics.reserveBuffer, 12000);
    assert.equal(metrics.errorBudgetMinutes, 43.2);
  });

  it('compares operational states regardless of property key order', () => {
    const a = createDefaultOperationalState();
    const b = {
      ...a,
      calculations: {
        reserveRatio: a.calculations.reserveRatio,
        targetSla: a.calculations.targetSla,
        growthPct: a.calculations.growthPct,
        baseRevenue: a.calculations.baseRevenue,
      },
    };

    assert.equal(isOperationalStateEqual(a, b), true);
    b.workflow = { ...b.workflow, stageIndex: 3 };
    assert.equal(isOperationalStateEqual(a, b), false);
  });

  it('smart-merges widgets, completed stages, and partially completed actions across devices', () => {
    const local = createDefaultOperationalState();
    local.workflow = { stageIndex: 2, completedStages: [0, 1] };
    local.widgets.push({
      id: 'w-local',
      name: 'Local Latency Card',
      type: 'KPI Card',
      status: 'draft',
      pinned: false,
      metricValue: '19 ms',
      threshold: '< 50 ms',
    });
    local.pendingActions = [
      { id: 'act-1', title: 'Local task', stageIndex: 2, progress: 70, status: 'in_progress' },
    ];
    local.unsavedDraft = { ...local.unsavedDraft, widgetNote: 'Local note', isDirty: true };

    const cloud = createDefaultOperationalState();
    cloud.workflow = { stageIndex: 3, completedStages: [0, 1, 2] };
    cloud.widgets.push({
      id: 'w-cloud',
      name: 'Cloud Error Feed',
      type: 'Alert Stream',
      status: 'active',
      pinned: true,
      metricValue: '0 Errors',
      threshold: '0',
    });
    cloud.pendingActions = [
      { id: 'act-1', title: 'Local task', stageIndex: 2, progress: 35, status: 'in_progress' },
      { id: 'act-2', title: 'Cloud deploy', stageIndex: 3, progress: 50, status: 'in_progress' },
    ];
    cloud.unsavedDraft = { ...cloud.unsavedDraft, widgetNote: 'Cloud note', isDirty: true };

    const merged = mergeOperationalStates(local, cloud);

    assert.equal(merged.workflow.stageIndex, 3);
    assert.deepEqual(merged.workflow.completedStages, [0, 1, 2]);
    assert.ok(merged.widgets.some((w) => w.id === 'w-local'));
    assert.ok(merged.widgets.some((w) => w.id === 'w-cloud'));
    assert.equal(merged.pendingActions.length, 2);
    assert.equal(merged.pendingActions.find((a) => a.id === 'act-1').progress, 70);
    assert.equal(merged.unsavedDraft.widgetNote, 'Local note | Cloud note');
  });

  it('builds a human-readable cross-device resume summary', () => {
    const state = createDefaultOperationalState();
    state.workflow.stageIndex = 2;
    const summary = buildResumeSummary({
      operationalState: state,
      note: 'Working notes',
      lastDevice: 'Laptop A · Chrome',
      hasPendingChanges: true,
    });

    assert.equal(summary.stageNumber, 3);
    assert.equal(summary.stageLabel, 'Rules & Permissions');
    assert.equal(summary.sourceDevice, 'Laptop A · Chrome');
    assert.equal(summary.hasUnsavedWork, true);
  });
});
