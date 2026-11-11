# Email: Mailtrap

All MyVow and ChatRestore mail goes through one function, `sendEmail` in
`src/lib/email.ts`. When `MAILTRAP_API_TOKEN` is set it sends through the
official Mailtrap SDK (`mailtrap` on npm, Node 22+); otherwise it falls back to
SMTP as before. Configuration lives in `src/lib/mailtrap.ts`.

| Mail | Stream | Where it is sent from |
|---|---|---|
| Sign-in and step-up codes, verification, password reset, receipts, notifications | Transactional | `sendEmail` and the helpers beside it |
| Member announcements (`notify` category `announcements`) | **Bulk** | `sendNotificationEmail` |
| Newsletter confirmation (double opt-in) | Transactional | `sendNewsletterConfirmationEmail` |
| Newsletter campaigns | Bulk | Mailtrap → Email Campaigns, to the newsletter list |

Mailtrap requires the bulk stream for anything marketing or promotional, and
adds the unsubscribe header and footer there automatically.

## Environment

| Variable | Required | What to put there |
|---|---|---|
| `MAILTRAP_API_TOKEN` | yes | Mailtrap → Settings → API Tokens. A token with sending access to your domain (and Contacts access, for the newsletter). Secret. |
| `EMAIL_FROM` | yes | `MyVow <hello@your-domain>` — the domain must show **Verified** under Sending Domains. |
| `MARKETING_EMAIL_FROM` | no | Sender for the bulk stream, e.g. `MyVow News <news@your-domain>`. Defaults to `EMAIL_FROM`. |
| `MAILTRAP_ACCOUNT_ID` | for the newsletter | The number in your Mailtrap URLs: `mailtrap.io/accounts/<this>/...`. |
| `MAILTRAP_NEWSLETTER_LIST_ID` | for the newsletter | Email Marketing → Contacts → Lists → create "MyVow updates", then use its numeric id. |
| `MAILTRAP_USE_SANDBOX` | no | `true` to send everything to a Mailtrap test inbox instead of real people. |
| `MAILTRAP_INBOX_ID` | with sandbox | The test inbox id. Required when `MAILTRAP_USE_SANDBOX=true`. |

The public contact form also needs `MYVOW_CONTACT_TO` (where inquiries go), as
before.

## Check it

```bash
npm run mail:check -- you@your-domain
```

Sends one real verification-code email through the production path and reports
which settings are present (never their values). Every message Mailtrap
accepted, and what happened to it next, is at
https://mailtrap.io/sending/email_logs.

Until your domain is verified, Mailtrap's demo domain can send only to the
address the Mailtrap account was registered with.

## The subscribe form

The footer's "Stay Connected" form posts to `/api/newsletter/subscribe`, which
sends a confirmation email. The address joins the Mailtrap list only when its
owner clicks **Yes, subscribe me** on `/newsletter/confirm`. Both routes are
rate-limited, the form has a honeypot, and the response never reveals whether an
address is already subscribed. Unsubscribes are handled by Mailtrap.
