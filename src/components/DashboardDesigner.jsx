import { useState } from 'react';
import {
  ROLE_PRESETS,
  WORKFLOW_STAGES,
  computeDerivedMetrics,
  formatCurrency,
} from '../utils/operationalState';
import './Components.css';

function DashboardDesigner({
  operationalState,
  isOnline,
  disabled,
  scrollContainerRef,
  onDashboardScroll,
  onUpdateState,
  onNotify,
}) {
  const [newWidgetName, setNewWidgetName] = useState('');
  const [newWidgetType, setNewWidgetType] = useState('KPI Card');
  const [newActionTitle, setNewActionTitle] = useState('');

  const {
    dashboardTitle,
    navigation,
    workflow,
    selectedWidgetId,
    widgets,
    unsavedDraft,
    calculations,
    permissions,
    pendingActions,
  } = operationalState;

  const canEditWidgets = Boolean(permissions?.canEditWidgets);
  const canModifyRules = Boolean(permissions?.canModifyRules);
  const canPublish = Boolean(permissions?.canPublish);

  const activeFilter = navigation?.activeFilter || 'all';
  const filteredWidgets = widgets.filter((w) =>
    activeFilter === 'all' ? true : w.status === activeFilter
  );
  const selectedWidget =
    widgets.find((w) => w.id === selectedWidgetId) || widgets[0] || null;
  const derived = computeDerivedMetrics(calculations);
  const currentStage = WORKFLOW_STAGES[workflow.stageIndex] || WORKFLOW_STAGES[0];

  const handleStageSelect = (index) => {
    onUpdateState((prev) => ({
      ...prev,
      workflow: {
        ...prev.workflow,
        stageIndex: index,
      },
    }));
  };

  const handleCompleteStage = () => {
    const currentIdx = workflow.stageIndex;
    const completed = new Set(workflow.completedStages || []);
    completed.add(currentIdx);
    const nextIdx = Math.min(WORKFLOW_STAGES.length - 1, currentIdx + 1);

    onUpdateState((prev) => ({
      ...prev,
      workflow: {
        stageIndex: nextIdx,
        completedStages: Array.from(completed).sort((a, b) => a - b),
      },
    }));
    onNotify?.(`Stage ${currentIdx + 1} completed — moved to ${WORKFLOW_STAGES[nextIdx].label}.`);
  };

  const handleAddWidget = (e) => {
    e.preventDefault();
    if (!canEditWidgets) {
      onNotify?.('Current role does not have permission to add widgets.');
      return;
    }
    const trimmed = newWidgetName.trim();
    if (!trimmed) return;

    const id = `widget-${Date.now().toString(36)}`;
    const nextWidget = {
      id,
      name: trimmed,
      type: newWidgetType,
      status: 'draft',
      pinned: false,
      metricValue: 'Pending',
      threshold: 'Needs config',
    };

    onUpdateState((prev) => ({
      ...prev,
      selectedWidgetId: id,
      widgets: [...prev.widgets, nextWidget],
      unsavedDraft: {
        ...prev.unsavedDraft,
        isDirty: true,
      },
    }));
    setNewWidgetName('');
  };

  const handleUpdateSelectedWidget = (patch) => {
    if (!selectedWidget || !canEditWidgets) return;
    onUpdateState((prev) => ({
      ...prev,
      widgets: prev.widgets.map((w) =>
        w.id === selectedWidget.id ? { ...w, ...patch } : w
      ),
      unsavedDraft: {
        ...prev.unsavedDraft,
        isDirty: true,
      },
    }));
  };

  const handleRemoveWidget = (widgetId) => {
    if (!canEditWidgets || widgets.length <= 1) return;
    onUpdateState((prev) => {
      const remaining = prev.widgets.filter((w) => w.id !== widgetId);
      return {
        ...prev,
        widgets: remaining,
        selectedWidgetId:
          prev.selectedWidgetId === widgetId ? remaining[0]?.id || '' : prev.selectedWidgetId,
        unsavedDraft: { ...prev.unsavedDraft, isDirty: true },
      };
    });
  };

  const handleCalculationChange = (field, value) => {
    const parsed = value === '' ? 0 : Number(value);
    onUpdateState((prev) => ({
      ...prev,
      calculations: {
        ...prev.calculations,
        [field]: Number.isFinite(parsed) ? parsed : 0,
      },
      unsavedDraft: {
        ...prev.unsavedDraft,
        isDirty: true,
      },
    }));
  };

  const handleRoleChange = (role) => {
    const preset = ROLE_PRESETS[role];
    if (!preset) return;
    onUpdateState((prev) => ({
      ...prev,
      permissions: { ...preset },
    }));
  };

  const handleTogglePermission = (permKey) => {
    onUpdateState((prev) => ({
      ...prev,
      permissions: {
        ...prev.permissions,
        [permKey]: !prev.permissions[permKey],
      },
    }));
  };

  const handleStartAction = (e) => {
    e.preventDefault();
    const title = newActionTitle.trim();
    if (!title) return;

    const action = {
      id: `act-${Date.now().toString(36)}`,
      title,
      stageIndex: workflow.stageIndex,
      progress: 35,
      status: isOnline ? 'in_progress' : 'queued_offline',
    };

    onUpdateState((prev) => ({
      ...prev,
      pendingActions: [action, ...prev.pendingActions],
      unsavedDraft: { ...prev.unsavedDraft, isDirty: true },
    }));
    setNewActionTitle('');
  };

  const handleAdvanceAction = (actionId) => {
    onUpdateState((prev) => ({
      ...prev,
      pendingActions: prev.pendingActions.map((act) => {
        if (act.id !== actionId) return act;
        const nextProgress = Math.min(100, act.progress + 35);
        return {
          ...act,
          progress: nextProgress,
          status: nextProgress >= 100 ? 'completed' : isOnline ? 'in_progress' : 'queued_offline',
        };
      }),
    }));
  };

  const handleRemoveAction = (actionId) => {
    onUpdateState((prev) => ({
      ...prev,
      pendingActions: prev.pendingActions.filter((act) => act.id !== actionId),
    }));
  };

  const handlePublishDashboard = () => {
    if (!canPublish) {
      onNotify?.('Publish blocked: switch role to Owner or enable canPublish.');
      return;
    }

    onUpdateState((prev) => ({
      ...prev,
      workflow: {
        stageIndex: 3,
        completedStages: [0, 1, 2, 3],
      },
      widgets: prev.widgets.map((w) => ({ ...w, status: 'active' })),
      pendingActions: prev.pendingActions.map((a) => ({
        ...a,
        progress: 100,
        status: 'completed',
      })),
      unsavedDraft: {
        ...prev.unsavedDraft,
        isDirty: false,
      },
    }));
    onNotify?.('Dashboard published and all staged actions completed!');
  };

  return (
    <div
      className="designer-shell"
      ref={scrollContainerRef}
      onScroll={onDashboardScroll}
    >
      {/* Dashboard Title + Role Badge */}
      <div className="designer-title-bar">
        <div className="designer-title-input-wrap">
          <label htmlFor="dashboard-title-input" className="designer-micro-label">
            Active Dashboard Project
          </label>
          <input
            id="dashboard-title-input"
            type="text"
            className="designer-title-input"
            value={dashboardTitle}
            disabled={disabled || !canEditWidgets}
            onChange={(e) =>
              onUpdateState((prev) => ({
                ...prev,
                dashboardTitle: e.target.value,
                unsavedDraft: { ...prev.unsavedDraft, isDirty: true },
              }))
            }
          />
        </div>

        <div className="role-pill-box">
          <span className="designer-micro-label">Active Role</span>
          <select
            aria-label="Active workspace role"
            className="role-select"
            value={permissions.role}
            disabled={disabled}
            onChange={(e) => handleRoleChange(e.target.value)}
          >
            <option value="owner">Owner (Full Access)</option>
            <option value="editor">Editor (No Publish)</option>
            <option value="reviewer">Reviewer (Read-Only)</option>
          </select>
        </div>
      </div>

      {/* 4-Stage Workflow Stepper */}
      <div className="workflow-stepper" role="tablist" aria-label="Dashboard workflow stages">
        {WORKFLOW_STAGES.map((stage, index) => {
          const isCurrent = workflow.stageIndex === index;
          const isDone = workflow.completedStages?.includes(index);
          return (
            <button
              key={stage.id}
              type="button"
              role="tab"
              aria-selected={isCurrent}
              className={`workflow-step ${isCurrent ? 'is-current' : ''} ${
                isDone ? 'is-done' : ''
              }`}
              onClick={() => handleStageSelect(index)}
            >
              <span className="step-index">{isDone ? '✓' : index + 1}</span>
              <span className="step-text">
                <strong>{stage.label}</strong>
              </span>
            </button>
          );
        })}
      </div>

      <div className="stage-context-bar">
        <div>
          <span className="stage-tag">
            Stage {workflow.stageIndex + 1} of {WORKFLOW_STAGES.length}
          </span>
          <span className="stage-desc">{currentStage.description}</span>
        </div>

        <div className="stage-actions">
          {workflow.stageIndex < WORKFLOW_STAGES.length - 1 ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={disabled}
              onClick={handleCompleteStage}
            >
              Complete Stage & Continue →
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={disabled || !canPublish}
              onClick={handlePublishDashboard}
            >
              {canPublish ? 'Publish Dashboard' : 'Publish Restricted'}
            </button>
          )}
        </div>
      </div>

      {/* Selected Components Canvas + Unsaved Config */}
      <div className="designer-section">
        <div className="section-head-row">
          <div>
            <h3>Selected Components & Layout</h3>
            <p className="section-sub">
              Click a widget to select it; component selection, filters, and unsaved edits sync live.
            </p>
          </div>
          <div className="filter-pills" role="group" aria-label="Widget filter">
            {['all', 'active', 'draft'].map((filterKey) => (
              <button
                key={filterKey}
                type="button"
                className={`filter-pill ${activeFilter === filterKey ? 'is-active' : ''}`}
                onClick={() =>
                  onUpdateState((prev) => ({
                    ...prev,
                    navigation: { ...prev.navigation, activeFilter: filterKey },
                  }))
                }
              >
                {filterKey.charAt(0).toUpperCase() + filterKey.slice(1)}
              </button>
            ))}
          </div>
        </div>

        <div className="widgets-grid">
          {filteredWidgets.map((widget) => {
            const isSelected = widget.id === selectedWidget?.id;
            return (
              <div
                key={widget.id}
                role="button"
                tabIndex={0}
                className={`widget-card ${isSelected ? 'is-selected' : ''}`}
                onClick={() =>
                  onUpdateState((prev) => ({
                    ...prev,
                    selectedWidgetId: widget.id,
                  }))
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onUpdateState((prev) => ({
                      ...prev,
                      selectedWidgetId: widget.id,
                    }));
                  }
                }}
              >
                <div className="widget-card-top">
                  <span className="widget-type-tag">{widget.type}</span>
                  <span className={`widget-status-dot status-${widget.status}`}>
                    {widget.status}
                  </span>
                </div>
                <strong className="widget-name">{widget.name}</strong>
                <div className="widget-metric">{widget.metricValue}</div>
                <div className="widget-meta">
                  <span>Rule: {widget.threshold}</span>
                  {widget.pinned && <span className="pinned-chip">Pinned</span>}
                </div>
              </div>
            );
          })}
        </div>

        <form className="inline-add-form" onSubmit={handleAddWidget}>
          <input
            type="text"
            placeholder={
              canEditWidgets
                ? 'Add a new dashboard widget (e.g., Error Rate Trend)...'
                : 'Editing locked for Reviewer role'
            }
            value={newWidgetName}
            disabled={disabled || !canEditWidgets}
            onChange={(e) => setNewWidgetName(e.target.value)}
          />
          <select
            aria-label="New widget type"
            value={newWidgetType}
            disabled={disabled || !canEditWidgets}
            onChange={(e) => setNewWidgetType(e.target.value)}
          >
            <option value="KPI Card">KPI Card</option>
            <option value="Time-Series Chart">Time-Series Chart</option>
            <option value="Live Table">Live Table</option>
            <option value="Alert Stream">Alert Stream</option>
          </select>
          <button
            type="submit"
            className="btn btn-outline-blue btn-sm"
            disabled={disabled || !canEditWidgets || !newWidgetName.trim()}
          >
            + Add Widget
          </button>
        </form>

        {selectedWidget && (
          <div className="selected-inspector-box">
            <div className="selected-inspector-head">
              <strong>Selected Component: {selectedWidget.name}</strong>
              <div className="selected-inspector-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={!canEditWidgets}
                  onClick={() =>
                    handleUpdateSelectedWidget({ pinned: !selectedWidget.pinned })
                  }
                >
                  {selectedWidget.pinned ? 'Unpin' : 'Pin'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={!canEditWidgets}
                  onClick={() =>
                    handleUpdateSelectedWidget({
                      status: selectedWidget.status === 'active' ? 'draft' : 'active',
                    })
                  }
                >
                  Mark {selectedWidget.status === 'active' ? 'Draft' : 'Active'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={!canEditWidgets || widgets.length <= 1}
                  onClick={() => handleRemoveWidget(selectedWidget.id)}
                >
                  Remove
                </button>
              </div>
            </div>

            <div className="selected-fields-row">
              <label>
                <span>Metric Value</span>
                <input
                  type="text"
                  value={selectedWidget.metricValue}
                  disabled={!canEditWidgets}
                  onChange={(e) =>
                    handleUpdateSelectedWidget({ metricValue: e.target.value })
                  }
                />
              </label>
              <label>
                <span>Threshold Rule</span>
                <input
                  type="text"
                  value={selectedWidget.threshold}
                  disabled={!canModifyRules}
                  onChange={(e) =>
                    handleUpdateSelectedWidget({ threshold: e.target.value })
                  }
                />
              </label>
              <label>
                <span>Unsaved Widget Note</span>
                <input
                  type="text"
                  placeholder="Scratchpad note preserved across crashes..."
                  value={unsavedDraft.widgetNote}
                  disabled={!canEditWidgets}
                  onChange={(e) =>
                    onUpdateState((prev) => ({
                      ...prev,
                      unsavedDraft: {
                        ...prev.unsavedDraft,
                        widgetNote: e.target.value,
                        isDirty: true,
                      },
                    }))
                  }
                />
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Temporary Calculations & Permissions Split */}
      <div className="designer-split-grid">
        <div className="designer-section">
          <h3>Temporary Calculations</h3>
          <p className="section-sub">
            Live financial & SLA projections survive offline drops and device switches.
          </p>

          <div className="calc-inputs-grid">
            <label>
              <span>Base Revenue ($)</span>
              <input
                type="number"
                value={calculations.baseRevenue}
                disabled={disabled || !canEditWidgets}
                onChange={(e) => handleCalculationChange('baseRevenue', e.target.value)}
              />
            </label>
            <label>
              <span>Growth (%)</span>
              <input
                type="number"
                value={calculations.growthPct}
                disabled={disabled || !canEditWidgets}
                onChange={(e) => handleCalculationChange('growthPct', e.target.value)}
              />
            </label>
            <label>
              <span>Target SLA (%)</span>
              <input
                type="number"
                step="0.05"
                max="100"
                value={calculations.targetSla}
                disabled={disabled || !canModifyRules}
                onChange={(e) => handleCalculationChange('targetSla', e.target.value)}
              />
            </label>
            <label>
              <span>Reserve (%)</span>
              <input
                type="number"
                value={calculations.reserveRatio}
                disabled={disabled || !canEditWidgets}
                onChange={(e) => handleCalculationChange('reserveRatio', e.target.value)}
              />
            </label>
          </div>

          <div className="calc-results-strip">
            <div>
              <span>Projected</span>
              <strong>{formatCurrency(derived.projectedRevenue)}</strong>
            </div>
            <div>
              <span>Delta</span>
              <strong>+{formatCurrency(derived.monthlyDelta)}</strong>
            </div>
            <div>
              <span>Reserve</span>
              <strong>{formatCurrency(derived.reserveBuffer)}</strong>
            </div>
            <div>
              <span>SLA Budget</span>
              <strong>{derived.errorBudgetMinutes}m/mo</strong>
            </div>
          </div>
        </div>

        <div className="designer-section">
          <h3>Permissions & Guardrails</h3>
          <p className="section-sub">
            Operational permissions travel with your session state across devices.
          </p>

          <div className="permissions-list">
            <label className="perm-toggle">
              <input
                type="checkbox"
                checked={permissions.canEditWidgets}
                onChange={() => handleTogglePermission('canEditWidgets')}
              />
              <span>Edit dashboard widgets & calculations</span>
            </label>
            <label className="perm-toggle">
              <input
                type="checkbox"
                checked={permissions.canModifyRules}
                onChange={() => handleTogglePermission('canModifyRules')}
              />
              <span>Modify SLA thresholds & alert rules</span>
            </label>
            <label className="perm-toggle">
              <input
                type="checkbox"
                checked={permissions.canPublish}
                onChange={() => handleTogglePermission('canPublish')}
              />
              <span>Publish dashboard to production</span>
            </label>
            <label className="perm-toggle">
              <input
                type="checkbox"
                checked={permissions.canExport}
                onChange={() => handleTogglePermission('canExport')}
              />
              <span>Export snapshots & audit state</span>
            </label>
          </div>

          <label className="rule-expression-field">
            <span>Pending Rule Expression</span>
            <input
              type="text"
              value={unsavedDraft.pendingRuleExpression}
              disabled={!canModifyRules}
              onChange={(e) =>
                onUpdateState((prev) => ({
                  ...prev,
                  unsavedDraft: {
                    ...prev.unsavedDraft,
                    pendingRuleExpression: e.target.value,
                    isDirty: true,
                  },
                }))
              }
            />
          </label>
        </div>
      </div>

      {/* Partially Completed Actions Queue */}
      <div className="designer-section">
        <div className="section-head-row">
          <div>
            <h3>Partially Completed Actions</h3>
            <p className="section-sub">
              In-flight tasks pause cleanly offline or mid-workflow and resume on any device.
            </p>
          </div>
        </div>

        <form className="inline-add-form" onSubmit={handleStartAction}>
          <input
            type="text"
            placeholder="Start a multi-step action (e.g., Migrate Q4 metrics schema)..."
            value={newActionTitle}
            disabled={disabled}
            onChange={(e) => setNewActionTitle(e.target.value)}
          />
          <button
            type="submit"
            className="btn btn-outline-blue btn-sm"
            disabled={disabled || !newActionTitle.trim()}
          >
            Start Action
          </button>
        </form>

        <ul className="partial-actions-list">
          {pendingActions.length === 0 ? (
            <li className="partial-action-empty">No partially completed actions queued.</li>
          ) : (
            pendingActions.map((action) => (
              <li key={action.id} className="partial-action-item">
                <div className="partial-action-info">
                  <div className="partial-action-title-row">
                    <strong>{action.title}</strong>
                    <span className={`action-status-chip status-${action.status}`}>
                      {action.status === 'completed'
                        ? 'Completed'
                        : action.status === 'queued_offline'
                          ? 'Queued Offline'
                          : 'In Progress'}
                    </span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${action.progress}%` }}
                    />
                  </div>
                  <span className="partial-action-meta">
                    Stage {action.stageIndex + 1} · {action.progress}% complete
                  </span>
                </div>

                <div className="partial-action-btns">
                  {action.status !== 'completed' && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleAdvanceAction(action.id)}
                    >
                      Resume (+35%)
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => handleRemoveAction(action.id)}
                  >
                    Dismiss
                  </button>
                </div>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}

export default DashboardDesigner;
