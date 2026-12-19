# WORKFLOOR

WORKFLOOR is a local, single-user app for planning work in project conversations. Open a project, describe the goal, check the proposed team and approve when ready. The local runner also supports checks without AI credentials.

![Projects landing page with the Workfloor office](docs/screenshots/projects.png)

[Mobile projects](docs/screenshots/mobile-projects.png) · [Connections](docs/screenshots/settings.png) · [Studio](docs/screenshots/studio.png) · [Edit a proposed worker](docs/screenshots/edit-worker.png)

These screenshots show a disposable test project and a deterministic test-only CLI. They do not demonstrate authentication with a live account or paid inference.

## Start locally

Use a trusted Linux or macOS workstation with Node.js 24, pnpm 11.25.0, Git and Docker with Compose v2. The repository pins Node in `.nvmrc` and pnpm in `package.json`. With nvm and Corepack installed, use `nvm use` and `corepack enable` first.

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

### From prompt to approval

1. Open **Projects** and select a project or **New project**. Pick an existing Git checkout or local folder registered by the runner. For a fresh project, register a new empty directory. Creating the project record does not create a repository, clone from the network or isolate a shared directory.
2. In **Settings**, connect one provider, enable a compatible model and select the default AI planner. You can also draft a message first. Drafts stay in tab memory per project across navigation, disappear on reload and never send automatically.
3. In the project's Studio, describe the goal. Answer clarifying questions, ask to change team composition or refine requirements. Open a proposed worker to edit role, avatar, instructions, runtime, model, supported reasoning effort and permissions. **Update proposal** adds a new card and invalidates the old one without contacting a provider.
4. Review responsibilities, dependencies, warnings, scope and any file access. **Approve & start** is the execution boundary. The runner only executes ready tasks. Provider prompts require a separate step approval. No model call is made just to estimate usage.
5. Open **Runs** inside the project for history and drill into a run for approvals, progress and results. **Workers** and **Usage** have a project filter. Return via **Open studio**. Use **Projects** to switch, edit, archive or restore.

### Try a local handoff

1. Select **Projects → New project**. Pick a runner workspace. The project groups run history and usage. Projects with the same workspace share files.
2. Open a desk and select **New run**. Start with **Analyze project structure**. Add a second step, choose another worker and **Review Git changes**, then check **Require approval before this step**.
3. Start the run. Expand the first result, enter a review note and approve or reject the second step. **Runs** supports search, status filters and pagination. **Run again** opens an editable copy using current worker settings.
4. Check **Usage** for execution time, counts and available token totals by worker, engine and model. Archive finished projects from **Projects** and restore them under **Archived**. The default project stays available.

A run contains one to eight steps. Manual steps default to a chain. Expand **Wait for** to change their dependencies. Migrated runs keep their original order. Plans and POST /api/runs can specify `dependsOn`, an array of earlier one-based step numbers. An empty array permits immediate execution. Steps with multiple parents wait for all of them. Failures cancel dependent work and leave independent branches running. Pause a queued run immediately or request a pause after the running step when more steps remain. Resume, undo a pending pause, or cancel the run. Cancellation is cooperative and cannot recall an external request already sent. Rejecting a gated step or cancelling a run stops outstanding work. The inspector retains intervention history.

Open **Workers → Manage team** to add a new local specialist, assign an existing profile or remove an idle member. Projects start with four assigned workers. Membership, pending reviews, runs and usage are scoped to a project. A worker deliberately assigned to multiple projects shares profile defaults and desk availability. Different projects can create independent workers with the same display name. Worker names must be unique within each team. The starter profiles are shared. Proposal edits apply to the pending assignment and leave existing profile defaults unchanged. A new name that does not identify a team member creates a new profile on approval. The runner discovers membership changes automatically. Each project supports 1–32 members. Unfinished responsibilities block removal. Historical results stay attached to the original worker. Use the office controls to zoom, pan, expand or switch lighting. **Settings** controls animation. Lighting, motion and the selected project persist in the browser.

## Execution and trust

Keep this app on loopback and use trusted checkouts only. It has no user authentication or tenant isolation. A project is an organizational boundary. The runner can execute repository tests with the permissions of its OS user. Prompts, instructions, review notes and outputs are persisted in PostgreSQL. Keep credentials out of these inputs, repository files and command output.

### Local checks

The runner has six fixed actions for TypeScript checks, unit tests, dependency reports, source counts, TODO scans and Git status. No browser-supplied shell commands are accepted. Type checking, tests and dependency reports expect the WORKFLOOR monorepo layout with dependencies installed and shared packages built. Commands have a two-minute timeout each. Stored output is limited to 32,768 characters per step.

