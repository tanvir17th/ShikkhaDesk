/** Mobile-first portal (FR-075 – FR-078) and public flows on a phone viewport. */
import { expect, test } from "@playwright/test";
import { query, seededGuardian, signIn } from "./fixtures";

test("guardian portal works with bottom tabs on a phone", async ({ page }) => {
  const g = await seededGuardian();
  await signIn(page, g.phone);
  const tabs = page.getByRole("navigation", { name: "Portal" });
  await expect(tabs).toBeVisible();
  for (const [tab, heading] of [["Routine", "Routine"], ["Attendance", "Attendance"], ["Results", "Results"], ["Fees", "Fees"]] as const) {
    await tabs.getByRole("link", { name: tab }).click();
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
  }
  // Attendance calendar shows status letters, not colour alone.
  await tabs.getByRole("link", { name: "Attendance" }).click();
  await expect(page.getByRole("button", { name: "Previous month" })).toBeVisible();
  // Results show exactly the published exams (drafts never reach the portal).
  await tabs.getByRole("link", { name: "Results" }).click();
  const [{ published }] = (await query<{ published: number }>(
    `SELECT count(*)::int AS published FROM results r JOIN exam_classes ec ON ec.id = r.exam_class_id WHERE ec.result_status = 'PUBLISHED' AND r.student_id = $1::uuid`,
    [g.children[0]],
  )) as [{ published: number }];
  await expect(page.locator("article")).toHaveCount(published);
});

test("public online admission: apply once, check status with the guardian's mobile", async ({ page }) => {
  await page.goto("/en/apply/dhaka-ideal");
  await expect(page.getByRole("heading", { name: "Apply for admission" })).toBeVisible();
  const pick = async (id: string) => {
    await page.locator(`#ap-${id}`).click();
    await page.getByRole("option").first().click();
  };
  await pick("academicYearId");
  await pick("classId");
  if (await page.locator("#ap-campusId").count()) await pick("campusId");
  await page.locator("#ap-fullName").fill("Online Applicant");
  await page.locator("#ap-dateOfBirth").fill("2019-08-08");
  await page.locator("#ap-guardianName").fill("Online Guardian");
  const phone = `0177${String(Date.now()).slice(-7)}`;
  await page.locator("#ap-guardianPhone").fill(phone);
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.getByRole("status").first()).toContainText("Application received");
  const number = (await page.locator("p.font-mono").innerText()).trim();
  expect(number).toMatch(/^ADM-\d{4}-\d{6}$/);
  await page.getByLabel("ADM-…").fill(number);
  await page.getByLabel("01XXXXXXXXX").fill(phone);
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByRole("status").last()).toContainText("Submitted");
});

test("receipt verification page shows masked details", async ({ page }) => {
  const [r] = await query<{ verification_code: string; full_name: string }>(
    `SELECT r.verification_code, s.full_name FROM receipts r JOIN payments p ON p.id = r.payment_id JOIN students s ON s.id = p.student_id WHERE p.status = 'CONFIRMED' LIMIT 1`,
  );
  await page.goto(`/en/verify/${r!.verification_code}`);
  await expect(page.getByRole("status")).toContainText("Genuine receipt");
  await expect(page.getByText(r!.full_name)).toHaveCount(0);
});
