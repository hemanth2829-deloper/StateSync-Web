import { useState } from 'react';
import { apiRequest } from './config/api';
import './Auth.css';

function Auth({ onLogin, expiredMessage = '' }) {
  const [isLogin, setIsLogin] = useState(true);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState(expiredMessage);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage('');
    setLoading(true);

    try {
      const endpoint = isLogin ? '/login' : '/register';
      const payload = isLogin ? { email, password } : { name, email, password };

      const data = await apiRequest(endpoint, {
        method: 'POST',
        body: payload,
      });

      localStorage.setItem('statesync_token', data.token);
      localStorage.setItem('statesync_user', JSON.stringify(data.user));

      onLogin(data.user, data.token);
    } catch (error) {
      if (error.isNetworkError) {
        setMessage('You appear to be offline. Connect to the internet to sign in.');
      } else {
        setMessage(error.message || 'Authentication failed');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-shell">
        <section className="auth-hero">
          <div className="auth-brand">
            <img src="/statesync.svg" alt="StateSync logo" className="auth-logo" />
            <div>
              <span className="auth-brand-title">
                State<span>Sync</span>
              </span>
              <p className="auth-brand-sub">Websites That Resume Themselves</p>
            </div>
          </div>

          <h1>Never lose a single thought, refresh, or offline edit.</h1>
          <p className="auth-hero-copy">
            StateSync saves every keystroke locally in real time, keeps working when the internet drops, and automatically syncs across your phone, tablet, and desktop.
          </p>

          <ul className="auth-features">
            <li>
              <span className="feature-dot" />
              <div>
                <strong>Instant Local Saving</strong>
                <span>Dual persistence in LocalStorage & IndexedDB</span>
              </div>
            </li>
            <li>
              <span className="feature-dot" />
              <div>
                <strong>Offline-First Editing</strong>
                <span>Refresh or close the browser without losing changes</span>
              </div>
            </li>
            <li>
              <span className="feature-dot" />
              <div>
                <strong>Conflict Resolution & Version History</strong>
                <span>Safe cross-device merging and one-click restore</span>
              </div>
            </li>
          </ul>
        </section>

        <form className="auth-card" onSubmit={handleSubmit}>
          <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={isLogin}
              className={`auth-tab ${isLogin ? 'active' : ''}`}
              onClick={() => {
                setIsLogin(true);
                setMessage('');
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!isLogin}
              className={`auth-tab ${!isLogin ? 'active' : ''}`}
              onClick={() => {
                setIsLogin(false);
                setMessage('');
              }}
            >
              Create Account
            </button>
          </div>

          <h2>{isLogin ? 'Welcome back' : 'Create your workspace'}</h2>
          <p className="auth-card-desc">
            {isLogin
              ? 'Sign in to resume your synced cloud workspace.'
              : 'Get your personal offline-ready workspace in seconds.'}
          </p>

          {!isLogin && (
            <div className="field-group">
              <label htmlFor="auth-name">Full Name</label>
              <input
                id="auth-name"
                type="text"
                placeholder="Jane Doe"
                value={name}
                onChange={(e) => setName(e.target.value)}
                minLength={2}
                required
              />
            </div>
          )}

          <div className="field-group">
            <label htmlFor="auth-email">Email Address</label>
            <input
              id="auth-email"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="field-group">
            <label htmlFor="auth-password">Password</label>
            <input
              id="auth-password"
              type="password"
              placeholder="Minimum 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={8}
              required
            />
          </div>

          {message && (
            <div className="auth-message" role="alert">
              {message}
            </div>
          )}

          <button type="submit" className="auth-submit" disabled={loading}>
            {loading
              ? 'Please wait...'
              : isLogin
                ? 'Sign In to Workspace'
                : 'Create Workspace'}
          </button>
        </form>
      </div>
    </div>
  );
}

export default Auth;
