
import { useEffect, useState } from 'react';
import Auth from './Auth';
import './App.css';

const API_URL = 'https://statesync-web-backend.onrender.com/api';

function App() {
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('statesync_user')) || null;
    } catch {
      return null;
    }
  });

  const [note, setNote] = useState('');
  const [status, setStatus] = useState('Loading workspace...');
  const [loaded, setLoaded] = useState(false);

  const token = localStorage.getItem('statesync_token');
  const storageKey = user ? `statesync-note-${user.id}` : '';

  // Load the logged-in user's workspace
  useEffect(() => {
    if (!user || !token) {
      setLoaded(false);
      return;
    }

    let cancelled = false;

    setLoaded(false);
    setNote(localStorage.getItem(storageKey) || '');
    setStatus('Loading workspace...');

    fetch(`${API_URL}/workspace`, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    })
      .then(response => {
        if (!response.ok) {
          throw new Error('Unable to load workspace');
        }
        return response.json();
      })
      .then(data => {
        if (cancelled) return;

        setNote(data.note || '');
        setLoaded(true);
        setStatus('Workspace loaded');
      })
      .catch(() => {
        if (cancelled) return;

        setStatus('Offline - saved on this device');
        setLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, [user, token, storageKey]);

  // Automatically save the workspace
  useEffect(() => {
    if (!user || !token || !loaded) return;

    setStatus('Saving...');

    const timer = setTimeout(async () => {
      localStorage.setItem(storageKey, note);

      try {
        const response = await fetch(`${API_URL}/workspace`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ note })
        });

        if (!response.ok) {
          throw new Error('Save failed');
        }

        setStatus('All changes saved');
      } catch {
        setStatus('Offline - saved on this device');
      }
    }, 700);

    return () => clearTimeout(timer);
  }, [note, loaded, user, token, storageKey]);

  const handleLogout = () => {
    localStorage.removeItem('statesync_token');
    localStorage.removeItem('statesync_user');

    setUser(null);
    setNote('');
    setLoaded(false);
  };

  if (!user) {
    return <Auth onLogin={setUser} />;
  }

  return (
    <div className="app">
      <header className="navbar">
        <h2>State<span>Sync</span></h2>

        <div className="save-status">
          ● {status}
        </div>

        <button onClick={handleLogout}>
          Logout
        </button>
      </header>

      <main className="main">
        <section className="welcome">
          <p className="tagline">YOUR WORK, ALWAYS IN SYNC</p>
          <h1>Welcome, {user.name}.</h1>
          <p>Your workspace remembers where you left off.</p>
        </section>

        <section className="workspace">
          <div className="workspace-header">
            <h2>My Workspace</h2>
            <span>Auto-save enabled</span>
          </div>

          <textarea
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder="Start typing your notes here..."
            disabled={!loaded}
          />

          <div className="workspace-footer">
            <span>{note.length} characters</span>
            <span>Workspace sync enabled</span>
          </div>
        </section>

        <p className="footer">
          StateSync Web — Pick up exactly where you left off.
        </p>
      </main>
    </div>
  );
}

export default App;
