# WORKFLOOR

WORKFLOOR is a local, single-user workspace for coordinating checks and optional AI prompts across customizable project teams. Pick a desk in the pixel office, create a run and inspect each result as the workers hand off the next step. The default setup runs real local checks without provider credentials.

![Conversation, activity log and office after six local checks](docs/screenshots/conversation.png)

[Proposal card](docs/screenshots/proposal.png) · [Mobile](docs/screenshots/mobile.png) · [Step review](docs/screenshots/review.png) · [Clarification](docs/screenshots/clarification.png) · [Revision](docs/screenshots/revision.png)

The conversation screenshots use a test-only CLI fixture for planner responses. The local checks ran on the repository.

## Start locally

Use Node.js 24, pnpm 11.25.0, Git and Docker with Compose v2. The repository pins Node in `.nvmrc` and pnpm in `package.json`. With nvm and Corepack installed, use `nvm use` and `corepack enable` first.

```sh
pnpm install --frozen-lockfile
cp -n .env.example .env
pnpm db:up
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Open **http://127.0.0.1:3000**. The optional seed queues six checks only when the task table is empty. Wait for **Connected** and four online desks. To check web, API and database connectivity together, run `curl -fsS http://127.0.0.1:3000/api/health`.

Compose runs PostgreSQL 17 on loopback port 5432 using a named volume and development credentials. `pnpm db:up` waits for its health check. To use an existing PostgreSQL server, point `DATABASE_URL` in the root `.env` at a dedicated development database with table creation privileges and skip `db:up`. Press Ctrl+C to stop Turbo. `pnpm db:down` stops Compose and retains the data.

### Try a handoff

1. Select **Workfloor → New project**. Pick a runner workspace. The project groups run history and usage. Projects with the same workspace share files.
2. Open a desk and select **New run**. Start with **Analyze project structure**. Add a second step, choose another worker and **Review Git changes**, then check **Require approval before this step**.
3. Start the run. Expand the first result, enter a review note and approve or reject the second step. **Runs** supports search, status filters and pagination. **Run again** opens an editable copy using current worker settings.
4. Check **Usage** for execution time, counts and available token totals by worker, engine and model. Archive finished projects from the project picker and restore them there later. The default project stays available.

A run contains one to eight steps. Manual steps default to a chain. Expand **Wait for** to change their dependencies. Migrated runs keep their original order. Plans and POST /api/runs can specify `dependsOn`, an array of earlier one-based step numbers. An empty array permits immediate execution. Steps with multiple parents wait for all of them. Failures cancel dependent work and leave independent branches running. Pause a queued run immediately or request a pause after the running step when more steps remain. Resume, undo a pending pause, or cancel the run. Cancellation is cooperative and cannot recall an external request already sent. Rejecting a gated step or cancelling a run stops outstanding work. The inspector retains intervention history.

Open **Workers → Manage team** to add a new local specialist, assign an existing profile or remove an idle member. Projects start with four assigned workers. Membership, pending reviews, runs and usage are scoped to a project. Profiles, execution settings and desk availability are shared across assignments. The runner discovers membership changes automatically. Each project supports 1–32 members. Unfinished responsibilities block removal. Historical results stay attached to the original worker. Use the office controls to zoom, pan, expand or switch lighting. **Settings** controls animation. Lighting, motion and the selected project persist in the browser.

## Execution and trust

Keep this app on loopback and use trusted checkouts only. It has no user authentication or tenant isolation. A project is an organizational boundary. The runner can execute repository tests with the permissions of its OS user. Prompts, instructions, review notes and outputs are persisted in PostgreSQL. Keep credentials out of these inputs, repository files and command output.

### Local checks

The runner has six fixed actions for TypeScript checks, unit tests, dependency reports, source counts, TODO scans and Git status. No browser-supplied shell commands are accepted. Type checking, tests and dependency reports expect the WORKFLOOR monorepo layout with dependencies installed and shared packages built. Commands have a two-minute timeout each. Stored output is limited to 32,768 characters per step.

