import "reflect-metadata";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  ConflictException,
  Injectable,
  OnModuleDestroy,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { WsAdapter } from "@nestjs/platform-ws";
import { WebSocketGateway, type OnGatewayInit } from "@nestjs/websockets";
import { WebSocket, type WebSocketServer as Server } from "ws";
import { connect, enqueue, snapshot } from "@workfloor/database";
import { taskInput } from "@workfloor/shared";

@Injectable()
class Store implements OnModuleDestroy {
  readonly db = connect();
  async onModuleDestroy() {
    await this.db.destroy();
  }
}

@Controller()
class Tasks {
  constructor(@Inject(Store) private readonly store: Store) {}

  @Get("health")
  async health() {
    await this.store.db("tasks").first("id");
    return { ok: true };
  }

  @Get("floor")
  floor() {
    return snapshot(this.store.db);
  }

  @Post("tasks")
  create(@Body() body: unknown) {
    const result = taskInput.safeParse(body);
    if (!result.success)
      throw new BadRequestException("Choose a valid task and runner, with a name up to 80 characters.");
    return enqueue(this.store.db, result.data);
  }

  @Get("tasks/:id")
  async details(@Param("id", ParseUUIDPipe) id: string) {
    const task = await this.store.db("tasks").where({ id }).first();
    if (!task) throw new NotFoundException("Task not found");
    return task;
  }

  @Post("tasks/:id/cancel")
  async cancel(@Param("id", ParseUUIDPipe) id: string) {
    const db = this.store.db;
    const [task] = await db("tasks")
      .where({ id, status: "queued" })
      .update({ status: "cancelled", finishedAt: db.fn.now() })
      .returning("*");
    if (!task) throw new ConflictException("Only queued tasks can be cancelled");
    return task;
  }
}

// One snapshot per tick for all clients, even with several tabs open.
// Reconnecting clients always receive the current state.
@WebSocketGateway({
  path: "/events",
  maxPayload: 1024,
  verifyClient: ({ req }: { req: IncomingMessage }) => req.headers["sec-fetch-site"] !== "cross-site",
})
class LiveFloor implements OnGatewayInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private sending = false;
  private last = new WeakMap<WebSocket, string>();

  constructor(@Inject(Store) private readonly store: Store) {}

  afterInit(server: Server) {
    this.timer = setInterval(() => void this.broadcast(server), 750);
  }

  async broadcast(server: Server) {
    if (this.sending || !server.clients.size) return;
    this.sending = true;
    try {
      const data = JSON.stringify(await snapshot(this.store.db));
      for (const client of server.clients) {
        if (
          client.readyState === WebSocket.OPEN &&
          !client.bufferedAmount &&
          this.last.get(client) !== data
        ) {
          client.send(data);
          this.last.set(client, data);
        }
      }
    } catch (error) {
      console.error("Snapshot failed", error);
      for (const client of server.clients) client.close(1011);
    } finally {
      this.sending = false;
    }
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }
}

@Module({ controllers: [Tasks], providers: [Store, LiveFloor] })
class AppModule {}

async function start() {
  const app = await NestFactory.create(AppModule);
  app.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.headers["sec-fetch-site"] === "cross-site") {
      res.writeHead(403).end();
      return;
    }
    next();
  });
  app.useWebSocketAdapter(new WsAdapter(app));
  app.enableShutdownHooks();
  await app.listen(Number(process.env.API_PORT ?? 4000), "127.0.0.1");
}

void start();
