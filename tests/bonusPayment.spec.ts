import { test } from '@playwright/test';
import { createUserWithOrganization, generateUserData } from '../helpers/user/createUser';
import {
  PaymentData,
  createPayments,
  verifyPaymentModalWindow,
  verifyPaymentTableData,
  verifyNotesPaymentData,
} from '../helpers/financials/createPayments';

test('Create one-time (bonus) payment', async ({ page }) => {
  const { email, password, token, firstName, lastName } = generateUserData();

  const paymentData: PaymentData = {
    member: `${firstName} ${lastName}`,
    amount: 0.01,
    note: `E2E bonus ${token}`,
  };

  await createUserWithOrganization(page, email, password, firstName, lastName);

  await createPayments(page, paymentData);
  await verifyPaymentModalWindow(page, paymentData);
  await verifyPaymentTableData(page, paymentData);
  await verifyNotesPaymentData(page, paymentData);
});
