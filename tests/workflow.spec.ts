import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { defaultProject, type Run, type Worker, type WorkerInput } from "@workfloor/shared";

async function office(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("status")).toHaveText("Connected");
  await page.getByRole("button", { name: "Open Workfloor", exact: true }).click();
}

test("assign a check at a desk and receive its persisted output over WebSocket", async ({ page }) => {
  const frames: string[] = [];
  page.on("websocket", (socket) => {
    if (socket.url().endsWith("/api/events"))
      socket.on("framereceived", ({ payload }) => frames.push(payload.toString()));
  });
  await office(page);
  await page.getByRole("button", { name: "Loft / Classic" }).click();
  const canvas = page.getByLabel("Live pixel office");
  await expect
    .poll(() =>
      canvas.evaluate(
        (node: HTMLCanvasElement) => node.getContext("2d")?.getImageData(120, 30, 1, 1).data[3],
      ),
    )
    .toBe(255);
  await page.locator(".nametag").nth(2).click();
  await page.getByRole("button", { name: /New run for/ }).click();
  await expect(page.getByRole("combobox", { name: "Worker", exact: true })).toHaveValue("Pixel");
  await page.getByRole("combobox", { name: "Action", exact: true }).selectOption("overview");
  const create = page.waitForResponse((res) => res.url().endsWith("/api/runs") && res.status() === 201);
  await page.getByRole("button", { name: "Start run" }).click();
  const run = await (await create).json();
  await expect(page.getByRole("dialog").locator("pre")).toContainText("source file");
  await expect
    .poll(() =>
      frames.some((frame) =>
        JSON.parse(frame).runs.some((item: Run) => item.id === run.id && item.status === "completed"),
      ),
    )
    .toBe(true);
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Runs", exact: true }).click();
  await page.getByRole("searchbox").fill("Analyze");
  await expect(page.getByRole("button", { name: /Analyze project structure/ }).first()).toBeVisible();
});

