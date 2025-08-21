import { Page, Locator, expect } from '@playwright/test';

/** Test data shape passed from the spec. */
export type PaymentData = {
  member: string; // e.g. "E2E User"
  amount: number; // e.g. 0.01
  note: string; // e.g. "E2E bonus 123"
};

/* ---------------------------------- Actions methods ---------------------------------- */

/** Navigate → select One-time Amount → choose member & Bonus → fill amount & note → open modal. */
export async function createPayments(page: Page, paymentData: PaymentData) {
  // Open the global nav / pages chooser
  await page.getByText('arrow_right_alt').first().click();
  await page.getByRole('button', { name: 'Show pages' }).click();

  // Go to Financials → Create payments
  await page.getByRole('menuitem', { name: 'Financials' }).click();
  await page.getByRole('menuitem', { name: 'Create payments' }).click();

  // Ensure the "One-time amount" tab is active
  await page.getByRole('link', { name: 'One-time amount' }).click();
  await expect(page.locator('li', { hasText: 'One-time amount' })).toHaveClass(
    /(?:^|\s)active(?:\s|$)/,
  );

  // Select a member
  await page.getByRole('textbox', { name: 'Select members' }).click();
  await page.getByRole('treeitem', { name: paymentData.member }).click();
  await expect(page.getByRole('listitem', { name: paymentData.member })).toBeVisible();

  // Choose Bonus
  await page.locator('#bonus').click();

  // Fill amount and note
  await page
    .getByRole('spinbutton', { name: 'Amount per member*' })
    .fill(toMoney(paymentData.amount));
  await page
    .getByRole('textbox', { name: 'Enter a note about the payment' })
    .fill(paymentData.note);

  // Create payment → opens modal (do not confirm here)
  await page.getByRole('link', { name: 'Create payment' }).click();
  await expect(page.locator('#payment-wizard-modal')).toBeVisible();
}

/* ---------------------------------- Verification methods ---------------------------------- */

/** Verify modal contents (amount) and confirm the creation. */
export async function verifyPaymentModalWindow(page: Page, paymentData: PaymentData) {
  const modal = page.locator('#payment-wizard-modal');
  await expect(modal).toBeVisible();
  await expect(modal.getByText(`$${toMoney(paymentData.amount)}`)).toBeVisible();

  // Confirm
  await modal.locator('input[name="commit"]').click();
  await page.waitForLoadState();
}

/** Verify progress UI + payments table values (member, type, hours, status, amount & total). */
export async function verifyPaymentTableData(page: Page, paymentData: PaymentData) {
  // Progress and page actions present
  await expect(
    page.locator('//div[@class="step-segments-wrapper"]//div[contains(@class, "is-complete")]'),
  ).toBeVisible();
  await expect(page.getByText('Export', { exact: true })).toBeVisible();
  await expect(page.getByText('Send', { exact: true })).toBeVisible();

  // Dismiss export modal if it pops
  const exportModalTrigger = page.locator('#export_payment').getByText('Not now');
  if (await exportModalTrigger.count()) {
    await exportModalTrigger.click();
    await expect(page.locator('#export-payment-modal')).toHaveCount(0);
  }

  // Payments table checks
  const tables = new CreatePaymentsPOM(page);
  const row = await tables.findPaymentByMember(paymentData.member);
  expect(row, `Payment row for "${paymentData.member}" not found`).toBeTruthy();

  // Verify values from the correct cells
  expect(row!.member).toBe(paymentData.member);
  expect(row!.rateType).toMatch('Bonus');
  expect(row!.hours).toBe('0:00:00'); // as per current UI
  expect(row!.status).toMatch('Pending'); // label text
  expect(row!.amount).toBeCloseTo(paymentData.amount, 5);

  const total = await tables.paymentsTotal();
  expect(total).toBeCloseTo(paymentData.amount, 5);
}

/** Verify Notes table contains the note text authored by the selected member. */
export async function verifyNotesPaymentData(page: Page, paymentData: PaymentData) {
  const tables = new CreatePaymentsPOM(page);
  const notes = await tables.readAllNotes();
  const match = notes.find((n) => n.text.trim() === paymentData.note.trim());
  expect(match, `Note "${paymentData.note}" not found`).toBeTruthy();
  expect(match!.author).toBe(paymentData.member);
}

