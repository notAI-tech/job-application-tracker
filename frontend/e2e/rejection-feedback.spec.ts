import type { APIRequestContext, Page } from "@playwright/test";

import { expect, test } from "./fixtures";

// Feedback on a rejection: asked for on the move, shown on the application, edited later.

const FEEDBACK = "Strong on systems design.\n\nWanted more Go.";

const add = async (request: APIRequestContext, company: string, stage = "applied") => {
  const made = await request.post("/api/v1/applications/quick", {
    data: { company_name: company, role_title: "Feedback Role", route: "direct", stage, tags: [] },
  });
  expect(made.ok()).toBe(true);
  const { id } = (await made.json()) as { id: string };
  return {
    id,
    read: async () =>
      (await (await request.get(`/api/v1/applications/${id}`)).json()) as {
        stage: string;
        rejection_feedback: string | null;
      },
  };
};

const move = async (page: Page, stage: string) => {
  await page.getByRole("button", { name: "Move to…" }).click();
  await page.getByRole("menuitem", { name: stage, exact: true }).click();
};
const rejectDialog = (page: Page) => page.getByRole("dialog", { name: "Move to Rejected" });
const editDialog = (page: Page) => page.getByRole("dialog", { name: "Rejection feedback" });
const box = "What did they say?";

test("asked for on the move, shown on the page, then edited and removed", async ({ page, request }) => {
  const app = await add(request, "Feedback Page Co");
  await page.goto(`/applications/${app.id}`);
  await expect(page.getByRole("heading", { name: "Feedback Role" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Rejection feedback" })).toBeHidden();

  await move(page, "Rejected");
  await expect(rejectDialog(page).getByLabel(box)).toBeFocused();
  expect((await app.read()).stage).toBe("applied"); // not until it's confirmed
  await rejectDialog(page).getByLabel(box).fill(FEEDBACK);
  await rejectDialog(page).getByRole("button", { name: "Move to Rejected" }).click();
  await expect(rejectDialog(page)).toBeHidden();
  await expect(page.getByText("Wanted more Go.")).toBeVisible();
  expect(await app.read()).toMatchObject({ stage: "rejected", rejection_feedback: FEEDBACK });

  await page.reload();
  await page.getByRole("button", { name: "Edit feedback" }).click();
  await expect(editDialog(page).getByLabel(box)).toHaveValue(FEEDBACK);
  await editDialog(page).getByLabel(box).fill("They hired someone local.");
  await editDialog(page).getByRole("button", { name: "Save" }).click();
  await expect(editDialog(page)).toBeHidden();
  await expect(page.getByText("They hired someone local.")).toBeVisible();
  await expect(page.getByText("Wanted more Go.")).toBeHidden();

  await page.getByRole("button", { name: "Edit feedback" }).click();
  await editDialog(page).getByLabel(box).fill("");
  await editDialog(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Add feedback" })).toBeVisible();
  expect((await app.read()).rejection_feedback).toBeNull();
});

test("the quick view: skipped on the move, added after", async ({ page, request }) => {
  const app = await add(request, "Feedback Quick Co");
  await page.goto("/applications");
  await page.getByRole("row").filter({ hasText: "Feedback Quick Co" }).click();
  const drawer = page.getByRole("dialog", { name: "Application" });
  await expect(drawer.getByRole("heading", { name: "Feedback Role" })).toBeVisible();
  await move(page, "Rejected");
  await rejectDialog(page).getByRole("button", { name: "Move to Rejected" }).click();
  await expect(drawer.getByText("None yet. If they told you why, keep it here.")).toBeVisible();
  await drawer.getByRole("button", { name: "Add feedback" }).click();
  await editDialog(page).getByLabel(box).fill("Too junior for this one.");
  await editDialog(page).getByRole("button", { name: "Save" }).click();
  await expect(drawer.getByText("Too junior for this one.")).toBeVisible();
  expect((await app.read()).rejection_feedback).toBe("Too junior for this one.");
});

test("a click outside or Escape doesn't throw away what you typed", async ({ page, request }) => {
  const app = await add(request, "Feedback Outside Co", "rejected");
  await page.goto(`/applications/${app.id}`);
  const open = () => page.getByRole("button", { name: "Add feedback" }).click();
  await open();
  await editDialog(page).getByLabel(box).fill("A long email, pasted");
  await page.mouse.click(20, 900);
  await page.waitForTimeout(500); // long enough for it to have closed
  await expect(editDialog(page).getByLabel(box)).toHaveValue("A long email, pasted");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await expect(editDialog(page).getByLabel(box)).toHaveValue("A long email, pasted");
  await editDialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(editDialog(page)).toBeHidden();
  // With nothing typed, there's nothing to lose.
  await open();
  await expect(editDialog(page).getByLabel(box)).toBeFocused();
  await page.mouse.click(20, 900);
  await expect(editDialog(page)).toBeHidden();
  expect((await app.read()).rejection_feedback).toBeNull();
});

test("Escape closes only the dialog over the quick view, and nothing while it's saving", async ({
  page,
  request,
}) => {
  await add(request, "Feedback Saving Co");
  await page.goto("/applications");
  await page.getByRole("row").filter({ hasText: "Feedback Saving Co" }).click();
  const drawer = page.getByRole("dialog", { name: "Application" });
  await expect(drawer.getByRole("heading", { name: "Feedback Role" })).toBeVisible();
  await move(page, "Rejected");
  // Escape in the dialog is the dialog's own: the quick view stays, and it closes on the next one.
  await expect(rejectDialog(page).getByLabel(box)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(rejectDialog(page)).toBeHidden();
  await page.waitForTimeout(500); // long enough for the quick view to have closed
  await expect(drawer).toBeVisible();
  await move(page, "Rejected");
  await rejectDialog(page).getByLabel(box).fill("Slow to save");
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/move", async (route) => {
    await held;
    await route.continue();
  });
  await rejectDialog(page).getByRole("button", { name: "Move to Rejected" }).click();
  await expect(rejectDialog(page).getByRole("button", { name: "Cancel" })).toBeDisabled(); // it's saving
  await expect(rejectDialog(page).getByLabel(box)).not.toBeEditable(); // more text wouldn't be sent
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await expect(rejectDialog(page).getByLabel(box)).toHaveValue("Slow to save");
  release();
  await expect(rejectDialog(page)).toBeHidden();
  await expect(drawer.getByText("Slow to save")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
});

test("a refresh that fails behind the dialog keeps it, and what you typed", async ({
  page,
  request,
  problems,
}) => {
  problems.allow(/applications\/|ERR_FAILED/);
  const app = await add(request, "Feedback Refresh Co", "rejected");
  await page.clock.install();
  await page.goto(`/applications/${app.id}`);
  await page.getByRole("button", { name: "Add feedback" }).click();
  await editDialog(page).getByLabel(box).fill("Still typing");
  let failed = 0;
  await page.route(`**/api/v1/applications/${app.id}`, (route) => {
    failed += 1;
    return route.abort();
  });
  // Back to the tab a while later: it refreshes, and gives up after its retries.
  await page.clock.runFor(120_000);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
  await expect.poll(() => failed).toBeGreaterThan(0);
  for (let i = 0; i < 6; i++) await page.clock.runFor(10_000);
  await expect(editDialog(page).getByLabel(box)).toHaveValue("Still typing");
});

for (const kind of ["companies", "agencies"] as const) {
  test(`a refresh that fails on the ${kind} page keeps the quick view, and what you typed`, async ({
    page,
    request,
    problems,
  }) => {
    problems.allow(/\/summary|ERR_FAILED/);
    const made = await request.post("/api/v1/applications/quick", {
      data: {
        company_name: `Feedback Host ${kind}`,
        role_title: "Feedback Role",
        route: "agency",
        agency_name: `Feedback Agency ${kind}`,
        stage: "rejected",
        tags: [],
      },
    });
    expect(made.ok(), await made.text()).toBe(true);
    const app = (await made.json()) as { company_id: string; agency_id: string };
    const id = kind === "companies" ? app.company_id : app.agency_id;
    await page.clock.install();
    await page.goto(`/${kind}/${id}`);
    await page.getByRole("row").filter({ hasText: "Feedback Role" }).click();
    await page.getByRole("button", { name: "Add feedback" }).click();
    await editDialog(page).getByLabel(box).fill("Still typing");
    let failed = 0;
    await page.route(`**/api/v1/${kind}/${id}/summary`, (route) => {
      failed += 1;
      return route.abort();
    });
    await page.clock.runFor(120_000);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
    await expect.poll(() => failed).toBeGreaterThan(0);
    for (let i = 0; i < 6; i++) await page.clock.runFor(10_000);
    await expect(editDialog(page).getByLabel(box)).toHaveValue("Still typing");
  });
}

test("moved on in another tab, an open Add feedback keeps what you typed", async ({ page, request }) => {
  const app = await add(request, "Feedback Moved Co", "rejected");
  await page.clock.install();
  await page.goto(`/applications/${app.id}`);
  await page.getByRole("button", { name: "Add feedback" }).click();
  await editDialog(page).getByLabel(box).fill("Still typing");
  const moved = await request.post(`/api/v1/applications/${app.id}/move`, { data: { to_stage: "screen" } });
  expect(moved.ok()).toBe(true);
  await page.clock.runFor(120_000);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
  await expect(page.getByText("Screen", { exact: true }).first()).toBeVisible();
  await expect(editDialog(page).getByLabel(box)).toHaveValue("Still typing");
});

for (const [what, before] of [
  ["empty", null],
  ["unchanged", "Earlier"],
] as const) {
  test(`${what} dialogs leave feedback saved in another tab meanwhile alone`, async ({ page, request }) => {
    const app = await add(request, `Feedback Two Tabs ${what}`, "rejected");
    const elsewhere = async (feedback: string) => {
      const url = `/api/v1/applications/${app.id}/rejection-feedback`;
      expect((await request.put(url, { data: { feedback } })).ok()).toBe(true);
    };
    const comeBack = async () => {
      await page.clock.runFor(120_000);
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
    };
    if (before) await elsewhere(before);
    await page.clock.install();
    await page.goto(`/applications/${app.id}`);
    // Add or edit, saved without typing.
    await page.getByRole("button", { name: before ? "Edit feedback" : "Add feedback" }).click();
    await expect(editDialog(page).getByLabel(box)).toHaveValue(before ?? "");
    await elsewhere("Newer");
    await comeBack();
    await expect(page.getByText("Newer")).toBeVisible();
    await editDialog(page).getByRole("button", { name: "Save" }).click();
    await page.clock.runFor(1_000);
    await expect(editDialog(page)).toBeHidden();
    expect((await app.read()).rejection_feedback).toBe("Newer");

    // The move to Rejected, confirmed without typing.
    if (!before)
      await request.put(`/api/v1/applications/${app.id}/rejection-feedback`, { data: { feedback: null } });
    await request.post(`/api/v1/applications/${app.id}/move`, { data: { to_stage: "applied" } });
    await page.reload();
    await move(page, "Rejected");
    await expect(rejectDialog(page).getByLabel(box)).toHaveValue(before ? "Newer" : "");
    await elsewhere("Newest");
    await comeBack();
    await expect(page.getByText("Newest")).toBeVisible();
    await rejectDialog(page).getByRole("button", { name: "Move to Rejected" }).click();
    await expect.poll(async () => (await app.read()).stage).toBe("rejected");
    expect((await app.read()).rejection_feedback).toBe("Newest");
  });
}

test("Back to another application closes the dialog, so it can't move the wrong one", async ({
  page,
  request,
}) => {
  const first = await add(request, "Feedback Back One");
  const second = await add(request, "Feedback Back Two");
  await page.goto(`/applications/${first.id}`);
  await expect(page.getByRole("link", { name: "Feedback Back One" }).first()).toBeVisible();
  // On to the second without a reload, as a link between them would.
  await page.evaluate((to) => {
    history.pushState({}, "", to);
    dispatchEvent(new PopStateEvent("popstate"));
  }, `/applications/${second.id}`);
  await expect(page.getByRole("link", { name: "Feedback Back Two" }).first()).toBeVisible();
  await move(page, "Rejected");
  await rejectDialog(page).getByLabel(box).fill("About the second");
  await page.goBack();
  await expect(page.getByRole("link", { name: "Feedback Back One" }).first()).toBeVisible();
  await expect(rejectDialog(page)).toBeHidden();
  // And nothing of the second is left on the first's page.
  await expect(page.getByRole("link", { name: "Feedback Back Two" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Move to…" })).toHaveCount(1);
});

test("long feedback is folded until you ask for all of it", async ({ page, request }) => {
  const app = await add(request, "Feedback Long Co", "rejected");
  const long = Array.from({ length: 60 }, (_, i) => `Line ${i + 1}`).join("\n");
  await request.put(`/api/v1/applications/${app.id}/rejection-feedback`, { data: { feedback: long } });
  await page.goto(`/applications/${app.id}`);
  const next = page.getByRole("heading", { name: "At a glance" });
  await expect(page.getByRole("button", { name: "Show all of it" })).toBeVisible();
  await expect(next).toBeInViewport();
  await page.getByRole("button", { name: "Show all of it" }).click();
  await expect(next).not.toBeInViewport();
  await page.getByRole("button", { name: "Show less" }).click();
  await expect(next).toBeInViewport();
});

test("dropped on Rejected on the board, and kept when it's reopened and rejected again", async ({
  page,
  request,
}) => {
  const app = await add(request, "Feedback Board Co");
  await page.setViewportSize({ width: 3800, height: 1000 });
  await page.goto("/applications?view=board");
  const card = page.getByLabel("Feedback Board Co: Feedback Role");
  await card.scrollIntoViewIfNeeded();
  const start = (await card.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + 15); // its middle: what decides the column it's over
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2 + 12, start.y + 25, { steps: 4 });
  await expect(async () => {
    const end = (await page.getByLabel("Rejected column", { exact: true }).boundingBox())!;
    await page.mouse.move(end.x + end.width / 2, end.y + 30, { steps: 8 });
    await expect(page.locator("[id^=DndLiveRegion]")).toContainText("is over Rejected.", { timeout: 300 });
  }).toPass({ timeout: 6_000 });
  await page.mouse.up();
  // For 50 ms after a drop, dnd-kit swallows clicks and clears selections: faster than anyone types.
  await expect(rejectDialog(page).getByLabel(box)).toBeFocused();
  await page.waitForTimeout(300);
  await rejectDialog(page).getByLabel(box).fill(FEEDBACK);
  await rejectDialog(page).getByRole("button", { name: "Move to Rejected" }).click();
  await expect(page.getByText("Feedback Board Co moved to Rejected")).toBeVisible();
  expect(await app.read()).toMatchObject({ stage: "rejected", rejection_feedback: FEEDBACK });

  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`/applications/${app.id}`);
  await move(page, "Screen");
  await expect.poll(async () => (await app.read()).stage).toBe("screen");
  await expect(page.getByText("Wanted more Go.")).toBeVisible();
  await expect(page.getByText("From an earlier rejection.")).toBeVisible();
  await page.getByRole("button", { name: "Edit feedback" }).click();
  await expect(editDialog(page).getByText("Empty it to remove it.")).toBeVisible();
  await editDialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(editDialog(page)).toBeHidden();
  // Rejected again: it starts from what's there, and emptying it really clears it.
  await move(page, "Rejected");
  await expect(rejectDialog(page).getByLabel(box)).toHaveValue(FEEDBACK);
  await rejectDialog(page).getByLabel(box).fill("");
  await rejectDialog(page).getByRole("button", { name: "Move to Rejected" }).click();
  await expect.poll(app.read).toMatchObject({ stage: "rejected", rejection_feedback: null });
});