The reserved `default` alias maps to the checkout or `WORKFLOOR_ROOT`. Add other existing, trusted absolute directories with `WORKFLOOR_WORKSPACES` as shown in [.env.example](.env.example). Restart the runner after changes. The browser selects aliases at project creation and cannot provide filesystem paths.

### Optional CLI and API models

Configure either or both providers on the runner. Start with the commented settings in [.env.example](.env.example) and replace example models with identifiers your account supports. The model lists are operator-defined allowlists. They do not check entitlement or availability with a provider.

| Engine | Runner setup | Data sent on approval |
| --- | --- | --- |
| Codex CLI | Install Codex, authenticate separately with `codex login`, set `WORKFLOOR_CODEX_BIN` to the absolute executable path and set `WORKFLOOR_CLI_MODELS` to a comma-separated list. | The runner pipes the prompt to `codex exec` in ephemeral, read-only mode. Codex may read workspace files and send context to its provider. |
| OpenAI API | Supply `OPENAI_API_KEY` through the runner process environment or a secret manager. Set `WORKFLOOR_API_MODELS` to a comma-separated list. Allow HTTPS access to `api.openai.com`. | The Responses API receives the role, instructions, prompt, optional preceding output and reviewer guidance. The request sets `store: false` and a 4,096 output-token cap. |

Use **Workers → Customize worker** to edit the name, role, avatar and instructions. Select an engine and model, save, then choose **AI prompt** in a new run. Local checks still run locally. Each prompt snapshots its engine, model and instructions and always requires explicit approval. Inspect previous output before opting to share it. Treat all file content and previous results as untrusted. Approved prompts can incur charges.

The runner checks the configured model and approval again at execution. Tokens come from provider-reported usage when available. Missing counts display as a dash. WORKFLOOR does not estimate cost. If a runner loses its lease during an AI request, check provider history before retrying manually.

## Services and data

Turborepo starts the three services with file watching and builds their shared dependencies. To start them individually after migration, use a separate terminal for each service.

| Package | Command | Responsibility |
| --- | --- | --- |
| `apps/web` | `pnpm --filter @workfloor/web dev` | Next.js, Tailwind CSS, shadcn/ui and a PixiJS office |
| `apps/api` | `pnpm --filter @workfloor/api dev` | NestJS HTTP and native WebSocket gateway on port 4000 |
| `apps/runner` | `pnpm --filter @workfloor/runner dev` | Independent Node process that claims and executes steps |
| `packages/database` | `pnpm db:migrate` | Knex migrations, PostgreSQL queue and workflow transitions |
| `packages/shared` | `pnpm --filter @workfloor/shared build` | TypeScript contracts, action catalog and Zod schemas |

Next.js forwards `/api/*` to NestJS. Set `API_PORT` in the root `.env` to change the API port. Restart the API and Next.js and rebuild for production after a port change. The API and runner must use the same database.

Each desk processes one step at a time. Independent tasks can progress concurrently on different desks within and across runs. PostgreSQL row locks, a 15-second lease and ownership checks protect claims and reject late results. Work waits in the queue while a desk is offline. A replacement runner retries interrupted local checks and fails ambiguous AI requests to avoid automatic duplicate spending. The WebSocket sends changed snapshots and supplies the latest state on reconnect. The UI polls when disconnected.

### Upgrade an existing checkout

Back up the database and stop old services first. Run `pnpm install --frozen-lockfile` and `pnpm db:migrate` before restarting. Migration `002_workflows` creates projects, runs, worker settings and interventions. It maps each existing task to a one-step run in the default project, keeping its ID and output. Reseeding is unnecessary.

`pnpm db:rollback` undoes the latest Knex batch. It can remove all tables on a fresh installation. Reverting the workflow migration discards workflow metadata and is blocked while prompt tasks exist. Prefer restoring a backup for a full downgrade.

## API reference

