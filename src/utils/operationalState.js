export const WORKFLOW_STAGES = [
  { id: 'data', label: 'Data & Metrics', description: 'Configure sources and live calculation targets' },
  { id: 'layout', label: 'Layout & Widgets', description: 'Arrange and customize dashboard components' },
  { id: 'permissions', label: 'Rules & Permissions', description: 'Set access roles and operational guardrails' },
  { id: 'publish', label: 'Review & Publish', description: 'Verify partially completed actions and publish' },
];

export const ROLE_PRESETS = {
  owner: {
    role: 'owner',
    canEditWidgets: true,
    canModifyRules: true,
    canPublish: true,
    canExport: true,
  },
  editor: {
    role: 'editor',
    canEditWidgets: true,
    canModifyRules: true,
    canPublish: false,
    canExport: true,
  },
  reviewer: {
    role: 'reviewer',
    canEditWidgets: false,
    canModifyRules: false,
    canPublish: false,
    canExport: true,
  },
};

export function createDefaultOperationalState() {
  return {
    dashboardTitle: 'Q4 Operations Telemetry Dashboard',
    navigation: {
      activeMode: 'dashboard', // 'dashboard' | 'notes'
      activeFilter: 'all', // 'all' | 'active' | 'draft'
      inspectorOpen: false,
    },
    workflow: {
      stageIndex: 1,
      completedStages: [0],
    },
    selectedWidgetId: 'kpi-revenue',
    widgets: [
      {
        id: 'kpi-revenue',
        name: 'Monthly Recurring Revenue',
        type: 'KPI Card',
        status: 'active',
        pinned: true,
        metricValue: '$120,000',
        threshold: '>= $110k',
      },
      {
        id: 'chart-latency',
        name: 'Cross-Device Sync Latency',
        type: 'Time-Series Chart',
        status: 'active',
        pinned: false,
        metricValue: '42 ms',
        threshold: '< 100 ms',
      },
      {
        id: 'table-devices',
        name: 'Active Session Endpoints',
        type: 'Live Table',
        status: 'draft',
        pinned: false,
        metricValue: '3 Devices',
        threshold: 'Max 10',
      },
      {
        id: 'feed-alerts',
        name: 'Offline Queue & Conflict Feed',
        type: 'Alert Stream',
        status: 'draft',
        pinned: true,
        metricValue: '0 Conflicts',
        threshold: 'Auto-retry',
      },
    ],
    unsavedDraft: {
      widgetNote: '',
      pendingRuleExpression: 'latency_p95 < 100ms && sync_queue == 0',
      isDirty: false,
    },
    calculations: {
      baseRevenue: 120000,
      growthPct: 18,
      targetSla: 99.9,
      reserveRatio: 15,
    },
    permissions: { ...ROLE_PRESETS.owner },
    pendingActions: [
      {
        id: 'act-layout-grid',
        title: 'Calibrate SLA alert thresholds',
        stageIndex: 1,
        progress: 60,
        status: 'in_progress',
      },
    ],
    uiPosition: {
      dashboardScrollTop: 0,
      editorScrollTop: 0,
      editorSelectionStart: 0,
      editorSelectionEnd: 0,
    },
  };
}

export function normalizeOperationalState(raw) {
  const defaults = createDefaultOperationalState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }

  const widgets = Array.isArray(raw.widgets) && raw.widgets.length > 0 ? raw.widgets : defaults.widgets;
  const selectedExists = widgets.some((w) => w.id === raw.selectedWidgetId);
  const stageIndex =
    Number.isInteger(raw.workflow?.stageIndex) &&
    raw.workflow.stageIndex >= 0 &&
    raw.workflow.stageIndex < WORKFLOW_STAGES.length
      ? raw.workflow.stageIndex
      : defaults.workflow.stageIndex;

  return {
    dashboardTitle:
      typeof raw.dashboardTitle === 'string' && raw.dashboardTitle.trim()
        ? raw.dashboardTitle
        : defaults.dashboardTitle,
    navigation: {
      activeMode: raw.navigation?.activeMode === 'notes' ? 'notes' : 'dashboard',
      activeFilter: ['all', 'active', 'draft'].includes(raw.navigation?.activeFilter)
        ? raw.navigation.activeFilter
        : 'all',
      inspectorOpen: Boolean(raw.navigation?.inspectorOpen),
    },
    workflow: {
      stageIndex,
      completedStages: Array.isArray(raw.workflow?.completedStages)
        ? raw.workflow.completedStages.filter((n) => Number.isInteger(n) && n >= 0 && n < WORKFLOW_STAGES.length)
        : defaults.workflow.completedStages,
    },
    selectedWidgetId: selectedExists ? raw.selectedWidgetId : widgets[0].id,
    widgets,
    unsavedDraft: {
      widgetNote: typeof raw.unsavedDraft?.widgetNote === 'string' ? raw.unsavedDraft.widgetNote : '',
      pendingRuleExpression:
        typeof raw.unsavedDraft?.pendingRuleExpression === 'string'
          ? raw.unsavedDraft.pendingRuleExpression
          : defaults.unsavedDraft.pendingRuleExpression,
      isDirty: Boolean(raw.unsavedDraft?.isDirty),
    },
    calculations: {
      baseRevenue: Number.isFinite(Number(raw.calculations?.baseRevenue))
        ? Number(raw.calculations.baseRevenue)
        : defaults.calculations.baseRevenue,
      growthPct: Number.isFinite(Number(raw.calculations?.growthPct))
        ? Number(raw.calculations.growthPct)
        : defaults.calculations.growthPct,
      targetSla: Number.isFinite(Number(raw.calculations?.targetSla))
        ? Number(raw.calculations.targetSla)
        : defaults.calculations.targetSla,
      reserveRatio: Number.isFinite(Number(raw.calculations?.reserveRatio))
        ? Number(raw.calculations.reserveRatio)
        : defaults.calculations.reserveRatio,
    },
    permissions: {
      role: ['owner', 'editor', 'reviewer'].includes(raw.permissions?.role)
        ? raw.permissions.role
        : defaults.permissions.role,
      canEditWidgets:
        typeof raw.permissions?.canEditWidgets === 'boolean'
          ? raw.permissions.canEditWidgets
          : defaults.permissions.canEditWidgets,
      canModifyRules:
        typeof raw.permissions?.canModifyRules === 'boolean'
          ? raw.permissions.canModifyRules
          : defaults.permissions.canModifyRules,
      canPublish:
        typeof raw.permissions?.canPublish === 'boolean'
          ? raw.permissions.canPublish
          : defaults.permissions.canPublish,
      canExport:
        typeof raw.permissions?.canExport === 'boolean'
          ? raw.permissions.canExport
          : defaults.permissions.canExport,
    },
    pendingActions: Array.isArray(raw.pendingActions)
      ? raw.pendingActions
      : defaults.pendingActions,
    uiPosition: {
      dashboardScrollTop: Number(raw.uiPosition?.dashboardScrollTop) || 0,
      editorScrollTop: Number(raw.uiPosition?.editorScrollTop) || 0,
      editorSelectionStart: Number(raw.uiPosition?.editorSelectionStart) || 0,
      editorSelectionEnd: Number(raw.uiPosition?.editorSelectionEnd) || 0,
    },
  };
}

