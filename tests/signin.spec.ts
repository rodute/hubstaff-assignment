import { test, expect } from '@playwright/test';
import { createUserWithOrganization, generateUserData } from '../helpers/user/createUser';

test('Sign in from Marketing nav → lands on Dashboard', async ({ context, page }) => {
  const { email, password, firstName, lastName } = generateUserData();

  await createUserWithOrganization(page, email, password, firstName, lastName);

  await context.clearCookies();

  await page.goto('/');
  await page.getByRole('link', { name: 'Sign in' }).click();
  await page.locator('//input[@id="user_email"]').fill(email);
  await page.locator('//input[@id="user_password"]').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/getting_started/, { timeout: 30_000 });
});
