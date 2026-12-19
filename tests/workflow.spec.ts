import { expect, test } from "@playwright/test";

test("assign a check at a desk and receive the result over WebSocket", async ({ page }) => {
  const frames: string[] = [];
  page.on("websocket", (socket) => {
    if (socket.url().endsWith("/api/events")) {
      socket.on("framereceived", ({ payload }) => frames.push(payload.toString()));
    }
  });
  await page.goto("/");
  await expect(page.getByRole("status")).toHaveText("Connected");
  const canvas = page.getByLabel("Live pixel office");
  await expect
    .poll(() =>
      canvas.evaluate(
        (node: HTMLCanvasElement) => node.getContext("2d")?.getImageData(120, 30, 1, 1).data[3],
      ),
    )
    .toBe(255);
  await page.getByRole("button", { name: "Pixel", exact: true }).click();
  await page.getByRole("button", { name: "New task for Pixel" }).click();
  await page.getByLabel("Workspace check").selectOption("overview");
  const create = page.waitForResponse(
    (response) => response.url().endsWith("/api/tasks") && response.status() === 201,
  );
  await page.getByRole("button", { name: "Create task" }).click();
  const task = await (await create).json();
  await expect(page.getByRole("dialog").locator("pre")).toContainText("source files");
  expect(
    frames.some((frame) =>
      JSON.parse(frame).recent.some(
        (item: { id: string; status: string }) => item.id === task.id && item.status === "completed",
      ),
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("navigation").getByText("Tasks").click();
  await page.getByRole("searchbox").fill("Pixel");
  await expect(page.getByRole("button", { name: /Analyze project structure/ }).first()).toBeVisible();
});

test("rejects a command supplied by the client", async ({ request }) => {
  const response = await request.post("/api/tasks", {
    data: { kind: "git", runner: "Nova", command: "custom" },
  });
  expect(response.status()).toBe(400);
});

test("mobile view supports zoom and settings", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await page.goto("/");
  await expect(page.getByRole("status")).toHaveText("Connected");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(page.getByRole("button", { name: "Reset zoom" })).toHaveText("125%");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("checkbox").uncheck();
  await page.getByRole("button", { name: "Done" }).click();
  await page.reload();
  await expect(page.getByRole("status")).toHaveText("Connected");
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("checkbox")).not.toBeChecked();
});
