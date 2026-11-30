/**
 * SRS §14.2 acceptance scenarios exercised through the real UI (browser → BFF → API → DB).
 * The exhaustive API/DB-level versions live in apps/api/test/acceptance-srs-14-2.int.test.ts.
 */
import { expect, test } from "@playwright/test";
import { apiCall, apiToken, expectNotFound, query, seededGuardian, signIn } from "./fixtures";

test.describe("tenant isolation (AC-01/02)", () => {
  test("another tenant's student is not found by URL tampering", async ({ page }) => {
    const [s] = await query<{ id: string; full_name: string }>(`SELECT s.id, s.full_name FROM students s JOIN tenants t ON t.id = s.tenant_id WHERE t.slug = 'dhaka-ideal' LIMIT 1`);
    await signIn(page, "headmaster@ctg-model.test");
    await page.goto(`/en/students/${s!.id}`);
    await expectNotFound(page);
    await expect(page.getByText(s!.full_name)).toHaveCount(0);
  });

  test("the BFF refuses unknown API paths, platform calls from tenant users and cross-site calls", async ({ page, request }) => {
    await signIn(page, "principal@dhaka-ideal.test");
    expect((await page.request.get("/api/bff/public/receipts/X")).status()).toBe(404);
    // Platform routes are relayed, but the API refuses a tenant owner (platform permissions only).
    const platform = await page.request.get("/api/bff/platform/tenants");
    expect(platform.status()).toBe(403);
    const crossSite = await request.post("/api/bff/tenant/announcements", { headers: { origin: "https://evil.example" }, data: {} });
    expect(crossSite.status()).toBe(403);
  });
});

