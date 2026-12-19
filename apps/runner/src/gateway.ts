import { resolve4 } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";
import { gatewayInfo, model, type GatewayInfo } from "@workfloor/shared";

export type Gateway = GatewayInfo & { key: string };
const reserved = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  reserved.addSubnet(net, bits);

export function endpoint(info: GatewayInfo) {
  const { base, name } = gatewayInfo.parse(info);
  const url = new URL(base);
  if (
    isIP(url.hostname) ||
    !url.hostname.includes(".") ||
    url.hostname.endsWith(".") ||
    url.hostname.endsWith(".local") ||
    url.hostname.endsWith(".localhost") ||
    url.hostname.split(".").some((part) => !part || part.startsWith("-") || part.endsWith("-"))
  )
    throw Error("Use a public DNS name");
  return { name, base: url.origin + url.pathname.replace(/\/$/, "") };
}
export function publicAddress(addresses: string[]) {
  if (!addresses.length || addresses.some((ip) => isIP(ip) !== 4 || reserved.check(ip)))
    throw Error("Public IPv4 required");
  return addresses[0];
}
// Resolve once per request, pin the checked address, keep TLS SNI and certificate
// verification on the original DNS name. Never follow redirects or reuse a socket.
export async function gatewayRequest(gw: Gateway, signal: AbortSignal, body?: string): Promise<unknown> {
  const url = new URL(
    endpoint({ base: gw.base, name: gw.name }).base + (body ? "/chat/completions" : "/models"),
  );
  const ip = publicAddress(
    await Promise.race([
      resolve4(url.hostname),
      new Promise<never>((_, reject) => {
        if (signal.aborted) reject(Error("Aborted"));
        else signal.addEventListener("abort", () => reject(Error("Aborted")), { once: true });
      }),
    ]),
  );
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: body ? "POST" : "GET",
        agent: false,
        signal,
        family: 4,
        lookup: (_host, _opts, callback) => callback(null, ip, 4),
        headers: {
          Authorization: "Bearer " + gw.key,
          Accept: "application/json",
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
      },
      (res) => {
        res.on("error", reject);
        if (res.statusCode !== 200) {
          res.destroy();
          reject(Error("Gateway rejected request"));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > 2_000_000) {
            res.destroy();
            reject(Error("Response too large"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
          } catch {
            reject(Error("Invalid response"));
          }
        });
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}
export async function discoverGateway(gw: Gateway, send = gatewayRequest) {
  if (gw.base.includes(gw.key) || gw.name.includes(gw.key)) throw Error("Keep credentials separate");
  const page = (await send(gw, AbortSignal.timeout(8000))) as { data: { id: string }[] };
  if (!Array.isArray(page.data)) throw Error("Invalid catalog");
  const ids = new Set<string>();
  for (const row of page.data)
    if (model.safeParse(row?.id).success && !row.id.includes(gw.key)) ids.add(row.id);
  if (!ids.size) throw Error("No available models");
  return [...ids].sort();
}
export async function chatCompletion(
  gw: Gateway,
  id: string,
  input: string,
  signal: AbortSignal,
  send = gatewayRequest,
) {
  const data = (await send(
    gw,
    signal,
    JSON.stringify({
      model: id,
      messages: [{ role: "user", content: input }],
      stream: false,
      max_tokens: 4096,
    }),
  )) as {
    choices: { finish_reason: string; message: { content: string } }[];
    usage?: { prompt_tokens: number; completion_tokens: number };
  };
  const first = data.choices?.[0];
  if (
    first?.finish_reason !== "stop" ||
    typeof first.message?.content !== "string" ||
    !first.message.content.trim()
  )
    throw Error("Incomplete response");
  return {
    text: first.message.content,
    meter: { input_tokens: data.usage?.prompt_tokens, output_tokens: data.usage?.completion_tokens },
  };
}
