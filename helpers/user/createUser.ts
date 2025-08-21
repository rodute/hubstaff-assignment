import process from 'node:process';
import { URLSearchParams } from 'node:url';
import { randomUUID } from 'node:crypto';
import { Page, expect } from '@playwright/test';
import { waitForConfirmationLinkIMAP } from '../../utils/inboxIMAP';
import { faker } from '@faker-js/faker';

/** Test account factory. */
export type TestAccount = {
  base: string;
  email: string;
  password: string;
  token: string;
  firstName: string;
  lastName: string;
};

export function generateUserData(opts?: {
  /** Prefix for plus-address, default "e2e" */
  label?: string;
  password?: string;
  /** Base Gmail address; default process.env.GMAIL_USER */
  gmailUser?: string;
}): TestAccount {
  const base = (opts?.gmailUser ?? process.env.GMAIL_USER) as string;
  if (!base) throw new Error('GMAIL_USER env var is required');

  const token = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const label = 'e2e';
  const email = base.replace('@gmail.com', `+${label}-${token}@gmail.com`);
  const password = opts?.password ?? process.env.E2E_ACCOUNT_PASSWORD ?? 'Pass123!';
  const firstName = faker.person.firstName();
  const lastName = faker.person.lastName();

  return { base, email, password, token, firstName, lastName };
}

export async function createUserWithOrganization(
  page: Page,
  email: string,
  password: string,
  firstName: string,
  lastName: string,
) {
  // 1) Load the marketing signup page to get CSRF + session
  await page.goto('/signup');
  const csrf =
    (await page.locator('meta[name="csrf-token"]').getAttribute('content')) ??
    (await page.locator('input[name="authenticity_token"]').inputValue());

  // 2) Build the exact form payload
  const form = new URLSearchParams();
  form.set('utf8', '✓');
  form.set('hubstaff[product]', 'hubstaff');
  form.set('hubstaff[custom_anonymous_id]', randomUUID().replace(/-/g, ''));
  form.set('user[time_zone]', 'Europe/Warsaw');
  form.set('user[first_name]', firstName);
  form.set('user[last_name]', lastName);
  form.set('user[email]', email);
  form.set('user[password]', password);
  form.set('user[password_confirmation]', password);
  form.set('user[terms]', '1');
  // Rails often requires the token *in the body* too:
  if (csrf) form.set('authenticity_token', csrf);

  // 3) POST request to the signup endpoint
  const res = await page.request.post('https://api.marketing.hubstaff.com/api/signup', {
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-CSRF-Token': csrf ?? '',
      'X-Requested-With': 'XMLHttpRequest',
      Origin: 'https://hubstaff.com',
      Referer: 'https://hubstaff.com/signup',
    },
    data: form.toString(),
  });
  if (!res.ok()) throw new Error(`Signup failed: ${res.status()} ${await res.text()}`);

  // 4) Confirm via email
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

  const confirmRes = await page.request.get(confirmUrl);
  if (!confirmRes.ok())
    throw new Error(`Confirm failed: ${confirmRes.status()} ${await confirmRes.text()}`);

  // 5) Create organization
  await page.goto(confirmUrl, { waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: 'Create organization' }).click();

  await runOnboarding(page);
}

async function runOnboarding(page: Page) {
  const website = page.getByRole('textbox', { name: 'Website' });
  const desktopTile = page.getByText('Desktop App', { exact: true });
  const nextBtn = page.getByRole('button', { name: 'Next' });
  const employeesOption = page.getByText('Monitor our employees', { exact: true });
  const sizeOption = page.getByText('51 - 250', { exact: true });
  const finalCta = page.getByRole('button', { name: /Get started|Finish/ });
  const pickPlanLater = page.getByRole('link', { name: 'Pick a plan later' });

  // Helper: click Next only if it’s on this step (keeps both variants happy).
  const clickNextIfVisible = async (timeout = 800) => {
    try {
      await nextBtn.click({ timeout });
    } catch {
      /* not present on this step; ignore */
    }
  };

  // First field is common - wait explicitly
  await expect(website).toBeVisible();
  await website.fill('test.com');

  // Decide the variant by racing the unique early-step elements.
  // Variant A shows "Desktop App" first; Variant B shows "Next" first.
  const variant = await Promise.race([
    desktopTile.waitFor({ state: 'visible', timeout: 5000 }).then(() => 'A'),
    nextBtn.waitFor({ state: 'visible', timeout: 5000 }).then(() => 'B'),
  ]);

  if (variant === 'A') {
    await desktopTile.click();
    await nextBtn.click(); // proceed to next screen
  } else {
    await nextBtn.click(); // screen 1 -> 2
    await expect(desktopTile).toBeVisible();
    await desktopTile.click(); // pick product
    await nextBtn.click(); // proceed
    await nextBtn.click(); // Variant B has an extra intermediate screen
  }

  // Shared tail
  await expect(employeesOption).toBeVisible();
  await employeesOption.click();

  await clickNextIfVisible(); // Some variants need Next here, some don’t

  await expect(sizeOption).toBeVisible();
  await sizeOption.click();

  await expect(finalCta).toBeVisible();
  await finalCta.click();

  await expect(pickPlanLater).toBeVisible();
  await pickPlanLater.click();

  // Assert we actually finished
  await expect(page).toHaveURL(/getting_started/i);
}
