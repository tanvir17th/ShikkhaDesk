/** Phase 8 through the real UI: rooms & bell schedule, portal invitations, portal online payment. */
import { expect, test } from "@playwright/test";
import { query, seededGuardian, signIn } from "./fixtures";

test("coordinators manage rooms on the bell schedule & rooms page", async ({ page }) => {
  await signIn(page, "principal@dhaka-ideal.test");
  await page.goto("/en/timetable/setup");
  await expect(page.getByRole("heading", { name: "Bell schedule & rooms", level: 1 })).toBeVisible();
  await expect(page.getByRole("list", { name: "Bell schedule" }).getByRole("listitem").first()).toBeVisible();
  const code = `E2E${Date.now() % 100000}`;
  await page.getByRole("button", { name: "Add room" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Room no.").fill(code);
  await dialog.getByLabel("Name").fill("E2E seminar room");
  await dialog.getByLabel("Type").click();
  await page.getByRole("option", { name: "Hall" }).click();
  await dialog.getByLabel("Capacity").fill("40");
  await dialog.getByRole("button", { name: "Save" }).click();
  const row = page.getByRole("listitem").filter({ hasText: code });
  await expect(row).toContainText("Hall · 40 seats");
  await row.getByRole("switch", { name: `Room ${code} active` }).click();
  await expect(row).toContainText("Inactive");
});

test("a student is invited from their profile and onboards through the link", async ({ page, browser }) => {
  const [s] = await query<{ id: string; full_name: string; student_no: string }>(
    `SELECT s.id, s.full_name, s.student_no FROM students s JOIN tenants t ON t.id = s.tenant_id
      WHERE t.slug = 'dhaka-ideal' AND s.user_id IS NULL AND EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = s.id AND e.status = 'ACTIVE')
      ORDER BY s.student_no DESC LIMIT 1`,
  );
  await signIn(page, "principal@dhaka-ideal.test");
  await page.goto(`/en/students/${s!.id}`);
  await page.getByRole("tab", { name: "Portal access" }).click();
  const studentRow = page.getByRole("list", { name: "Student & guardian portal logins" }).getByRole("listitem").first();
  await studentRow.getByRole("button", { name: "Invite" }).click();
  const link = await page.getByRole("dialog").getByLabel("Invitation link").inputValue();
  expect(link).toMatch(/\/accept-invite\?token=[A-Za-z0-9_-]{43}$/);
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await expect(studentRow).toContainText("Invited");

  const ctx = await browser.newContext();
  const invitee = await ctx.newPage();
  await invitee.goto(new URL(link).pathname + new URL(link).search);
  await expect(invitee.getByRole("heading", { name: "Activate Student Portal" })).toBeVisible();
  await expect(invitee.getByText(/Email or mobile|I already have one/)).toHaveCount(0);
  await invitee.getByLabel("Full name").fill("Wrong Person");
  await invitee.getByLabel("Student ID").fill(s!.student_no);
  await invitee.getByLabel("Choose a password").fill("e2e-long-password");
  await invitee.getByLabel("Confirm password").fill("e2e-long-password");
  await invitee.getByRole("button", { name: "Activate portal" }).click();
  await expect(invitee.getByRole("alert").filter({ hasText: "don’t match" })).toBeVisible();
  await invitee.getByLabel("Full name").fill(` ${s!.full_name.toUpperCase()} `);
  await invitee.getByRole("button", { name: "Activate portal" }).click();
  await invitee.waitForURL(/\/en\/portal$/);
  await expect(invitee.getByRole("heading", { name: `Hello, ${s!.full_name.split(" ")[0]}`, level: 1 })).toBeVisible();

  // The same link can't be used twice.
  const again = await ctx.newPage();
  await again.goto(new URL(link).pathname + new URL(link).search);
  await expect(again.getByRole("alert").filter({ hasText: "already used" })).toBeVisible();
  await ctx.close();
});

test("a guardian pays an invoice online; the return page waits for the verified webhook", async ({ page }) => {
  const g = await seededGuardian();
  await signIn(page, g.phone);
  await page.goto("/en/portal/fees");
  await expect(page.getByRole("heading", { name: "Invoices" })).toBeVisible();
  const pay = page.getByRole("button", { name: /Pay now/ }).first();
  test.skip((await pay.count()) === 0, "no open invoice left for this guardian");
  await pay.click();
  // Hosted sandbox checkout (served by the API like a real gateway would be).
  await expect(page.getByRole("heading", { name: /Pay ৳/ })).toBeVisible();
  await page.getByRole("button", { name: "Approve payment" }).click();
  await page.waitForURL(/\/payment\/success\?payment=/);
  await expect(page.getByRole("status")).toContainText("Payment confirmed");
  await expect(page.getByRole("link", { name: "View receipt" })).toBeVisible();
});
