import { useState } from 'react';
import { WORKFLOW_STAGES } from '../utils/operationalState';
import { formatExactTime } from '../utils/time';
import './Components.css';

function formatOpSummary(opState) {
  if (!opState || typeof opState !== 'object') return null;
  const stageIdx = opState.workflow?.stageIndex ?? 0;
  const stageName = WORKFLOW_STAGES[stageIdx]?.label || `Stage ${stageIdx + 1}`;
  const widgetsCount = Array.isArray(opState.widgets) ? opState.widgets.length : 0;
  const openActions = Array.isArray(opState.pendingActions)
    ? opState.pendingActions.filter((a) => a.status !== 'completed').length
    : 0;
  return `Stage ${stageIdx + 1} (${stageName}) · ${widgetsCount} widgets · ${openActions} open actions`;
}

function ConflictModal({ conflict, resolving, onResolve, onDismiss }) {
  const [mergeMode, setMergeMode] = useState(false);
  const [opMergeStrategy, setOpMergeStrategy] = useState('smart');
  const [mergedText, setMergedText] = useState(() => {
    if (!conflict) return '';
    const local = conflict.localNote || '';
    const cloud = conflict.cloudNote || '';
    if (!local) return cloud;
    if (!cloud) return local;
    return `${local}\n\n--- Cloud Version (${formatExactTime(conflict.cloudUpdatedAt)}) ---\n\n${cloud}`;
  });

  if (!conflict) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="conflict-title">
      <div className="conflict-modal">
        <div className="conflict-header">
          <div>
            <span className="conflict-badge">Sync Conflict Detected</span>
            <h2 id="conflict-title">Choose which version to keep</h2>
            <p>
              This workspace was edited on <strong>{conflict.cloudDevice || 'another device'}</strong> while you had unsynchronized local changes. Nothing has been overwritten.
            </p>
          </div>
          {onDismiss && (
            <button
              type="button"
              className="btn-icon-close"
              onClick={onDismiss}
              aria-label="Resolve later"
              disabled={resolving}
            >
              ×
            </button>
          )}
        </div>

        {!mergeMode ? (
          <>
            <div className="conflict-grid">
              <div className="conflict-panel local-panel">
                <div className="conflict-panel-head">
                  <div>
                    <span className="panel-tag tag-local">This Device (Local)</span>
                    <h3>Your Unsynced Edits</h3>
                  </div>
                  <span className="panel-meta">
                    {(conflict.localNote || '').length} chars · {formatExactTime(conflict.localUpdatedAt)}
                  </span>
                </div>
                {formatOpSummary(conflict.localOperationalState) && (
                  <div className="conflict-op-summary">
                    {formatOpSummary(conflict.localOperationalState)}
                  </div>
                )}
                <pre className="conflict-preview">
                  {conflict.localNote || '(Empty workspace)'}
                </pre>
              </div>

              <div className="conflict-panel cloud-panel">
                <div className="conflict-panel-head">
                  <div>
                    <span className="panel-tag tag-cloud">Cloud (v{conflict.cloudVersion})</span>
                    <h3>{conflict.cloudDevice || 'Other Device'}</h3>
                  </div>
                  <span className="panel-meta">
                    {(conflict.cloudNote || '').length} chars · {formatExactTime(conflict.cloudUpdatedAt)}
                  </span>
                </div>
                {formatOpSummary(conflict.cloudOperationalState) && (
                  <div className="conflict-op-summary">
                    {formatOpSummary(conflict.cloudOperationalState)}
                  </div>
                )}
                <pre className="conflict-preview">
                  {conflict.cloudNote || '(Empty workspace)'}
                </pre>
              </div>
            </div>

            <div className="conflict-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={resolving}
                onClick={() => onResolve('local')}
              >
                {resolving ? 'Resolving...' : 'Keep Local Version'}
              </button>
              <button
                type="button"
                className="btn btn-outline-blue"
                disabled={resolving}
                onClick={() => onResolve('cloud')}
              >
                Use Cloud Version
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={resolving}
                onClick={() => setMergeMode(true)}
              >
                Merge Both Versions
              </button>
            </div>
          </>
        ) : (
          <div className="merge-editor">
            <div className="merge-op-strategy">
              <span className="merge-label">Operational Dashboard State Strategy:</span>
              <div className="merge-strategy-options">
                <label>
                  <input
                    type="radio"
                    name="opMergeStrategy"
                    value="smart"
                    checked={opMergeStrategy === 'smart'}
                    onChange={() => setOpMergeStrategy('smart')}
                  />
                  <span>Smart Merge (combine widgets, stages &amp; open actions)</span>
                </label>
                <label>
                  <input
                    type="radio"
                    name="opMergeStrategy"
                    value="local"
                    checked={opMergeStrategy === 'local'}
                    onChange={() => setOpMergeStrategy('local')}
                  />
                  <span>Keep This Device&apos;s Dashboard State</span>
                </label>
                <label>
                  <input
                    type="radio"
                    name="opMergeStrategy"
                    value="cloud"
                    checked={opMergeStrategy === 'cloud'}
                    onChange={() => setOpMergeStrategy('cloud')}
                  />
                  <span>Use Cloud Device&apos;s Dashboard State</span>
                </label>
              </div>
            </div>

            <label htmlFor="merged-note-area" className="merge-label">
              Edit the combined notes content below before syncing to cloud:
            </label>
            <textarea
              id="merged-note-area"
              className="merge-textarea"
              value={mergedText}
              onChange={(e) => setMergedText(e.target.value)}
            />
            <div className="conflict-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={resolving}
                onClick={() => onResolve('merge', mergedText, opMergeStrategy)}
              >
                {resolving ? 'Saving Merged...' : 'Save & Sync Merged Version'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={resolving}
                onClick={() => setMergeMode(false)}
              >
                Back to Comparison
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default ConflictModal;
