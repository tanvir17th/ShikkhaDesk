/** NFR-014: password fields have an accessible show/hide toggle, in English and Bangla. */
import { expect, test } from "@playwright/test";
import { PASSWORD } from "./fixtures";

test("the password toggle shows and hides the value without submitting the form", async ({ page }) => {
  await page.goto("/en/login");
  const input = page.locator("#password");
  await expect(input).toHaveAttribute("type", "password");

  const show = page.getByRole("button", { name: "Show password" });
  await expect(show).toHaveAttribute("aria-pressed", "false");
  await show.click();
  await expect(input).toHaveAttribute("type", "text");
  const hide = page.getByRole("button", { name: "Hide password" });
  await expect(hide).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/\/en\/login/); // the toggle never submits
  await hide.click();
  await expect(input).toHaveAttribute("type", "password");

  // Enter in the field still submits the sign-in form.
  await page.fill("#identifier", "principal@dhaka-ideal.test");
  await input.fill(PASSWORD);
  await input.press("Enter");
  await page.waitForURL((u) => !u.pathname.endsWith("/login"));
});

test("Bangla labels and the student tab and activation form have the toggle", async ({ page }) => {
  await page.goto("/bn/login");
  await expect(page.getByRole("button", { name: "পাসওয়ার্ড দেখান" })).toBeVisible();

  await page.goto("/en/login?as=student");
  await expect(page.locator("#st-password")).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(page.locator("#st-password")).toHaveAttribute("type", "text");

  await page.goto("/en/activate");
  await expect(page.getByRole("button", { name: "Show password" })).toHaveCount(2);
});