The reserved `default` alias maps to the checkout or `WORKFLOOR_ROOT`. Add other existing, trusted absolute directories with `WORKFLOOR_WORKSPACES` as shown in [.env.example](.env.example). Restart the runner after changes. The browser selects aliases at project creation and cannot provide filesystem paths.

### Optional CLI and API models

Use **Settings → Connections**. On startup and **Refresh**, the runner checks CLI authentication and queries the catalogs for configured API accounts. Connect only the providers you intend to use. Model discovery makes network requests but sends no prompt. Enable only models suitable for the listed endpoint. Use the × next to a model to disable it. To disable the default planner model, switch the planner first. Models managed by runner allowlists must be changed on the runner. A catalog entry, CLI login or manually supplied model ID cannot guarantee inference access, account credit or text compatibility.

| Engine | Discovery and authentication | Execution |
| --- | --- | --- |
| Codex CLI (`cli`) | Trusted PATH or `WORKFLOOR_CODEX_BIN`. Run `codex login` separately. Checks `codex login status` and reads `codex debug models` where available. | Ephemeral read-only Codex process. May read the selected workspace and share context with its provider. |
| Claude Code (`claude`) | Trusted PATH or `WORKFLOOR_CLAUDE_BIN`. Use `claude auth login`. Requires JSON auth status. Confirm model IDs manually. | Non-interactive JSON print mode, no built-in tools, empty strict MCP config, no saved session. Requires a CLI version supporting these flags. |
| OpenAI API (`api`) | Session key or runner-only `OPENAI_API_KEY`. Lists models via `/v1/models`. | Responses API, storage disabled and 4,096 max output tokens. |
| Anthropic API (`anthropic`) | Session key or runner-only `ANTHROPIC_API_KEY`. Lists models via `/v1/models`. | Messages API, 4,096 max output tokens. |
| Custom API (`custom`) | Session key, public HTTPS endpoint, Bearer authentication and `GET /models`. | Non-streaming `POST /chat/completions`, text only. |

### Add a compatible gateway

1. Apply migration 011 with `pnpm db:migrate` before starting the app. Open **Settings → Connections → Custom API**.
2. Enter a display name and the **exact API base URL** from the provider, including its version prefix if required. For example, a base of `https://provider.example/v1` produces `/v1/models` and `/v1/chat/completions`. Never put a key in the name or URL. Verify the host before submitting the session key. A provider such as InferHub must support these routes and Bearer authentication. Compatibility with a live InferHub account is unverified.
3. Connect and enable a returned text model, then choose it as **Default AI planner** or in an individual worker’s **Execution** settings. Namespaced model IDs are preserved. Planner models must also follow the structured JSON instructions. The catalog check sends no inference request. Check the provider’s billing and privacy terms before sending a prompt.

The first successful catalog check binds one gateway URL per database to prevent approved tasks from being redirected later. Disconnect or restart clears the key. Reconnect to the same URL with a new session key. The name, URL, selected model IDs and planner preference persist in PostgreSQL. Only public DNS names over HTTPS on port 443 with publicly routable IPv4 results are supported. Redirects, credentials in URLs, local endpoints and private address ranges are rejected. No reasoning overrides, streaming, tools, custom authentication headers or manual model fallback for this adapter. Usage is reported only when both token counters are present.

The API and runner must run as the same OS user with matching database URL and temporary directory. A private Unix socket carries settings between them. Session keys pass through the local web/API process and stay in runner memory until disconnected or restarted. Do not use a public proxy, log request bodies, paste keys into chat, or store credentials in repository files. Use a secret manager or runner environment for persistent access. A trusted local process can operate this app. It is not a hosted multi-user service.

Optional comma-separated model allowlists in [.env.example](.env.example) restrict and pre-enable IDs, subject to discovery. If a CLI provides no catalog, use a confirmed manual ID. The planner and enabled model preferences persist in PostgreSQL without API keys. The Settings choice overrides `WORKFLOOR_PLANNER`, including an explicit Off choice. Missing credentials or unavailable models disable the planner. Refresh after login or account changes. Only choose a provider you trust with the selected project.

Codex effort options come from its catalog. For Responses models, operators may declare supported levels via `WORKFLOOR_REASONING`. Other models use provider defaults. The runner passes selected levels to the provider. It rejects unlisted levels. Local inspection remains available, while project tests and type checks can be disabled on each worker. Checkpoint edits require worker permission, runner configuration and approved paths. These controls govern WORKFLOOR actions and are not an OS sandbox.

