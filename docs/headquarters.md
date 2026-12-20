# Using WORKFLOOR HQ

## Start with a conversation

Headquarters opens on the shared activity summary. The AI Director can summarize projects, outstanding approvals and usage. The Director has a separate conversation and cannot create a run, issue a revision or grant approval. Select **Edit** beside the Director or a project's Team Lead to change the name, appearance, instructions or planner for that conversation. Profiles are provisioned even when the runner is offline. For AI responses, connect a provider and enable a model in **Settings**.

Every project has its own Team Lead, transcript, team, runs and reviews. Start by describing a goal. The lead can ask questions, suggest a team, or revise a proposal. One project chat can cover multiple runs. Check the run name and affected steps when reviewing changes. A worker without a task does no work. Only approved tasks with satisfied dependencies can be claimed. Provider prompts have an additional step gate for sharing data. A revision cannot overwrite work that began during review. Transfer or cancel pending responsibilities explicitly before removing a worker. Running assignments can finish and their results stay in history.

**Workers** is the role library. Save reusable defaults here. Each copy in **Team → Manage team** has a separate identity. Existing shared profiles remain usable. Editing a shared member through a project separates that profile once it has no unfinished assignments. Adjusting a proposal affects the listed assignments. The Team Lead and Director are coordinators and do not occupy execution slots.

The office expands from Starter HQ to Studio HQ at six people and Expanded HQ at ten, including the lead. It remembers the largest team. A floor selector appears above twenty. Tap an individual for its details. The active animation follows planning and running events. Breathing and pointer responses are decorative. **Loft / Classic** keeps the original PixiJS rooms and controls.

## Choose a source

Use a private, single-user workstation. Follow the [installation guide](../README.md#start-locally). Stop old services, back up the database and checkpoint directory, then apply migration 012 with `pnpm db:migrate`. Run the API and runner as the same OS user on the same host. The API delegates filesystem and GitHub operations over a private socket.

| Source | Setup | File ownership |
| --- | --- | --- |
| Existing local folder | Register an absolute path in `WORKFLOOR_WORKSPACES` or use `default` | The selected alias points to an existing trusted directory. Projects using the same alias share that source. Editing requires a Git HEAD. |
| Empty workspace | Configure `WORKFLOOR_CHECKPOINTS` | The runner initializes a private Git repository with an empty first commit on main. |
| GitHub repository | Configure storage and enter `owner/repository` | The runner clones the default branch into a separate directory. A repository needs at least one commit. For a private repository, follow the GitHub setup below. |

For example, create a private directory outside **all** registered workspaces. Set the variable in the runner environment or use its absolute path in the root `.env`, then restart the runner.

```sh
mkdir -p -m 700 "$HOME/.workfloor-checkpoints"
export WORKFLOOR_CHECKPOINTS="$HOME/.workfloor-checkpoints"
```

The runner keeps managed sources under `projects/wf_…` and isolated edits under `<task-uuid>` inside that directory. Keep it private and back it up alongside PostgreSQL. Archiving retains files and history. Restore uses database aliases and rejects unexpected directory links. Imported projects are snapshots of their default branch. No automatic synchronization, dependency installation, submodule checkout or branch switching takes place.

## Data and permissions

- The Director receives its profile, up to eight prior answered Director turns, active project names, IDs and team sizes, up to 100 recent run summaries and aggregate usage. It receives no project transcripts, task prompts, file contents or outputs through this context. Keep sensitive text out of names and run titles. CLI calls start in a separate temporary directory.
- Team Leads receive the project context described in [Project conversation](../README.md#project-conversation), including reusable role profiles. Keep credentials out of templates and instructions. A downloaded checkout cannot configure a CLI invoked by WORKFLOOR. CLI requests for managed projects start in temporary directories. Provide context in chat or approve a task that reads specific committed files.
- Runtime, model, reasoning, permissions and task scope are validated against the runner's capabilities. A configured model identifier records the requested model. Provider routing and hidden model versions can vary. Missing usage stays unknown. Totals include recorded input and output pairs from the Director, planning turns and worker prompts. Interrupted calls may still be billed by the provider.
- Local source tests and type checks run trusted repository tooling with host permissions. Use only trusted local aliases. The app is loopback-only and lacks multi-user authentication. The runner can access the files and provider accounts of its operating-system user.

## Testing an isolated commit

A coding task reads its approved files from committed HEAD and writes a separate Git checkpoint. Each task starts from its own copy. A dependency on another task does not combine the two commits. Review the diff and output before running generated code. Plan checks run on the source workspace. To test the **specific generated commit**, open the completed run and use **Test checkpoint** or **Check types** before accepting or discarding.

Configure an installed, trusted Docker image on a local Docker daemon. The entrypoint receives one argument, `tests` or `types`, and must return a nonzero status on failure. No image is pulled by the runner. An example for dependency-free Node.js 24 tests is included.

```sh
docker build -t workfloor-checks:node24 tools/checks
export WORKFLOOR_CHECK_IMAGE=workfloor-checks:node24
```

Restart the runner. The example runs files named `*.test.js`, `*.test.mjs` or `*.test.ts` and reports an error for missing tests or type checks. Supply a project-specific image for a compiler or external dependencies. For repeatability use an image digest. The host must allow local bind mounts. Container checks use a read-only /src mount, writable temporary storage, no external network, no added host credentials, dropped capabilities and CPU, memory, time and process limits. The checkpoint checker makes a fresh checkout of the selected SHA, removes Git metadata and records each attempt with its image, timestamp, output and status. A stopped runner marks interrupted checks as failed at its next start. Docker shares the host kernel. Review repository trust before testing.

Run the full browser suite with the example image after building the app and starting PostgreSQL.

```sh
WF_TEST_CHECK_IMAGE=workfloor-checks:node24 pnpm test:system
```

The system harness uses a disposable schema, local services, temporary Git repositories and an explicit CLI fixture. It verifies that changes stay out of the original source. The Docker path checks committed content, write protection and credential isolation.

## Publishing a draft PR

1. Sign in to github.com using `gh auth login` as the runner user and configure `WORKFLOOR_GITHUB=1`. Restart the runner. Use a dedicated account with the minimum repository access. The runner uses the CLI's stored login. Never put credentials in an import URL or project description.
2. In a GitHub project's completed run, inspect each diff, test result and requested permission. **Request changes** prepares a follow-up for review in chat. **Discard** records the decision while retaining history. **Accept results** records acceptance only. A review decision is final for that run version.
3. For an accepted checkpoint, choose **Create draft PR**. Check the repository, commit, branch and base, then explicitly confirm publication. Pushing may trigger GitHub Actions. The runner requires the unchanged remote base, verifies the parent and approved paths and compares the full diff with the recorded output. A truncated or changed diff blocks publication.
4. The runner pushes the reviewed commit to `workfloor/<task-uuid>` and opens a draft against the imported branch. Each checkpoint has its own draft. Review and merge on GitHub yourself. The app never force-pushes or merges.

A push can succeed before PR creation fails. Check GitHub for the branch and any existing draft before retrying. If the runner stops during publication, the persistent in-progress marker prevents a duplicate push. Reconcile the remote result with the stored task before another attempt. A moved base requires a new review from a current checkout.
