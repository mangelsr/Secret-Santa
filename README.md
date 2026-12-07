# Secret Santa Family App 🎅🎁

A serverless web application to organize **Secret Santa** gift exchanges for Christmas. It allows family members to register, specify **family members they have already gifted to in previous years** to avoid repeats, and securely dispatch secret assignments to each person via email using **Gmail SMTP** or **AWS SES**.

---

## 🏗️ Overall System Architecture

```
                        [ Client / Web Browser ]
                                    │
                    ┌───────────────┴───────────────┐
                    ▼                               ▼
     [ AWS CloudFront (HTTPS / OAC) ]      [ AWS API Gateway ]
                    │                               │
                    ▼                               ▼
     [ AWS S3 Bucket (Private SPA) ]    [ AWS Lambda (FastAPI) ]
                                                    │
                                    ┌───────────────┴───────────────┐
                                    ▼                               ▼
                          [ AWS DynamoDB Table ]      [ SMTP / AWS SES Email ]
```

### Tech Stack

* **Frontend:** React 19, Vite 8, `pnpm`, CSS3 with Glassmorphic aesthetic and responsive layout.
* **Backend:** FastAPI, Mangum (ASGI adapter), Python 3.14, Pydantic, Boto3.
* **Infrastructure as Code (IaC):** Open Serverless (`osls` v4, `serverless.yml`).
* **AWS Services:** AWS Lambda (container image), AWS ECR, AWS API Gateway, AWS DynamoDB, AWS S3 (private + OAC), AWS CloudFront, AWS SSM Parameter Store, AWS SES.
* **CDN & Routing:** AWS CloudFront CDN with HTTPS redirect and SPA fallback routing (`403`/`404` -> `/index.html`).

---

## 📁 Repository Structure

```
secret-santa/
├── backend/            # FastAPI, DynamoDB, SMTP/SES & Open Serverless (osls v4)
│   ├── app/            # Source code for API, security, services, and draw engine
│   ├── tests/          # Unit tests (draw engine, routes, security, email service)
│   ├── Dockerfile      # AWS Lambda Python 3.14 container image definition
│   ├── pyproject.toml  # Python dependencies and pytest configuration
│   ├── serverless.yml  # AWS Infrastructure orchestration
│   └── README.md       # Backend documentation
│
├── frontend/           # React + Vite (pnpm) SPA
│   ├── src/            # Components, views, and API client
│   ├── tests/          # Frontend API client unit tests (`node --test`)
│   ├── pnpm-lock.yaml
│   └── README.md       # Frontend documentation
│
├── deploy.sh           # End-to-end test, build, and AWS deployment script
└── README.md           # Main project documentation
```

---

## 🚀 Quick Start & Deployment

### Prerequisites

* Node.js v20.19+ (or v22.13+ / v24+) and `pnpm` installed (`npm i -g pnpm`).
* Python 3.14+ and `uv` package manager installed.
* Docker Engine running (required to build and push the Lambda container image to ECR).
* AWS CLI configured (`aws configure`).

### Automated Deployment (Recommended)

Run the root deployment script to verify prerequisites, run backend unit tests, deploy the Lambda container stack via `osls`, configure ECR retention (keeping only the latest `:appimage` and previous untagged image), build the React frontend with the live API Gateway URL, sync assets to S3, and invalidate the CloudFront cache:

```bash
# Basic deployment (defaults to dev stage, us-east-1; loads backend/.env if present)
./deploy.sh

# Deployment with custom stage, region, and verified SES sender email
./deploy.sh --stage prod --region us-east-1 --sender-email "notifications@yourdomain.com"

# Deployment using Gmail SMTP (stores SMTP password in AWS SSM Parameter Store)
./deploy.sh --smtp-user "you@gmail.com" --smtp-password "abcd efgh ijkl mnop"

# Skip backend unit tests before deploying
./deploy.sh --skip-tests
```

If `backend/.env` exists, `deploy.sh` automatically reads `SES_SENDER_EMAIL`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_HOST`, `SMTP_PORT`, and `SMTP_FROM_NAME`.

### Running Tests & Linting

```bash
# Backend unit tests
cd backend
uv sync
uv run pytest

# Frontend unit tests and linter
cd ../frontend
pnpm install
pnpm test
pnpm lint
```

### Manual Step-by-Step Deployment

#### 1. Test and Deploy Backend Stack

```bash
cd backend
uv sync
uv export --no-dev --no-hashes -o requirements.txt
uv run pytest
pnpm install

# Ensure Lambda-compatible single-arch Docker image manifests (no OCI attestations)
export BUILDX_NO_DEFAULT_ATTESTATIONS=1
export DOCKER_DEFAULT_PLATFORM="linux/amd64"

# Deploy backend stack to AWS
pnpm exec osls deploy --stage dev --region us-east-1 --param="sender-email=notifications@yourdomain.com"
```

#### 2. Query API Gateway URL & Build Frontend

```bash
API_URL=$(aws cloudformation describe-stacks \
  --region us-east-1 \
  --stack-name santa-secreto-app-dev \
  --query "Stacks[0].Outputs[?OutputKey=='HttpApiUrl'].OutputValue" \
  --output text)

cd ../frontend
pnpm install
VITE_API_URL="${API_URL%/}/api/v1" pnpm run build
```

#### 3. Sync Frontend to S3 & Invalidate CloudFront

```bash
aws s3 sync dist s3://santa-secreto-frontend-dev --delete --region us-east-1

CF_DIST_ID=$(aws cloudformation describe-stacks \
  --region us-east-1 \
  --stack-name santa-secreto-app-dev \
  --query "Stacks[0].Outputs[?OutputKey=='CloudFrontDistributionId'].OutputValue" \
  --output text)

aws cloudfront create-invalidation --distribution-id "$CF_DIST_ID" --paths "/*"
```
