# JobGoblin

[![CI](https://github.com/GazzaCode/JobGoblin/actions/workflows/ci.yml/badge.svg)](https://github.com/GazzaCode/JobGoblin/actions/workflows/ci.yml)

JobGoblin is a full-stack job discovery and application workflow system. It brings job import, ranking, application tracking, document generation and guarded browser assistance into one inspectable workflow.

The project began with a practical problem: job-search work was fragmented across websites, documents and repeated form entry. The product reduces that repetition without allowing AI or automation to invent applicant facts or submit an application without review.

![JobGoblin dashboard](docs/images/jobgoblin-dashboard.png)

## Portfolio highlights

- Angular application with a Node.js API and SQLite persistence.
- Multi-source job discovery with Australia-aware eligibility and deduplication.
- Direct advert import using structured data, safe HTML extraction or user-supplied text.
- Structured LLM analysis with evidence fields, schema validation and deterministic fallback behaviour.
- Resume and cover-letter generation tied to persistent job records.
- Application pipeline with saved status, outcomes, documents, task events and user answers.
- Guarded Playwright worker that stops for unknown facts, authentication, CAPTCHA and final review.
- Automated backend, frontend and browser-safety tests.

## Architecture

```mermaid
flowchart LR
    U["Applicant"] --> UI["Angular frontend"]
    UI --> API["Node.js API"]
    API --> DB["SQLite"]
    API --> SRC["Permitted job-source adapters"]
    API --> IMP["Safe advert import pipeline"]
    API --> AI["Structured AI providers"]
    API --> DOC["Application document services"]
    API --> TASK["Application task queue"]
    TASK --> PW["Isolated Playwright worker"]
    PW --> REVIEW["User review - no automatic submit"]
```

The frontend and backend remain independent applications connected by JSON endpoints under `/api`. Business rules, persistence and provider access stay in the backend; UI state and user interaction stay in Angular.

## AI and reliability design

AI output is treated as untrusted input:

- Responses must satisfy versioned schemas before being stored or displayed.
- Important recommendations include evidence rather than only a score.
- Deterministic providers keep core workflows usable without an API key.
- Failed regenerations do not replace the latest successful result.
- Applicant facts come from verified profile data or explicit user answers.
- Browser automation has no final-submit operation.

## Job import safety

Public URL retrieval is deliberately defensive. It accepts only credential-free HTTP/HTTPS URLs, rejects private and loopback destinations, re-checks redirects, limits response time and size, accepts text/HTML only, and does not execute remote JavaScript or send browser cookies.

SEEK and LinkedIn are user-assisted sources. JobGoblin recognises those domains but does not scrape them or bypass access controls. Users can paste the advert text or enter the role manually.

## Technology

| Layer | Technology |
|---|---|
| Frontend | Angular, TypeScript, Angular Material, RxJS |
| Backend | Node.js, JavaScript, REST APIs |
| Data | SQLite |
| AI | Structured OpenAI integration plus deterministic fallbacks |
| Automation | Playwright worker with explicit review boundaries |
| Delivery | Docker-compatible services, npm scripts, GitHub Actions |

## Run locally

### Requirements

- Node.js 22.5 or newer
- npm
- Optional OpenAI API key for remote analysis
- Optional Adzuna credentials for broader Australian discovery

Start the backend:

```powershell
cd backend
npm install
Copy-Item .env.example .env
npm run dev
```

Start the frontend in another terminal:

```powershell
cd frontend
npm install
npm start
```

Open <http://localhost:4200>. The development proxy forwards `/api` to the backend on <http://localhost:4310>.

The optional local application fixture under `local-application-site/` demonstrates happy-path, unknown-question, login and CAPTCHA states without touching a real employer website.

## Quality checks

```powershell
cd backend
npm run check
npm test

cd ../frontend
npm run check
```

Tests cover scoring, location eligibility, provider isolation, advert import, persistence, application documents, question handling and the zero-submission browser boundary.

## Configuration and private data

- Copy `backend/.env.example` to `backend/.env` for local configuration.
- Never commit `.env` files or API credentials.
- Runtime databases, generated application documents and browser profiles live under `backend/data/` and are ignored by Git.
- The public repository contains synthetic test applicants only.
- See [SECURITY.md](SECURITY.md) before reporting a security issue.

## Known limitations

- Imports one advert at a time; there is not yet an email/import inbox.
- Logged-in pages and JavaScript-only adverts require user-supplied text or manual entry.
- Browser assistance is intentionally conservative and stops for many uncertain states.
- The application is designed for local single-user use rather than hosted multi-tenancy.

