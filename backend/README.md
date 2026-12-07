# Secret Santa Backend 🐍⚙️

Serverless Backend written in **FastAPI** and packaged as an **AWS Lambda** container image (`Python 3.14`) using **Mangum** and **Open Serverless (`osls` v4)**.

---

## 🛠️ Tech Stack & Libraries

* **FastAPI:** Asynchronous web framework for building the RESTful API.
* **Mangum:** ASGI adapter to run FastAPI inside AWS Lambda.
* **Boto3:** AWS SDK for **DynamoDB** operations, **AWS SSM Parameter Store** secret resolution (`SMTP_PASSWORD_PARAM`), and transactional emails via **AWS SES**.
* **Email Dispatch (`app/services/email_service.py`):** Supports **Gmail / SMTP** (with password loaded from env or SSM `SecureString`) and **AWS SES**.
* **Security (`app/core/security.py`):** Passcode hashing/verification, email masking in public responses, and passcode brute-force lockout (`MAX_PASSCODE_ATTEMPTS`, `PASSCODE_LOCKOUT_SECONDS`).
* **Pydantic:** Data validation and settings management using Python type annotations.
* **Open Serverless (`osls` v4):** Infrastructure as Code definition (`serverless.yml`).

---

## 🎲 Secret Santa Draw Engine (`app/core/santa_draw.py`)

The draw engine solves historical exclusion constraints using a **Randomized Backtracking Algorithm over a Directed Graph**:

1. For each participant $u$, get their set of exclusions $E(u)$ (family members they gifted to in previous years).
2. Filter invalid targets: $v \neq u$ and $v \notin E(u)$.
3. Recursively explore assignments where every participant gives exactly 1 gift and receives 1 gift.
4. If constraints form an impossible graph, it returns a user-friendly HTTP 400 error suggesting to revise exclusion rules.

---

## 📡 REST API Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/v1/groups` | Create a new Christmas group with an admin passcode |
| `GET` | `/api/v1/groups/{group_id}` | Get group details and public list of participants (emails masked) |
| `POST` | `/api/v1/groups/{group_id}/participants` | Register a participant specifying historical exclusions and optional edit PIN |
| `PUT` | `/api/v1/groups/{group_id}/participants/{participant_id}` | Update a participant (Requires `X-Admin-Passcode` or personal `X-Edit-Passcode`) |
| `DELETE` | `/api/v1/groups/{group_id}/participants/{participant_id}` | Remove a participant (Requires `X-Admin-Passcode` header) |
| `POST` | `/api/v1/groups/{group_id}/draw` | Execute secret draw (or retry pending emails) via SMTP / AWS SES |
| `GET` | `/api/v1/health` | Lambda service healthcheck |

---

## 💻 Local Development & Testing

```bash
# 1. Install dependencies and create virtual environment using uv
uv sync

# 2. Run local FastAPI dev server
uv run uvicorn app.main:app --reload --port 8000

# 3. Run backend unit test suite (draw engine, routes, security, email service)
uv run pytest
```

---

## 🚀 AWS Deployment

Prefer running `../deploy.sh` from the repository root. If deploying the backend manually:

```bash
uv sync
uv export --no-dev --no-hashes -o requirements.txt
uv run pytest
pnpm install

export BUILDX_NO_DEFAULT_ATTESTATIONS=1
export DOCKER_DEFAULT_PLATFORM="linux/amd64"
pnpm exec osls deploy --stage dev --region us-east-1
```
