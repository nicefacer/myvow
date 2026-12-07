# Chatwoot: the Myvow Help Center support desk

The Myvow Help Center lives at **myvow.online/help** (`src/app/(main)/help`).
Its articles answer most questions; everything it cannot answer reaches a
person through **Chatwoot**, the open-source (MIT) customer-support platform,
which MyVow hosts itself. One Chatwoot inbox per channel, one place for agents
to answer all of them:

| Channel | Chatwoot inbox type | How a person reaches it |
| --- | --- | --- |
| Live chat | Website | The chat bubble on /help, and **Start live chat** on /help/contact and the dashboard Support pages |
| Email | Email (IMAP + SMTP) | Writing to support@myvow.online |
| WhatsApp | WhatsApp (Cloud API) | The WhatsApp link on /help/contact |
| Telegram | Telegram | The Telegram link on /help/contact |
| Tickets | API ("Help Center Tickets") | The ticket form on /help/contact, for visitors who are not signed in |

Signed-in members keep using the in-app ticket queue (**Support** in each
dashboard, `src/app/api/support/tickets`), where staff see the member's plan
and the claim a dispute concerns. That queue is unchanged.

Nothing appears on the site until it is configured: a channel whose settings
are missing is simply not shown (`src/lib/chatwoot/config.ts`). MyVow never
prints a number or a handle nobody set.

---

## 1. Run Chatwoot

Needs a server with Docker, at least 4 GB RAM, and a DNS name such as
`chat.myvow.online` pointing at it.

```bash
cp deploy/chatwoot/chatwoot.env.example deploy/chatwoot/chatwoot.env
```

Edit `chatwoot.env`: set `SECRET_KEY_BASE` (`openssl rand -hex 64`), the
Postgres and Redis passwords, and the SMTP settings. Then export the same two
passwords for the compose file, prepare the database and start it:

```bash
export POSTGRES_PASSWORD=... REDIS_PASSWORD=...
```

```bash
docker compose -f deploy/chatwoot/docker-compose.yml run --rm rails bundle exec rails db:chatwoot_prepare
```

```bash
docker compose -f deploy/chatwoot/docker-compose.yml up -d
```

Chatwoot listens on `127.0.0.1:3100`. Put your TLS reverse proxy (nginx,
Caddy) in front of it as `https://chat.myvow.online`, and make sure the proxy
passes WebSocket upgrades on `/cable` -- live chat updates run over it.

Open `https://chat.myvow.online`, create the first administrator, and name the
account **MyVow**. Pin `CHATWOOT_VERSION` to the release you tested before
relying on it.

## 2. Create the inboxes

All under **Settings > Inboxes > Add Inbox** in Chatwoot.

### Website (live chat)

1. Choose **Website**. Name: `MyVow Website`. Domain: `myvow.online`.
2. Widget colour `#5f2b45`, welcome heading "MyVow Support", tagline "We
   usually reply within a few hours when we are online".
3. Add the agents who answer chat.
4. Open the inbox's **Configuration** tab and copy the **website token** (the
   value of `websiteToken` in the snippet). Do **not** paste the snippet into
   the site; MyVow loads the widget itself, only for people allowed to chat.
5. In the same tab, copy the **HMAC token** and switch on **Enforce user
   identity validation**. MyVow signs each member's id on the server
   (`src/lib/chatwoot/identity.ts`), so nobody can open another member's chat.
6. **Settings** tab: switch on business hours with your real hours and an
   out-of-office message, and turn off the pre-chat form (members are already
   identified). Turn on **CSAT** if you want a rating at the end.

### Email

1. Choose **Email > Other providers**. Name: `support@myvow.online`.
2. Under **IMAP**, enter the mailbox's IMAP host, port 993, the address and an
   app password. Under **SMTP**, the matching SMTP settings. Chatwoot then
   fetches new mail every minute and sends replies from the same address, so
   threads stay intact in the customer's mail app.
3. Add the agents.

### WhatsApp

1. In Meta Business Suite, create a WhatsApp Business app, verify the business
   and add the support phone number (it must not already be a personal
   WhatsApp number).
2. In Chatwoot choose **WhatsApp > WhatsApp Cloud**. Enter the **phone number**,
   **Phone number ID**, **Business account ID** and a permanent **System user
   access token** from Meta.
3. Chatwoot shows a **webhook URL** and **verify token**. In the Meta app,
   **WhatsApp > Configuration > Webhook**, paste both and subscribe to
   `messages`.
4. Create and get approved at least one message template (for example a
   "We have replied to your message" template). WhatsApp only allows free-form
   replies within 24 hours of the customer's last message; after that an agent
   must send a template first. The Help Center article says so.

### Telegram

1. In Telegram, talk to **@BotFather**, send `/newbot`, name it "MyVow Support"
   and give it a username ending in `bot`, e.g. `MyVowSupportBot`.
2. Copy the bot token BotFather returns.
3. In Chatwoot choose **Telegram** and paste the token. Chatwoot registers its
   own webhook with Telegram.
4. Optional: in BotFather, `/setdescription` and `/setuserpic` so the bot looks
   like MyVow.

### API inbox: Help Center Tickets

1. Choose **API**. Name: `Help Center Tickets`.
2. Webhook URL:

   ```
   https://myvow.online/api/help/chatwoot-webhook?token=<CHATWOOT_WEBHOOK_TOKEN>
   ```

   using a long random token (`openssl rand -hex 32`). When an agent replies,
   Chatwoot posts the reply there and MyVow emails it to the visitor from
   support@myvow.online (`src/lib/chatwoot/webhook.ts`). Private notes are never
   sent. If the visitor answers that email, the answer arrives in the Email
   inbox with the ticket number in the subject.
