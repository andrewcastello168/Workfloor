import "reflect-metadata";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Inject, Module, OnModuleDestroy } from "@nestjs/common";
import { Workflows, Store, Conflicts } from "./workflows";
import { NestFactory } from "@nestjs/core";
import { WsAdapter } from "@nestjs/platform-ws";
import { WebSocketGateway, type OnGatewayInit } from "@nestjs/websockets";
import { WebSocket, type WebSocketServer as Server } from "ws";
import { snapshot } from "@workfloor/database";

function localRequest(req: IncomingMessage) {
  const host = req.headers.host ?? "";
  const forwarded = req.headers["x-forwarded-host"] ?? host;
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/;
  if (typeof forwarded !== "string" || !local.test(host) || !local.test(forwarded)) return false;
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = req.headers.origin;
  return !origin || origin === "http://" + forwarded || origin === "https://" + forwarded;
}

// One snapshot per tick for all clients, even with several tabs open.
// Reconnecting clients always receive the current state.
@WebSocketGateway({
  path: "/events",
  maxPayload: 1024,
  verifyClient: ({ req }: { req: IncomingMessage }) => localRequest(req),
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

@Module({ controllers: [Workflows], providers: [Store, LiveFloor] })
class AppModule {}

async function start() {
  const app = await NestFactory.create(AppModule);
  app.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (!localRequest(req)) {
      res.writeHead(403).end();
      return;
    }
    next();
  });
  app.useWebSocketAdapter(new WsAdapter(app));
  app.useGlobalFilters(new Conflicts());
  app.enableShutdownHooks();
  await app.listen(Number(process.env.API_PORT ?? 4000), "127.0.0.1");
}

void start();