test("reject unsafe arguments, model overrides and foreign origins", async ({ request }) => {
  expect(
    (await request.post("/api/tasks", { data: { kind: "git", runner: "Nova", command: "custom" } })).status(),
  ).toBe(400);
  expect(
    (
      await request.post("/api/runs", {
        data: {
          projectId: defaultProject,
          title: "Reject model injection",
          steps: [{ kind: "prompt", prompt: "Review", runner: "Nova", model: "override" }],
        },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.post("/api/runs", {
        data: { projectId: defaultProject, title: "Empty run", steps: [] },
      })
    ).status(),
  ).toBe(400);
  expect((await request.get("/")).headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect((await request.get("/api/floor")).headers()["cache-control"]).toContain("no-store");
  for (const origin of ["https://example.org", "http://127.0.0.1:65534"]) {
    expect((await request.get("/api/floor", { headers: { Origin: origin } })).status()).toBe(403);
  }
  expect((await request.get("/api/projects/" + defaultProject + "/runs?search=%00")).status()).toBe(400);
});

test("mobile zoom, day and night, reduced motion and expansion", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await office(page);
  await page.getByRole("button", { name: "Loft / Classic" }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(page.getByRole("button", { name: "Reset zoom" })).toHaveText("125%");
  await page.getByRole("button", { name: "Switch to night" }).click();
  await page.getByRole("button", { name: "Expand office" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("checkbox").uncheck();
  await page.getByRole("button", { name: "Open studio" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Loft / Classic" }).click();
  await expect(page.getByRole("status")).toHaveText("Connected");
  await expect(page.getByRole("button", { name: "Switch to day" })).toBeVisible();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("checkbox")).not.toBeChecked();
});

test("Loft on mobile shows every desk, lets you pet the cat and remembers Classic", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 820 });
  await office(page);
  await page.getByRole("button", { name: "Loft / Classic" }).click();
  const canvas = page.getByLabel("Live pixel office");
  const view = page.locator(".office-shell");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const ready = () =>
    expect
      .poll(() =>
        canvas.evaluate((el: HTMLCanvasElement) => el.getContext("2d")?.getImageData(90, 80, 1, 1).data[3]),
      )
      .toBe(255);
  await ready();
  expect(
    await page
      .locator(".viewport")
      .evaluate((el) => el.clientWidth === el.scrollWidth && el.clientHeight === el.scrollHeight),
  ).toBeTruthy();
  const desks = await page
    .locator(".nametag")
    .evaluateAll((items) => items.map((n) => n.getBoundingClientRect().top));
  expect(desks.length).toBeGreaterThanOrEqual(4);
  expect(Math.max(...desks) - Math.min(...desks)).toBeGreaterThan(70);
  await view.screenshot({ path: test.info().outputPath("loft-mobile.png"), animations: "disabled" });
  await button("Pet the office cat").click();
  await expect(page.getByRole("img", { name: "Happy cat" })).toBeVisible();
  await button("Open team at meeting table").click();
  await expect(page.getByRole("dialog")).toContainText("Team activity");
  await page.locator(".desk-list button").first().click();
  await expect(page.getByRole("dialog")).toContainText("Customize worker");
  await button("Close").click();
  await button("Classic").click();
  await expect(canvas).toHaveAttribute("width", "640");
  await page.reload();
  await page.getByRole("button", { name: "Loft / Classic" }).click();
  await expect(button("Classic")).toHaveAttribute("aria-pressed", "true");
  await button("Loft").click();
  await expect(canvas).toHaveAttribute("width", "480");
  await ready();
  await page.setViewportSize({ width: 1440, height: 1080 });
  const floorRed = () =>
    canvas.evaluate((el: HTMLCanvasElement) => el.getContext("2d")!.getImageData(240, 164, 1, 1).data[0]);
  const daylight = await floorRed();
  await button("Switch to night").click();
  await expect(button("Switch to day")).toBeVisible();
  await expect.poll(floorRed).not.toBe(daylight);
  await expect(page.getByRole("img", { name: "Happy cat" })).toHaveCount(0);
  await view.screenshot({ path: test.info().outputPath("loft-night.png"), animations: "disabled" });
});

test("the meeting table opens the selected waiting approval without applying either", async ({
  page,
  request,
}) => {
  const runs: Run[] = [];
  try {
    for (const title of ["Loft review", "Other review"]) {
      const response = await request.post("/api/runs", {
        data: {
          projectId: defaultProject,
          title,
          steps: [{ runner: "Nova", kind: "overview", review: true }],
        },
      });
      expect(response.status()).toBe(201);
      runs.push(await response.json());
    }
    await office(page);
    await page.getByRole("button", { name: "Loft / Classic" }).click();
    await expect(page.locator(".meeting")).toContainText("2");
    await page.locator(".meeting").click();
    const list = page.locator(".desk-list button");
    await expect(list.filter({ hasText: "Approval · Other review" })).toBeVisible();
    await list.filter({ hasText: "Approval · Loft review" }).click();
    await expect(page.getByRole("button", { name: "Approve step" })).toBeVisible();
    await expect(page.getByRole("dialog")).toContainText("Loft review");
    await page.getByRole("button", { name: "Reject", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText("Cancelled");
    await expect(page.locator(".meeting")).toContainText("1");
  } finally {
    for (const run of runs)
      await request.post("/api/runs/" + run.id + "/interventions", { data: { action: "cancel", step: 1 } });
  }
});

test("customize a worker and persist its appearance, role and available model", async ({ page, request }) => {
  const { name, capabilities, ...original }: Worker & WorkerInput = await (
    await request.get("/api/workers/Nova")
  ).json();
  const displayName = "Mira" + randomUUID().slice(0, 4);
  const button = (value: string) => page.getByRole("button", { name: value, exact: true });
  try {
    await office(page);
    await page.getByRole("button", { name: "Loft / Classic" }).click();
    await page.locator(".nametag").first().click();
    await page.getByText("Customize worker", { exact: false }).first().click();
    await page.getByLabel("Name", { exact: true }).fill(displayName);
    await page.getByLabel("Role", { exact: true }).fill("Lead engineer");
    await button("Avatar 5").click();
    const engines = (["api", "cli"] as const).filter((engine) => capabilities[engine].length);
    for (const engine of ["api", "cli"] as const) {
      if (capabilities[engine].length) continue;
      await page.getByLabel("Execution").selectOption(engine);
      await expect(button("Save changes")).toBeDisabled();
    }
    for (const engine of ["local", ...engines] as const) {
      if (engine !== "local") {
        await button(displayName).click();
        await button("Customize worker").click();
      }
      await page.getByLabel("Execution").selectOption(engine);
      const model = engine === "local" ? null : capabilities[engine].at(-1)!;
      if (model) await page.getByLabel("Model").selectOption(model);
      await button("Save changes").click();
      await expect(page.getByRole("dialog")).toBeHidden();
      await page.reload();
      await page.getByRole("button", { name: "Loft / Classic" }).click();
      await expect(button(displayName)).toBeVisible();
      const saved = await (await request.get("/api/workers/" + name)).json();
      expect(saved.avatar).toBe(4);
      expect(saved.role).toBe("Lead engineer");
      expect(saved.engine).toBe(engine);
      expect(saved.model).toBe(model);
      if (!model) continue;
      await button(displayName).click();
      await button("New run for " + displayName).click();
      await page.getByRole("combobox", { name: "Action", exact: true }).selectOption("prompt");
      await page
        .getByRole("textbox", { name: "Prompt", exact: true })
        .fill("Review only. This request must stay behind the gate.");
      await button("Start run").click();
      await expect(button("Approve step")).toBeVisible();
      await expect(page.getByRole("dialog")).toContainText(model);
      await button("Reject").click();
      await expect(page.getByRole("dialog")).toContainText("Cancelled");
      await button("Close").click();
    }
  } finally {
    expect((await request.patch("/api/workers/" + name, { data: original })).status()).toBe(200);
  }
});

test("create a project, review a two-worker handoff, inspect usage, reject a rerun and archive", async ({
  page,
}) => {
  test.setTimeout(45000);
  await office(page);
  const button = (value: string) => page.getByRole("button", { name: value, exact: true });
  const name = "Workspace " + randomUUID().slice(0, 8);
  await button("Projects").click();
  await button("New project").click();
  await page.getByLabel("Project name").fill(name);
  await button("Create project").click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await button("Team").click();
  for (const displayName of ["Nova", "Sage"]) {
    await button("Manage team").click();
    await page.getByLabel("Name", { exact: true }).fill(displayName);
    await page.getByLabel("Role", { exact: true }).fill("Developer");
    await button("Create worker").click();
    await expect(page.locator(".worker-grid")).toContainText(displayName);
  }
  await button("New run").click();
  await page.getByLabel("Run name").fill("Workspace audit");
  await page.getByRole("combobox", { name: "Worker", exact: true }).selectOption({ label: "Nova" });
  await button("Add step").click();
  await page.getByRole("combobox", { name: "Worker", exact: true }).last().selectOption({ label: "Sage" });
  await page.getByRole("combobox", { name: "Action", exact: true }).last().selectOption("git");
  await page.getByRole("checkbox").last().check();
  await button("Start run").click();
  await expect(button("Approve step")).toBeVisible();
  await page.getByLabel("Review note").fill("Looks good");
  await button("Approve step").click();
  await expect(button("Run again")).toBeVisible();
  await expect(page.locator(".log").last().locator("pre")).toContainText("##");
  await expect(page.getByRole("dialog")).toContainText("Looks good");
  await button("Run again").click();
  await button("Start run").click();
  await button("Reject").click();
  await expect(page.getByRole("dialog")).toContainText("Cancelled");
  await button("Close").click();
  await button("Usage").click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(page.locator(".totals").first()).toContainText("3");
  await button("Projects").click();
  await button("Archive " + name).click();
  await expect(page.getByRole("button", { name: "Open " + name })).toHaveCount(0);
});

test("add a project worker, execute a check and retire the membership", async ({ page }) => {
  await office(page);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const name = "Ivy" + randomUUID().slice(0, 5);
  await button("Team").click();
  await button("Manage team").click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Role", { exact: true }).fill("Release engineer");
  await button("Create worker").click();
  await expect(page.locator(".worker-grid")).toContainText(name);
  await button("Loft / Classic").click();
  await button("Next room").click();
  await expect(page.locator(".nametag")).toContainText(name);
  await page.locator(".nametag").click();
  await button("New run for " + name).click();
  await button("Start run").click();
  await expect(page.getByRole("dialog").locator("pre")).toContainText("source file");
  await button("Close").click();
  await button("Manage team").click();
  await button("Remove " + name).click();
  await button("Confirm removal").click();
  await expect(page.locator(".worker-grid")).not.toContainText(name);
  await expect(page.locator(".nametag").filter({ hasText: name })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Analyze project structure " + name + " Completed" }),
  ).toBeVisible();
});

test("a planner clarification persists across reloads", async ({ page }) => {
  test.skip(!process.env.WF_TEST_PLANNER, "Requires isolated test planner");
  await office(page);
  const prompt = page.getByRole("textbox", { name: "Message planner" });
  await prompt.fill("fixture unclear");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Which sign-in method do you prefer?", { exact: true }).last()).toBeVisible();
  await page.reload();
  await expect(page.getByText("Which sign-in method do you prefer?", { exact: true }).last()).toBeVisible();
});

test("refine in chat before approving one runnable proposal", async ({ page }) => {
  test.skip(!process.env.WF_TEST_PLANNER, "Requires isolated test planner");
  await office(page);
  const prompt = page.getByRole("textbox", { name: "Message planner" });
  await prompt.fill("Inspect project");
  await prompt.press("Enter");
  await expect(page.locator(".plan")).toContainText("Analyze project structure");
  await page.getByRole("button", { name: "Refine in chat" }).click();
  await prompt.fill("Use Git instead");
  await prompt.press("Enter");
  await expect(page.locator(".plan")).toContainText("Review Git changes");
  await page.getByRole("button", { name: "Edit proposed worker Sage" }).click();
  await expect(page.getByRole("button", { name: "Update proposal" })).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1480, height: 1080 });
  await page.screenshot({ path: test.info().outputPath("edit-worker.png"), animations: "disabled" });
  await page.getByLabel("Role", { exact: true }).fill("Release reviewer");
  await page.getByLabel("Name", { exact: true }).fill("Ellis");
  await page.getByRole("button", { name: "Update proposal" }).click();
  await expect(page.locator(".plan")).toContainText("Release reviewer");
  await expect(page.locator(".plan li")).toContainText("Ellis");
  await page.getByRole("button", { name: "Approve & start" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("studio.png"), animations: "disabled" });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Approve & start" }).click();
  await expect(page.getByRole("dialog").locator("pre")).toContainText("##");
  await page.getByRole("button", { name: "Close" }).click();
  await prompt.fill("Continue the previous work");
  await prompt.press("Enter");
  await expect(page.locator(".plan")).toContainText("Follow-up to Project inspection");
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.locator(".plan")).toHaveCount(0);
});

test("approve a chat revision for a waiting run without starting over", async ({ page, request }) => {
  test.skip(!process.env.WF_TEST_PLANNER, "Requires isolated test planner");
  const run = await (
    await request.post("/api/runs", {
      data: {
        title: "Revision check",
        projectId: defaultProject,
        steps: [{ kind: "overview", runner: "Nova", review: true }],
      },
    })
  ).json();
  try {
    await office(page);
    await expect(page.getByText("Active ·", { exact: false }).first()).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Conversation scope" })).toHaveCount(0);
    const prompt = page.getByRole("textbox", { name: "Message planner" });
    await prompt.fill("Transfer to Atlas");
    await prompt.press("Enter");
    await expect(page.locator(".plan")).toContainText("Transfer queued work");
    await expect(page.locator(".plan")).toContainText("Revision check");
    await prompt.fill("What happens next?");
    await prompt.press("Enter");
    await expect(page.getByText("Waiting for your approval.", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Back to proposal · Revision check" }).click();
    await expect(page.locator(".plan h2")).toBeInViewport();
    await expect(page.locator(".plan")).toContainText("Transfer queued work");
    expect((await (await request.get("/api/runs/" + run.id)).json()).version).toBe(1);
    await page.getByRole("button", { name: "Approve revision" }).click();
    await expect(page.getByRole("dialog")).toContainText("Plan v2");
    await page.getByRole("button", { name: "Approve step" }).click();
    await expect(page.getByRole("dialog").locator("pre")).toContainText("##");
  } finally {
    const current = await (await request.get("/api/runs/" + run.id)).json();
    if (current.status === "review")
      await request.post("/api/runs/" + run.id + "/interventions", {
        data: { action: "reject", step: 1, version: current.version },
      });
  }
});

test("an approved file scope creates an isolated checkpoint with a reviewable diff", async ({ page }) => {
  test.skip(!process.env.WF_TEST_CHECKPOINTS, "Only in the disposable system workspace");
  await office(page);
  const prompt = page.getByRole("textbox", { name: "Message planner" });
  await prompt.fill("fixture coding");
  await prompt.press("Enter");
  await expect(page.locator(".plan")).toContainText("example.ts");
  await page.getByRole("button", { name: "Approve & start" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("example.ts");
  await expect(dialog).not.toContainText("Checkpoint ");
  await page.getByRole("button", { name: "Approve step" }).click();
  await expect(dialog).toContainText("Checkpoint ");
  await expect(dialog).toContainText("+export const count = 2;");
  if (process.env.WF_TEST_CHECK_IMAGE) {
    await dialog.getByRole("button", { name: "Test checkpoint" }).click();
    await expect(dialog).toContainText("tests · completed", { timeout: 30000 });
    await dialog.locator("summary").filter({ hasText: "tests · completed" }).click();
    await expect(dialog).toContainText("committed content and filesystem isolation");
  } else await expect(dialog).toContainText("WORKFLOOR_CHECK_IMAGE");
  await dialog.getByRole("button", { name: "Discard", exact: true }).click();
  await dialog.getByRole("button", { name: "Confirm discard" }).click();
  await expect(dialog).toContainText("Review results · discarded");
  await expect(dialog).toContainText("+export const count = 2;");
});

test("ambiguous changes stay in chat until clarified, and separate plans stay separate", async ({
  page,
  request,
}) => {
  test.skip(!process.env.WF_TEST_PLANNER, "Requires isolated test planner");
  test.setTimeout(45000);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await office(page);
  const name = "Storefront " + randomUUID().slice(0, 8);
  const projects = page.getByRole("button", { name: "Projects", exact: true });
  await projects.click();
  await page.getByRole("button", { name: "New project", exact: true }).click();
  await page.getByLabel("Project name").fill(name);
  const created = page.waitForResponse((res) => res.url().endsWith("/api/projects") && res.status() === 201);
  await page.getByRole("button", { name: "Create project" }).click();
  const { id: projectId } = await (await created).json();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  const team = await (
    await request.post("/api/projects/" + projectId + "/team", {
      data: {
        action: "create",
        profile: {
          displayName: "Nova",
          avatar: 0,
          role: "Reviewer",
          instructions: "",
          engine: "local",
          model: null,
        },
      },
    })
  ).json();
  const runs: Run[] = [];
  try {
    for (const title of ["Customer app", "Admin app"]) {
      const response = await request.post("/api/runs", {
        data: {
          projectId,
          title,
          steps: [{ kind: "overview", runner: team.team[0], review: true }],
        },
      });
      expect(response.ok()).toBeTruthy();
      runs.push(await response.json());
    }
    const prompt = page.getByRole("textbox", { name: "Message planner" });
    const send = async (message: string) => {
      await prompt.fill(message);
      await prompt.press("Enter");
    };
    await expect(page.getByText(/2 active runs/)).toBeVisible();
    await send("Transfer to Atlas");
    await expect(page.getByText(/^Which run\?/)).toBeVisible();
    await expect(page.locator(".plan")).toHaveCount(0);
    await page.locator(".conversation").screenshot({
      path: test.info().outputPath("clarification.png"),
      animations: "disabled",
    });
    await send("Customer app");
    await expect(page.locator(".plan")).toContainText("Customer app");
    await page.getByRole("button", { name: "Approve revision" }).scrollIntoViewIfNeeded();
    await page.locator(".conversation").screenshot({
      path: test.info().outputPath("revision.png"),
      animations: "disabled",
    });
    await page.getByRole("button", { name: "Approve revision" }).click();
    await expect(page.getByRole("dialog")).toContainText("Plan v2");
    await page.getByRole("button", { name: "Close" }).click();
    await send("Start a separate check");
    await expect(page.locator(".plan")).toContainText("Proposed plan");
    await page.getByRole("button", { name: "Dismiss" }).click();
    await expect(page.locator(".plan")).toHaveCount(0);
    for (const [i, run] of runs.entries()) {
      const state = await (await request.get("/api/runs/" + run.id)).json();
      expect(state.version).toBe(i === 0 ? 2 : 1);
      expect(state.steps[0].identity.displayName).toBe(i === 0 ? "Atlas" : "Nova");
    }
  } finally {
    for (const run of runs) {
      const state = await (await request.get("/api/runs/" + run.id)).json();
      await request.post("/api/runs/" + run.id + "/interventions", {
        data: { action: "reject", step: 1, version: state.version },
      });
    }
    await request.patch("/api/projects/" + projectId, { data: { archived: true } });
  }
});

test("Headquarters opens first and a planner can be changed without sending a prompt", async ({
  page,
  request,
}) => {
  test.skip(!process.env.WF_TEST_PLANNER, "Needs isolated planner");
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Open Workfloor" })).toBeVisible();
  await expect(page.getByRole("navigation").getByRole("button")).toHaveText([
    "HQ",
    "Projects",
    "Workers",
    "Usage",
    "Settings",
  ]);
  await expect(page.getByRole("heading", { name: "Headquarters" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("headquarters.png") });
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("projects.png") });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const planner = page.getByLabel("Default AI planner");
  await expect(planner).toHaveValue(/^cli\/fixture-system/);
  const previous = await planner.inputValue();
  const read = async () => await (await request.get("/api/setup")).json();
  try {
    await planner.selectOption("cli/fixture-second");
    await expect.poll(async () => (await read()).capabilities.planner.model).toBe("fixture-second");
    await expect(page.getByText("Planner preference saved.")).toBeVisible();
    await page.reload();
    await expect(planner).toHaveValue("cli/fixture-second");
    await expect(page.getByRole("status")).toHaveText("Connected");
    await page.screenshot({ path: test.info().outputPath("settings.png"), animations: "disabled" });
    await page.setViewportSize({ width: 375, height: 812 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.getByRole("button", { name: "Projects", exact: true }).click();
    await expect(page.getByRole("button", { name: "Open Workfloor" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.screenshot({
      path: test.info().outputPath("mobile-projects.png"),
      fullPage: true,
      animations: "disabled",
    });
  } finally {
    await request.post("/api/setup", {
      data: { action: "planner", planner: { engine: "cli", model: previous.slice(4) } },
    });
  }
});

test("a project draft survives setup without auto-sending or leaking into other projects", async ({
  page,
  request,
}) => {
  test.skip(!process.env.WF_TEST_PLANNER, "Needs isolated planner");
  const state = await (await request.get("/api/setup")).json();
  const planner = state.capabilities.planner;
  expect(planner).toBeTruthy();
  const switchPlanner = async (value: unknown) => {
    const response = await request.post("/api/setup", { data: { action: "planner", planner: value } });
    expect(response.ok()).toBeTruthy();
  };
  try {
    await switchPlanner(null);
    await office(page);
    const prompt = page.getByRole("textbox", { name: "Message planner" });
    await prompt.fill("Draft for this project only");
    await page.getByRole("button", { name: "Connect a planner" }).click();
    const choice = page.getByLabel("Default AI planner");
    await choice.selectOption(planner.engine + "/" + planner.model);
    await expect(page.getByText("Planner preference saved.")).toBeVisible();
    await page.getByRole("button", { name: "Open studio" }).click();
    await expect(prompt).toHaveValue("Draft for this project only");
    await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
    await page.getByRole("button", { name: "Projects", exact: true }).click();
    await page.getByRole("button", { name: "New project" }).click();
    await page.getByLabel("Project name").fill("Separate " + randomUUID().slice(0, 8));
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(prompt).toHaveValue("");
    await expect(page.locator(".thread article")).toHaveCount(0);
  } finally {
    await switchPlanner(planner);
  }
});
test("mobile custom provider setup keeps model namespaces and clears the session field", async ({ page }) => {
  test.skip(!process.env.WF_TEST_PLANNER, "Requires isolated browser fixtures");
  const model = "vendor/model:fast";
  const fixture = { name: "Test gateway", base: "https://gateway.example/v1" };
  const commands: string[] = [];
  await page.route("**/api/setup", async (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      const input = req.postDataJSON();
      commands.push(input.action);
      if (input.action === "gateway") expect(input.gateway).toEqual(fixture);
      if (input.action === "planner") expect(input.planner).toEqual({ engine: "custom", model });
    }
    const state = await (await page.request.get("/api/setup")).json();
    if (commands.length) {
      state.capabilities.gateway = fixture;
      state.connections.custom = { status: "ready", catalog: [model], source: "session" };
      if (commands.includes("enable")) state.capabilities.custom = [model];
      if (commands.includes("planner")) state.capabilities.planner = { engine: "custom", model };
    }
    await route.fulfill({ json: state });
  });
  await page.setViewportSize({ width: 375, height: 810 });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const panel = page.locator(".gateway");
  await panel.getByLabel("Provider name").fill(fixture.name);
  await panel.getByLabel("API base URL").fill(fixture.base);
  await panel.getByLabel("Session API key").fill("not-a-real-test-key");
  await panel.getByRole("button", { name: "Connect", exact: true }).click();
  await panel.getByLabel("Discovered models").selectOption(model);
  await panel.getByRole("button", { name: "Enable", exact: true }).click();
  await expect(panel.getByText(model, { exact: true })).toBeVisible();
  await page.getByLabel("Default AI planner").selectOption("custom/" + model);
  await expect(page.getByLabel("Default AI planner")).toHaveValue("custom/" + model);
  await expect(panel.locator("input[type=password]")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.screenshot({
    path: test.info().outputPath("gateway.png"),
    fullPage: true,
    animations: "disabled",
  });
});

test("Director and Team Lead conversations are distinct, templates copy into a new workspace, and results can be reviewed", async ({
  page,
  request,
}) => {
  test.skip(!process.env.WF_TEST_PLANNER, "Isolated fixture runner required");
  test.setTimeout(65000);
  await page.setViewportSize({ width: 1380, height: 918 });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await expect(page.getByRole("status")).toHaveText("Connected");
  const director = page.getByLabel("Message Director");
  await director.fill("Check pending approvals");
  await director.press("Enter");
  await expect(page.getByText(/Director fixture received/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Director fixture received/)).toBeVisible();
  await button("Workers").click();
  await button("New template").click();
  await page.getByLabel("Name", { exact: true }).fill("Lina");
  await page.getByLabel("Role", { exact: true }).fill("Accessibility engineer");
  await button("Save changes").click();
  await expect(page.getByText("Accessibility engineer")).toBeVisible();
  await button("HQ").click();
  await button("New project").click();
  const name = "Orbit " + randomUUID().slice(-5);
  await page.getByLabel("Project name").fill(name);
  await page.getByLabel("Project source").selectOption("empty");
  const created = page.waitForResponse((r) => r.url().endsWith("/api/projects") && r.status() === 201);
  await button("Create project").click();
  const project = await (await created).json();
  expect(project.team).toEqual([]);
  await expect(page.locator(".agent")).toHaveCount(1);
  await expect(page.locator(".thread")).not.toContainText("Director fixture");
  await page.locator(".agent").click();
  await page.getByLabel("Name", { exact: true }).fill("Amelia");
  await button("Save profile").click();
  await expect(page.locator(".lead-line")).toContainText("Amelia");
  await page.locator(".blueprint").evaluate(async (el) => {
    const img = new Image();
    img.src = getComputedStyle(el).backgroundImage.slice(5, -2);
    await img.decode();
  });
  await page.screenshot({ path: test.info().outputPath("starter.png") });
  await button("Team").click();
  await button("Manage team").click();
  await page.getByLabel("Role template").selectOption({ label: "Lina · Accessibility engineer" });
  await button("Add to team").click();
  await expect(page.locator(".worker-grid")).toContainText("Lina");
  await button("Team Lead").click();
  await page.getByLabel("Message planner").fill("Inspect project");
  await button("Send message").click();
  await expect(page.locator(".plan")).toBeVisible();
  await expect(page.locator(".agent")).toHaveCount(2);
  await button("Approve & start").click();
  await button("Accept results").click();
  await expect(page.getByRole("dialog")).toContainText("Review results · accepted");
  await button("Close").click();
  for (let i = 0; i < 9; i++) {
    const res = await request.post("/api/projects/" + project.id + "/team", {
      data: {
        action: "create",
        profile: {
          displayName: ["Jun", "Lucas", "Mia", "Rin", "Leo", "Cleo", "Mika", "Kai", "Sora"][i],
          avatar: i % 5,
          role: "Engineer",
          instructions: "",
          engine: "local",
          model: null,
        },
      },
    });
    expect(res.ok()).toBeTruthy();
    if (i === 3) await expect(page.locator(".office-flags")).toContainText("Studio HQ");
  }
  await expect(page.locator(".agent")).toHaveCount(12);
  await expect(page.locator(".office-flags")).toContainText("Expanded HQ");
  await page.screenshot({ path: test.info().outputPath("expanded.png") });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: test.info().outputPath("mobile-office.png") });
  await button("Chat").click();
  await expect(page.getByLabel("Message planner")).toBeFocused();
  await expect(page.getByLabel("Message planner")).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath("mobile-chat.png") });
  const width = await page.locator(".blueprint").evaluate((el) => el.clientWidth);
  await button("Zoom in").click();
  expect(await page.locator(".blueprint").evaluate((el) => el.clientWidth)).toBeGreaterThan(width);
  await button("Zoom out").click();
  for (let i = 0; i < 9; i++) {
    const r = await request.post("/api/projects/" + project.id + "/team", {
      data: {
        action: "create",
        profile: {
          displayName: "Engineer " + i,
          role: "Developer",
          avatar: i % 5,
          model: null,
          engine: "local",
          instructions: "",
        },
      },
    });
    expect(r.ok()).toBeTruthy();
  }
  await expect(page.locator(".agent")).toHaveCount(20);
  await page.getByLabel("Office floor").selectOption("1");
  await expect(page.locator(".agent")).toHaveCount(1);
  await page.locator(".agent").click();
  await expect(page.getByRole("dialog")).toContainText("Engineer 8");
  await button("Close").click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await button("HQ").click();
  await expect(director).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: test.info().outputPath("mobile-hq.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});
