# WORKFLOOR

Workfloor runs checks on a local TypeScript workspace. Pick a desk in the pixel office or use **New task**, choose a check and assign it to Nova, Atlas, Pixel or Sage. Open the task to read its output, cancel queued work or rerun a finished check.

## Local development

Use Node.js 24, pnpm 11.25.0 (pinned in `package.json`), Git and Docker with Compose v2. Run these commands from the repository root. If you use nvm and Corepack, run `nvm use` and `corepack enable` first.

```sh
pnpm install --frozen-lockfile
cp -n .env.example .env
pnpm db:up
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Open **http://127.0.0.1:3000**. The optional seed queues six real checks only when the task table is empty. The first run can take a few seconds while TypeScript checks each package. The connection indicator reflects the WebSocket. Each desk reports the availability of its runner.

Docker Compose runs PostgreSQL 17 on loopback port 5432 with a named data volume. `pnpm db:up` waits for its health check. If you already have PostgreSQL, set `DATABASE_URL` in the root `.env` and skip `db:up`. Use a dedicated development database with permission to create tables. The Compose credentials are local development defaults.

Stop Turbo with Ctrl+C. Run `pnpm db:down` to stop Compose and retain its data. Use `pnpm db:rollback` only to undo the latest migration batch. Rolling back the initial migration deletes the task and runner tables.

## Services

Turborepo builds the shared packages and starts the web, API and runner processes with file watching. To run just one service after `pnpm db:migrate`, use its command below in a separate terminal.

| Package | Command | Role |
| --- | --- | --- |
| `apps/web` | `pnpm --filter @workfloor/web dev` | Next.js, Tailwind CSS, shadcn/ui components and the PixiJS office |
| `apps/api` | `pnpm --filter @workfloor/api dev` | NestJS HTTP API and native WebSocket gateway on port 4000 |
| `apps/runner` | `pnpm --filter @workfloor/runner dev` | Local Node.js process that claims work from PostgreSQL |
| `packages/database` | `pnpm db:migrate` | Knex migrations, connection and queue operations |
| `packages/shared` | `pnpm --filter @workfloor/shared build` | TypeScript contracts, task catalog and Zod validation |

The API and runner read the same database URL. Set `API_PORT` in the root `.env` to change the API port and restart Next.js and the API. Rebuild for production after a port change. The web server forwards `/api/*` to NestJS. Run `curl -fsS http://127.0.0.1:3000/api/health` to check the connection through to the database.

The runner accepts six fixed operations on a trusted checkout. It checks types, runs unit tests, lists dependencies, counts source files, scans comment lines for TODOs or reports Git status. Titles are display text. The runner launches child processes with fixed arguments, a two-minute timeout per command and a 32,768-character limit on stored output. To target another Workfloor checkout, set `WORKFLOOR_ROOT` to its absolute path after installing and building that checkout. Local tests execute repository code with the runner user's permissions. Keep this single-user development app on loopback.

Each desk handles one job at a time in queue order. A PostgreSQL row lock and a 15-second lease coordinate competing processes. Work stays queued while the runner is offline. A replacement runner retries interrupted checks when the lease expires. The API writes task state to PostgreSQL and sends changed snapshots over WebSocket. A reconnect receives the current snapshot.

## API

Use the paths below through the web server. When calling NestJS directly, omit the `/api` prefix.

| Method | Path | Result |
| --- | --- | --- |
| GET | `/api/health` | Database readiness |
| GET | `/api/floor` | Online desks, active jobs, queue count and the latest 100 tasks |
| POST | `/api/tasks` | Create a task from a JSON body |
| GET | `/api/tasks/:id` | Task details including output |
| POST | `/api/tasks/:id/cancel` | Cancel a queued task |
| WebSocket | `/api/events` | Live floor snapshots |

```sh
curl -fsS http://127.0.0.1:3000/api/tasks \
  -H 'Content-Type: application/json' \
  -d '{"kind":"overview","runner":"Pixel","title":"Count project files"}'
```

See [the task catalog](packages/shared/src/index.ts) for accepted kinds and runner names.

## Verification

| Command | Coverage |
| --- | --- |
| `pnpm typecheck` | Application, package and test TypeScript |
| `pnpm test` | Input validation, file scanning and command errors |
| `pnpm test:integration` | Knex migration and rollback, concurrent claims, recovery and stale writes. Requires PostgreSQL and permission to create a temporary schema |
| `pnpm build` | Production builds for all five packages |
| `pnpm test:e2e` | Chromium tests against the running stack, including a real queued check, WebSocket completion, invalid input and mobile controls |

For browser tests, install Chromium once with `pnpm exec playwright install chromium` or set `CHROMIUM_PATH` to an installed Chromium executable. Leave `pnpm dev` running and run `pnpm test:e2e` in a second terminal. Set `WEB_URL` to override the default web address. Browser tests create a project overview task in the selected development database.

For a production smoke test, stop `pnpm dev`, run `pnpm build` and run the three service commands above with `start` in place of `dev`. Keep PostgreSQL running.
