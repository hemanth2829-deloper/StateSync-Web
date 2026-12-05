# StateSync Web – Websites That Resume Themselves

StateSync Web (`SNH-WD-01`) is an offline-first, cross-device web application and Progressive Web App (PWA) that captures and reconstructs a user's **complete operational working state**—across device switches, offline drops, tab closes, and browser crashes—rather than only restoring saved text.

## Features

- **Full Operational State Reconstruction (8/8 Dimensions)**:
  1. **UI Position**: Preserves dashboard scroll offsets, editor scroll position, and cursor/selection range (`beforeunload` + live debounced capture).
  2. **Unsaved Work**: Keystrokes, widget drafts, and rule expressions are saved instantaneously to `LocalStorage` and `IndexedDB` with live sync indicators (`Saving...`, `Saved locally`, `Syncing with cloud`, `All changes synced`).
  3. **Workflow Stage**: Interactive 4-stage **Dashboard Designer** (`Data & Metrics` → `Layout & Widgets` → `Rules & Permissions` → `Review & Publish`).
  4. **Selected Components**: Add, filter, pin, select, and configure live dashboard widgets with component state preserved across devices.
  5. **Temporary Calculations**: Live financial & SLA projections (projected revenue, delta, reserve buffer, error budget) persist mid-calculation.
  6. **Navigation State**: Active workspace mode (`Dashboard Designer` vs `Notes & Specs`), widget filters, and State Inspector toggle restore automatically.
  7. **Permissions & Guardrails**: Role presets (`Owner`, `Editor`, `Reviewer`) and granular capability toggles travel with session state.
  8. **Partially Completed Actions**: Multi-step tasks can pause mid-progress or queue offline and resume on another device.
- **Cross-Device Resume Banner & State Inspector**: Displays *"You were editing `<dashboard>` at Stage `<N/4>`, with `<widget>` selected and `<N>` partially completed actions"* alongside a live 8-dimension inspector.
- **Offline Editing & Auto-Sync**: Work completely offline; unsynchronized changes survive refreshes and browser restarts and upload automatically with exponential backoff retry when connectivity returns.
- **Cross-Device Sync & Conflict Resolution**: Optimistic version tracking (`409` on conflict) detects concurrent edits across devices for both notes and `operationalState`, letting users choose **Keep Local**, **Use Cloud**, or **Merge Both**.
- **Version History**: Automatic checkpoints, manual snapshots (`+ Snapshot`), conflict backups, and one-click non-destructive full-state restoration.
- **Progressive Web App (PWA)**: Installable on desktop and mobile with Service Worker offline caching via `vite-plugin-pwa`.

## Tech Stack

- **Frontend**: React 19, Vite, HTML5, CSS3, IndexedDB, LocalStorage, Service Workers (`vite-plugin-pwa`)
- **Backend**: Node.js, Express 5, REST API, JWT, bcryptjs
- **Database**: MongoDB Atlas, Mongoose

## Getting Started

### 1. Backend Setup

```bash
cd server
npm install
```

Configure `server/.env`:

```env
MONGO_URI=your_mongodb_atlas_connection_string
JWT_SECRET=your_long_random_secret
PORT=5000
```

Start the backend server:

```bash
npm start
```

### 2. Frontend Setup

```bash
npm install
npm run dev
```

In development on `localhost`, the frontend automatically targets `http://localhost:5000/api` unless `VITE_API_URL` is set (see `.env.example`).

### 3. Production Build & Tests

```bash
npm run lint
npm run build
cd server && node --test server.test.js
```

### 4. Demo Walkthrough (`SNH-WD-01`)

1. Start the backend (`cd server && npm start`) and frontend (`npm run dev`), then sign in.
2. In **Dashboard Designer**, advance to Stage 2/3, select a widget, tweak **Temporary Calculations**, and start a **Partially Completed Action**.
3. Toggle **Offline** in browser DevTools, continue editing widgets or notes (note the `Saved locally` indicator), and refresh the page—your exact stage, selection, scroll, and queued actions reconstruct immediately.
4. Restore connectivity to trigger automatic cloud sync, then sign in from a second browser/device to see the **Exact Working State Restored** banner and test **Conflict Resolution** and **Version History** restore.

## API Endpoints

- `POST /api/register` — Register a new user and initialize workspace
- `POST /api/login` — Authenticate user and issue JWT
- `GET /api/me` — Verify authenticated user session
- `GET /api/workspace` — Fetch user workspace and revision metadata
- `POST /api/workspace` & `PUT /api/workspace/sync` — Save/sync workspace with optimistic conflict detection (`409` on conflict)
- `GET /api/workspace/versions` — Fetch version history
- `POST /api/workspace/versions` — Create a manual snapshot
- `POST /api/workspace/versions/:versionId/restore` — Restore a previous version safely
