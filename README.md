# Shark Tank Arena

Shark Tank Arena is a simulated startup pitching platform. Founders pitch to fictional AI investors, hosts manage events, and audiences can join live pitches to watch, vote, and react.

## Run locally

### 1. Prerequisites

- Node.js 22.12 or newer and npm
- A running MongoDB instance or a MongoDB Atlas development database

Clone or download the repository. Open a terminal in the project folder that contains `package.json`.

### 2. Install dependencies and create environment files

**Windows PowerShell**

```powershell
npm.cmd ci
if (-not (Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
if (-not (Test-Path client/.env)) { Copy-Item client/.env.example client/.env }
```

**macOS or Linux**

```bash
npm ci
test -f server/.env || cp server/.env.example server/.env
test -f client/.env || cp client/.env.example client/.env
```

### 3. Configure the server

Generate a JWT secret:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Set these values in `server/.env`:

| Variable | Value |
| --- | --- |
| `MONGODB_URI` | Your MongoDB connection string. For standalone local MongoDB, use `mongodb://127.0.0.1:27017/shark_tank_arena`. |
| `JWT_SECRET` | The value printed by the command above. |
| `SEED_PASSWORD` | A test password of at least 12 characters and at most 72 UTF-8 bytes. |
| `GEMINI_API_KEY` | Required for real AI deck extraction and investor Q&A. |
| `CLOUDINARY_URL` | Required for private PDF uploads. |

Keep your populated `.env` files out of Git.

### 4. Seed the database and start the app

Make sure MongoDB is running or that your Atlas database is reachable.

```powershell
npm.cmd run seed -w server
npm.cmd run dev
```

On macOS or Linux, use `npm` in place of `npm.cmd`.

Open `http://localhost:5173` in your browser. The API health endpoint is `http://localhost:4000/api/v1/health`.

| Role | Test account |
| --- | --- |
| Founder | `founder@arena.example` |
| Host | `host@arena.example` |
| Admin | `admin@arena.example` |

New test accounts use the `SEED_PASSWORD` you configured. Running the seed again preserves existing account passwords.

## Try a complete pitch with the ChaiCart demo

Use MongoDB Atlas or a local MongoDB replica set so the app can settle a simulated deal. Set `STAGE_DEMO_ENABLED=true` in `server/.env`. After running the normal seed, run:

```powershell
npm.cmd run seed:demo -w server
npm.cmd run dev
```

If the app is already running, stop it before launching it again. The demo seed prints the stage URL. Sign in as the host and founder in separate browser profiles. The host starts the pitch, the founder answers the panel and can negotiate an offer, and the audience joins with code `CHAICART`.

The scripted demo runs without a Gemini API key. See `docs/live-stage.md` for the complete demo walkthrough.

## Build and test

```powershell
npm.cmd run lint
npm.cmd run build
npm.cmd test
```

To enable database integration tests, set `TEST_MONGODB_URI` to a dedicated development MongoDB replica-set URI before running the tests.

## Project structure

- `client/` contains the React and Vite frontend.
- `server/` contains the Express API, MongoDB models, AI investor engine, Socket.IO live stage, and tests.
- `docs/` contains deployment notes, AI evaluation, and the live-stage walkthrough.
- `SPEC.md` contains the project specification.
- `PROMPTS.md` contains the team’s development prompt history.
