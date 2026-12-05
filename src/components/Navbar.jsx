import './Components.css';

function Navbar({
  user,
  isOnline,
  syncState,
  statusText,
  canInstall,
  onInstallApp,
  onLogout,
}) {
  const initials = (user?.name || 'U')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');

  return (
    <header className="navbar">
      <div className="navbar-brand">
        <img src="/statesync.svg" alt="StateSync logo" className="brand-logo" />
        <div className="brand-text">
          <span className="brand-name">
            State<span>Sync</span>
          </span>
          <span className="brand-subtitle">Websites That Resume Themselves</span>
        </div>
      </div>

      <div className="navbar-indicators">
        <div
          className={`network-pill ${isOnline ? 'online' : 'offline'}`}
          title={isOnline ? 'Connected to the internet' : 'No internet connection'}
        >
          <span className="status-dot" />
          <span>{isOnline ? 'Online' : 'Offline'}</span>
        </div>

        <div className={`sync-pill sync-${syncState}`} aria-live="polite">
          <span className="sync-dot" />
          <span>{statusText}</span>
        </div>
      </div>

      <div className="navbar-actions">
        {canInstall && (
          <button
            type="button"
            className="btn btn-outline-blue btn-sm"
            onClick={onInstallApp}
          >
            Install App
          </button>
        )}

        <div className="user-profile" title={user?.email}>
          <div className="user-avatar">{initials}</div>
          <div className="user-meta">
            <span className="user-name">{user?.name}</span>
            <span className="user-email">{user?.email}</span>
          </div>
        </div>

        <button type="button" className="btn btn-logout" onClick={onLogout}>
          Logout
        </button>
      </div>
    </header>
  );
}

export default Navbar;