test.describe("guardian portal isolation (AC-05)", () => {
  test("a guardian switches between their children but can't open another child's receipt", async ({ page }) => {
    const g = await seededGuardian();
    await signIn(page, g.phone);
    await expect(page).toHaveURL(/\/portal$/);
    const tabs = page.getByRole("tablist", { name: /switch child/i }).getByRole("tab");
    await expect(tabs).toHaveCount(g.children.length);
    await tabs.nth(1).click();
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    await page.getByRole("link", { name: /^Results$/ }).first().click();
    await expect(page.getByRole("heading", { name: "Results" })).toBeVisible();

    const [stranger] = await query<{ id: string }>(
      `SELECT p.id FROM payments p JOIN tenants t ON t.id = p.tenant_id
        WHERE t.slug = 'dhaka-ideal' AND p.status = 'CONFIRMED' AND NOT (p.student_id::text = ANY($1)) LIMIT 1`,
      [g.children],
    );
    await page.goto(`/en/portal/receipts/${stranger!.id}`);
    await expectNotFound(page);
  });

  test("portal users are kept out of staff screens", async ({ page }) => {
    const g = await seededGuardian();
    await signIn(page, g.phone);
    await page.goto("/en/finance/payments");
    await expect(page.getByRole("alert").filter({ hasText: /access/i })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Collect fees" })).toHaveCount(0);
  });
});

test.describe("admissions → enrollment (FR-037)", () => {
  test("an accepted applicant with verified documents is enrolled exactly once", async ({ page }) => {
    const token = await apiToken("principal@dhaka-ideal.test");
    const [ctx] = await query<{ institution_id: string; year_id: string; class_id: string }>(
      `SELECT i.id AS institution_id, y.id AS year_id, c.id AS class_id FROM institutions i
         JOIN academic_years y ON y.institution_id = i.id AND y.is_current
         JOIN classes c ON c.institution_id = i.id AND EXISTS (SELECT 1 FROM sections s WHERE s.class_id = c.id AND s.is_active)
        WHERE i.code = 'DIC' ORDER BY c.sort_order LIMIT 1`,
    );
    const name = `E2E Applicant ${Date.now()}`;
    const app = await apiCall<{ id: string }>(token, "tenant/admissions", {
      method: "POST",
      body: { institutionId: ctx!.institution_id, academicYearId: ctx!.year_id, classId: ctx!.class_id, fullName: name, dateOfBirth: "2019-04-04", gender: "MALE", guardianName: "E2E Guardian", guardianPhone: `0176${String(Date.now()).slice(-7)}`, guardianRelationship: "MOTHER" },
    });
    for (const to of ["SHORTLISTED", "OFFERED", "ACCEPTED"]) await apiCall(token, `tenant/admissions/${app.id}/transition`, { method: "POST", body: { to, note: `E2E ${to}` } });

    await signIn(page, "principal@dhaka-ideal.test");
    await page.goto(`/en/admissions/${app.id}`);
    await expect(page.getByRole("button", { name: "Enrol as student" })).toBeDisabled();
    for (const doc of ["Birth certificate", "Photograph", "Previous result / report card"]) {
      await page.getByRole("listitem").filter({ hasText: doc }).getByRole("button", { name: "Verify" }).click();
      await expect(page.getByRole("listitem").filter({ hasText: doc })).toContainText("Verified");
    }
    await page.getByRole("button", { name: "Enrol as student" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Enrol as student" }).click();
    await page.waitForURL(/\/students\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { name })).toBeVisible();

    await page.goto(`/en/admissions/${app.id}`);
    await expect(page.getByRole("link", { name: "Open student record" })).toBeVisible();
    const [{ n }] = (await query<{ n: number }>(`SELECT count(*)::int AS n FROM students WHERE full_name = $1`, [name])) as [{ n: number }];
    expect(n).toBe(1);
  });
});

test.describe("timetable conflicts (FR-045)", () => {
  test("the builder flags a teacher who is already teaching in that period", async ({ page }) => {
    const [busy] = await query<{ section_id: string; other_section: string; day_of_week: number; period: number; teacher: string }>(
      `SELECT e.section_id, o.id AS other_section, e.day_of_week, e.period, emp.full_name AS teacher
         FROM timetable_entries e
         JOIN sections s ON s.id = e.section_id
         JOIN teachers tp ON tp.id = e.teacher_id JOIN employees emp ON emp.id = tp.employee_id
         JOIN sections o ON o.campus_id = s.campus_id AND o.id <> s.id AND o.is_active
         JOIN tenants t ON t.id = e.tenant_id
        WHERE t.slug = 'dhaka-ideal' AND e.teacher_id IS NOT NULL LIMIT 1`,
    );
    await signIn(page, "principal@dhaka-ideal.test");
    await page.goto(`/en/timetable?view=section&section=${busy!.other_section}`);
    const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];
    await page.getByRole("button", { name: new RegExp(`^${days[busy!.day_of_week]} Period ${busy!.period}:`) }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Teacher").click();
    await page.getByRole("option", { name: busy!.teacher }).click();
    await expect(dialog.getByRole("status")).toContainText("Teacher is busy");
    await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
  });
});

test.describe("announcements reach the right people (FR-070 – FR-074)", () => {
  test("a guardian notice shows up in the guardian's notification bell", async ({ browser }) => {
    const title = `E2E notice ${Date.now()}`;
    const admin = await browser.newPage();
    await signIn(admin, "principal@dhaka-ideal.test");
    await admin.goto("/en/notices");
    await admin.getByRole("button", { name: "New notice" }).click();
    await admin.getByLabel("Title").fill(title);
    await admin.getByLabel("Message").fill("Please collect the winter uniform from the office.");
    await admin.getByLabel("Who should see it").click();
    await admin.getByRole("option", { name: "Guardians" }).click();
    await admin.getByRole("button", { name: "Publish & notify" }).click();
    await expect(admin.getByText(title)).toBeVisible();

    const g = await seededGuardian();
    const guardian = await browser.newPage();
    await signIn(guardian, g.phone);
    await guardian.getByRole("button", { name: /Notifications, \d+ unread/ }).click();
    await guardian.getByRole("button", { name: new RegExp(title) }).click();
    await expect(guardian.getByRole("heading", { name: title })).toBeVisible();
  });
});

test.describe("session revocation (AC-12)", () => {
  test("after sign-out, protected pages and the API relay require signing in again", async ({ page }) => {
    await signIn(page, "accounts@dhaka-ideal.test");
    const before = await page.request.get("/api/bff/auth/me");
    expect(before.status()).toBe(200);
    await page.getByRole("button", { name: "Abdul Mannan" }).click();
    await page.getByRole("menuitem", { name: /sign out/i }).click();
    await page.waitForURL(/\/login/);
    expect((await page.request.get("/api/bff/auth/me")).status()).toBe(401);
    await page.goto("/en/finance/payments");
    await expect(page).toHaveURL(/\/login\?next=/);
  });
});
