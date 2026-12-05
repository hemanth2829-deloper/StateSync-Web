import { buildResumeSummary, computeDerivedMetrics, formatCurrency } from '../utils/operationalState';
import { formatRelativeTime } from '../utils/time';
import './Components.css';

function StateReconstructionBanner({
  operationalState,
  note,
  lastDevice,
  lastSyncedAt,
  hasPendingChanges,
  isOnline,
  restoredFromDevice,
  onToggleInspector,
  onFocusActiveContext,
  onDismissBanner,
}) {
  const summary = buildResumeSummary({
    operationalState,
    note,
    lastDevice: restoredFromDevice || lastDevice,
    hasPendingChanges,
  });

  const derived = computeDerivedMetrics(operationalState.calculations);
  const inspectorOpen = Boolean(operationalState.navigation?.inspectorOpen);

  return (
    <section className="resume-banner" aria-label="Reconstructed working state">
      <div className="resume-banner-top">
        <div className="resume-banner-copy">
          <div className="resume-pill-row">
            <span className="resume-badge">Exact Working State Restored</span>
            <span className="resume-device-tag">
              Last active on: <strong>{summary.sourceDevice}</strong>
              {lastSyncedAt ? ` · ${formatRelativeTime(lastSyncedAt)}` : ''}
            </span>
          </div>

          <p className="resume-headline">
            You were editing <strong>{summary.dashboardTitle}</strong> in{' '}
            <strong>{summary.modeLabel}</strong> at{' '}
            <strong>
              Stage {summary.stageNumber}/{summary.totalStages} ({summary.stageLabel})
            </strong>
            , with <strong>{summary.selectedWidgetName}</strong> selected
            {summary.openActionsCount > 0
              ? ` and ${summary.openActionsCount} partially completed ${
                  summary.openActionsCount === 1 ? 'action' : 'actions'
                }`
              : ''}
            .
          </p>
        </div>

        <div className="resume-banner-actions">
          {onFocusActiveContext && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onFocusActiveContext}
            >
              Jump to Exact Position
            </button>
          )}
          <button
            type="button"
            className="btn btn-outline-blue btn-sm"
            onClick={onToggleInspector}
          >
            {inspectorOpen ? 'Hide State Inspector' : 'Inspect State (8/8)'}
          </button>
          {onDismissBanner && (
            <button
              type="button"
              className="btn-icon-close"
              onClick={onDismissBanner}
              aria-label="Dismiss reconstruction banner"
            >
              ×
            </button>
          )}
        </div>
      </div>

      {inspectorOpen && (
        <div className="state-inspector-grid">
          <div className="inspector-item">
            <span className="inspector-label">1. UI Position</span>
            <span className="inspector-val">
              Scroll {Math.round(operationalState.uiPosition?.dashboardScrollTop || 0)}px · Cursor{' '}
              {operationalState.uiPosition?.editorSelectionStart || 0}:
              {operationalState.uiPosition?.editorSelectionEnd || 0}
            </span>
          </div>
          <div className="inspector-item">
            <span className="inspector-label">2. Unsaved Work</span>
            <span className="inspector-val">
              {hasPendingChanges || operationalState.unsavedDraft?.isDirty
                ? isOnline
                  ? 'Pending cloud sync'
                  : 'Queued offline locally'
                : 'Synced across devices'}
            </span>
          </div>
          <div className="inspector-item">
            <span className="inspector-label">3. Workflow Stage</span>
            <span className="inspector-val">
              Stage {summary.stageNumber}/{summary.totalStages}: {summary.stageLabel}
            </span>
          </div>
          <div className="inspector-item">
            <span className="inspector-label">4. Selected Component</span>
            <span className="inspector-val">
              {summary.selectedWidgetName} ({operationalState.widgets.length} total)
            </span>
          </div>
          <div className="inspector-item">
            <span className="inspector-label">5. Temp Calculations</span>
            <span className="inspector-val">
              Projected {formatCurrency(derived.projectedRevenue)} (+{operationalState.calculations.growthPct}%)
            </span>
          </div>
          <div className="inspector-item">
            <span className="inspector-label">6. Navigation State</span>
            <span className="inspector-val">
              Mode: {summary.modeLabel} · Filter: {operationalState.navigation?.activeFilter || 'all'}
            </span>
          </div>
          <div className="inspector-item">
            <span className="inspector-label">7. Permissions</span>
            <span className="inspector-val">
              Role: {operationalState.permissions?.role?.toUpperCase()} · Publish:{' '}
              {operationalState.permissions?.canPublish ? 'Allowed' : 'Restricted'}
            </span>
          </div>
          <div className="inspector-item">
            <span className="inspector-label">8. Partial Actions</span>
            <span className="inspector-val">
              {summary.openActionsCount} active ·{' '}
              {operationalState.pendingActions.filter((a) => a.status === 'completed').length} completed
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

export default StateReconstructionBanner;
