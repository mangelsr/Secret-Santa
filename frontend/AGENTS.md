# Frontend — `AGENTS.md`

Guidance for AI coding agents working in `frontend/`.

## Project Overview

Single Page Application (SPA) for the Secret Santa application built with **React 19**, **Vite 8**, and **pnpm**, deployed statically to AWS S3 + CloudFront.

## Commands

Run all commands from `frontend/`:

```bash
# Install dependencies
pnpm install

# Start Vite dev server (default http://localhost:5173)
pnpm dev

# Run unit and component tests (Vitest + jsdom)
pnpm test

# Run tests with V8 coverage
pnpm test:coverage

# Run linter (oxlint)
pnpm lint

# Build production bundle into dist/
pnpm run build

# Preview production build locally
pnpm preview
```

To point the frontend at a non-local backend, set `VITE_API_URL` (e.g. in `.env.local`). It defaults to `http://localhost:8000/api/v1`.

## Architecture & Directory Layout

- `src/main.jsx` — React DOM mount point.
- `src/App.jsx` — Top-level state management, hash/query URL synchronization (`/#g-xxxx`, `?group=g-xxxx`, `/#tutorial`), group loading, temporary notifications, and modal orchestration.
- `src/index.css` — Global CSS and glassmorphic Christmas theme styling.
- `src/services/api.js` — `fetch` HTTP client for `/api/v1` endpoints (`createGroup`, `getGroupDetails`, `registerParticipant`, `updateParticipant`, `removeParticipant`, `executeDraw`, `exportGroupExcel`, `downloadExcelTemplate`, `importGroupExcel`, `triggerFileDownload`).
- `src/components/`:
  - `Navbar.jsx` — Top bar with home navigation, tutorial link, share-link copy, and group creation trigger.
  - `TutorialPage.jsx` — Step-by-step usage guide rendered at `#tutorial`.
  - `CreateGroupModal.jsx` — Group creation form (group name, organizer email, admin PIN).
  - `RegisterModal.jsx` — Participant registration form with historical exclusions selector and optional personal edit PIN.
  - `EditParticipantModal.jsx` — Participant update modal using admin PIN or personal edit PIN.
  - `DeleteParticipantModal.jsx` — Participant removal confirmation modal using admin PIN.
  - `AdminDrawModal.jsx` — Organizer modal to trigger the draw or retry pending emails.
  - `ExportExcelModal.jsx` — Organizer `.xlsx` export modal (includes assignments after draw).
  - `ImportExcelModal.jsx` — Organizer `.xlsx` bulk import and template download modal (`OPEN` groups only).
- `tests/` — Vitest + Testing Library tests (`setup.js`, `api.test.js`, `app.test.jsx`, `modals.test.jsx`, `tutorial.test.jsx`).
- `vite.config.js`, `vitest.config.js`, `package.json` — Build, test, coverage, and lint configuration.

## Domain & UX Conventions

- **Language**: All user-facing UI copy, labels, notifications, and fallback error messages in `src/` are written in **Spanish**. Keep code identifiers and JSDoc comments in English.
- **Hash Routing**: The SPA is served from S3/CloudFront without a client-side router library. Preserve hash-based navigation (`#g-xxxx` for groups, `#tutorial` for the guide, and `?group=` query parameter support).
- **Confidentiality**: Never display draw assignments in the UI. The participant list only receives and renders masked emails from the backend.
- **API Integration**:
  - Keep `API_BASE_URL` resolved via `import.meta.env?.VITE_API_URL || 'http://localhost:8000/api/v1'`.
  - Send admin/edit passcodes in the `X-Admin-Passcode` header (except `executeDraw`, which sends `admin_passcode` in the JSON body).
  - Preserve `extractFilename` handling of the `Content-Disposition` header for Excel downloads.

## Testing & Verification Guidelines

- Tests run in `jsdom` via Vitest (`tests/setup.js` loads `@testing-library/jest-dom/vitest` and runs `cleanup()` after each test).
- Mock `globalThis.fetch` (or `src/services/api.js` where appropriate) in tests; never make live HTTP requests during unit tests.
- Run both `pnpm test` and `pnpm lint` after making changes, and ensure `pnpm run build` succeeds when modifying imports, assets, or Vite configuration.
