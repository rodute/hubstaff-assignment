import process from 'node:process';
import { test, expect } from '@playwright/test';
import { waitForConfirmationLinkIMAP } from '../utils/inboxIMAP';
import { generateUserData } from '../helpers/user/createUser';

test('Sign up → confirm email → land on “Let’s get started”', async ({ page, context }) => {
  const { email, password } = generateUserData();

  await page.goto('/');

  await page.getByRole('button', { name: 'OK' }).click();
  await page.getByRole('link', { name: 'Free 14-day trial' }).click();
  await page.getByTestId('first_name').fill('John');
  await page.getByTestId('last_name').fill('Doe');
  await page.getByTestId('email').fill(email);
  await page.getByTestId('password').fill(password);
  await page
    .locator('label', { hasText: 'I agree to the Terms, Privacy' })
    .locator('div')
    .first()
    .click();
  await page.waitForTimeout(500); // wait for UI to be ready for next interaction, TODO: improve this

  // wait for the exact signup POST
  const [signupRes] = await Promise.all([
    page.waitForResponse(/signup/),
    page.getByTestId('create_my_account').click(),
  ]);

  // Fail fast with API details if domain is rejected or any 4xx/5xx happens
  const body = await signupRes.text().catch(() => '');
  expect(signupRes.ok(), `Signup failed: ${signupRes.status()} ${body}`).toBeTruthy();

  await expect(page.getByText('Verify your email')).toBeVisible({
    timeout: 10_000,
  });

  // Read confirmation email via IMAP (real mailbox, not blocklisted)
  const confirmUrl = await waitForConfirmationLinkIMAP(
    {
      host: 'imap.gmail.com',
      user: process.env.GMAIL_USER!,
      pass: process.env.GMAIL_APP_PASSWORD!,
      secure: true,
    },
    email,
    {
      recentCount: 20,
      pollIntervalMs: 2000,
      timeoutMs: 120_000,
      mailbox: 'INBOX',
      requireSubject: null,
    },
  );

  // Follow the link like a real email click
  const confirmPage = await context.newPage();
  await confirmPage.goto(confirmUrl, { waitUntil: 'load' });

  await expect(confirmPage.getByRole('heading', { name: 'Welcome to hubstaff!' })).toBeVisible();
  await expect(confirmPage.getByText(email)).toBeVisible();
  await expect(confirmPage.getByRole('link', { name: 'Create organization' })).toBeVisible();
  await expect(confirmPage.getByRole('link', { name: 'Try a different email' })).toBeVisible();
  await expect(confirmPage.getByRole('link', { name: 'Request access to join' })).toBeVisible();
});
