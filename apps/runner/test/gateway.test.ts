import assert from "node:assert/strict";
import test from "node:test";
import { endpoint, publicAddress, chatCompletion, discoverGateway } from "../src/gateway";
import { setupInput } from "@workfloor/shared";
import { configuration } from "../src/providers";
const info = { name: "Gateway", base: "https://gateway.example/prefix/v1" };
const session = { ...info, key: "fixture-session-key" };
test("a custom API only accepts public HTTPS DNS names and safe paths", () => {
  assert.deepEqual(endpoint({ ...info, base: info.base + "/" }), info);
  for (const base of [
    "http://a.example",
    "https://127.0.0.1",
    "https://2130706433",
    "https://host.local",
    "https://[::1]",
    "https://localhost",
    "https://private:443",
    "https://token@a.example",
    "https://a.example/token?key",
    "https://a.example/../b",
    "https://a.example/%2f",
    "https://a.example/#fragment",
  ])
    assert.throws(() => endpoint({ ...info, base }));
  for (const address of [
    "10.0.0.4",
    "169.254.169.254",
    "100.64.0.2",
    "127.1.2.3",
    "172.16.16.1",
    "::1",
    "192.168.0.20",
    "0.0.0.0",
    "224.1.0.2",
  ])
    assert.throws(() => publicAddress(["8.8.8.8", address]));
  assert.equal(publicAddress(["8.8.8.8"]), "8.8.8.8");
  assert.ok(!setupInput.safeParse({ action: "connect", engine: "custom", key: session.key }).success);
});
test("custom catalog, namespaced IDs, error responses, and provider-reported usage", async () => {
  const id = "vendor/group/model-v2:fast";
  const selected = configuration(process.cwd(), { WORKFLOOR_PLANNER: "custom/" + id });
  assert.equal(selected.capabilities.planner?.model, id);
  assert.deepEqual(
    await discoverGateway(session, async () => ({
      data: [{ id }, { id }, { id: "../bad" }, { id: session.key }],
    })),
    [id],
  );
  await assert.rejects(discoverGateway(session, async () => ({ data: [] })));
  const signal = new AbortController().signal;
  const response = await chatCompletion(session, id, "Explain", signal, async (gw, abort, body) => {
    assert.equal(gw, session);
    assert.equal(abort, signal);
    assert.deepEqual(JSON.parse(body!), {
      model: id,
      messages: [{ role: "user", content: "Explain" }],
      stream: false,
      max_tokens: 4096,
    });
    return {
      choices: [{ message: { content: "Answer" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 103, completion_tokens: 9 },
    };
  });
  assert.deepEqual(response, { text: "Answer", meter: { input_tokens: 103, output_tokens: 9 } });
  for (const output of [
    { error: { message: session.key } },
    { choices: [{ message: { content: "partial" }, finish_reason: "length" }] },
  ]) {
    await assert.rejects(
      chatCompletion(session, id, "Explain", signal, async () => output),
      /Incomplete response/,
    );
  }
});

// Intercept both OS boundaries. No DNS lookup or provider request leaves this test.
test("gateway transport pins DNS, sends only its own bearer key and rejects redirects", async (t) => {
  const { default: dns } = await import("node:dns/promises");
  const { default: https } = await import("node:https");
  const { PassThrough } = await import("node:stream");
  const { gatewayRequest } = await import("../src/gateway.js");
  t.mock.method(dns, "resolve4", async (host: string) => {
    assert.equal(host, "gateway.example");
    return ["8.8.8.8"];
  });
  let status = 200;
  const paths: string[] = [];
  const send = t.mock.method(
    https,
    "request",
    (
      url: URL,
      options: {
        method: string;
        agent: boolean;
        headers: { Authorization: string };
        lookup: (h: string, o: unknown, cb: (err: unknown, ip: string, family: number) => void) => void;
      },
      listen: (res: unknown) => void,
    ) => {
      paths.push(url.href);
      assert.equal(options.headers.Authorization, "Bearer " + session.key);
      assert.equal(options.agent, false);
      options.lookup(url.hostname, {}, (err, ip, family) => {
        assert.equal(err, null);
        assert.equal(ip, "8.8.8.8");
        assert.equal(family, 4);
      });
      const req = new PassThrough();
      req.on("finish", () => {
        const res = Object.assign(new PassThrough(), {
          statusCode: status,
          headers: { location: "https://another.example/" },
        });
        listen(res);
        res.end('{"ok":true}');
      });
      return req;
    },
  );
  const signal = AbortSignal.timeout(2000);
  assert.deepEqual(await gatewayRequest(session, signal), { ok: true });
  status = 302;
  await assert.rejects(gatewayRequest(session, signal, "{}"), /rejected/);
  assert.equal(send.mock.callCount(), 2);
  assert.deepEqual(paths, [info.base + "/models", info.base + "/chat/completions"]);
});
