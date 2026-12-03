# Shark Tank Arena

![React 19](https://img.shields.io/badge/React-19-149ECA)
![Node.js 22.12 or newer](https://img.shields.io/badge/Node.js-%3E%3D22.12-339933)
![MongoDB](https://img.shields.io/badge/Database-MongoDB-47A248)

Shark Tank Arena is an educational startup pitching application for founders, hosts and audiences. Founders prepare business profiles and pitch decks, hosts schedule events, and fictional AI investors support simulated questions and investment negotiations.

The problem is to combine repeatable pitch practice with consistent investor behavior, understandable financial calculations and audience participation. The proposed solution separates AI suggestions from server-validated state changes and financial commitments.

Use cases include classroom entrepreneurship exercises, startup competition preparation, hosted mock investor events and demonstrations of AI workflow orchestration.

> **Audit baseline.** This README describes committed application revision 77e5733. The repository is under active integration. Source availability and default-server availability differ in several areas, as detailed below. Uncommitted changes observed during the audit include AI helpers, scorecard/admin/coach work and server integration. Those changes are outside this documentation commit.

## Contents

- [Implementation status](#implementation-status)
- [Features](#features)
- [Technology stack](#technology-stack)
- [Architecture](#architecture)
- [API reference](#api-reference)
- [Socket.IO protocol](#socketio-protocol)
- [Database design](#database-design)
- [Financial rules](#financial-rules)
- [Installation](#installation)
- [Usage](#usage)
- [Deployment](#deployment)
- [Testing](#testing)
- [Contributors](#contributors)
- [Known limitations and next steps](#known-limitations-and-next-steps)

## Implementation status

| Area | Committed implementation |
| --- | --- |
| Accounts | Founder/host signup, login, database-backed sessions and role checks are mounted |
| Startup preparation | CRUD, revision checks, private PDF upload/download, Gemini analysis and confirmation are mounted |
| Events | Host event management, scheduling, investor lookup and practice pitch routes are mounted |
| UI | Landing, role dashboards, startup/deck forms, event screens, pitch lobby and live-stage components |
| AI investors | Graph, persistence, provider adapter, demo responses and controllers exist; the default app does not initialize or mount the AI engine |
| Live stage | Socket server, transcript publication, polls, reactions and negotiation services exist; the default entry point does not attach Socket.IO |
| Legacy acceptance | A bearer-protected ACCEPT route is mounted for the earlier document structure |
| Audience joining | Supporting controllers and middleware exist; joining/session routes are absent from the mounted router |
| Scorecards | A basic collection schema exists; scorecard export and admin APIs are absent from the committed router |

Several committed modules import AI helper files that were untracked at audit time. A clean checkout may fail imports until those dependencies are committed. Local successful builds cannot establish clean-clone readiness.

## Features

The following workflows are implemented in the current source. Availability depends on the database and provider configuration described under Installation. The earlier implementation-status audit above remains tied to revision 77e5733.

- Founder and host accounts with role-based dashboards.
- Startup profiles with revision checks, editable deck extraction and explicit confirmation.
- Private PDF upload/download and Gemini-assisted business information extraction.
- Host events with five-investor panels, pitch scheduling and practice pitch setup.
- AI investor questions, simulated offers and negotiation logic.
- Scorecard views and PDF export, admin investor tools and counter-offer coaching.

The routes for these workflows are defined in [the arena router](server/src/routes/arena.js). A configured end-to-end run is required to verify provider responses and live interactions.

## Technology stack

These roles follow the implementation. Formal technology-selection decisions are not recorded in the repository.

| Technology | Role and design fit |
| --- | --- |
| React 19 and React Router 7 | Components, nested layouts and role-specific navigation |
| Vite 7 and Tailwind CSS 4 | Frontend bundling and shared styling |
| Axios, Lucide, Framer Motion | HTTP calls, icons and reduced-motion-aware transitions |
| Express 5 | Modular asynchronous endpoints and shared error middleware |
| MongoDB and Mongoose 9 | Nested panels/offers, references, constraints and transactional settlement |
| Zod 4 | Strict request and structured AI-output validation |
| Gemini SDK | Deck interpretation and investor model calls |
| LangGraph and MongoDB checkpoints | Resumable question/answer orchestration |
| Socket.IO 4 | Rooms, acknowledgements and stage updates |
| bcrypt and jsonwebtoken | Password hashing and token-based identity support |
| Cloudinary and pdf-parse | Private PDF storage and selectable-text extraction |
| Vitest, Supertest and ESLint | Unit/integration checks and static analysis |

Exact installed versions are pinned by [package-lock.json](package-lock.json).

## Architecture

### High-level design

Solid edges represent the default HTTP application. Dashed edges identify components awaiting integration in this baseline.

```mermaid
flowchart LR
  B["React browser"] --> R["Express REST API"]
  R --> M["MongoDB"]
  R --> C["Private Cloudinary PDF storage"]
  R --> G["Gemini deck extraction"]
  B -.-> S["Socket.IO stage server"]
  S -.-> T["Stage and negotiation services"]
  T -.-> A["LangGraph investor engine"]
  A -.-> G
  A -.-> M
  T -.-> M
```

### Core modules and low-level responsibilities

| Module | Responsibilities and boundaries |
| --- | --- |
| client/src/main.jsx and routes/AppRoutes.jsx | Browser router, authentication context, nested public/account pages and lazy stage loading |
| context/AuthContext.jsx and services/api.js | Session restoration, sign-in/out and shared HTTP transport |
| components/StartupForm.jsx | Editable business fields and explicit adoption of extracted values |
| controllers/startups.js | Ownership, revision checks, upload, download, analysis and confirmation |
| services/pdf.js and pdfWorker.js | Bounded PDF text processing in a worker process |
| services/deckStorage.js | Private asset upload/download and cleanup |
| services/deckAnalysis.js | Structured extraction, evidence checks and transient-provider retries |
| controllers/events.js and services/arena.js | Host ownership, five-shark panels, scheduling and eligibility |
| services/pitchState.js | Legal transitions, deadlines, offer validity and optimistic updates |
| services/pitchAi.js | Graph start/resume, persisted sessions and public response projection |
| ai/graph/investorGraph.js | Investor selection, questions, founder interruption, private evaluations and offers |
| services/finance.js and negotiation.js | Deterministic calculations, offer versions, retry identity and budget settlement |
| services/stage.js and realtime/live.js | Role-authorized actions, snapshots, transcript synchronization and broadcast rooms |

### Multi-agent orchestration

The graph controls successive investor calls. It waits for founder input and updates private evaluations for the panel before selecting another turn. Decisions are validated before offers are persisted.

```mermaid
flowchart TD
  Load["Load confirmed startup and five personas"] --> Moderate["Moderate founder pitch"]
  Moderate --> Check{"Q&A complete?"}
  Check -->|No| Select["Select relevant investor with fairness rules"]
  Select --> Question["Generate and validate new question"]
  Question --> Wait["Checkpoint and wait for founder"]
  Wait --> Answer["Moderate and process answer"]
  Answer --> Eval["Update private panel evaluations"]
  Eval --> Check
  Check -->|Yes| Decide["Generate investor decisions"]
  Decide --> Validate["Validate proposed terms"]
  Validate --> Feedback["Prepare feedback"]
  Feedback --> Save["Persist public outcome"]
```

The graph store uses MongoDB checkpoints plus usage, control/lease and evaluation collections. Agent selection and guardrail modules referenced by the graph were untracked during the baseline audit. Token budgets have source-level defaults; their environment options are not all exposed by the active environment parser.

### Authentication and authorization

The mounted session router hashes passwords with bcrypt, creates a one-hour Session and returns an access token. Its browser cookie contains a signed session ID. Protected dashboard routes resolve that session and check the lowercase role and resource owner.

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Session API
  participant D as MongoDB
  B->>A: Email and password
  A->>D: Lookup user and verify password hash
  A->>D: Create expiring session
  A-->>B: Signed HttpOnly cookie and access token
  B->>A: Protected request with cookie
  A->>D: Resolve session and user
  A->>A: Check role and resource ownership
  A-->>B: Data or authorization error
```

The legacy startup/acceptance routes verify an HS256 bearer token with uppercase FOUNDER role. Separate auth services used by the live-stage module expect JWT cookies. These identity formats require reconciliation before browser login can authenticate the live stage.

### Pitch and negotiation state machine

```mermaid
stateDiagram-v2
  [*] --> LOBBY
  LOBBY --> PITCH
  PITCH --> QNA
  QNA --> OFFERS
  OFFERS --> NEGOTIATION
  OFFERS --> NO_DEAL
  NEGOTIATION --> DEAL
  NEGOTIATION --> NO_DEAL
  OFFERS --> DEAL: Transactional acceptance
  DEAL --> CLOSED
  NO_DEAL --> CLOSED
```

The ordinary transition map requires a valid offer for negotiation and exactly one accepted offer for DEAL. The negotiation service can settle a valid offer directly from OFFERS. It checks ownership, version, expiry, pause state, currency and available investor budgets. Acceptance uses a MongoDB transaction and request identity to handle retries. Default phase durations are 5 minutes for PITCH, 10 for QNA, 5 for OFFERS and 10 for NEGOTIATION.

### End-to-end flow

1. Founder registers, creates a startup and uploads a PDF.
2. The server checks ownership, stores the private deck and extracts text for Gemini analysis.
3. Founder reviews suggestions, saves edits with the current revision and confirms the profile.
4. Founder creates practice or host schedules a confirmed startup in an event.
5. The intended integrated stage starts Q&A, resumes graph checkpoints after answers and publishes public transcript updates.
6. Investor proposals pass server-side validation before negotiation.
7. Transactional settlement records the selected offer and debits investor budgets. The stage publishes the outcome.

Steps 5–7 require the integration work identified in the implementation-status table.

## API reference

Base path is /api/v1. The tables describe routes mounted by routes/api.js and routes/arena.js at the audit baseline. Identifiers are MongoDB ObjectIds.

Success responses use { success: true, data }. Errors use { success: false, error: { code, message } }. Common responses include 400 for validation, 401 for authentication, 403 for role restrictions, 404 for missing resources and 409 for stale state.

### Sessions

| Method | Endpoint | Access and input |
| --- | --- | --- |
| POST | /auth/register | Public; email, password, optional name, founder or host role |
| POST | /auth/login | Public; email and password |
| GET | /auth/me | Session cookie; returns current user directly in data |
| POST | /auth/logout | Clears cookie and deletes the referenced session |
| GET | /health | Public; database disabled/connected or 503 |

### Dashboard startup API

These routes use the session cookie. Sending an Authorization header selects the legacy router described below.

| Method | Endpoint | Access and purpose |
| --- | --- | --- |
| GET, POST | /startups | Founder; list owned startups or create a profile |
| GET | /startups/:startupId | Owner; profile and review state |
| PATCH | /startups/:startupId | Owner; profile fields and revision |
| DELETE | /startups/:startupId | Owner; soft deletion and deck cleanup |
| POST | /startups/:startupId/confirm | Owner; revision |
| POST | /startups/:startupId/deck | Owner; multipart field deck, PDF up to 15 MiB |
| GET | /startups/:startupId/deck | Owner; private PDF download |
| POST | /startups/:startupId/deck/analyze | Owner; analyze stored PDF into draft suggestions |

Profile fields include name, summary, industry, sector, stage, monthlyRevenue, grossMargin, customers, growthMetrics, businessModel, fundingAsk, equityOffered and currency. Confirmation requires a description. Review the server validators for bounds and nullable fields.

### Events and pitches

| Method | Endpoint | Access and purpose |
| --- | --- | --- |
| GET | /sharks | Public; configured investor panel choices |
| GET | /pitches | Founder; own pitch list |
| POST | /pitches/practice | Founder; confirmed startup and five panel entries |
| GET | /pitches/:pitchId | Founder/host with pitch access |
| PATCH | /pitches/:pitchId/phase | Authorized participant; expectedPhase and phase, live control restricted to host |
| GET, POST | /events | Host; own events or create event |
| GET, PATCH | /events/:eventId | Event owner; detail or edit |
| PATCH | /events/:eventId/status | Event owner; live or ended |
| GET | /events/:eventId/eligible-startups | Event owner; confirmed startup choices |
| POST | /events/:eventId/pitches | Event owner; startup and scheduledAt |
| PATCH | /events/:eventId/pitches/:pitchId | Event owner; reschedule |
| DELETE | /events/:eventId/pitches/:pitchId | Event owner; cancel eligible lobby slot |

Panels contain five distinct shark IDs and initialBudget values. Event inputs include title, description, startsAt and panel. The AI, audience, scorecard, coaching and admin controllers are not mounted by the committed router.

### Legacy bearer API

| Method | Endpoint | Behavior |
| --- | --- | --- |
| POST | /startups | Create legacy ownerId-based draft |
| GET | /startups/:id | Read legacy draft |
| POST | /startups/:id/deck | Upload and extract immediately; quoted If-Match revision required |
| POST | /startups/:id/confirm | Full edited legacy profile and quoted If-Match revision |
| POST | /pitches/:id/offers/:offerId/respond | Founder bearer token; action ACCEPT |

Legacy documents use ownerId/startupId, ACTIVE offers and sharkKey/budgetLeft panels. Dashboard models use founder/startup, offered offers and shark/remainingBudget panels. They are incompatible without migration or an adapter.

## Socket.IO protocol

The implementation in [realtime/live.js](server/src/realtime/live.js) uses /api/v1/live/socket.io. It defines rooms stage:PITCH_ID and role-specific subrooms. It is not attached by the committed server startup.

Commands use an acknowledgement with success/data or success/error. Join must succeed before stage actions are sent. Authorization is checked on connection and again for actions.

| Client-to-server event | Role | Payload |
| --- | --- | --- |
| stage:join | Authorized participant | pitchId |
| founder:pitch | Founder | text |
| founder:answer | Founder | questionId, text |
| founder:offer-response | Founder | offerId, version, requestId, action; counter also includes terms and message |
| host:start | Host | Empty object |
| host:phase | Host | expectedPhase, phase |
| host:timer | Host | minutes, integer 1–30 |
| host:pause, host:resume | Host | Empty object |
| host:skip-shark, host:finish-qna | Host | questionId |
| host:launch-poll | Host | question and 2–8 options |
| host:close-poll | Host | pollId |
| host:moderate | Host | muted boolean |
| audience:react | Audience | emoji from server allowlist |
| audience:vote | Audience | pollId and zero-based choice |

| Server-to-client event | Contents and audience |
| --- | --- |
| stage:state | Public stage snapshot |
| stage:phase | Phase string |
| stage:timer | deadlineAt and serverTime |
| stage:paused, stage:resumed | Pause state |
| stage:outcome | Final outcome |
| shark:speaking | Current speaker |
| transcript:delta | id, speaker and text delta |
| transcript:message | Completed message |
| offer:new, offer:updated | Public offer |
| audience:count | Connected audience identity count |
| audience:reaction | Reaction |
| poll:results | Aggregated poll |
| host:usage | Host-only event usage |
| founder:feedback | Founder-only feedback |

Transcript deltas in the socket publisher are emitted from saved message chunks. The module also implements poll throttling, command rate limits, founder disconnect handling and offer expiry checks. The in-memory room, timer and queue design needs additional coordination before multi-instance deployment.

## Database design

Models live in [models/index.js](server/src/models/index.js) and [models/arena.js](server/src/models/arena.js).

```mermaid
erDiagram
  USER ||--o{ SESSION : owns
  USER ||--o{ STARTUP : founds
  USER ||--o{ EVENT : hosts
  STARTUP ||--o{ PITCH : presents
  EVENT o|--o{ PITCH : schedules
  SHARK ||--o{ EVENT_PANEL : participates
  EVENT ||--o{ EVENT_PANEL : embeds
  SHARK ||--o{ PITCH_OFFER : proposes
  PITCH ||--o{ PITCH_OFFER : embeds
  PITCH ||--o{ STAGE_MESSAGE : records
  EVENT ||--o{ POLL : contains
  PITCH o|--o{ POLL : links
  PITCH ||--o| SCORECARD : summarizes
```

EVENT_PANEL and PITCH_OFFER represent embedded arrays. MongoDB references do not enforce relational foreign keys.

| Collection | Principal fields and constraints |
| --- | --- |
| users | name, unique lowercase email, hidden passwordHash, role |
| sessions | user reference, expiresAt with TTL |
| sharks | unique slug, name, specialty, thesis |
| startups | founder, business metrics, currency, confirmationStatus, revision, hidden deck metadata, extractedInfo, deletedAt |
| events | host, unique code, title, startsAt, panel budgets, draft/live/ended status |
| pitches | startup, optional founder/event, mode, phase, deadline, panel, offers, hidden evaluations, tokenUsage, finalOutcome |
| polls | event, optional pitch, question, options, status, hidden voter hashes and choices |
| scorecards | unique pitch, overall score 0–100, feedback |
| stagemessages | deterministic string ID, pitch, speaker, text, sequence |
| arena_ai_controls | Graph pause state and execution leases |
| arena_ai_usage | Token reservations and accounting |
| arena_ai_evaluations | Evaluation per pitch, investor and turn |

The graph adapter also maintains checkpoint collections. Event pitch indexes prevent duplicate scheduled startup entries and duplicate scheduled times. Pitch schemas use optimistic concurrency. Practice budgets belong to the pitch, while live budgets belong to the event.

## Financial rules

The newer [finance service](server/src/services/finance.js) converts amounts and percentages into integer hundredths and uses BigInt arithmetic with rounding.

- Post-money valuation = investment / (equity percentage / 100).
- Pre-money valuation = post-money valuation − investment.
- Annual revenue = monthly revenue × 12.
- Revenue multiple = post-money valuation / annual revenue when revenue is nonzero.
- Founder ownership after the round = previous ownership × (1 − equity percentage / 100).
- Simple debt interest = principal × annual interest percentage / 100 × term months / 12.
- Monthly royalty estimate = minimum of monthly revenue × royalty percentage / 100 and recovery cap.

For an investment of 5,000,000 at 10% equity, post-money valuation is 50,000,000. Monetary figures use the startup/event currency.

The investment planner defaults to a 51% minimum founder holding, caps revenue multiple at 100, valuation at 1e12, interest at 40%, royalty at 30% and royalty recovery at ten times investment. Joint contributions must total the investment and fit each participant's budget. These rules belong to the newer negotiation service; the legacy ACCEPT route has a separate implementation.

## Security and error handling

- bcrypt password hashing and strict request schemas.
- Signed HttpOnly session cookies, SameSite=Lax and Secure in production.
- Role and ownership checks in protected controllers.
- Helmet, configured CORS and authentication attempt limits.
- PDF size/type checks, worker-based parsing and private storage.
- Draft extraction followed by explicit founder review.
- Optimistic revision checks and transaction-based settlement.
- Central errors hide unexpected stack traces from HTTP responses.

The active session router and older auth service have different token/cookie contracts. Review both before deploying live connections. Schema presence alone does not prove every controller enforces all intended business rules.

## Installation

### Prerequisites

- Node.js 22.12 or newer and npm.
- MongoDB. Use a replica set or Atlas for transactional deal settlement.
- Gemini access for real deck extraction.
- Cloudinary private raw-asset storage for the dashboard upload workflow.

Run the following from a directory where you want to keep the project.

```bash
git clone https://github.com/devansh-g10/B.Tech_ICP_IA_Group-9.git
cd B.Tech_ICP_IA_Group-9
npm ci
```

Create environment files without replacing existing configuration.

```powershell
if (-not (Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
if (-not (Test-Path client/.env)) { Copy-Item client/.env.example client/.env }
```

For POSIX shells use the equivalent commands.

```bash
test -f server/.env || cp server/.env.example server/.env
test -f client/.env || cp client/.env.example client/.env
```

### Environment

Edit server/.env and set MONGODB_URI to your development database URI, JWT_SECRET to a generated secret, and GEMINI_API_KEY and CLOUDINARY_URL to your own provider configuration. The following credential-free example shows a local database setting. Deal settlement requires this MongoDB instance to support replica-set transactions.

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017/shark_tank_arena
PORT=4000
CLIENT_ORIGIN=http://localhost:5173
```

Keep the client development proxy in client/.env aligned with the backend port.

```dotenv
API_PROXY_TARGET=http://localhost:4000
```

| Variable | Default or purpose |
| --- | --- |
| NODE_ENV | development; production enables secure session cookies |
| PORT | 4000 |
| CLIENT_ORIGIN | http://localhost:5173; exact permitted origin |
| TRUST_PROXY_HOPS | 0; configure only for the actual proxy chain |
| MONGODB_URI | Database connection string; use a dedicated development database |
| JWT_SECRET | At least 32 characters; required for authentication |
| GEMINI_API_KEY | Provider credential for deck extraction |
| GEMINI_MODEL | gemini-2.5-flash; verify availability for your provider account |
| CLOUDINARY_URL | Private storage configuration |
| API_PROXY_TARGET | Client development proxy, http://localhost:4000 |
| SEED_PASSWORD | Seed-only input read directly from process environment |
| SEED_ADMIN_EMAIL | Required for production admin-only seeding |
| TEST_MONGODB_URI | Dedicated test database connection used by integration suites |

Keep secrets in local environment files or deployment secret storage. Generate a local secret with the following command and store it privately.

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

AI usage and tracing modules contain additional settings, but the active environment parser does not expose all of them. Merely adding an unknown variable to .env will not make it available on the parsed env object.

### Database and seeding

Set SEED_PASSWORD privately to 12 or more characters, within 72 UTF-8 bytes. The seed script inserts missing users and upserts five fictional sharks. Existing passwords are preserved.

The committed package has no seed npm script. Run the actual file from the server directory so dotenv loads server/.env.

```bash
cd server
node scripts/seed.js
cd ..
```

| Role | Seed email |
| --- | --- |
| Founder | founder@arena.example |
| Host | host@arena.example |
| Admin | admin@arena.example |

Passwords are supplied by the operator through SEED_PASSWORD. Production seeding requires the --admin argument and SEED_ADMIN_EMAIL. There is no committed seed:demo script or ChaiCart seed file.

## Usage

Run these commands from the repository root after completing Installation.

### Start the application

```bash
npm run dev
```

Alternatively, run frontend and backend in separate terminals from the repository root.

```bash
npm run dev -w client
npm run dev -w server
```

The frontend uses http://localhost:5173 and the backend health endpoint is http://localhost:4000/api/v1/health. PowerShell users can substitute npm.cmd for npm.

### Prepare a founder pitch

1. Open http://localhost:5173/register and select Founder, or sign in using a seeded account and your configured seed password.
2. Open My startups, create a profile and upload a selectable-text PDF of up to 15 MiB.
3. Analyze the deck, review the suggested values, save edits and confirm the profile.
4. Open My pitches and set up practice with a confirmed startup and five seeded investors.

### Host an event

1. Sign in as Host and open My events.
2. Create an event with its schedule and investor panel.
3. Schedule a confirmed startup, then open the event and pitch lobby.

### Check API availability

After starting the backend, use the appropriate command for your terminal.

```bash
curl --fail http://localhost:4000/api/v1/health
```

```powershell
Invoke-RestMethod -Uri http://localhost:4000/api/v1/health
```

The health response reports database connectivity. Completing a pitch also requires the relevant authentication, storage and AI configuration.

## Deployment

No verified deployment URL or deployment automation is included.

1. Build the frontend with npm run build -w client. Publish client/dist through a static server with SPA fallback to index.html.
2. Install production server dependencies using the workspace lockfile, provide secrets and start with npm run start -w server.
3. Prefer a shared HTTPS origin with /api forwarded to Express. The client uses relative API paths and SameSite cookies.
4. Set CLIENT_ORIGIN, NODE_ENV and TRUST_PROXY_HOPS to the actual topology. Use MongoDB replica-set transactions for deals.
5. Once the live server is integrated, forward WebSocket upgrades and long polling for /api/v1/live/socket.io. The committed Vite proxy has no explicit ws option.
6. Verify login, refresh, deck upload/review, scheduling and concurrent settlement in the target environment.

A successful static deployment does not establish AI or socket readiness. Resolve the integration gaps before presenting a full live demo.

## Testing

```bash
npm run lint
npm run build
npm test
```

The server build script checks syntax and imports the application. Vitest includes deck parsing/extraction, phase rules, authorization, financial calculations and negotiation-related suites. Supertest and live suites can bind local test listeners.

For database integration, set TEST_MONGODB_URI privately to a disposable replica-set database connection. Read the test setup/cleanup before running it. Database suites are conditionally skipped when this variable is absent.

This documentation update did not run application servers or claim new application test results. Existing local checks may depend on untracked files, so repeat verification from a clean checkout after integration.

## Repository map

```text
client/
  src/
    assets/          Investor artwork
    components/      Shared forms, controls and stage UI
    context/         Authentication state
    hooks/           Data, actions, auth and live-stage hooks
    layouts/         Public and account navigation
    pages/           Landing, account, startup, event and pitch screens
    routes/          Browser route definitions
    services/        HTTP client
    styles/          Shared theme and responsive rules
server/
  scripts/           Seed and build-check scripts
  src/
    ai/              Personas, graph, provider adapter and prompts
    config/          Environment and database configuration
    controllers/     HTTP use cases
    middlewares/     Auth, validation and upload handling
    models/          Mongoose schemas
    realtime/        Socket.IO stage transport
    routes/          Mounted HTTP routes and legacy alternatives
    services/        Deck, pitch, finance, negotiation and auth logic
    validators/      Zod request schemas
    utils/           Error and response helpers
  tests/             Unit and integration suites
docs/                Reserved documentation directory
PROMPTS.md           Recorded development prompts
```

## Visual assets

The repository includes [landing artwork](client/src/assets/investor-panel.png) and [stage artwork](client/src/assets/stage-investors.png). They are illustrations used by the UI. Verified application screenshots are not included in this baseline.

## Contributors

The following are Git author names and areas evidenced by non-merge commit subjects. They do not establish institutional identities, roll numbers or exclusive ownership.

| Git author | Recorded work |
| --- | --- |
| zoyausmani40-stacks | Frontend routes, dashboards, startup/event/pitch screens, stage UI and prompts |
| Yash Yaduvanshi | Arena models/controllers, deck processing, finance, negotiation, sockets and tests |
| delta student | Authentication, application setup, Gemini integration and AI graph/services |
| devansh-ce1 | Backend route integration, deck/offer workflow and dashboard/UI updates |
| DEVANSH MAHESHWARI | Repository integration and merge history |
| Chandni Rawat | README revision |

Use git log --no-merges --format="%h %an %s" to inspect individual changes. Multiple author identities may refer to one contributor; this README does not infer those mappings.

## Known limitations and next steps

- Some AI imports point to helpers that were untracked at the documentation baseline.
- AI controllers, audience routes and Socket.IO startup are not wired by the committed default application.
- The browser auth context expects data.user from /auth/me, while the committed session route returns the user directly in data.
- Socket identity expects JWT cookies while the active session router issues signed database session IDs.
- Legacy and dashboard schemas share collections but use different field names and offer formats. Migration and compatibility testing are needed.
- Scorecard export, admin tools and coaching were observed as uncommitted work. Their release status must be verified before documenting them as shipped.
- The committed seed creates users and sharks, with no complete event/pitch dataset.
- Decks need selectable text. OCR and automated semantic accuracy guarantees are unavailable.
- End-to-end deployment, clean-clone reproducibility and multi-instance socket coordination remain to be verified.
- A license file, confirmed team roster, real UI screenshots and deployment URLs are missing.

Prioritize committing required dependencies, aligning session contracts, wiring stage/AI services and testing a complete founder-host-audience flow. Then validate scorecard export, operational monitoring and deployment documentation.

## Contributing

1. Inspect Git status and existing history before editing. Follow the repository's Agents.md instructions when available locally.
2. Create a branch for a coherent feature or fix.
3. Keep changes focused, preserve unrelated work and validate affected paths.
4. Run relevant tests, lint and builds. Record checks skipped because of missing infrastructure.
5. Use Conventional Commits, such as docs(readme), fix(auth) or feat(pitches). Group changes by independently reviewable behavior.
6. Open a pull request explaining the problem, resulting behavior, verification and remaining limitations.

Keep credentials out of commits. Avoid empty commits, history rewrites and force-pushes. Contributors should be able to explain validation, ownership checks, graph persistence, budget accounting and failure handling during technical review.

## Educational disclaimer

Educational simulation. Not investment advice. Sharks are fictional AI characters. All investments, negotiations and outcomes are simulated.
