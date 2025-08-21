/* eslint-disable @typescript-eslint/no-explicit-any */

import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { setTimeout as delay } from 'node:timers/promises';

export type ImapCreds = {
  host: string;
  user: string;
  pass: string;
  port?: number;
  secure?: boolean;
};

type WaitOpts = {
  timeoutMs?: number;
  pollIntervalMs?: number;
  recentCount?: number;
  mailbox?: string; // 'INBOX' or '[Gmail]/All Mail'
  requireSubject?: RegExp | string | null; // optional; set null to ignore subject
};

export async function waitForConfirmationLinkIMAP(
  creds: ImapCreds,
  toEmail: string,
  opts: WaitOpts = {},
): Promise<string> {
  const {
    timeoutMs = 120_000,
    pollIntervalMs = 2_000,
    recentCount = 10,
    mailbox = 'INBOX',
    requireSubject = null, // <- default: do NOT require a subject
  } = opts;

  const client = new ImapFlow({
    host: creds.host,
    port: creds.port ?? 993,
    secure: creds.secure ?? true,
    auth: { user: creds.user, pass: creds.pass },
    logger: false, // set to true for debugging
  });

  const deadline = Date.now() + timeoutMs;
  const target = toEmail.toLowerCase();
  const subjRegex =
    requireSubject == null
      ? null
      : typeof requireSubject === 'string'
        ? new RegExp(escapeRegExp(requireSubject), 'i')
        : new RegExp(
            requireSubject,
            requireSubject.flags?.includes('i') ? requireSubject.flags : requireSubject.flags + 'i',
          );

  const processedUids = new Set<number>();

  await client.connect();
  try {
    let box = await client.mailboxOpen(mailbox);

    let triedAllMail = false;
    while (Date.now() < deadline) {
      // refresh count without reselection spam
      const status = await client.status(box.path, { messages: true });
      const exists = status.messages || box.exists || 0;
      const startSeq = Math.max(1, exists - recentCount + 1);
      const range = exists > 0 ? `${startSeq}:*` : '';

      const batch: Array<{
        seq: number;
        uid: number;
        envelope: any;
        headers: Map<string, string>;
      }> = [];

      if (range) {
        for await (const msg of client.fetch(range, {
          uid: true,
          envelope: true,
          headers: ['delivered-to', 'x-original-to'],
        })) {
          batch.push({
            seq: msg.seq,
            uid: msg.uid,
            envelope: msg.envelope,
            headers: msg.headers as any,
          });
        }
      }

      // newest first
      batch.sort((a, b) => b.seq - a.seq);

      for (const m of batch) {
        if (processedUids.has(m.uid)) continue;

        const recipients = collectRecipients(m.envelope);
        const deliveredTo = (m.headers?.get?.('delivered-to') || '').toString().toLowerCase();
        const xOriginalTo = (m.headers?.get?.('x-original-to') || '').toString().toLowerCase();

        const recipientMatches =
          recipients.includes(target) ||
          deliveredTo.includes(target) ||
          xOriginalTo.includes(target);
        if (!recipientMatches) {
          processedUids.add(m.uid);
          continue;
        }

        const subject = (m.envelope?.subject || '').toString();
        if (subjRegex && !subjRegex.test(subject)) {
          // subject filter enabled and didn't match
          processedUids.add(m.uid);
          continue;
        }

        // Download & parse body to find a confirmation link
        const { content } = await client.download(m.seq);
        const parsed = await simpleParser(content);
        const htmlOrText =
          (parsed.html && String(parsed.html)) ||
          (parsed.textAsHtml && String(parsed.textAsHtml)) ||
          (parsed.text && String(parsed.text)) ||
          '';

        try {
          const link = extractConfirmLink(htmlOrText);
          return link; // 🎯 found a real confirmation link
        } catch {
          // not a confirmation email; mark processed and continue
          processedUids.add(m.uid);
        }
      }

      // Auto-fallback to All Mail mid-way through the wait (Gmail labels/filters)
      if (
        !triedAllMail &&
        Date.now() + pollIntervalMs > deadline - timeoutMs / 2 &&
        box.path !== '[Gmail]/All Mail'
      ) {
        try {
          box = await client.mailboxOpen('[Gmail]/All Mail');
          // do not set triedAllMail yet; allow one switch back if desired
          triedAllMail = true;
          continue;
        } catch {
          triedAllMail = true; // if it fails, don’t keep trying
        }
      }

      await sleep(pollIntervalMs);
    }

    throw new Error(`Timed out waiting for a confirmation email to ${toEmail}`);
  } finally {
    try {
      await client.logout();
    } catch (err) {
      // ignore logout errors (connection may already be closed)
      void err;
    }
  }
}

/* Keep your existing extractConfirmLink, but broaden patterns a bit */
export function extractConfirmLink(htmlOrText: string) {
  // Explicit "Confirm account" button
  const a = htmlOrText.match(/<a[^>]+href="([^"]+)"[^>]*>\s*(Confirm|Verify)[^<]*<\/a>/i);
  if (a?.[1]) return a[1];

  // Links that look like confirmation/verify/activation
  const url = htmlOrText.match(
    /https?:\/\/[^\s"'<>]+?(confirm|verify|activation|validate|email)[^\s"'<>]*/i,
  );
  if (url?.[0]) return url[0];

  throw new Error('Confirmation link not found');
}

/* helpers */
function collectRecipients(env: any): string[] {
  const fields = ['to', 'cc', 'bcc', 'resentTo', 'resentCc'] as const;
  const list: string[] = [];
  for (const f of fields) {
    const arr = env?.[f] || [];
    for (const addr of arr) {
      const email = (addr.address || '').toString().toLowerCase();
      if (email) list.push(email);
    }
  }
  return list;
}
function sleep(ms: number) {
  return delay(ms);
}
function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
