# AppChat

**AppChat — Open-Source Instagram & TikTok DM Automation + 1:1 Agent Messaging Intelligence**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Next.js 16](https://img.shields.io/badge/Next.js-16-black?logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![MCP Tools](https://img.shields.io/badge/MCP_Tools-16-10B981)](./src/app/api/mcp/route.ts)

Self-hosted, local-first DM automation and 1:1 conversational intelligence for creators, indie hackers, and subscription mobile apps. Run ManyChat-grade Comment-to-DM funnels, let AI agents read and reply to 1:1 DMs over MCP, and attribute real App Store / Play Store installs, trials, and MRR back to every Reel, TikTok, and keyword — with zero monthly SaaS tax.

**Stack:** Next.js 16 (App Router) · React Flow (`@xyflow/react`) · Tailwind CSS 4 · SQLite + Drizzle ORM · TypeScript

---

## Core Capabilities

### 1. Visual Flow Builder & Anti-Ban DM Engine
Design and test automations on a drag-and-drop canvas (`/flows`) with 7 node types (`Trigger`, `Message`, `Condition`, `A/B Split`, `AI Smart Reply`, `Action`, `Delay`), 1-click Auto-Layout, live per-node conversion stats, and a built-in Instagram/TikTok Simulator (`/simulator`).

Built-in account safety and deliverability primitives:
- **Spintax message variation (`{Hey|Hi|Yo}`)** so outbound DMs never look copy-pasted.
- **2-step warm openers** that ask a quick question before dropping a link, boosting reply rates and keeping accounts out of spam filters.
- **Rotating public comment replies** to prevent Meta from flagging repetitive bot replies on Reels and posts.
- **Levenshtein fuzzy keyword triggers** so typos (`"gude"`, `"guid"`, `"lnk"`) still convert.
- **Hard `STOP` opt-out guard** that immediately suppresses automated DMs for opted-out contacts.
- **Hourly & daily velocity caps + humanized jitter** to throttle bursty viral spikes naturally.
- **Auto-pause on human/agent 1:1 takeover** so flows never talk over a live conversation in `/inbox` (with Meta 24-hour messaging window tracking and multi-account support).

### 2. 1:1 Messaging Intelligence for AI Agents
Give Claude Code, Cursor, Claude Desktop, or custom autonomous agents full read/write access to your 1:1 Instagram & TikTok inbox:
- **16-tool Streamable HTTP MCP Server (`/api/mcp`)** implementing JSON-RPC 2.0.
- **Zero-dependency stdio bridge (`bin/appchat-mcp.mjs`)** for local desktop/CLI MCP clients.
- **Real-time outbound Agent Webhooks (`AGENT_WEBHOOK_URL`)** pushing inbound DMs, comments, and thread context to your agent backend as they arrive.
- **BYOK OpenAI / Anthropic dynamic replies** (`OPENAI_API_KEY` or `ANTHROPIC_API_KEY`) for context-aware 1:1 AI replies and drafts, with automatic fallback to Spintax templates when keys are unset.

### 3. Mobile App Revenue Attribution
Most DM tools stop at *"DM sent."* AppChat closes the loop from social engagement to paid MRR (`/attribution`):
- **OS-aware Smart Deep Links (`/l/[code]`)** minted per commenter and per post, automatically routing iOS vs. Android vs. web fallback.
- **Native campaign parameters**: injects Apple `ct=` campaign tokens on `apps.apple.com`, standard UTMs (compatible with RevenueCat Funnels & Adapty FunnelFox), and deferred `fc_click` / `fc_flow` / `fc_post` params.
- **Native subscription webhooks (`/api/webhooks/mobile`)** for **Adapty**, **RevenueCat**, **Superwall**, and custom JSON payloads — auto-tagging contacts (`#app-installed`, `#trial-started`, `#paid-subscriber`) and calculating per-flow ROI and `$/DM`.

---

## Quick Start

```bash
git clone https://github.com/flfang9/flowchat.git
cd flowchat
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). On first boot, SQLite (`./data/manychat.db`) auto-initializes a clean database with zero mock data, ready for your first flow or webhook.

> **Local-first & private:** `./data/` and `.env.local` are gitignored so your contacts, message history, and API tokens stay strictly on your machine.

### Scripts

```bash
npm run dev     # Start local development server
npm run build   # Production build + strict TypeScript check
npm run lint    # ESLint audit
npm test        # Unit tests (flow engine, anti-ban safety, attribution & intelligence)
```

---

## Connecting AI Agents (MCP + Webhooks)

### Claude Code / Cursor (Streamable HTTP)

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

### Claude Desktop / Local Agents (Stdio Bridge)

Uses the bundled zero-dependency Node bridge at `bin/appchat-mcp.mjs`:

```json
{
  "mcpServers": {
    "appchat": {
      "command": "node",
      "args": ["/absolute/path/to/flowchat/bin/appchat-mcp.mjs"],
      "env": {
        "APPCHAT_URL": "http://localhost:3000"
      }
    }
  }
}
```

### All 16 MCP Tools

| Category | Tools |
| --- | --- |
| **1:1 Messaging Intelligence & Replies** | `list_conversations`, `get_thread`, `search_messages`, `get_conversation_insights`, `send_dm`, `draft_reply`, `update_contact` |
| **Anti-Ban Safety & Human/Agent Takeover** | `get_safety_status`, `set_safety_policy`, `pause_contact_automation` |
| **Campaigns, Attribution & Simulation** | `list_flows`, `create_campaign`, `get_revenue`, `top_posts`, `export_contacts`, `simulate_inbound` |

### Real-Time Outbound Agent Webhooks

Set `AGENT_WEBHOOK_URL` in `.env.local` (or configure it in `/settings`) to receive real-time HTTP `POST` events whenever a new 1:1 DM or comment arrives.

---

## Webhook & Platform Setup

Copy `.env.example` to `.env.local` (or configure credentials directly in `/settings`).

### Instagram (Meta Graph API)
1. Expose your local server over HTTPS (e.g. `cloudflared tunnel --url http://localhost:3000`) or deploy to Railway, Fly.io, or a VPS.
2. In [Meta for Developers](https://developers.facebook.com/apps/), create an app with the **Manage messaging & content on Instagram** use case.
3. Under **Instagram API setup**:
   - **Callback URL:** `https://<your-domain>/api/webhooks/instagram`
   - **Verify Token:** `flowchat-verify-token` (or your custom `INSTAGRAM_VERIFY_TOKEN`)
   - Subscribe to `messages` and `comments`
   - Generate an access token for your Instagram Professional account (supports both **Instagram Login `IGAA...`** and **Meta Unified Login `EA...`** tokens)
4. Add your credentials in `/settings` (or `.env.local`) and click **Test Connection**.

### TikTok (Business Messaging API)
TikTok restricts Comment-to-DM and Business Messaging APIs to approved **TikTok Business Developer** apps connected to a **TikTok Business Account**.
1. Set your TikTok webhook URL to `https://<your-domain>/api/webhooks/tiktok`.
2. Add `TIKTOK_ACCESS_TOKEN`, `TIKTOK_BUSINESS_ID`, and `TIKTOK_CLIENT_SECRET` in `/settings` or `.env.local`.

### Mobile Revenue Webhooks (Adapty / RevenueCat / Superwall)
Point your subscription webhook destination to:

```text
POST https://<your-domain>/api/webhooks/mobile
```

AppChat automatically parses Adapty, RevenueCat, Superwall, and custom JSON payloads and attributes installs, trials, and purchases back to the originating contact, flow, and post.

---

## Contributing

Contributions, bug reports, and new flow node or webhook adapters are welcome!

1. Fork the repository and create a feature branch (`git checkout -b feat/my-feature`).
2. Run `npm run lint`, `npm test`, and `npm run build` to verify your changes pass cleanly.
3. Open a Pull Request describing the motivation and test coverage.

---

## License

Released under the [MIT License](./LICENSE).
