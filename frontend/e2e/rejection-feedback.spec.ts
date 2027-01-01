import type { APIRequestContext, Page } from "@playwright/test";

import { expect, test } from "./fixtures";

// Feedback with a rejection: asked for on the move, shown on the application, edited later. Each
// test makes its own application.

const FEEDBACK = "Strong on design.\n\nWanted more Go.";

interface Detail {
  stage: string;
  rejection_feedback: string | null;
}

const make = async (request: APIRequestContext, company: string, stage = "applied") => {
  const made = await request.post("/api/v1/applications/quick", {
    data: { company_name: company, role_title: "Feedback Role", route: "direct", stage, tags: [] },
  });
  expect(made.ok()).toBe(true);
  const { id } = (await made.json()) as { id: string };
  return {
    id,
    read: async (): Promise<Detail> => {
      const { stage, rejection_feedback } = (await (
        await request.get(`/api/v1/applications/${id}`)
      ).json()) as Detail;
      return { stage, rejection_feedback };
    },
  };
};
const moveToRejected = async (page: Page) => {
  await page.getByRole("button", { name: "Move to…" }).click();
  await page.getByRole("menuitem", { name: "Rejected", exact: true }).click();
  return page.getByRole("dialog", { name: "Move to Rejected" });
};

test("added with the move, still there after a reload, then edited and cleared", async ({
  page,
  request,
}) => {
  const app = await make(request, "Feedback Page Ltd");
  await page.goto(`/applications/${app.id}`);
  const dialog = await moveToRejected(page);
  await expect(dialog.getByLabel("What did they say?")).toBeFocused();
  await dialog.getByLabel("What did they say?").fill(FEEDBACK);
  expect((await app.read()).stage).toBe("applied"); // nothing saved yet
  await dialog.getByRole("button", { name: "Move to Rejected" }).click();
  await expect.poll(app.read).toEqual({ stage: "rejected", rejection_feedback: FEEDBACK });

  await page.reload();
  await expect(page.getByText("Wanted more Go.")).toBeVisible();
  await page.getByRole("button", { name: "Edit feedback" }).click();
  const edit = page.getByRole("dialog", { name: "Edit feedback" });
  await expect(edit.getByLabel("What did they say?")).toHaveValue(FEEDBACK);
  await edit.getByLabel("What did they say?").fill("Went with someone local.");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Went with someone local.")).toBeVisible();
  await expect(edit).toBeHidden();

  await page.getByRole("button", { name: "Edit feedback" }).click();
  await edit.getByLabel("What did they say?").fill("");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Nothing added yet.", { exact: false })).toBeVisible();
  expect((await app.read()).rejection_feedback).toBeNull();
});

test("a move that fails keeps what you typed", async ({ page, request, problems }) => {
  problems.allow(/\/move/);
  const app = await make(request, "Feedback Fail Ltd");
  await page.goto(`/applications/${app.id}`);
  await page.route("**/move", (route) => route.fulfill({ status: 500, json: { detail: "No" } }));
  const dialog = await moveToRejected(page);
  await dialog.getByLabel("What did they say?").fill(FEEDBACK);
  await dialog.getByRole("button", { name: "Move to Rejected" }).click();
  await expect(page.getByText("That didn't work")).toBeVisible();
  await expect(dialog.getByLabel("What did they say?")).toHaveValue(FEEDBACK);
  expect(await app.read()).toEqual({ stage: "applied", rejection_feedback: null });
});

test("a failed save of added feedback keeps what you typed", async ({ page, request, problems }) => {
  problems.allow(/\/rejection-feedback/);
  const app = await make(request, "Feedback Save Fail Ltd", "rejected");
  await page.goto(`/applications/${app.id}`);
  await page.route("**/rejection-feedback", (route) =>
    route.fulfill({ status: 500, json: { detail: "No" } }),
  );
  await page.getByRole("button", { name: "Add feedback" }).click();
  const dialog = page.getByRole("dialog", { name: "Add feedback" });
  await dialog.getByLabel("What did they say?").fill(FEEDBACK);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("That didn't work")).toBeVisible();
  await expect(dialog.getByLabel("What did they say?")).toHaveValue(FEEDBACK);
  expect((await app.read()).rejection_feedback).toBeNull();
});