The paths below use the web proxy. For a direct local NestJS client, omit `/api`. See [shared schemas](packages/shared/src/index.ts) for exact request shapes and allowed values.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health`, `/api/floor` | Readiness and office snapshot |
| WebSocket | `/api/events` | Live snapshots |
| POST | `/api/projects/:id/team` | Create a worker or add or remove an existing assignment |
| GET, PATCH | `/api/workers/:name` | Read or replace a profile using its stable desk ID |
| POST, PATCH | `/api/projects`, `/api/projects/:id` | Create, edit, archive or restore a project |
| GET | `/api/projects/:id/runs` | Filter by `search` or `status`. Zero-based `page` returns 50 rows plus one lookahead row when available |
| GET | `/api/projects/:id/usage` | Executed step counts, durations and reported tokens |
| POST, GET | `/api/runs`, `/api/runs/:id` | Create a run or inspect its steps, outputs and events |
| POST | `/api/runs/:id/interventions` | Supply the current one-based step, action and optional note |
| POST, GET, POST | `/api/tasks`, `/api/tasks/:id`, `/api/tasks/:id/cancel` | Standalone local check compatibility |

```sh
curl -fsS http://127.0.0.1:3000/api/runs \
  -H 'Content-Type: application/json' \
  -d '{"projectId":"00000000-0000-4000-8000-000000000001","title":"Workspace audit","steps":[{"runner":"Nova","kind":"overview"},{"runner":"Sage","kind":"git","review":true}]}'
