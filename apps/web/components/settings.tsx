import { useState } from "react";
import { X, KeyRound, Terminal, RefreshCw, Sparkles } from "lucide-react";
import { engines, providers, type Setup, type Provider, type SetupInput } from "@workfloor/shared";
import { useAction, useQuery } from "@/lib/query";
import { api } from "@/lib/live";
import { Button } from "./ui/button";

const labels = {
  missing: "Not installed",
  unconfigured: "No key",
  ready: "Authenticated",
  "signed-out": "Sign-in unavailable",
  unavailable: "Catalog unavailable",
};

function Source({
  engine,
  state,
  save,
  busy,
}: {
  engine: Provider;
  state: Setup;
  save: (input: SetupInput) => void;
  busy: boolean;
}) {
  const cli = engine === "cli" || engine === "claude";
  const connection = state.connections[engine];
  const custom = engine === "custom";
  const info = state.capabilities.gateway;
  const enabled = state.capabilities[engine] ?? [];
  const planner = state.capabilities.planner;
  const ready = connection.status === "ready";
  const options = connection.catalog.filter((id) => !enabled.includes(id));
  const manual = cli && !connection.catalog.length;
  return (
    <section className={"card p-5 space-y-3" + (custom ? " gateway" : "")}>
      <div className="flex items-center gap-2">
        {cli ? <Terminal size={19} /> : <KeyRound size={18} />}
        <h2>{custom ? (info?.name ?? "Custom API") : engines[engine]}</h2>
        <span className="ml-auto text-xs">
          <i className={ready ? "online" : ""} />{" "}
          {custom && ready ? "Catalog loaded" : labels[connection.status]}
        </span>
      </div>
      {cli && !ready && (
        <p>
          Install the CLI on the runner, sign in with{" "}
          <code>{engine === "cli" ? "codex login" : "claude auth login"}</code> and refresh.
        </p>
      )}
      {custom && (
        <p>
          OpenAI-compatible Chat Completions ·{" "}
          {info
            ? info.base
            : "Use a trusted provider’s HTTPS base URL including the API version. Only use a key issued for that address."}
        </p>
      )}
      {(engine === "api" || engine === "anthropic" || engine === "custom") &&
        (connection.source === "session" ? (
          <div className="flex justify-between items-center gap-2">
            <p>Key in runner memory</p>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => save({ action: "forget", engine })}
            >
              Disconnect
            </Button>
          </div>
        ) : connection.source === "environment" ? (
          <p>Key supplied by the runner environment. {ready ? "" : "Check the key and model-list access."}</p>
        ) : (
          <form
            className={custom ? "gateway-form" : "connect-row"}
            onSubmit={(e) => {
              e.preventDefault();
              const fields = new FormData(e.currentTarget);
              const key = String(fields.get("key"));
              (e.currentTarget.elements.namedItem("key") as HTMLInputElement).value = "";
              if (engine === "custom")
                save({
                  action: "gateway",
                  key,
                  gateway: info ?? {
                    name: String(fields.get("name")).trim(),
                    base: String(fields.get("base")).trim(),
                  },
                });
              else save({ action: "connect", engine, key });
            }}
          >
            {custom && !info && (
              <>
                <label>
                  Provider name
                  <input name="name" placeholder="e.g. InferHub" required maxLength={40} />
                </label>
                <label>
                  API base URL
                  <input
                    name="base"
                    placeholder="https://provider.example/v1"
                    type="url"
                    required
                    maxLength={256}
                    autoCapitalize="none"
                    autoComplete="off"
                  />
                </label>
                <p>
                  Check the address carefully. The first successful catalog check binds this database to one
                  endpoint. Keep secrets out of the name and URL.
                </p>
              </>
            )}
            <label>
              Session API key
              <input
                name="key"
                type="password"
                minLength={8}
                required
                autoComplete="off"
                placeholder="Paste a key"
              />
            </label>
            <Button variant="outline" disabled={busy}>
              Connect
            </Button>
          </form>
        ))}
      {ready && (
        <>
          {enabled.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {enabled.map((id) => (
                <span className="model-id inline-flex items-center gap-1" key={id}>
                  <span>{id}</span>
                  {!connection.restricted &&
                    (planner?.engine === engine && planner.model === id ? (
                      <span>· Planner</span>
                    ) : (
                      <button
                        aria-label={"Disable " + engines[engine] + " model " + id}
                        title="Disable model for new requests"
                        className="rounded p-1 hover:bg-white"
                        disabled={busy}
                        onClick={() => save({ action: "disable", engine, model: id })}
                      >
                        <X size={14} />
                      </button>
                    ))}
                </span>
              ))}
            </div>
          )}
          {connection.restricted ? (
            <p>Restricted by the runner allowlist.{!enabled.length && " No matching model found."}</p>
          ) : manual || options.length ? (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                const model = String(new FormData(e.currentTarget).get("model")).trim();
                e.currentTarget.reset();
                save({ action: "enable", engine, model });
              }}
            >
              <div className="connect-row">
                <label>
                  {manual ? "Model ID" : "Discovered models"}
                  {manual ? (
                    <input required name="model" maxLength={80} placeholder="Enter a supported ID" />
                  ) : (
                    <select required name="model" defaultValue="">
                      <option value="" disabled>
                        Select a model
                      </option>
                      {options.map((id) => (
                        <option key={id}>{id}</option>
                      ))}
                    </select>
                  )}
                </label>
                <Button disabled={busy} variant="outline">
                  Enable
                </Button>
              </div>
              <p>
                {manual
                  ? "This CLI has no available catalog. Confirm the model ID with your account."
                  : custom
                    ? "Enable only text models that support Chat Completions. A catalog listing alone cannot verify inference access."
                    : engine === "api"
                      ? "Only enable text models compatible with the Responses API. Catalog access alone does not confirm compatibility."
                      : "Enable models you have access to. No test inference is sent."}
              </p>
            </form>
          ) : !enabled.length ? (
            <p>No models returned for this account.</p>
          ) : null}
        </>
      )}
    </section>
  );
}
export function SettingsPage({
  animate,
  setAnimate,
}: {
  animate: boolean;
  setAnimate: (v: boolean) => void;
}) {
  const [version, refresh] = useState(0);
  const { data, error } = useQuery<Setup>("setup", version);
  const action = useAction();
  const [note, setNote] = useState("");
  const save = (input: SetupInput) => {
    setNote("");
    void action.submit(async () => {
      await api("setup", input);
      setNote(
        input.action === "planner"
          ? "Planner preference saved."
          : input.action === "refresh"
            ? "Connections refreshed."
            : "Connection settings updated.",
      );
      refresh((n) => n + 1);
    });
  };
  const planner = data?.capabilities.planner;
  return (
    <div className="connections">
      <section className="card p-6 grid gap-4">
        <div className="flex items-center gap-2">
          <Sparkles className="text-primary" size={20} />
          <h2>Default AI planner</h2>
        </div>
        <p>Choose one enabled model for all project conversations. Each worker can use its own provider.</p>
        {data && (
          <select
            aria-label="Default AI planner"
            disabled={action.busy}
            value={planner ? planner.engine + "/" + planner.model : ""}
            onChange={(e) => {
              const [engine, ...path] = e.target.value.split("/");
              const model = path.join("/");
              save({ action: "planner", planner: engine ? { engine: engine as Provider, model } : null });
            }}
          >
            <option value="">Off · Local checks only</option>
            {providers.map((engine) =>
              (data.capabilities[engine] ?? []).map((id) => (
                <option key={engine + "/" + id} value={engine + "/" + id}>
                  {engine === "custom" ? data.capabilities.gateway?.name : engines[engine]} · {id}
                </option>
              )),
            )}
          </select>
        )}
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={animate}
            onChange={(e) => {
              setAnimate(e.target.checked);
              localStorage.setItem("animate", String(e.target.checked));
            }}
          />
          Office animations
        </label>
      </section>
      <div className="flex items-center justify-between gap-2 mt-6 mb-2">
        <h2>Connections</h2>
        <Button
          variant="outline"
          size="sm"
          disabled={action.busy}
          onClick={() => save({ action: "refresh" })}
        >
          <RefreshCw />
          {action.busy ? "Checking…" : "Refresh"}
        </Button>
      </div>
      <p>
        Connect only the providers you need. Pasted keys expire on runner restart. Login and model discovery
        do not test inference.
      </p>
      {action.error || error ? (
        <p className="mt-3" role="alert">
          {action.error || error}
        </p>
      ) : (
        <p className="mt-2" aria-live="polite">
          {note}
        </p>
      )}
      <div className="sources">
        {data &&
          providers.map((engine) => (
            <Source key={engine} engine={engine} state={data} save={save} busy={action.busy} />
          ))}
      </div>
    </div>
  );
}
