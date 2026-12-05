import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const accounts = {
  staff: "account-staff",
  manager: "account-manager",
  presenter: "account-presenter",
};

async function operationalSignIn(page: Page, account: keyof typeof accounts) {
  await page.goto("/sign-in");
  await page.getByLabel("Account").selectOption(accounts[account]);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL((url) => !url.pathname.includes("/sign-in"));
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/");
}

async function reset(page: Page) {
  await operationalSignIn(page, "presenter");
  await page
    .getByRole("button", { name: "Restore reservation records" })
    .click();
  await expect(
    page.getByText("Reservation records were restored."),
  ).toBeVisible();
}

async function lookup(
  page: Page,
  reservationNumber = "RES-1042",
  lastName = "Carter",
) {
  await page.goto("/");
  await page.getByLabel("Reservation number").fill(reservationNumber);
  await page.getByLabel("Last name").fill(lastName);
  await page.getByRole("button", { name: "Find reservation" }).click();
  await page.waitForURL(/\/reservations\//);
}

async function cancelPrimary(page: Page) {
  await lookup(page);
  await page
    .getByRole("link", { name: "Cancel reservation", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Review cancellation" }),
  ).toBeVisible();
  await page
    .getByText(
      "I understand this action cancels the reservation and immediately releases the inventory.",
      { exact: true },
    )
    .click();
  const started = Date.now();
  await page.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(
    page.getByRole("heading", {
      name: "Reservation cancelled and inventory released",
    }),
  ).toBeVisible();
  expect(Date.now() - started).toBeLessThan(2_000);
}

test("data recovery restores exactly 20 reservations", async ({
  page,
  request,
}) => {
  await reset(page);
  const health = await request.get("/api/health");
  expect(health.ok()).toBeTruthy();
  expect((await health.json()).reservations).toBe(20);
});

test("RES-1042 completes lookup, cancellation, release, and rebooking", async ({
  page,
}) => {
  await reset(page);
  await signOut(page);
  await lookup(page);
  await expect(
    page.getByText("Single kayak", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByText("Lakeview Recreation Center").first(),
  ).toBeVisible();
  await expect(page.getByText("Sent", { exact: true })).toBeVisible();
  await expect(page.getByText("version 1.0")).toBeVisible();

  await page
    .getByRole("link", { name: "Cancel reservation", exact: true })
    .click();
  await page
    .getByText(
      "I understand this action cancels the reservation and immediately releases the inventory.",
      { exact: true },
    )
    .click();
  await page.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(
    page.getByRole("heading", {
      name: "Reservation cancelled and inventory released",
    }),
  ).toBeVisible();

  await page.getByRole("link", { name: "View released inventory" }).click();
  const released = page.locator("article").filter({ hasText: "RES-1042" });
  await expect(released).toContainText("Single kayak");
  await released.getByRole("button", { name: "Reserve Single kayak" }).click();
  await expect(
    page.getByRole("heading", { name: "Reservation complete" }),
  ).toBeVisible();
  await expect(page.getByText(/Rebooking complete/)).toBeVisible();

  await signOut(page);
  await operationalSignIn(page, "manager");
  await expect(
    page.getByText("Rebooked", { exact: true }).first(),
  ).toBeVisible();
  await page.goto("/audit");
  await expect(
    page.getByRole("heading", { name: "Audit chain verified" }),
  ).toBeVisible();
  await expect(
    page.getByRole("row").filter({ hasText: "Inventory Rebooked" }).first(),
  ).toBeVisible();
});

test("visitor can confirm from lookup and use an opaque secure link", async ({
  page,
}) => {
  await reset(page);
  await signOut(page);
  await page.goto("/access/secure-res-1042-token");
  await expect(page).toHaveURL(/\/reservations\/res-primary/);
  await page.getByRole("button", { name: "Confirm reservation" }).click();
  await expect(
    page.getByText(
      "Reservation confirmed. The confirmation notification was recorded.",
    ),
  ).toBeVisible();
  await expect(
    page.getByText("Confirmed", { exact: true }).first(),
  ).toBeVisible();
});

test("lookup failure is privacy preserving", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Reservation number").fill("RES-1042");
  await page.getByLabel("Last name").fill("NotTheName");
  await page.getByRole("button", { name: "Find reservation" }).click();
  await expect(page).toHaveURL(/error=/);
  await expect(
    page.getByText(
      "We could not verify that reservation. Check both values and try again.",
    ),
  ).toBeVisible();
});

test("only an authorized manager can decide an exception with a reason", async ({
  page,
}) => {
  await reset(page);
  await signOut(page);
  await operationalSignIn(page, "staff");
  await page.goto("/staff/exceptions");
  await page.getByRole("link", { name: "Review request" }).first().click();
  await expect(
    page.getByText(
      "Your role can view this request but cannot approve or deny it.",
    ),
  ).toBeVisible();
  await signOut(page);

  await operationalSignIn(page, "manager");
  await page.goto("/staff/exceptions");
  await page.getByRole("link", { name: "Review request" }).first().click();
  await page.getByLabel("Decision", { exact: true }).selectOption("APPROVED");
  await page
    .getByLabel("Decision reason")
    .selectOption("Documented operational exception.");
  await page.getByRole("button", { name: "Record decision" }).click();
  await expect(page.getByText(/Exception approved/)).toBeVisible();
  await expect(page.getByText("Approved", { exact: true })).toBeVisible();
});

test("competing rebook requests produce one winner and one audited conflict", async ({
  page,
  browser,
}) => {
  await reset(page);
  await signOut(page);
  await cancelPrimary(page);

  const rivalContext = await browser.newContext();
  const rivalPage = await rivalContext.newPage();
  await Promise.all([
    page.goto("/availability"),
    rivalPage.goto("/availability"),
  ]);
  const first = page.locator("article").filter({ hasText: "RES-1042" });
  const rival = rivalPage.locator("article").filter({ hasText: "RES-1042" });
  await Promise.all([
    first.getByRole("button", { name: "Reserve Single kayak" }).click(),
    rival.getByRole("button", { name: "Reserve Single kayak" }).click(),
  ]);
  const successes = await Promise.all(
    [page, rivalPage].map((candidate) =>
      candidate
        .getByRole("heading", { name: "Reservation complete" })
        .isVisible(),
    ),
  );
  expect(successes.filter(Boolean)).toHaveLength(1);
  const losingPage = successes[0] ? rivalPage : page;
  await expect(
    losingPage.getByText(/just reserved by another visitor/),
  ).toBeVisible();
  await rivalContext.close();

  await page.context().clearCookies();
  await operationalSignIn(page, "presenter");
  await page.goto("/audit?eventType=REBOOKING_CONFLICT");
  await expect(
    page.getByRole("row").filter({ hasText: "Rebooking Conflict" }),
  ).toBeVisible();
});

test("staff dashboard exposes all required filters and masked visitor data", async ({
  page,
}) => {
  await operationalSignIn(page, "staff");
  for (const label of [
    "Date from",
    "Date through",
    "Location",
    "Reservation status",
    "Reminder status",
    "Inventory status",
    "Exception status",
  ]) {
    await expect(page.getByLabel(label)).toBeVisible();
  }
  await expect(page.getByText(/J••••/).first()).toBeVisible();
  await expect(page.getByText(/@example\.test/)).toHaveCount(0);
});

test("notification outages remain visible without reversing cancellation", async ({
  page,
}) => {
  await reset(page);
  await page
    .getByRole("button", { name: "Pause notification delivery" })
    .click();
  await page.getByRole("button", { name: "Process due reminders" }).click();
  await expect(page.getByText("1 scheduled reminder processed.")).toBeVisible();
  await signOut(page);

  await cancelPrimary(page);
  await signOut(page);
  await operationalSignIn(page, "staff");

  const primaryRow = page.getByRole("row").filter({ hasText: "RES-1042" });
  await expect(primaryRow).toContainText("Cancelled");
  await expect(primaryRow).toContainText("Notification delivery unavailable");

  const failedReminderRow = page
    .getByRole("row")
    .filter({ hasText: "RES-1010" });
  await expect(failedReminderRow).toContainText("Failed");
  await failedReminderRow.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Reminder retried.")).toBeVisible();
  await expect(
    page.getByRole("row").filter({ hasText: "RES-1010" }),
  ).toContainText("Delivered");
});

test("primary screens pass automated accessibility and responsive checks", async ({
  page,
}) => {
  await reset(page);
  await signOut(page);

  for (const route of ["/", "/availability", "/sign-in"]) {
    await page.goto(route);
    expect(
      (await new AxeBuilder({ page }).analyze()).violations,
      `${route} should have no automated accessibility violations`,
    ).toEqual([]);
  }

  await lookup(page);
  for (const route of [
    "/reservations/res-primary",
    "/reservations/res-primary/cancel",
  ]) {
    await page.goto(route);
    expect(
      (await new AxeBuilder({ page }).analyze()).violations,
      `${route} should have no automated accessibility violations`,
    ).toEqual([]);
  }

  await signOut(page);
  await operationalSignIn(page, "staff");
  for (const route of ["/staff", "/staff/exceptions", "/audit"]) {
    await page.goto(route);
    expect(
      (await new AxeBuilder({ page }).analyze()).violations,
      `${route} should have no automated accessibility violations`,
    ).toEqual([]);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ["/", "/availability", "/sign-in"]) {
    await page.goto(route);
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow, `${route} should not overflow`).toBeLessThanOrEqual(0);
  }
});
