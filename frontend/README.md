# Secret Santa Frontend ⚛️🎁

Single Page Application (SPA) built with **React**, powered by **Vite**, and managed using **`pnpm`**.

---

## 🎨 UI Features

* **Festive Christmas Aesthetic:** Gold, emerald green, and festive red gradients with **Glassmorphic Cards**.
* **Historical Exclusion Manager:** Interactive tag multi-select component enabling each user to select family members they **already gifted to in previous years**.
* **Result Confidentiality:** The UI only displays the registered members list (with masked emails); secret assignments are 100% confidential and dispatched directly via email (SMTP / AWS SES).
* **1-Click Share Link:** Copy group URL (`/#g-xxxx`) to share with family via messaging apps or email.

---

## 🧩 Key Components

* `src/App.jsx`: Main state control, group hash detection (`/#g-xxxx` and `/#tutorial`), and conditional view rendering.
* `src/components/Navbar.jsx`: Festive header with group creation modal trigger, tutorial link, and link copy button.
* `src/components/CreateGroupModal.jsx`: Modal to create a new group with admin email and admin PIN.
* `src/components/RegisterModal.jsx`: Participant signup modal with exclusions tag selector and optional edit PIN.
* `src/components/EditParticipantModal.jsx`: Modal to update a participant's details and exclusions using the admin PIN or personal edit PIN.
* `src/components/DeleteParticipantModal.jsx`: Confirmation modal to remove a participant using the admin PIN.
* `src/components/AdminDrawModal.jsx`: Organizer confirmation modal to lock the group and dispatch assignment emails (or retry pending ones).
* `src/components/TutorialPage.jsx`: Step-by-step usage guide view rendered at `#tutorial`.
* `src/services/api.js`: Fetch HTTP API client interfacing with AWS API Gateway / FastAPI.

---

## 💻 `pnpm` Commands

```bash
# Install dependencies
pnpm install

# Start local dev server
pnpm dev

# Run unit tests (tests/api.test.js)
pnpm test

# Run linter (oxlint)
pnpm lint

# Build for production (output generated in dist/)
pnpm run build

# Preview production build locally
pnpm preview
```

---

## 🌐 Environment Variables Configuration

Create a `.env.local` file to override the API endpoint URL (defaults to `http://localhost:8000/api/v1`):

```env
VITE_API_URL=https://xxxxxxxxxx.execute-api.us-east-1.amazonaws.com/api/v1
```
