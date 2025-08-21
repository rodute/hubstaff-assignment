import { test, expect } from '@playwright/test';
import { createUserWithOrganization, generateUserData } from '../helpers/user/createUser';

test('Add/Create project from Projects page', async ({ page }) => {
  const { email, password, firstName, lastName } = generateUserData();

  await createUserWithOrganization(page, email, password, firstName, lastName);

  await page.getByText('arrow_right_alt').first().click();
  await page.getByRole('button', { name: 'Show pages' }).click();
  await page.getByRole('menuitem', { name: 'Project management' }).click();
  await expect(page.locator('li', { hasText: 'Active' })).toHaveClass(/(?:^|\s)active(?:\s|$)/);
  await page.getByText('Add project').click();
  await page.getByRole('textbox', { name: 'Add project names separated' }).fill('Test Project');
  await page.getByRole('button', { name: 'Save' }).click();
  const project = page.locator('tr .project-name').filter({ hasText: 'Test Project' });
  await expect(project).toHaveCount(1);
});
