import { request } from "node:http";
import {
  ServiceUnavailableException,
  BadRequestException,
  Body,
  Catch,
  ConflictException,
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  type ArgumentsHost,
  type ExceptionFilter,
  type OnModuleDestroy,
} from "@nestjs/common";
import {
  connect,
  controlPath,
  refineWorker,
  configureProfile,
  archiveProject,
  createRun,
  changeTeam,
  conversation,
  sendMessage,
  decide,
  details,
  enqueue,
  intervene,
  listRuns,
  snapshot,
  usage,
  WorkflowConflict,
} from "@workfloor/database";
import {
  intervention,
  setupInput,
  refineInput,
  available,
  projectInput,
  runInput,
  taskInput,
  workerInput,
  type Runner,
  teamChange,
  messageInput,
  decisionInput,
} from "@workfloor/shared";

@Injectable()
export class Store implements OnModuleDestroy {
  readonly db: ReturnType<typeof connect> = connect();
  async onModuleDestroy() {
    await this.db.destroy();
  }
}

@Catch(WorkflowConflict)
export class Conflicts implements ExceptionFilter {
  catch(error: WorkflowConflict, host: ArgumentsHost) {
    host.switchToHttp().getResponse().status(409).json({ message: error.message });
  }
}

function parse<T>(
  schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false } },
  value: unknown,
): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new BadRequestException("Check the required fields and allowed values.");
  return result.data;
}

async function unique<T>(write: PromiseLike<T>) {
  try {
    return await write;
  } catch (error) {
    if ((error as { code?: string }).code === "23505")
      throw new ConflictException("That name is already in use.");
    throw error;
  }
}

@Controller()
export class Workflows {
  constructor(@Inject(Store) private readonly store: Store) {}
  private get db() {
    return this.store.db;
  }

  @Get("setup")
  setup() {
    return this.control();
  }
  @Post("setup")
  configureRuntime(@Body() body: unknown) {
    return this.control(parse(setupInput, body));
  }
  private async control(body?: unknown) {
    try {
      return await new Promise((resolve, reject) => {
        const req = request(
          { socketPath: controlPath(), method: body ? "POST" : "GET", path: "/", timeout: 20000 },
          (res) => {
            let raw = "";
            res
              .setEncoding("utf8")
              .on("data", (chunk) => {
                raw += chunk;
              })
              .on("error", reject)
              .on("end", () => {
                if (res.statusCode !== 200)
                  return reject(
                    new BadRequestException(
                      "Could not verify the connection or model. Check access and retry.",
                    ),
                  );
                try {
                  resolve(JSON.parse(raw));
                } catch {
                  reject(Error());
                }
              });
          },
        );
        req.on("timeout", () => req.destroy(Error())).on("error", reject);
        req.end(body ? JSON.stringify(body) : undefined);
      });
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new ServiceUnavailableException("Start the local runner to manage connections.");
    }
  }
  @Post("projects/:id/refine-worker")
  refine(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    return refineWorker(this.db, id, parse(refineInput, body));
  }
  @Get("health")
  async health() {
    await this.db("runs").first("id");
    return { ok: true };
  }

  @Get("floor")
  floor() {
    return snapshot(this.db);
  }

  @Post("tasks")
  create(@Body() value: unknown) {
    return enqueue(this.db, parse(taskInput, value));
  }

  @Get("tasks/:id")
  async task(@Param("id", ParseUUIDPipe) id: string) {
    const task = await this.db("tasks").where({ id }).first();
    if (!task) throw new NotFoundException("Task not found");
    return task;
  }

  @Post("tasks/:id/cancel")
  async cancel(@Param("id", ParseUUIDPipe) id: string) {
    return this.db.transaction(async (tx) => {
      const run = await tx("runs")
        .join("tasks", "tasks.runId", "runs.id")
        .where({ "tasks.id": id })
        .select("runs.*")
        .forUpdate("runs")
        .first();
      if (!run || run.status !== "queued" || run.total !== 1)
        throw new ConflictException("Only queued standalone tasks can be cancelled here.");
      await intervene(tx, run.id, { action: "cancel", step: 1, note: "" });
      return tx("tasks").where({ id }).first();
    });
  }

