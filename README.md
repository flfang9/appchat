# AppChat

**Open-source Instagram & TikTok DM automation + mobile app revenue attribution.**

Built for indie & subscription mobile app founders who want ManyChat-grade Comment-to-DM flows *and* real visibility into which Reels, TikToks, and keywords actually drive installs, trials, and paid subscriptions — without paying $45+/mo for basic automation.

**Stack:** Next.js 16 (App Router) · React Flow (`@xyflow/react`) · Tailwind CSS 4 · SQLite + Drizzle ORM · TypeScript

---

## Why AppChat?

Most DM automation tools stop at *"DM sent."* AppChat connects the full loop for mobile apps:

- **Visual Flow Builder (`/flows`)**: Drag-and-drop canvas with 7 node types (`Trigger`, `Message`, `Condition`, `A/B Split`, `AI Smart Reply`, `Action`, `Delay`), 1-click Auto-Layout, `⌘S` save, live per-node conversion stats, and an interactive Instagram/TikTok Simulator.
- **Comment → DM → App Store → MRR Attribution (`/attribution`)**:
  - Auto-mints per-commenter, per-post **Smart Deep Links (`/l/[code]`)** that detect iOS vs Android.
  - Injects standard UTMs (compatible with **RevenueCat Funnels** & **Adapty FunnelFox**), Apple `ct` campaign tokens on `apps.apple.com`, and deferred `fc_click` / `fc_flow` / `fc_post` params.
  - Ingests real `install`, `trial_started`, and `purchase` webhooks from **Adapty**, **RevenueCat**, **Superwall**, or custom backends at `/api/webhooks/mobile`, auto-tagging contacts (`#app-installed`, `#trial-started`, `#paid-subscriber`) and tracking per-flow ROI & `$/DM`.
- **Built-in MCP Server (`/api/mcp`)**: JSON-RPC 2.0 Streamable HTTP MCP server for **Claude Code** and **Cursor** exposing `create_campaign`, `get_revenue`, `top_posts`, and `export_contacts`.
- **Anti-Shadowban & Growth Primitives**:
  - Rotating public comment replies (randomly cycles variants so Instagram never flags repetitive bot comments)
  - Typo-tolerant Levenshtein fuzzy keyword matching (`"gude"`, `"guid"`, `"lnk"`)
  - Per-contact anti-spam cooldowns (`1h`, `12h`, `24h`)
  - Free outbound HTTP webhooks (`POST` JSON to Slack, Discord, n8n, or Zapier)
  - Multi-account Instagram support + Meta 24-hour messaging window countdown in Live Chat (`/inbox`)

---

## Quick Start

```bash
git clone https://github.com/flfang9/flowchat.git
cd flowchat
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). On first boot, SQLite (`./data/manychat.db`) auto-initializes a clean database with zero mock data, ready for your first automation and real Instagram/TikTok webhooks.

> **Privacy note:** `./data/` and `.env.local` are gitignored so your local database, contacts, and API tokens stay strictly on your machine.

---

## Scripts

```bash
npm run dev     # Start local dev server
npm run build   # Production build + strict TypeScript check
npm run lint    # ESLint audit
npm test        # Unit tests (flow engine, fuzzy rules, attribution & HMAC)
```

---

## Connecting Real Instagram

1. Expose your local server over HTTPS (e.g. `cloudflared tunnel --url http://localhost:3000`) or deploy to Railway, Fly.io, or a VPS.
2. In [Meta for Developers](https://developers.facebook.com/apps/), create an app with the **Manage messaging & content on Instagram** use case.
3. Under **Instagram API setup**:
   - **Callback URL:** `https://<your-domain>/api/webhooks/instagram`
   - **Verify Token:** `flowchat-verify-token` (or any custom token set in `/settings`)
   - Subscribe to `messages` and `comments`
   - Generate an access token for your Instagram Professional account (supports both **Instagram Login `IGAA...`** and **Meta Unified Login `EA...`** tokens)
4. Open `/settings` (or copy `.env.example` to `.env.local`), add your account, and click **Test Connection**.

## Connecting TikTok

TikTok restricts Comment-to-DM and Business Messaging APIs to approved **TikTok Business Developer** apps connected to a **TikTok Business Account**.
1. Set your TikTok webhook URL to `https://<your-domain>/api/webhooks/tiktok`.
2. Add `TIKTOK_ACCESS_TOKEN`, `TIKTOK_BUSINESS_ID`, and `TIKTOK_CLIENT_SECRET` in `/settings` or `.env.local`.

## Connecting Adapty / RevenueCat / Superwall

Point your subscription webhook to:
```
POST https://<your-domain>/api/webhooks/mobile
```
AppChat natively parses Adapty, RevenueCat, Superwall, and custom JSON payloads and attributes installs, trials, and revenue back to the exact commenter, flow, and post.

## 1:1 Messaging Intelligence for AI Agents (MCP + Webhooks)

AppChat ships with a **12-tool MCP server** (`/api/mcp`), a zero-dependency **stdio bridge** (`bin/appchat-mcp.mjs`), and **real-time outbound Agent Webhooks** (`AGENT_WEBHOOK_URL` or `/settings`) so AI agents can read, search, analyze, tag, and reply to 1:1 Instagram & TikTok DMs with full revenue context.

### Connect via Streamable HTTP MCP (Claude Code / Cursor)
```json
{
  "mcpServers": {
    "appchat": {
      "url": "http://localhost:3000/api/mcp"
    }
  }
}
```

### Or via Stdio Bridge (Claude Desktop / Local Agents)
```json
{
  "mcpServers": {
    "appchat": {
      "command": "node",
      "args": ["/path/to/flowchat/bin/appchat-mcp.mjs"],
      "env": { "APPCHAT_URL": "http://localhost:3000" }
    }
  }
}
```

### All 16 MCP Tools
- **1:1 Messaging Intelligence & Dynamic Replies:** `list_conversations`, `get_thread`, `search_messages`, `get_conversation_insights`, `send_dm`, `draft_reply`, `update_contact`
- **Anti-Ban Safety & Human/Agent Takeover:** `get_safety_status`, `set_safety_policy`, `pause_contact_automation`
- **Campaigns & Revenue Attribution:** `list_flows`, `create_campaign` (2-step warm opener + Spintax), `get_revenue`, `top_posts`, `export_contacts`, `simulate_inbound`

---

## License

[MIT](./LICENSE)