3. Copy the inbox's **Inbox identifier**.

## 3. Configure MyVow

Set these on the MyVow app (`/etc/myvow/production.env` and the staging file).
None is required; each one switches on its channel.

| Variable | Value | Switches on |
| --- | --- | --- |
| `CHATWOOT_BASE_URL` | `https://chat.myvow.online` | Everything Chatwoot; also adds this origin to the CSP for frames, images and its websocket |
| `CHATWOOT_WEBSITE_TOKEN` | Website inbox token | Live chat |
| `CHATWOOT_WEBSITE_HMAC_TOKEN` | Website inbox HMAC token | Identity validation for signed-in members (server only) |
| `CHATWOOT_LIVE_CHAT_AUDIENCE` | `paid` (default) or `everyone` | Who may chat. `paid` follows the plan matrix (`support.livechat`: Covenant Stander and Miracle Mirror). `everyone` adds free members and visitors |
| `CHATWOOT_TICKET_INBOX_IDENTIFIER` | API inbox identifier | The ticket form on /help/contact |
| `CHATWOOT_WEBHOOK_TOKEN` | The token in the API inbox webhook URL (24+ characters) | Emailing agent replies to ticket senders |
| `CHATWOOT_ACCOUNT_ID` | The number in your Chatwoot URL, `/app/accounts/<id>/` | Optional: labelling tickets by category |
| `CHATWOOT_API_ACCESS_TOKEN` | An agent's access token (Profile settings) | Optional, with the account id |
| `SUPPORT_EMAIL` | Defaults to `support@myvow.online` | The email channel shown on /help/contact |
| `SUPPORT_WHATSAPP_NUMBER` | E.164, e.g. `+15304471922` | The WhatsApp channel |
| `SUPPORT_TELEGRAM_USERNAME` | e.g. `MyVowSupportBot` | The Telegram channel |

Restart the app. Then check:

1. `https://myvow.online/help/contact` lists every channel you configured.
2. Signed in on a Covenant Stander test account, **Start live chat** opens the
   widget; the conversation appears in the Website inbox with the member's
   name, email and plan, and a verified-identity tick.
3. Signed out, the ticket form creates a conversation in Help Center Tickets
   labelled `help-center-ticket`; replying to it sends an email to the address
   on the ticket.
4. A WhatsApp message and a Telegram message to the bot each arrive in their
   inbox, and a reply reaches the phone.

## 4. Run the desk

- **Agents and teams.** Invite each staff member under **Settings > Agents**.
  Create teams (for example *Billing*, *Coaching*, *Technical*, *Churches*)
  and assign inboxes.
- **Labels.** Create labels matching the ticket categories, which MyVow sends as
  lowercase slugs: `account-and-sign-in`, `billing-and-plans`, `chatrestore`,
  `coaching-and-bookings`, `courses`, `orders-refunds-and-claims`,
  `community-and-groups`, `churches`, `privacy-and-data`, `something-else`,
  plus `help-center-ticket`.
- **Automation.** Under **Settings > Automation**, assign conversations with a
  label to the matching team, and raise priority for conversations whose
  `plan` custom attribute is `Miracle Mirror` or `Covenant Stander`.
- **Canned responses.** Add answers that link to Help Center articles, e.g.
  `/reset` -> "You can reset your password here: https://myvow.online/help/account-and-security/reset-your-password".
- **Help Center links.** Every article URL is `https://myvow.online/help/<topic>/<article>`;
  the topics and articles are listed in `src/lib/help/content`.

### Safety, in every channel

MyVow support is not an emergency service. If anyone says they are in danger,
the agent gives 911, 988 and the National Domestic Violence Hotline
(1-800-799-7233) at once and escalates to the pastoral team, without waiting
for assignment. Create a canned response `/crisis` with exactly those numbers.

### Privacy

Chatwoot holds conversations that can be sensitive. Keep it on MyVow's own
infrastructure, restrict agent accounts to staff, back up the Postgres volume
and `chatwoot_storage` together, and include Chatwoot in data-export and
deletion requests (search the contact by email). Agents are not counsellors;
the Help Center asks members not to share details of their marriage in support
channels.

## Code map

| File | What it does |
| --- | --- |
| `src/lib/chatwoot/config.ts` | Reads and validates every setting above; lists the channels to show |
| `src/lib/chatwoot/live-chat.ts` | Decides who may chat and what the widget is told about them |
| `src/lib/chatwoot/identity.ts` | The HMAC for identity validation |
| `src/lib/chatwoot/tickets.ts` | Files a Help Center ticket through Chatwoot's public client API |
| `src/lib/chatwoot/webhook.ts` | Turns an agent reply on the API inbox into an email |
| `src/app/api/support/live-chat/route.ts` | Tells the browser whether this viewer may chat |
| `src/app/api/help/ticket/route.ts` | The ticket form endpoint (rate limit, honeypot, captcha) |
| `src/app/api/help/chatwoot-webhook/route.ts` | The API inbox's webhook |
| `src/components/help/LiveChat.tsx` | Loads the widget on demand, identifies the member, resets it on account switch |
| `src/middleware.ts` | Adds the Chatwoot origin to the CSP when configured; shares `/help` across subdomains |
| `src/lib/help/` | The Help Center articles and search |
