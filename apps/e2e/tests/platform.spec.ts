/** SaaS platform console (SRS 5.2): super admin routing, dashboard, tenants, guard for tenant users. */
import { expect, test } from "@playwright/test";
import { signIn } from "./fixtures";

test("the super admin lands on the platform console, not the tenant picker", async ({ page }) => {
  await signIn(page, "superadmin@shikkhadesk.test");
  await page.waitForURL(/\/en\/platform$/);
  await expect(page.getByRole("heading", { name: "Platform overview", level: 1 })).toBeVisible();
  await expect(page.getByText("Active students")).toBeVisible();

  await page.getByRole("complementary", { name: "Primary" }).getByRole("link", { name: "Tenants", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Tenants", level: 1 })).toBeVisible();
  await page.getByRole("textbox", { name: "Search name or subdomain" }).fill("dhaka");
  const row = page.getByRole("row").filter({ hasText: "Dhaka Ideal College" });
  await expect(row).toBeVisible();
  await row.getByRole("link", { name: "Dhaka Ideal College", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Dhaka Ideal College", level: 1 })).toBeVisible();
  await expect(page.getByText(/support window/i)).toBeVisible();

  for (const [nav, heading] of [["Plans", "Plans & entitlements"], ["Subscriptions & invoices", "Subscriptions & invoices"], ["Support access", "Support access"], ["Audit log", "Audit log"]] as const) {
    await page.getByRole("complementary", { name: "Primary" }).getByRole("link", { name: nav, exact: true }).click();
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
  }
});

test("the create-tenant wizard validates each step", async ({ page }) => {
  await signIn(page, "superadmin@shikkhadesk.test");
  await page.goto("/en/platform/tenants");
  await page.getByRole("button", { name: "Create tenant" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Next" }).click();
  await expect(dialog.getByText("Step 1 of 3")).toBeVisible();
  await dialog.getByLabel("Tenant (organisation) name").fill("E2E Wizard School");
  await dialog.getByLabel("Subdomain").fill(`e2e-${Date.now() % 100000}`);
  await dialog.getByRole("button", { name: "Next" }).click();
  await expect(dialog.getByText("Step 2 of 3")).toBeVisible();
});

test("tenant users can't use the platform console", async ({ page }) => {
  await signIn(page, "principal@dhaka-ideal.test");
  await page.goto("/en/platform");
  await expect(page.getByRole("alert").filter({ hasText: "only for ShikkhaDesk platform staff" })).toBeVisible();
});