```

## Verification

| Command | Coverage |
| --- | --- |
| `pnpm lint` | ESLint with zero warnings allowed |
| `pnpm typecheck` | Applications, packages and tests |
| `pnpm test` | Schemas, file scans, subprocesses and provider contracts using fixtures |
| `pnpm test:integration` | Migrations, rollback, claims, lease recovery, handoffs, approvals, usage and cancellation. Requires PostgreSQL schema creation privileges |
| `pnpm build` | Production builds for all five packages |
| `pnpm test:system` | Fresh schema and disposable Git workspace with fixture-based planner and checkpoint tests |
| `pnpm test:e2e` | Chromium against the running stack, including a real queued check and live WebSocket updates |

Use a dedicated database for browser tests. They create runs and archived projects and temporarily change Nova's profile, restoring it in test cleanup. Start all three services. Install Chromium once with `pnpm exec playwright install chromium` or export `CHROMIUM_PATH` for an installed Chromium. In another terminal run `pnpm test:e2e`. Set `WEB_URL` to override the local web address. The tests check enabled providers at the approval gate and reject the prompts without invoking a live model.

For a production smoke test, stop `pnpm dev`, run `pnpm build` and launch the three service commands above with `start` in place of `dev`. Leave PostgreSQL running.

## Project conversation

Enable an existing model with `WORKFLOOR_PLANNER=cli/<model>` or `api/<model>` on the runner. No manual worker configuration is required. The Send button authorizes a planning request to the displayed provider. Each request includes the message, project name and description, team profiles, up to eight answered turns (including proposal content and decisions), active run summaries and a summary of the most recently completed run in that project. Codex can also read the selected checkout. Keep private data out of these inputs. The office shows the latest 50 turns. A planner without credentials stays unavailable, and local checks remain accessible through **New run**. Requests time out after two minutes. Interrupted requests are never retried automatically.

### One chat per project

Start with a message in **Planner**. The same text box handles questions, plans and changes while work is running.

| What you send | What to expect |
| --- | --- |
| “Check the project structure and review Git changes.” | The planner asks for any missing details or proposes a team and steps. |
| “Use Atlas for the second step.” | Refine the pending proposal before you select **Approve & start**. |
| “How far along are we?” | Get a reply. Use **Back to proposal** to return to a pending card. |
| “Move the remaining checks to Nova.” | Review a revision for the relevant active run. If several runs could match, the planner is instructed to ask which one. Reply with the name in chat. |
| “Start a separate dependency review.” | Review a separate proposal, even if another run is active. |
| “Now add a follow-up check.” | After completion, review a new plan for additional work. The finished run stays in history. |

The configured model interprets your message. Check the title, version and affected steps on the card before approval. Correct misunderstandings in chat. Sending a message never starts work or changes the running plan. A new card supersedes the previous one. While a response is pending, approval is blocked.

## Approving plans

The planner can ask questions or return a typed plan. Review the proposed profiles, exact step inputs, permissions and execution order in chat. Refine by sending another message. Only the latest proposal can start a run. Dismissing a proposal has no effect on existing work. Approval creates any new profiles, applies project membership and queues the plan in one transaction. Prompt steps retain a separate data-sharing confirmation. Unsupported model requests and invalid structured responses fail closed.

## Isolated coding

Editing is off by default. Create a private directory outside all trusted checkouts and set `WORKFLOOR_CHECKPOINTS` to its absolute path on the runner. The planner can then request a prompt with `files` listing up to four explicit, small JS/TS, CSS, Markdown or HTML paths. The plan and step gate disclose the scope. Approval shares those file contents from committed HEAD with the selected provider. Codex can also read the isolated clone. Review the files for private content first.

Each coding task uses its own full local Git clone, excludes uncommitted changes and disconnects the origin. Only listed paths in existing directories can be created or replaced. The runner validates generated JSON, rejects traversal and symlinks, commits changes locally and records the commit, folder and diff. It never executes generated files, merges or pushes. Inspect with `git -C "$WORKFLOOR_CHECKPOINTS/<task-id>" show HEAD`. Follow-up tasks start from source HEAD. Integrate any accepted edits manually after review. Keep these private folders backed up, including interrupted attempts. A clone provides file isolation for trusted repositories, not an OS sandbox.

## Changing an active run

Send a follow-up in the same chat. The active run label opens its details. Automatic context includes run IDs, titles, versions, status, task types, assignments, dependencies, review flags and runtime metadata. The lookup excludes task prompts, file paths, outputs and checkpoints. Text and paths in recent chat or proposal history may still be shared. API clients that explicitly supply `targetId` also share that run’s task prompts and file names. A revision must identify one of the project’s active runs from the planning snapshot. Review the consolidated card. **Keep current plan** dismisses the suggestion. **Approve revision** locks the latest run and rejects stale versions, started assignments, invalid dependencies or abandoned responsibilities. No other run is restarted.

A revision may add members, change future task roles and models, replace queued tasks, explicitly retire them or append work up to 32 numbered slots. Revised prompt tasks return to approval. Removing a member requires resolving queued duties across the project. Already running tasks finish on the original worker. Completed tasks retain output, tokens and checkpoint references. Rework should be appended as new tasks. Each approved revision records before and after state. For a revised run, send its current `version` with step interventions.

## Live office

The office follows the selected project. Switch rooms above the desks for teams larger than four. Workers finishing an assignment after removal stay visible until they finish. The activity strip opens a history of task starts, completions, failures, approvals and handoffs. Migration 009 logs transitions in the same database transaction as the task update. The office shows up to 24 project events from the latest 128 workspace events. The typing animation requires a running task and an online desk. Fast tasks can complete between frames and still appear in the activity history.

### Full isolated system check

With PostgreSQL running locally, stop other services using the same ports. Run `pnpm build` followed by `pnpm test:system`. Use the same `API_PORT` for both commands. The production web server uses `TEST_WEB_PORT` (default 3141). Ensure Chromium is installed or set `CHROMIUM_PATH`. This suite creates its own temporary PostgreSQL schema and disposable Git repository, applies every migration, starts the built web, API and runner, runs Chromium, then verifies a checkpoint commit and the unchanged source tree. The account needs schema creation rights. The test uses a deterministic JSONL CLI fixture and a placeholder for the API model selector. It requires no real provider credentials.

The regular browser suite checks existing services. It skips scenarios requiring the isolated planner or coding fixture. The system suite runs all browser scenarios. Use `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm test:integration` for the remaining checks.

### Operational boundaries

Use a private, trusted workstation. Browser framing is disabled, API responses are marked no-store, and HTTP and WebSocket traffic require local hosts and matching browser origins. Any process with local access can still operate the API. Set independent credentials outside the checkout, restrict database access and back up PostgreSQL and checkpoint directories together. The planner requires an enabled runtime and can incur charges separately from workers. Only usage reported by the providers is counted. If requests expire, check provider history before manually sending again. Do not expose this installation to the public internet.
