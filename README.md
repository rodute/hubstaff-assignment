# QA Automation Assignment – Playwright + TypeScript

This repo shows a pragmatic test setup for Hubstaff-style flows using **Playwright** + **TypeScript** with a little IMAP magic for email confirmations. It’s intentionally simple where it can be, and structured where it must be.

---

## What you’ll find (philosophy)

### YAGNI-first

I lean hard on **YAGNI** (You Aren’t Gonna Need It):

- For small, non-repeated flows I **don’t** create page objects. I use Playwright’s built-in locators so the spec reads like a story.
- If/when duplication shows up, I extract to POMs or `beforeEach` hooks.
- More things can be moved to POMs later with zero friction - this is just my style for speed + clarity.

Examples:

- `signin.spec.ts` / `create-project.spec.ts` → straightforward specs, no POMs.
- `bonusPayment.spec.ts` → more complex UI (two tables without unique IDs), so I **did** create a focused POM: `./helpers/financials/createPayments.ts`.

Shared test account generation and creation of user with organization lives in:

- `./helpers/user/create-user.ts` (exports `makeTestAccount()` + `createVerifiedUser()`).

---

## Email confirmation (IMAP)

To verify that signup emails arrive and links work, I use:

- **Gmail** test inbox (plus-addressing)
- **imapflow** + **mailparser**
- Logic in `./utils/inbox-imap.ts` (`waitForConfirmationLinkIMAP`)

### How it works

- Polls only the **last N** messages every **2s** (no `IDLE`, avoids flakiness).
- Checks **recipient** (To/CC/Delivered-To/X-Original-To).
- Scans body for a **confirmation link** (`confirm|verify|activation|validate`).
- Auto-fallback to **`[Gmail]/All Mail`** mid-timeout (filters may skip Inbox).
- Stops at first valid link.

### Credentials

Set in `.env`:

```bash
GMAIL_USER=your.name@gmail.com
GMAIL_APP_PASSWORD=xxxx xxxx xxxx xxxx   # Gmail App Password (2FA required)
E2E_ACCOUNT_PASSWORD=Pass123!   # Password used by test accounts
```

---

## Tests overview

### Specs

- `tests/signup.spec.ts` – sign up via UI, confirm email, land on 'Getting started' page
- `tests/signin.spec.ts` – sign up via API, sign in from marketing nav, land on 'Getting started' page
- `tests/create-project.spec.ts` – sign up via API, create a project from Projects page
- `tests/bonusPayment.spec.ts` – sign up via API, create one-time bonus payment, verify tables & notes (uses POM)

### POM (only where needed)

- `helpers/financials/createPayments.ts`
  Aggregates:
  - **Actions**: `createPayments(page, data)`
  - **Verifications**: `verifyPaymentModalWindow`, `verifyPaymentTableData`, `verifyNotesPaymentData`
  - **Tables reader**: small, readable helpers to pull values from the right cells/rows

### Shared user helpers

- `helpers/user/createUser.ts`
  - `generateUserData(opts?)` – builds a unique Gmail plus-address like `you+e2e-<timestamp>-<rand>@gmail.com` and returns a `TestAccount` object `{ base, email, password, token, firstName, lastName }`. Defaults: `label="e2e"`, `gmailUser=process.env.GMAIL_USER`, `password=process.env.E2E_ACCOUNT_PASSWORD || "Pass123!"`. Names are generated with `@faker-js/faker`.

  - `createUserWithOrganization(page, email, password, firstName, lastName)` – signs up via the marketing signup endpoint (handles CSRF/authenticity token), confirms the account by polling Gmail over IMAP, then creates an organization and completes onboarding (robust to A/B variants) until the “Getting started” page.

---

## Project structure (key bits)

```
helpers/
  financials/
    createPayments.ts        # POM + high-level actions/verifications for payments page
  user/
    create-user.ts           # makeTestAccount(), createVerifiedUser()

tests/
  bonusPayment.spec.ts
  create-project.spec.ts
  signin.spec.ts
  signup.spec.ts

utils/
  inbox-imap.ts              # IMAP polling + link extraction

playwright.config.ts
eslint.config.cjs
.prettierrc
.env.example
```

---

## How to run

### Install & prepare

```bash
npm install
npx playwright install
cp .env.example .env  # and fill GMAIL_* vars
```

### Commands

```bash
npm run test        # run all tests headless
npm run test:ui     # Playwright UI mode
```

---

## Test data & isolation

- **Plus-addressing**: Every test uses a new address derived from `GMAIL_USER`, e.g.
  `your.name+e2e-<timestamp>-<rand>@gmail.com` → clean isolation, no mailbox cleanup needed.
- **Factory**: `makeTestAccount()` returns `{ email, password, token, firstName, lastName }` to plug into flows.
- **Org bootstrap**: `createVerifiedUser()` handles signup, email confirmation, org creation, and onboarding across minor UI variants.

---

## Linting & formatting

- **ESLint v9 flat config**: `eslint.config.cjs`
- **Playwright plugin** + `@typescript-eslint`
- **Prettier** via `eslint-config-prettier`, `.prettierrc`

Node/TS globals are configured so files like `playwright.config.ts` and `utils/inbox-imap.ts` don’t complain about `process`/`setTimeout`. Empty `catch {}` are either allowed or logged.

---

## Troubleshooting

- **`AUTHENTICATIONFAILED` (IMAP)**
  Use the Gmail **App Password**, not the website password. Ensure 2FA is on.
- **IMAP logs too noisy**
  ImapFlow supports `logger: false` (already set).
- **Email not found**
  Increase `recentCount` to 30–50, check `[Gmail]/All Mail`, widen link regex, or extend timeout.
- **Different onboarding steps**
  The helper handles both variants by probing the DOM and clicking only when visible.

---

## Why these choices?

- **Keep specs readable**: For short flows, direct locators > indirection.
- **Extract only when it pays off**: Payments page got a POM because of tables without unique IDs and multi-step flow.
- **Real confirmation flow**: Verifies the actual link users receive, not a mocked API.
- **Fast feedback**: Minimal abstractions, quick to modify under changing UI.

---

## Future improvements (nice-to-haves)

- CI matrix (various browsers / viewports) + artifacts (video, traces).
- More granular POMs (component-level) if test suite grows.
- Type-aware ESLint rules (`recommended-type-checked`) for stricter TS.
