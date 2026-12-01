/** Phase 11 through the real UI: activate, sign in by Student ID, change password, admin reset. */
import { expect, test } from "@playwright/test";
import { query, signIn } from "./fixtures";

test("a student activates without e-mail or phone, changes the password, and the school resets it", async ({ page, browser }) => {
  const [s] = await query<{ id: string; full_name: string; student_no: string }>(
    `SELECT s.id, s.full_name, s.student_no FROM students s JOIN tenants t ON t.id = s.tenant_id
      WHERE t.slug = 'dhaka-ideal' AND s.user_id IS NULL AND s.status = 'ACTIVE' AND EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = s.id AND e.status = 'ACTIVE')
      ORDER BY s.student_no ASC LIMIT 1`,
  );
  const ctx = await browser.newContext();
  const st = await ctx.newPage();
  await st.goto("/en/login");
  await st.getByRole("link", { name: "Activate Student Portal" }).click();
  await st.waitForURL(/\/activate$/);
  await st.getByLabel("Full name").fill(s!.full_name);
  await st.getByLabel("Student ID").fill(s!.student_no);
  await st.getByLabel("School code").fill("dhaka-ideal");
  await st.getByLabel("Choose a password").fill("first-student-pass");
  await st.getByLabel("Confirm password").fill("different-pass-1");
  await st.getByRole("button", { name: "Activate portal" }).click();
  await expect(st.getByText("The passwords don’t match.")).toBeVisible();
  await st.getByLabel("Confirm password").fill("first-student-pass");
  await st.getByRole("button", { name: "Activate portal" }).click();
  await st.waitForURL(/\/en\/portal$/);

  await st.goto("/en/portal/account");
  await expect(st.getByText(s!.student_no)).toBeVisible();
  await st.getByLabel("Current password").fill("first-student-pass");
  await st.getByLabel("New password (10+ characters)").fill("second-student-pass");
  await st.getByLabel("Repeat new password").fill("second-student-pass");
  await st.getByRole("button", { name: "Change password" }).click();
  await expect(st.getByText("Password changed")).toBeVisible();

  const login = async (password: string) => {
    await ctx.clearCookies();
    await st.goto("/en/login");
    await st.getByRole("tab", { name: "Student" }).click();
    await expect(st.getByText("Contact your school/college administration to reset your Student ID password.")).toBeVisible();
    await expect(st.getByLabel("School code")).toHaveValue("dhaka-ideal"); // remembered on this device
    await st.getByLabel("Student ID").fill(s!.student_no);
    await st.getByLabel("Password", { exact: true }).fill(password);
    await st.getByRole("button", { name: "Sign in" }).click();
  };
  await login("first-student-pass");
  await expect(st.getByRole("alert").filter({ hasText: "incorrect" })).toBeVisible();
  await login("second-student-pass");
  await st.waitForURL(/\/en\/portal$/);

  await signIn(page, "admin@dhaka-ideal.test");
  await page.goto(`/en/students/${s!.id}`);
  await page.getByRole("tab", { name: "Portal access" }).click();
  await page.getByRole("button", { name: "Reset Student Password" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Reset Student Password" }).click();
  const temp = await page.locator("input#sl-pw").inputValue();
  expect(temp).toMatch(/^[A-Za-z0-9]{14}$/);
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Must change password")).toBeVisible();

  await login(temp);
  await st.waitForURL(/change-password/);
  await ctx.close();
});
