# Backend — `AGENTS.md`

Guidance for AI coding agents working in `backend/` (`santa-secreto-backend`).

## Project Overview

Serverless REST API for the Secret Santa application, built with **FastAPI**, **Mangum** (AWS Lambda ASGI adapter), **Pydantic v2**, **Boto3** (DynamoDB, SSM Parameter Store, SES), and **openpyxl**. Packaged as an AWS Lambda Python 3.14 container image and deployed via **Open Serverless (`osls` v4)**.

## Commands

Run all commands from `backend/`:

```bash
# Install dependencies and create/sync virtual environment
uv sync

# Run local FastAPI dev server (port 8000)
uv run uvicorn app.main:app --reload --port 8000

# Run unit tests
uv run pytest

# Run unit tests with coverage
uv run pytest --cov=app

# Export production dependencies for Docker/Lambda builds
uv export --no-dev --no-hashes -o requirements.txt
```

For full AWS deployment, prefer running `../deploy.sh` from the repository root. If building the Lambda container manually, keep `BUILDX_NO_DEFAULT_ATTESTATIONS=1` and `DOCKER_DEFAULT_PLATFORM="linux/amd64"` so Docker produces Lambda-compatible manifests.

## Architecture & Directory Layout

- `app/main.py` — FastAPI app setup, CORS middleware (`settings.ALLOWED_ORIGINS`, exposing `Content-Disposition`), router registration, and Mangum `handler`.
- `app/api/routes.py` — `/api/v1` endpoints: group creation/lookup, participant CRUD, draw execution/retry, Excel template/export/import, and `/health`.
- `app/core/config.py` — `Settings` loaded from environment variables (`GROUPS_TABLE`, `STAGE`, `AWS_REGION`, `ALLOWED_ORIGINS`, `SES_SENDER_EMAIL`, `SMTP_*`, `MAX_PASSCODE_ATTEMPTS`, `PASSCODE_LOCKOUT_SECONDS`). Resolves `SMTP_PASSWORD` from env or AWS SSM (`SMTP_PASSWORD_PARAM`).
- `app/core/santa_draw.py` — `generate_secret_santa_draw`: randomized backtracking solver with Minimum Remaining Values (MRV) and forward-checking pruning; requires at least 3 participants.
- `app/core/security.py` — PBKDF2-HMAC-SHA256 passcode hashing/verification (with legacy plaintext fallback via `hmac.compare_digest`) and `mask_email`.
- `app/schemas/models.py` — Pydantic request/response models and field validators.
- `app/services/dynamodb.py` — Single-table DynamoDB service (`PK=GROUP#<group_id>`, `SK=METADATA` | `PARTICIPANT#<participant_id>` | `EMAIL#<email_lower>` | assignment items), transactional writes (`transact_write_items`), and domain exceptions (`GroupNotFoundError`, `GroupClosedError`, `DuplicateEmailError`, `ParticipantNotFoundError`, `DrawAlreadyInProgressError`).
- `app/services/email_service.py` — Thread-safe `EmailService` using SMTP (when `SMTP_USER` and `SMTP_PASSWORD` are set) with AWS SES fallback. `app/services/ses.py` is a backward-compatibility alias.
- `app/services/excel_service.py` — `.xlsx` template generation, participant/assignment export, and bulk import parsing (`MAX_IMPORT_BYTES = 2 MB`, `MAX_IMPORT_ROWS = 200`).
- `tests/` — Pytest suite (`test_config.py`, `test_dynamodb.py`, `test_email_service.py`, `test_excel.py`, `test_routes.py`, `test_santa_draw.py`, `test_security.py`).
- `serverless.yml`, `Dockerfile`, `pyproject.toml`, `package.json` — Infrastructure, container, Python, and `osls` configuration.

## Domain Invariants & Security Rules

- **Confidentiality**: Never return unmasked emails in public endpoints (use `mask_email`), and never expose draw assignments in public API responses. Assignments are only dispatched by email or included in organizer-authenticated `/groups/{group_id}/export` workbooks after a draw.
- **Group Lifecycle**: Statuses are `OPEN`, `DRAWING`, `DRAW_PARTIAL`, and `CLOSED`. Participant additions, edits, removals, and Excel imports are only allowed while status is `OPEN`. Draw execution transitions `OPEN` -> `DRAWING` -> `CLOSED` (all emails sent) or `DRAW_PARTIAL` (allows retrying only unsent emails).
- **Authentication & Brute-Force Protection**: Admin actions require `X-Admin-Passcode` (or `admin_passcode` in the draw request body). `PUT /participants/{participant_id}` accepts `X-Admin-Passcode` or personal `X-Edit-Passcode`. Always validate via `_verify_group_admin_passcode` or `_verify_participant_edit_access` so failed-attempt tracking and HTTP 429 lockouts are enforced.
- **Email Safety**: Sanitize email headers and HTML-escape dynamic names/group titles in `email_service.py` before sending.
- **CORS & File Downloads**: Keep `Content-Disposition` listed in `expose_headers` in `app/main.py` so the frontend can read exported `.xlsx` filenames.

## Testing & Change Guidelines

- Tests run entirely offline using mocks and in-memory test doubles (e.g., `InMemoryDynamoDBService` in `tests/test_routes.py`); never hit live AWS services in unit tests.
- `pyproject.toml` sets `pythonpath = ["."]` with `package = false`.
- Keep changes compatible with Python 3.14 and the `Dockerfile` (`requirements.txt` must stay in sync via `uv export` when dependencies change).
- Run `uv run pytest` after any change and verify all tests pass.
