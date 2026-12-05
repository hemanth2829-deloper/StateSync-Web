import { useState } from 'react';
import { isOperationalStateEqual, WORKFLOW_STAGES } from '../utils/operationalState';
import { formatExactTime, formatRelativeTime } from '../utils/time';
import './Components.css';

const SOURCE_LABELS = {
  autosave: 'Auto-save',
  manual: 'Snapshot',
  restore: 'Restored',
  'conflict-backup': 'Conflict Backup',
};

function VersionHistory({
  versions,
  currentNote,
  currentOperationalState,
  isOnline,
  loading,
  restoringId,
  savingSnapshot,
  onSaveSnapshot,
  onRestoreVersion,
  onRefresh,
}) {
  const [expandedId, setExpandedId] = useState(null);

  return (
    <aside className="history-card">
      <div className="history-header">
        <div>
          <h2>Version History</h2>
          <p className="history-subtitle">
            {versions.length} saved {versions.length === 1 ? 'version' : 'versions'}
            {!isOnline ? ' · Cached offline' : ''}
          </p>
        </div>

        <div className="history-header-actions">
          <button
            type="button"
            className="btn btn-outline-blue btn-sm"
            onClick={onSaveSnapshot}
            disabled={savingSnapshot}
            title="Save a manual checkpoint of your current note"
          >
            {savingSnapshot ? 'Saving...' : '+ Snapshot'}
          </button>

          {isOnline && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onRefresh}
              disabled={loading}
              title="Refresh version history"
            >
              {loading ? '...' : 'Refresh'}
            </button>
          )}
        </div>
      </div>

      {versions.length === 0 ? (
        <div className="history-empty">
          <p>No saved versions yet.</p>
          <span>
            Versions are captured automatically as you write, or click{' '}
            <strong>+ Snapshot</strong> to save one anytime.
          </span>
        </div>
      ) : (
        <ul className="history-list">
          {versions.map((entry) => {
            const isExpanded = expandedId === entry.id;
            const isIdentical =
              entry.note === currentNote &&
              (!entry.operationalState ||
                isOperationalStateEqual(entry.operationalState, currentOperationalState));
            const isRestoring = restoringId === entry.id;
            const sourceLabel = SOURCE_LABELS[entry.source] || 'Saved';
            const stageIdx = entry.operationalState?.workflow?.stageIndex;
            const stageLabel =
              Number.isInteger(stageIdx) && WORKFLOW_STAGES[stageIdx]
                ? `Stage ${stageIdx + 1}: ${WORKFLOW_STAGES[stageIdx].label}`
                : null;

            return (
              <li key={entry.id} className={`history-item ${isIdentical ? 'is-current' : ''}`}>
                <div className="history-item-top">
                  <div className="history-badges">
                    <span className={`source-badge source-${entry.source || 'autosave'}`}>
                      {sourceLabel}
                    </span>
                    <span className="version-num">v{entry.version}</span>
                  </div>
                  <span className="history-time" title={formatExactTime(entry.createdAt)}>
                    {formatRelativeTime(entry.createdAt)}
                  </span>
                </div>

                <div className="history-meta-row">
                  <span>{entry.charCount ?? entry.note.length} chars</span>
                  {stageLabel && (
                    <>
                      <span>·</span>
                      <span>{stageLabel}</span>
                    </>
                  )}
                  <span>·</span>
                  <span>{entry.device || 'Web Browser'}</span>
                  <span>·</span>
                  <span>{formatExactTime(entry.createdAt)}</span>
                </div>

                <p className={`history-snippet ${isExpanded ? 'expanded' : ''}`}>
                  {entry.note
                    ? isExpanded
                      ? entry.note
                      : entry.note.slice(0, 120) + (entry.note.length > 120 ? '…' : '')
                    : '(Empty workspace)'}
                </p>

                <div className="history-item-actions">
                  {entry.note.length > 120 && (
                    <button
                      type="button"
                      className="btn-link"
                      onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                    >
                      {isExpanded ? 'Show less' : 'Preview full'}
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn btn-restore btn-sm"
                    disabled={isIdentical || Boolean(restoringId)}
                    onClick={() => onRestoreVersion(entry)}
                  >
                    {isIdentical
                      ? 'Current Version'
                      : isRestoring
                        ? 'Restoring...'
                        : 'Restore'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}

export default VersionHistory;
