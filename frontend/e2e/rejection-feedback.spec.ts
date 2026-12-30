import type { APIRequestContext, Page } from "@playwright/test";

import { expect, test } from "./fixtures";

// Feedback on a rejection: asked for on the move to Rejected, then shown and edited on the
// application. The board's way in is in board.spec.ts.

const FEEDBACK = "Strong systems design.\n\nWanted more Go.";

let counter = 0;
const add = async (request: APIRequestContext, stage = "applied") => {
  counter += 1;
  const company = `Feedback Co ${counter}`;
  const made = await request.post("/api/v1/applications/quick", {
    data: { company_name: company, role_title: "Feedback Role", route: "direct", stage, tags: [] },
  });
  expect(made.ok()).toBe(true);
  const { id } = (await made.json()) as { id: string };
  const read = async (): Promise<{ stage: string; rejection_feedback: string | null }> =>
    (await request.get(`/api/v1/applications/${id}`)).json();
  return { id, company, read };
};
const dialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const chooseRejected = async (page: Page) => {
  await page.getByRole("button", { name: "Move to…" }).click();
  await page.getByRole("menuitem", { name: "Rejected", exact: true }).click();
};

test("asks on the move, shows it on the page, and edits it", async ({ page, request }) => {
  const app = await add(request);
  await page.goto(`/applications/${app.id}`);
  await chooseRejected(page);
  const asking = dialog(page, "Move to Rejected");
  const box = asking.getByLabel("What did they say? (optional)");
  await expect(box).toBeFocused();
  await box.fill(FEEDBACK);
  expect((await app.read()).stage).toBe("applied"); // not until it's confirmed
  await asking.getByRole("button", { name: "Move to Rejected" }).click();
  await expect(asking).toBeHidden();
  await expect(page.getByRole("heading", { name: "Rejection feedback" })).toBeVisible();
  await expect(page.getByText("Wanted more Go.")).toBeVisible();
  expect(await app.read()).toMatchObject({ stage: "rejected", rejection_feedback: FEEDBACK });

  await page.getByRole("button", { name: "Edit feedback" }).click();
  const editing = dialog(page, "Edit feedback");
  await expect(editing.getByLabel("What did they say?")).toHaveValue(FEEDBACK);
  await editing.getByLabel("What did they say?").fill("Went with someone local.");
  await editing.getByRole("button", { name: "Save feedback" }).click();
  await expect(editing).toBeHidden();
  await page.reload();
  await expect(page.getByText("Went with someone local.")).toBeVisible();
  await expect(page.getByText("Wanted more Go.")).toBeHidden();
});

test("Cancel leaves it where it was; with nothing written it still moves, and can be added later", async ({
  page,
  request,
}) => {
  const app = await add(request);
  await page.goto(`/applications/${app.id}`);
  await chooseRejected(page);
  await dialog(page, "Move to Rejected").getByRole("button", { name: "Cancel" }).click();
  await expect(dialog(page, "Move to Rejected")).toBeHidden();
  expect((await app.read()).stage).toBe("applied");
  await chooseRejected(page);
  await dialog(page, "Move to Rejected").getByRole("button", { name: "Move to Rejected" }).click();
  await expect(page.getByRole("button", { name: "Add feedback" })).toBeVisible();
  expect(await app.read()).toMatchObject({ stage: "rejected", rejection_feedback: null });
  await page.getByRole("button", { name: "Add feedback" }).click();
  await dialog(page, "Add feedback").getByLabel("What did they say?").fill("Role was filled.");
  await dialog(page, "Add feedback").getByRole("button", { name: "Save feedback" }).click();
  await expect(page.getByText("Role was filled.")).toBeVisible();
});

test("a failed move keeps the dialog and what you wrote", async ({ page, request, problems }) => {
  problems.allow(/\/move|500/);
  const app = await add(request);
  await page.goto(`/applications/${app.id}`);
  await page.route("**/move", (route) => route.fulfill({ status: 500, json: { detail: "Server says no" } }));
  await chooseRejected(page);
  const asking = dialog(page, "Move to Rejected");
  await asking.getByLabel("What did they say? (optional)").fill(FEEDBACK);
  await asking.getByRole("button", { name: "Move to Rejected" }).click();
  await expect(page.getByText("That didn't work")).toBeVisible();
  await expect(asking.getByLabel("What did they say? (optional)")).toHaveValue(FEEDBACK);
  expect((await app.read()).stage).toBe("applied");
});

test("the quick view asks and shows it too", async ({ page, request }) => {
  const app = await add(request);
  await page.goto("/applications?view=list");
  await page.getByRole("row", { name: `Open Feedback Role at ${app.company}`, exact: true }).click();
  await chooseRejected(page);
  const asking = dialog(page, "Move to Rejected");
  await asking.getByLabel("What did they say? (optional)").fill(FEEDBACK);
  await asking.getByRole("button", { name: "Move to Rejected" }).click();
  await expect(asking).toBeHidden();
  await expect(dialog(page, "Application").getByText("Wanted more Go.")).toBeVisible();
  expect((await app.read()).rejection_feedback).toBe(FEEDBACK);
});

test("Escape in the quick view's dialog closes only the dialog, and moves nothing", async ({
  page,
  request,
}) => {
  const app = await add(request);
  await page.goto("/applications?view=list");
  await page.getByRole("row", { name: `Open Feedback Role at ${app.company}`, exact: true }).click();
  await chooseRejected(page);
  await expect(dialog(page, "Move to Rejected").getByRole("textbox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog(page, "Move to Rejected")).toBeHidden();
  await expect(dialog(page, "Application")).toBeVisible();
  expect((await app.read()).stage).toBe("applied");
});

test("a click outside closes the dialog only while there's nothing to lose", async ({ page, request }) => {
  const app = await add(request);
  await page.goto(`/applications/${app.id}`);
  await chooseRejected(page);
  const asking = dialog(page, "Move to Rejected");
  const box = asking.getByLabel("What did they say? (optional)");
  await box.fill(FEEDBACK);
  await page.mouse.click(20, 980);
  await page.waitForTimeout(400); // longer than the closing animation
  await expect(box).toHaveValue(FEEDBACK);
  await box.fill("");
  await page.mouse.click(20, 980);
  await expect(asking).toBeHidden();
  expect((await app.read()).stage).toBe("applied");
});

test("long feedback folds, and opens in full", async ({ page, request }) => {
  const app = await add(request);
  const lines = Array.from({ length: 60 }, (_, i) => `Line ${i + 1} of their email.`).join("\n");
  const moved = await request.post(`/api/v1/applications/${app.id}/move`, {
    data: { to_stage: "rejected", rejection_feedback: lines },
  });
  expect(moved.ok()).toBe(true);
  await page.goto(`/applications/${app.id}`);
  const next = page.getByRole("heading", { name: "At a glance" });
  await expect(next).toBeInViewport();
  await page.getByRole("button", { name: "Show all" }).click();
  await expect(next).not.toBeInViewport();
  await page.getByRole("button", { name: "Show less" }).click();
  await expect(next).toBeInViewport();
});