  @Get("workers/:name")
  async worker(@Param("name") name: Runner) {
    const worker = await this.db("runners")
      .where({ name })
      .first(
        "name",
        "role",
        "displayName",
        "avatar",
        "engine",
        "model",
        "effort",
        "permissions",
        "instructions",
        "capabilities",
      );
    if (!worker) throw new NotFoundException();
    return worker;
  }

  @Patch("workers/:name")
  async configure(@Param("name") name: Runner, @Body() body: unknown) {
    const config = parse(workerInput, body);
    const worker = await this.worker(name);
    if (
      !available(worker.capabilities, config) ||
      (config.engine !== "local" &&
        !(await this.db("runners")
          .where({ name })
          .whereRaw("heartbeat > now() - interval '15 seconds'")
          .first()))
    ) {
      throw new ConflictException("This model is unavailable. Check the local runner configuration.");
    }
    await configureProfile(this.db, name, config);
    return this.worker(name);
  }

  @Post("projects")
  async project(@Body() body: unknown) {
    const data = parse(projectInput, body);
    if (
      data.workspace !== "default" &&
      !(await this.db("runners")
        .whereRaw("capabilities -> 'roots' @> ?::jsonb", [JSON.stringify([data.workspace])])
        .first())
    )
      throw new BadRequestException("Select a configured workspace.");
    const [project] = await unique(this.db("projects").insert(data).returning("*"));
    return project;
  }

  @Patch("projects/:id")
  async edit(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    if (
      body &&
      typeof body === "object" &&
      "archived" in body &&
      Object.keys(body).length === 1 &&
      typeof body.archived === "boolean"
    ) {
      return archiveProject(this.db, id, body.archived);
    }
    const data = parse(projectInput.omit({ workspace: true }), body);
    const [project] = await unique(this.db("projects").where({ id }).update(data).returning("*"));
    if (!project) throw new NotFoundException();
    return project;
  }

  @Post("projects/:id/decision")
  approve(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    return unique(decide(this.db, id, parse(decisionInput, body)));
  }
  @Get("projects/:id/chat")
  chat(@Param("id", ParseUUIDPipe) id: string) {
    return conversation(this.db, id);
  }
  @Post("projects/:id/chat")
  send(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    return sendMessage(this.db, id, parse(messageInput, body));
  }

  @Post("projects/:id/team")
  team(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    return unique(changeTeam(this.db, id, parse(teamChange, body)));
  }

  @Get("projects/:id/usage")
  async stats(@Param("id", ParseUUIDPipe) id: string) {
    return usage(this.db, id);
  }

  @Get("projects/:id/runs")
  async history(
    @Param("id", ParseUUIDPipe) id: string,
    @Query("page") page = "0",
    @Query("search") search = "",
    @Query("status") status = "",
  ) {
    if (typeof page !== "string" || !/^\d{1,6}$/.test(page)) throw new BadRequestException();
    if (
      typeof search !== "string" ||
      typeof status !== "string" ||
      search.includes("\0") ||
      status.includes("\0") ||
      search.length > 80 ||
      status.length > 32
    )
      throw new BadRequestException();
    const query = listRuns(this.db).where("runs.projectId", id);
    if (status) query.where("runs.status", status);
    if (search)
      query
        .join("runners", "runners.name", "tasks.runner")
        .whereRaw('strpos(lower(runs.title || ? || runners."displayName"),lower(?)) > 0', [" ", search]);
    return query.offset(Number(page) * 50).limit(51);
  }

  @Post("runs")
  run(@Body() body: unknown) {
    return createRun(this.db, parse(runInput, body));
  }

  @Get("runs/:id")
  async detail(@Param("id", ParseUUIDPipe) id: string) {
    const run = await details(this.db, id);
    if (!run) throw new NotFoundException("Run not found");
    return run;
  }

  @Post("runs/:id/interventions")
  async action(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    await intervene(this.db, id, parse(intervention, body));
    return this.detail(id);
  }
}
