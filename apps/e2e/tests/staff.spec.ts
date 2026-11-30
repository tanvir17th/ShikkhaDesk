/** Phase 10 through the real UI: edit staff, create a login, forced password change, teacher workspace. */
import { expect, test } from "@playwright/test";
import { query, signIn } from "./fixtures";

test("admin fixes a typo, creates a login; the teacher must change the password and sees only a teacher workspace", async ({ page, browser }) => {
  const stamp = String(Date.now());
  await signIn(page, "admin@dhaka-ideal.test");
  const [c] = await query<{ id: string }>("SELECT c.id FROM campuses c WHERE c.code = 'MOT'");
  const made = await page.request.post("/api/bff/tenant/staff", { headers: { origin: new URL(page.url()).origin }, data: { fullName: `Jihad ${stamp}`, designation: "Teacher", campusId: c!.id, phone: `0156${stamp.slice(-7)}`, email: `jihad${stamp}@gmai.com`, joinDate: "2026-01-05", isTeacher: true, specialization: "Physics" } });
  const staff = (await made.json()) as { id: string; employeeNo: string };
  await page.goto(`/en/staff/${staff.id}`);
  await page.getByRole("button", { name: "Edit Details" }).click();
  await page.getByRole("dialog").getByLabel("Email").fill(`jihad${stamp}@gmail.com`);
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(`jihad${stamp}@gmail.com`).first()).toBeVisible();
  await expect(page.getByText("Physics")).toBeVisible();

  await page.getByRole("button", { name: "Create Login Account Now" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Generate" }).click();
  const temp = await dialog.getByLabel("Temporary password").inputValue();
  expect(temp).toMatch(/^[A-Za-z0-9]{14}$/);
  await dialog.getByRole("button", { name: "Create Login Account Now" }).click();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Must change password")).toBeVisible();

  const ctx = await browser.newContext();
  const teacher = await ctx.newPage();
  await teacher.goto("/en/login");
  await teacher.fill("#identifier", `${staff.employeeNo}@dhaka-ideal`);
  await teacher.fill("#password", temp);
  await teacher.click("button[type=submit]");
  await teacher.waitForURL(/change-password/);
  await teacher.goto("/en/dashboard"); // can't be skipped
  await teacher.waitForURL(/change-password/);
  await teacher.getByLabel("Current password").fill(temp);
  await teacher.getByLabel("New password (10+ characters)").fill("teacher-own-pass-1");
  await teacher.getByLabel("Repeat new password").fill("teacher-own-pass-1");
  await teacher.getByRole("button", { name: "Change password" }).click();
  await teacher.waitForURL(/\/en\/dashboard$/);
  await expect(teacher.getByText("You have no classes assigned yet")).toBeVisible();
  const links = teacher.getByRole("complementary", { name: "Primary" }).getByRole("link");
  await expect(links).toHaveText(["My Dashboard", "My Students", "Class Routine", "Take attendance", "Attendance summary", "Exams & Marks Entry", "Notices"]);
  await teacher.goto("/en/students");
  await expect(teacher.getByRole("heading", { name: "My Students" })).toBeVisible();
  await teacher.goto("/en/timetable");
  await expect(teacher.getByRole("tab", { name: "My Schedule" })).toHaveAttribute("aria-selected", "true");

  // Archiving ends the live session.
  await page.reload();
  await page.getByRole("button", { name: "Status" }).click();
  await page.getByRole("menuitem", { name: "Archived" }).click();
  await page.getByRole("dialog").or(page.getByRole("alertdialog")).getByRole("textbox").fill("Left the school");
  await page.getByRole("button", { name: "Change status" }).click();
  await expect(page.getByText("Archived").first()).toBeVisible();
  expect([401, 403]).toContain((await teacher.request.get("/api/bff/tenant/students")).status());
  await ctx.close();
});

test("staff invite link onboards into the dashboard", async ({ page, browser }) => {
  const stamp = String(Date.now());
  await signIn(page, "admin@dhaka-ideal.test");
  const [c] = await query<{ id: string }>("SELECT c.id FROM campuses c WHERE c.code = 'MOT'");
  const made = await page.request.post("/api/bff/tenant/staff", { headers: { origin: new URL(page.url()).origin }, data: { fullName: `Invitee ${stamp}`, designation: "Teacher", campusId: c!.id, phone: `0157${stamp.slice(-7)}`, joinDate: "2026-01-05", isTeacher: true } });
  await page.goto(`/en/staff/${((await made.json()) as { id: string }).id}`);
  await page.getByRole("button", { name: "Login invite link" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create link" }).click();
  const link = new URL(await page.getByRole("dialog").getByLabel("Invite link").inputValue());
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto(`/en${link.pathname}${link.search}`);
  await p.getByLabel("Your full name").fill("Invited Teacher");
  await p.getByLabel("Email or mobile number").fill(`0158${stamp.slice(-7)}`);
  await p.getByLabel("Choose a password").fill("invited-teacher-1");
  await p.getByRole("button", { name: "Create login & continue" }).click();
  await p.waitForURL(/\/en\/dashboard$/);
  await ctx.close();
});
