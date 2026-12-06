# AppChat

**AppChat — Open-Source Instagram & TikTok DM Automation + 1:1 Agent Messaging Intelligence**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Next.js 16](https://img.shields.io/badge/Next.js-16-black?logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![MCP Tools](https://img.shields.io/badge/MCP_Tools-21-10B981)](./src/app/api/mcp/route.ts)

Self-hosted, local-first DM automation and 1:1 conversational intelligence for creators, indie hackers, and subscription mobile apps. Run Comment-to-DM funnels with built-in anti-ban guardrails, let AI agents read and reply to 1:1 DMs over MCP, and attribute real App Store / Play Store installs, trials, and MRR back to every Reel, TikTok, and keyword — with zero monthly SaaS tax.

**Stack:** Next.js 16 (App Router) · React Flow (`@xyflow/react`) · Tailwind CSS 4 · SQLite + Drizzle ORM · TypeScript

---

## Core Capabilities

### 1. Post-Context MCP Automation (Upcoming & Live Videos)
Feed an **upcoming ("coming up next")** or **already-live** Reel/TikTok's script, hook, or caption straight into AppChat's **21-tool MCP server** (`/api/mcp`) — your AI agent builds the entire context-aware DM funnel automatically:
- **`build_post_automation`**: Reads your video's `caption`, `hook`, `transcript`, and `topic`, auto-extracts the CTA keyword (e.g. `comment "START"` → `START`), generates context-aware rotating public replies + 2-step warm openers (or a multi-branch coaching/qualification funnel for `goal: "coaching_qualify"`), mints a tracked `/l/[code]` smart link, and saves `postContext` directly on the flow.
- **`bind_post_to_flow`**: Pre-arm an automation while a video is still `"upcoming"`, then bind the real `postId` + `postUrl` and activate it in 1 tool call the moment the post goes live.
- **Context-Aware 1:1 AI Replies**: `draft_reply` and BYOK OpenAI/Anthropic Smart Replies automatically inject the video's `postContext`, so follow-up 1:1 DMs know the exact Reel or TikTok the commenter just watched.
- **Full 1:1 Agent Intelligence**: Zero-dependency stdio bridge (`bin/appchat-mcp.mjs`) for Claude Desktop/CLI, Streamable HTTP MCP for Claude Code & Cursor, plus real-time outbound Agent Webhooks (`AGENT_WEBHOOK_URL`).

### 2. Dual-Mode Flow Builder (Simple + Canvas) & Anti-Ban DM Engine
Switch seamlessly between **Simple Mode** (ManyChat-style 3-step builder + live mobile preview for fast Comment → DM campaigns) and **Canvas Mode** (n8n-style drag-and-drop board with 7 node types, `Step N` badges, `Yes`/`No` branch labels, and 1-click Auto-Layout for multi-branch coaching & qualification funnels), plus an interactive Simulator (`/simulator`).

Built-in account safety and deliverability primitives:
- **Spintax message variation (`{Hey|Hi|Yo}`)** so outbound DMs never look copy-pasted.
- **2-step linkless warm openers** that ask a quick question before sending a link, lifting reply rates and keeping accounts out of spam filters.
- **Rotating public comment replies** to prevent platforms from flagging repetitive bot replies on Reels and posts.
- **Levenshtein fuzzy keyword triggers** so typos (`"gude"`, `"guid"`, `"lnk"`) still match.
- **Hard `STOP` opt-out guard** that immediately suppresses automated DMs for opted-out contacts.
- **Hourly & daily velocity caps + humanized jitter** to smooth out viral comment spikes naturally.
- **Auto-pause on human/agent 1:1 takeover** so flows never talk over a live conversation in `/inbox` (with Meta 24-hour messaging window tracking and multi-account support).

### 3. Mobile App Revenue Attribution
Most DM tools stop at *"DM sent."* AppChat closes the loop from social engagement to paid MRR (`/attribution`):
- **OS-aware Smart Deep Links (`/l/[code]`)** minted per commenter and per post, automatically routing iOS vs. Android vs. web fallback.
- **Native campaign parameters**: injects Apple `ct=` campaign tokens on `apps.apple.com`, standard UTMs (compatible with RevenueCat Funnels & Adapty FunnelFox), and deferred `fc_click` / `fc_flow` / `fc_post` params.
- **Native subscription webhooks (`/api/webhooks/mobile`)** for **Adapty**, **RevenueCat**, **Superwall**, and custom JSON payloads — auto-tagging contacts (`#app-installed`, `#trial-started`, `#paid-subscriber`) and tracking per-flow ROI and `$/DM`.

---

## Setup Guide

### Prerequisites
- **Node.js 20+** and **npm**
- *(Optional)* An Instagram Professional account + Meta Developer App for live Instagram webhooks
- *(Optional)* An approved TikTok Business Developer app for live TikTok webhooks
- *(Optional)* A tunnel (`cloudflared`, `ngrok`) or cloud host (Railway, Fly.io, VPS) to receive public HTTPS webhooks

### 1. Install & Run Locally

```bash
git clone https://github.com/flfang9/appchat.git
cd appchat
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). On first boot, SQLite (`./data/manychat.db`) auto-initializes a completely empty database with **zero mock or seed data**, ready for your first flow and real webhooks.

> **Local-first & private:** `./data/` and `.env.local` are gitignored so your contacts, message history, and API tokens stay strictly on your machine.

### 2. Configure Environment Variables (`.env.local`)

Copy `.env.example` to `.env.local` (or enter credentials directly in the `/settings` UI):

```bash
cp .env.example .env.local
```

| Variable | Purpose |
| --- | --- |
| `INSTAGRAM_ACCESS_TOKEN` | Instagram Professional token (`IGAA...` Instagram Login or `EA...` Meta Unified Login) |
| `INSTAGRAM_ACCOUNT_ID` | Instagram Business/Creator Account ID (or `me` to auto-detect on Test) |
| `INSTAGRAM_APP_SECRET` | Meta App Secret for `X-Hub-Signature-256` webhook HMAC verification |
| `INSTAGRAM_VERIFY_TOKEN` | Webhook verification token (defaults to `appchat-verify-token`) |
| `TIKTOK_ACCESS_TOKEN` | TikTok Business Messaging API access token |
| `TIKTOK_BUSINESS_ID` | TikTok Business Account ID |
| `TIKTOK_CLIENT_SECRET` | TikTok client secret for webhook signature verification |
| `AGENT_WEBHOOK_URL` | Optional URL receiving real-time `POST` events on inbound 1:1 DMs & comments |
| `OPENAI_API_KEY` | Optional BYOK key for AI Smart Reply & `draft_reply` |
| `ANTHROPIC_API_KEY` | Optional BYOK key for AI Smart Reply & `draft_reply` |

### 3. Connect Instagram (Meta Graph API)
1. Expose your local server over HTTPS (e.g. `cloudflared tunnel --url http://localhost:3000`) or deploy to Railway, Fly.io, or a VPS.
2. In [Meta for Developers](https://developers.facebook.com/apps/), create an app with the **Manage messaging & content on Instagram** use case.
3. Under **Instagram API setup**:
   - **Callback URL:** `https://<your-domain>/api/webhooks/instagram`
   - **Verify Token:** `appchat-verify-token` (or your custom `INSTAGRAM_VERIFY_TOKEN`)
   - Subscribe to the `messages` and `comments` webhook fields
   - Generate an access token for your Instagram Professional account
4. Open `/settings`, paste your credentials, and click **Test Connection**.

### 4. Connect TikTok (Optional)
TikTok restricts Comment-to-DM and Business Messaging APIs to approved **TikTok Business Developer** apps connected to a **TikTok Business Account**.
1. Set your TikTok webhook URL to `https://<your-domain>/api/webhooks/tiktok`.
2. Add `TIKTOK_ACCESS_TOKEN`, `TIKTOK_BUSINESS_ID`, and `TIKTOK_CLIENT_SECRET` in `/settings` or `.env.local`.

### 5. Connect Mobile Revenue Webhooks (Adapty / RevenueCat / Superwall)
Point your subscription webhook destination to:

```text
POST https://<your-domain>/api/webhooks/mobile
```

In your iOS/Android app, forward the `fc_click`, `fc_flow`, and `fc_post` query params from `/l/[code]` deep links to your attribution SDK (e.g. `$appchat_click` / `fc_click` in RevenueCat, Adapty `custom_attributes`, or Superwall `userAttributes`). AppChat automatically attributes installs, trials, and purchases back to the originating contact, flow, and post.

### 6. Connect AI Agents (MCP)

#### Claude Code / Cursor (Streamable HTTP)
Add to your `.mcp.json` or Cursor MCP settings:

```json
{
  "mcpServers": {
    "appchat": {
      "url": "http://localhost:3000/api/mcp"
    }
  }
}
```

#### Claude Desktop / Local Agents (Stdio Bridge)
Uses the bundled zero-dependency Node bridge at `bin/appchat-mcp.mjs`:

```json
{
  "mcpServers": {
    "appchat": {
      "command": "node",
      "args": ["/absolute/path/to/appchat/bin/appchat-mcp.mjs"],
      "env": {
        "APPCHAT_URL": "http://localhost:3000"
      }
    }
  }
}
```

---

## How to Use AppChat

1. **Build an Automation from an Upcoming or Live Video via MCP (Recommended #1 Workflow):**
   - Give Claude Code, Cursor, or your agent your next video's caption, hook, or transcript before you even hit publish:
     > *"Prep the DM automation for my upcoming Reel about learning Japanese in 10 min/day — CTA is comment START, link to our iOS/Android app."*
   - Your agent calls **`build_post_automation`** (`postStatus: "upcoming"`), auto-extracting `START`, writing context-aware Spintax replies + a 2-step warm opener, and arming the flow.
   - The moment the Reel goes live, tell your agent the post ID/URL — it calls **`bind_post_to_flow`** to lock the automation onto that exact post and activate it. Follow-up 1:1 replies via **`draft_reply`** or AI Smart Reply automatically inherit the video's full context.

2. **Create or Edit Campaigns Visually (`/flows`):**
   - Use **Simple Mode** (3-step linear form + live mobile preview) for 30-second Comment → DM Link setups, or toggle to **Canvas Mode** for multi-branch coaching/qualification funnels.
   - Start from 1-click starter templates (**Comment → App Link**, **High-Ticket Sales / Coaching Funnel**, or **Blank Flow**) and test safely in the **Simulator (`/simulator`)**.

3. **Configure Anti-Ban Guardrails (`/settings`):**
   - Set **hourly and daily DM velocity caps**, **humanized jitter delays**, and per-contact cooldowns.
   - AppChat automatically enforces the hard **`STOP` opt-out guard** and **auto-pauses automation** on any thread where a human or AI agent takes over 1:1.

4. **Manage Live 1:1 Conversations & Agent Intelligence (`/inbox` + 21 MCP Tools):**
   - View all Instagram and TikTok threads with Meta's 24-hour messaging window countdown, contact tags, custom fields, and attributed revenue.
   - Let your agents triage DMs, draft replies, run recursive self-improvement loops (`get_learning_report` → `save_playbook_win` → `optimize_flow`), and pull per-Reel MRR across all 21 MCP tools:

| Category | Tools |
| --- | --- |
| **1:1 Messaging Intelligence & Replies** | `list_conversations`, `get_thread`, `search_messages`, `get_conversation_insights`, `send_dm`, `draft_reply`, `update_contact` |
| **Anti-Ban Safety & Human/Agent Takeover** | `get_safety_status`, `set_safety_policy`, `pause_contact_automation` |
| **Campaigns, Post Context & Attribution** | `list_flows`, `create_campaign`, `build_post_automation`, `bind_post_to_flow`, `get_revenue`, `top_posts`, `export_contacts`, `simulate_inbound` |
| **Recursive Self-Improvement & Playbook Memory** | `get_learning_report`, `save_playbook_win`, `optimize_flow` |

---

## Scripts

```bash
npm run dev     # Start local development server
npm run build   # Production build + strict TypeScript check
npm run lint    # ESLint audit
npm test        # Unit tests (flow engine, anti-ban safety, attribution & intelligence)
```

---

## Contributing

Contributions, bug reports, and new flow node or webhook adapters are welcome!

1. Fork the repository and create a feature branch (`git checkout -b feat/my-feature`).
2. Run `npm run lint`, `npm test`, and `npm run build` to verify everything passes cleanly.
3. Open a Pull Request describing your changes and test coverage.

---

## Disclaimers

- **Independent Project:** AppChat is an independent open-source project and is **not affiliated with, endorsed by, or sponsored by** Meta Platforms, Instagram, TikTok, ManyChat, Adapty, RevenueCat, or Superwall. All product names, trademarks, and registered trademarks are the property of their respective owners.
- **Platform Compliance:** You are solely responsible for ensuring your use of AppChat complies with the [Meta Platform Terms](https://developers.facebook.com/terms/), Instagram and TikTok messaging & automation policies, anti-spam laws, and applicable data privacy regulations (such as GDPR and CCPA). Rate limits, Spintax, and warm-opener patterns reduce spam signals but cannot guarantee against platform restrictions if misused.
- **No Warranty:** This software is provided **"as is"**, without warranty of any kind, express or implied. See the [MIT License](./LICENSE) for full terms.

---

## License

Released under the [MIT License](./LICENSE).