export function computeDerivedMetrics(calculations) {
  const base = Number(calculations?.baseRevenue) || 0;
  const growth = Number(calculations?.growthPct) || 0;
  const sla = Number(calculations?.targetSla) || 0;
  const reservePct = Number(calculations?.reserveRatio) || 0;

  const projectedRevenue = Math.round(base * (1 + growth / 100));
  const monthlyDelta = projectedRevenue - base;
  const reserveBuffer = Math.round(projectedRevenue * (reservePct / 100));
  const errorBudgetMinutes = Math.max(0, Number((((100 - Math.min(100, sla)) / 100) * 43200).toFixed(1)));

  return {
    projectedRevenue,
    monthlyDelta,
    reserveBuffer,
    errorBudgetMinutes,
  };
}

export function stableSerialize(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableSerialize).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableSerialize(value[k])}`).join(',')}}`;
}

export function isOperationalStateEqual(a, b) {
  return stableSerialize(normalizeOperationalState(a)) === stableSerialize(normalizeOperationalState(b));
}

export function mergeOperationalStates(localRaw, cloudRaw) {
  const local = normalizeOperationalState(localRaw);
  const cloud = normalizeOperationalState(cloudRaw);

  const widgetMap = new Map();
  for (const w of cloud.widgets) {
    widgetMap.set(w.id, w);
  }
  for (const w of local.widgets) {
    widgetMap.set(w.id, w);
  }

  const actionMap = new Map();
  for (const a of cloud.pendingActions) {
    actionMap.set(a.id, a);
  }
  for (const a of local.pendingActions) {
    const existing = actionMap.get(a.id);
    if (!existing || a.progress >= existing.progress) {
      actionMap.set(a.id, a);
    }
  }

  const completedStages = Array.from(
    new Set([...(cloud.workflow.completedStages || []), ...(local.workflow.completedStages || [])])
  ).sort((a, b) => a - b);

  const localNote = local.unsavedDraft?.widgetNote || '';
  const cloudNote = cloud.unsavedDraft?.widgetNote || '';
  const mergedWidgetNote =
    localNote && cloudNote && localNote !== cloudNote
      ? `${localNote} | ${cloudNote}`
      : localNote || cloudNote;

  return normalizeOperationalState({
    ...local,
    workflow: {
      stageIndex: Math.max(local.workflow.stageIndex, cloud.workflow.stageIndex),
      completedStages,
    },
    widgets: Array.from(widgetMap.values()),
    pendingActions: Array.from(actionMap.values()),
    unsavedDraft: {
      ...local.unsavedDraft,
      widgetNote: mergedWidgetNote,
      isDirty: Boolean(local.unsavedDraft?.isDirty || cloud.unsavedDraft?.isDirty),
    },
  });
}

export function buildResumeSummary({ operationalState, note, lastDevice, hasPendingChanges }) {
  const state = normalizeOperationalState(operationalState);
  const stage = WORKFLOW_STAGES[state.workflow.stageIndex] || WORKFLOW_STAGES[0];
  const selectedWidget =
    state.widgets.find((w) => w.id === state.selectedWidgetId) || state.widgets[0];
  const openActions = state.pendingActions.filter((a) => a.status !== 'completed');

  return {
    dashboardTitle: state.dashboardTitle,
    modeLabel: state.navigation.activeMode === 'notes' ? 'Workspace Notes' : 'Dashboard Designer',
    stageNumber: state.workflow.stageIndex + 1,
    totalStages: WORKFLOW_STAGES.length,
    stageLabel: stage.label,
    selectedWidgetName: selectedWidget?.name || 'None',
    openActionsCount: openActions.length,
    role: state.permissions.role,
    hasUnsavedWork: Boolean(hasPendingChanges || state.unsavedDraft.isDirty || note?.length > 0),
    sourceDevice: lastDevice || 'This Device',
  };
}

export function formatCurrency(amount) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(Number(amount) || 0);
}