/* ---------------------------------- Tables POM ---------------------------------- */

export type PaymentRow = {
  member: string; // td[0]
  rateType: string; // td[1] (link text if present)
  hours: string; // td[2] <data.duration value> or text
  status: string; // td[3] .payment-label text or cell text
  amountText: string; // td[4] e.g. "$0.01"
  amount: number; // parsed numeric
};

export type NoteRow = {
  text: string; // td[0]
  author: string; // td[1]
  dateText: string; // td[2] <time> text
};

export class CreatePaymentsPOM {
  // Payments table
  private readonly paymentsTable: Locator;
  private readonly paymentDataRows: Locator; // excludes total row
  private readonly paymentTotalRow: Locator;

  // Notes table
  private readonly notesTable: Locator;
  private readonly notesRows: Locator;

  constructor(private readonly page: Page) {
    // Payments
    this.paymentsTable = page.locator('.table-wrapper table.has-actions');
    this.paymentDataRows = this.paymentsTable.locator('tbody > tr:not(.bg-gray-100)');
    this.paymentTotalRow = this.paymentsTable.locator('tbody > tr.bg-gray-100');

    // Notes
    this.notesTable = page.locator('table.notes-table');
    this.notesRows = this.notesTable.locator('tbody > tr');
  }

  /* -------- Payments -------- */

  async paymentsCount(): Promise<number> {
    return this.paymentDataRows.count();
  }

  async readPaymentRow(index: number): Promise<PaymentRow> {
    const row = this.paymentDataRows.nth(index);
    const td = row.locator('td');

    const member = (await td.nth(0).innerText()).trim();

    const rateType = (
      (await td
        .nth(1)
        .getByRole('link')
        .first()
        .innerText()
        .catch(() => '')) || (await td.nth(1).innerText())
    ).trim();

    const hours =
      (await td.nth(2).locator('data.duration').getAttribute('value')) ??
      (await td.nth(2).innerText()).trim();

    const status = (
      (await td
        .nth(3)
        .locator('.payment-label')
        .innerText()
        .catch(() => '')) || (await td.nth(3).innerText())
    ).trim();

    const amountText = (await td.nth(4).innerText()).trim();
    const amount = parseCurrency(amountText);

    return { member, rateType, hours, status, amountText, amount };
  }

  async readAllPayments(): Promise<PaymentRow[]> {
    const count = await this.paymentsCount();
    const out: PaymentRow[] = [];
    for (let i = 0; i < count; i++) out.push(await this.readPaymentRow(i));
    return out;
  }

  async findPaymentByMember(member: string): Promise<PaymentRow | undefined> {
    const rows = await this.readAllPayments();
    const target = member.trim();
    return rows.find((r) => r.member.trim() === target);
  }

  async paymentsTotal(): Promise<number> {
    const strong = await this.paymentTotalRow
      .locator('strong')
      .last()
      .innerText()
      .catch(() => null);
    const text = (strong ?? (await this.paymentTotalRow.locator('td').last().innerText())).trim();
    return parseCurrency(text);
  }

  /* -------- Notes -------- */

  async notesCount(): Promise<number> {
    return this.notesRows.count();
  }

  async readNoteRow(index: number): Promise<NoteRow> {
    const row = this.notesRows.nth(index);
    const td = row.locator('td');

    const text = (await td.nth(0).innerText()).trim();
    const author = (await td.nth(1).innerText()).trim();
    const dateText = (await td.nth(2).locator('time').innerText()).trim();

    return { text, author, dateText };
  }

  async readAllNotes(): Promise<NoteRow[]> {
    const count = await this.notesCount();
    const out: NoteRow[] = [];
    for (let i = 0; i < count; i++) out.push(await this.readNoteRow(i));
    return out;
  }
}

/* ---------------------------------- helpers ---------------------------------- */

function toMoney(n: number): string {
  return n.toFixed(2);
}

function parseCurrency(txt: string): number {
  // keep digits, minus, dot, comma; normalize comma to dot
  const cleaned = txt.replace(/[^\d,.]+/g, '').replace(',', '.');
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : NaN;
}