test("moved from the quick view: Escape moves nothing, confirming saves the feedback", async ({
  page,
  request,
}) => {
  const app = await make(request, "Feedback Drawer Ltd");
  await page.goto("/applications?view=list");
  await page.getByLabel("Open Feedback Role at Feedback Drawer Ltd").click();
  const drawer = page.getByRole("dialog", { name: "Application", exact: true });
  const dialog = await moveToRejected(page);
  await expect(dialog.getByLabel("What did they say?")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(drawer).toBeVisible();
  expect((await app.read()).stage).toBe("applied");
  await moveToRejected(page);
  await dialog.getByLabel("What did they say?").fill("Role was filled.");
  await dialog.getByRole("button", { name: "Move to Rejected" }).click();
  await expect(drawer.getByText("Role was filled.")).toBeVisible();
  expect(await app.read()).toEqual({ stage: "rejected", rejection_feedback: "Role was filled." });
});

test("in the quick view, Escape closes only the dialog, and asks before losing what you typed", async ({
  page,
  request,
}) => {
  await make(request, "Feedback Quick Ltd", "rejected");
  await page.goto("/applications?view=list");
  await page.getByLabel("Open Feedback Role at Feedback Quick Ltd").click();
  const drawer = page.getByRole("dialog", { name: "Application", exact: true });
  await drawer.getByRole("button", { name: "Add feedback" }).click();
  const dialog = page.getByRole("dialog", { name: "Add feedback" });
  const text = dialog.getByLabel("What did they say?");
  await expect(text).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(drawer).toBeVisible();

  await drawer.getByRole("button", { name: "Add feedback" }).click();
  await text.fill("Typed");
  page.once("dialog", (asked) => void asked.dismiss());
  await page.keyboard.press("Escape");
  await expect(text).toHaveValue("Typed");
  await expect(drawer).toBeVisible();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(drawer.getByText("Typed")).toBeVisible();
  // With no dialog open, Escape closes the quick view again.
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
});

test.describe("on the board", () => {
  test.use({ viewport: { width: 3800, height: 1000 } });

  test("carried to Rejected with the keyboard: cancelled it stays put, confirmed it moves", async ({
    page,
    request,
  }) => {
    const app = await make(request, "Feedback Board Ltd", "accepted");
    await page.goto("/applications?view=board");
    const card = page.getByLabel("Feedback Board Ltd: Feedback Role");
    const said = page.locator("[id^=DndLiveRegion]");
    const dialog = page.getByRole("dialog", { name: "Move to Rejected" });
    const carry = async () => {
      await card.focus();
      await page.keyboard.press("Space");
      await expect(said).toContainText("Feedback Board Ltd is over Accepted.");
      await expect(async () => {
        await page.keyboard.press("ArrowRight");
        await expect(said).toContainText("Feedback Board Ltd is over Rejected.", { timeout: 100 });
      }).toPass({ timeout: 15_000 });
      await page.keyboard.press("Space");
      await expect(dialog.getByLabel("What did they say?")).toBeFocused();
    };
    await carry();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByLabel("Accepted column", { exact: true }).getByLabel("Feedback Board Ltd: Feedback Role"),
    ).toBeVisible();
    expect((await app.read()).stage).toBe("accepted");

    await carry();
    await page.keyboard.type("Hiring freeze");
    await dialog.getByRole("button", { name: "Move to Rejected" }).click();
    await expect(page.getByText("Feedback Board Ltd moved to Rejected")).toBeVisible();
    await expect.poll(app.read).toEqual({ stage: "rejected", rejection_feedback: "Hiring freeze" });
  });
});
