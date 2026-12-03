# Shark Tank Arena

A standalone React, Vite, Tailwind, Express, and MongoDB workspace for the team's initial GitHub commit. The starter renders an API status page and exposes `GET /api/v1/health`. Feature directories are reserved for the team's later pull requests. The workspace manifests and lockfile retain the existing application's dependency versions.

## Local setup

Use Node.js 22.12 or newer and npm. From the blueprint root in PowerShell:

```powershell
npm.cmd ci
Copy-Item client/.env.example client/.env
Copy-Item server/.env.example server/.env
npm.cmd run dev
```

On macOS or Linux, use `npm` and `cp`. Open [the client](http://localhost:5173/) or [the API health endpoint](http://localhost:4000/api/v1/health).

MongoDB is optional for the starter. Leave `MONGODB_URI` blank to return `database: disabled` from the health endpoint. To enable MongoDB, set it in your local `server/.env`. For a local instance, use `mongodb://127.0.0.1:27017/shark_tank_arena`. A configured database must connect before Express starts. A later disconnect makes health return HTTP 503. Keep secrets in local environment files.

If you change the server port, update `API_PROXY_TARGET` in `client/.env`. If you change the client origin, update `CLIENT_ORIGIN` in `server/.env`.

```powershell
npm.cmd run lint
npm.cmd run build
npm.cmd test
```

## Founder deck review

Configure `MONGODB_URI`, `JWT_SECRET` and `GEMINI_API_KEY` in the server environment. Set `GEMINI_MODEL` to a Gemini model available to your account that supports structured JSON responses. The home page lets a founder register or sign in, upload a text-based PDF (up to 15 MiB), inspect excerpts, edit values and confirm the startup profile. The URL carries the startup ID so the owner can reopen it after signing in. The access token stays in memory.

The original PDF and extracted text are stored in the owner's startup document. Extraction sends the text to Gemini. Suggestions need matching deck excerpts. The server normalizes explicit INR amounts, and missing suggestions remain empty. Scanned decks need a selectable-text version. Confirmation requires the startup name, sector, funding ask and offered equity. Replacing a deck requires a fresh review.

The founder API uses `POST /api/v1/auth/register` or `/login` under the same auth prefix with email and password. With the returned bearer token, create a draft at `POST /api/v1/startups`, upload multipart field `deck` to `POST /api/v1/startups/:id/deck`, and send the edited profile JSON to `POST /api/v1/startups/:id/confirm`. For upload and confirmation, send the latest revision in a quoted `If-Match` header (for example, `"0"`). Retrieve the current revision and review data with `GET /api/v1/startups/:id`.

## Accept a pitch offer

`POST /api/v1/pitches/:id/offers/:offerId/respond` takes the JSON body `{"action":"ACCEPT"}`. Both IDs are MongoDB ObjectIds. Send a bearer access token signed with HS256 and the configured `JWT_SECRET`. The token must contain the founder's user ID in `sub`, an expiry in `exp`, and the role `FOUNDER`.

The endpoint expects an existing startup, pitch and active offer. Pitch creation and offer generation are separate features. The pitch references the startup via `startupId`, and the startup's `ownerId` identifies its founder. Store the optional negotiation deadline in `endsAt` as a BSON date. An offer stores `sharkIds` as panel shark keys, the amount in whole rupees, and joint contributions in `shares: [{ sharkKey, amount }]`.

Use a MongoDB replica set or sharded cluster for acceptance. The transaction debits the event panel's `budgetLeft` (the pitch panel for eventless practice), marks the selected offer accepted, and saves the outcome on the pitch. A repeat acceptance of the winning offer returns that outcome.

## Initial GitHub push

Create an empty GitHub repository. Run these commands from this folder, substituting your repository URL:

```powershell
git init -b main
git add -- .gitignore README.md eslint.config.mjs package.json package-lock.json client server docs
git diff --cached --name-only
git commit -m "chore: initialize runnable arena blueprint"
git remote add origin https://github.com/YOUR-ORG/shark-tank-arena.git
git push -u origin main
git switch -c integration/phase-3
git push -u origin integration/phase-3
```

## Teammate contributions

```powershell
git clone https://github.com/YOUR-ORG/shark-tank-arena.git
cd shark-tank-arena
git switch -c YOUR-BRANCH origin/integration/phase-3
npm.cmd ci
```

Copy assigned files from the completed project into the matching paths, review and test them, then stage only those files. Push your branch and open a pull request targeting `integration/phase-3`. Use your own GitHub-linked Git author email and include your test results in the PR.

Merge `feat/ai-foundation`, `feat/arena-backend`, `feat/ai-pitch`, and `feat/platform-integration` in that order. Follow with the three regression branches and then `feat/product-frontend`. Run the full suite before opening the final pull request to `main`.

The platform PR owns updates to the starter's server entry, environment configuration, and shared API router. The frontend PR owns the switch from the starter screen to the full client entry and routes. Remove the temporary `client/src/App.jsx` when switching to the full client. Keep the health smoke test and update its expectations if the completed server's database readiness contract differs. Remove a directory's `.gitkeep` once that directory has real source files. Keep the workspace manifests and lockfile under the team leader's ownership. Restore feature-specific npm scripts alongside the scripts they invoke.