Each task retains the approved identity, runtime and model, with instructions and reasoning effort for AI steps. Local tasks use local checks even if assigned to an AI-capable profile. Approved provider requests can incur charges. Tokens are displayed only when reported. After a lost connection, inspect provider history before retrying manually.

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

Back up the database and stop old services first. Run `pnpm install --frozen-lockfile` and `pnpm db:migrate` before restarting. Migration `002_workflows` creates projects, runs, worker settings and interventions. It maps each existing task to a one-step run in the default project, keeping its ID and output. Reseeding is unnecessary. Migration 010 adds runtime support, per-task identity and reasoning snapshots, worker permissions, saved preferences and project-scoped name checks. Downgrading is guarded when it would lose these settings or historical identities.

`pnpm db:rollback` undoes the latest Knex batch. It can remove all tables on a fresh installation. Reverting the workflow migration discards workflow metadata and is blocked while prompt tasks exist. Prefer restoring a backup for a full downgrade.

## API reference

The paths below use the web proxy. For a direct local NestJS client, omit `/api`. See [shared schemas](packages/shared/src/index.ts) for exact request shapes and allowed values.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health`, `/api/floor` | Readiness and office snapshot |
| GET, POST | `/api/setup` | Local runner connection status, session credentials, model enablement and planner selection |
| GET, POST | `/api/projects/:id/chat` | Conversation history and planning requests |
| POST | `/api/projects/:id/refine-worker`, `/api/projects/:id/decision` | Replace one proposed profile or resolve the latest pending card |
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

Select a planner in Settings or set `WORKFLOOR_PLANNER=<engine>/<model>` on the runner before first launch. No manual worker configuration is required. The Send button authorizes a planning request to the displayed provider. Each request includes the message, project name and description, team profiles, up to eight answered turns (including proposal content and decisions), active run summaries and a summary of the most recently completed run in that project. Codex can also read the selected checkout. Keep private data out of these inputs. The office shows the latest 50 turns. A planner without credentials stays unavailable, and local checks remain accessible through **New run**. Requests time out after two minutes. Interrupted requests are never retried automatically.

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

**Loft** fits four desks on two levels, with the team’s tasks and approvals one tap away at the round meeting table. Tap a pending approval to open its run for review. The table never approves work. Tap an idle worker to open the profile. Tap the sleeping cat for a small reaction. **Classic** keeps the original horizontal office. The layout preference stays in the browser and is shared by project previews. Switching layouts resets zoom and leaves tasks, approvals and assignments unchanged.

[Mobile loft](docs/screenshots/loft-mobile.png) · [Night view](docs/screenshots/loft-night.png)

The office follows the selected project. Switch rooms above the desks for teams larger than four. Workers finishing an assignment after removal stay visible until they finish. The activity strip opens a history of task starts, completions, failures, approvals and handoffs. Migration 009 logs transitions in the same database transaction as the task update. The office shows up to 24 project events from the latest 128 workspace events. The typing animation requires a running task and an online desk. Fast tasks can complete between frames and still appear in the activity history.

### Full isolated system check

With PostgreSQL running locally, stop other services using the same ports. Run `pnpm build` followed by `pnpm test:system`. Use the same `API_PORT` for both commands. The production web server uses `TEST_WEB_PORT` (default 3141). Ensure Chromium is installed or set `CHROMIUM_PATH`. This suite creates its own temporary PostgreSQL schema and disposable Git repository, applies every migration, starts the built web, API and runner, runs Chromium, then verifies a checkpoint commit and the unchanged source tree. The account needs schema creation rights. The test uses a deterministic JSONL CLI fixture and leaves real API credentials unset. It requires no real provider credentials.

The regular browser suite checks existing services. It skips scenarios requiring the isolated planner or coding fixture. The system suite runs all browser scenarios. Use `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm test:integration` for the remaining checks.

### Operational boundaries

Use a private, trusted workstation. Browser framing is disabled, API responses are marked no-store, and HTTP and WebSocket traffic require local hosts and matching browser origins. Any process with local access can still operate the API. Set independent credentials outside the checkout, restrict database access and back up PostgreSQL and checkpoint directories together. The planner requires an enabled runtime and can incur charges separately from workers. Only usage reported by the providers is counted. If requests expire, check provider history before manually sending again. Do not expose this installation to the public internet.
