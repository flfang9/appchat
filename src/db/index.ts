import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";
import { STARTER_FLOWS, STARTER_CONTACTS, STARTER_MESSAGES } from "./seed";

const dataDir = path.join(process.cwd(), "data");
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, "manychat.db");

const globalForDb = globalThis as unknown as {
  __sqlite?: Database.Database;
  __dbInitialized?: boolean;
};

const sqlite = globalForDb.__sqlite ?? new Database(dbPath);
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("busy_timeout = 5000");
globalForDb.__sqlite = sqlite;

export const db = drizzle(sqlite, { schema });

function initializeDatabase() {
  if (globalForDb.__dbInitialized) return;

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS flows (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      channel TEXT NOT NULL DEFAULT 'instagram',
      status TEXT NOT NULL DEFAULT 'active',
      nodes_json TEXT NOT NULL,
      edges_json TEXT NOT NULL,
      trigger_count INTEGER NOT NULL DEFAULT 0,
      completed_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY,
      external_id TEXT,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL DEFAULT '',
      username TEXT NOT NULL,
      avatar_color TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'instagram',
      tags_json TEXT NOT NULL DEFAULT '[]',
      custom_fields_json TEXT NOT NULL DEFAULT '{}',
      subscribed INTEGER NOT NULL DEFAULT 1,
      last_active_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      contact_id TEXT NOT NULL,
      flow_id TEXT,
      sender TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'instagram',
      event_type TEXT NOT NULL DEFAULT 'dm',
      content TEXT NOT NULL,
      buttons_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS execution_logs (
      id TEXT PRIMARY KEY,
      flow_id TEXT NOT NULL,
      contact_id TEXT NOT NULL,
      trigger_type TEXT NOT NULL,
      trigger_text TEXT NOT NULL,
      nodes_executed_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webhook_events (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      sender_id TEXT,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'processed',
      error TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ig_accounts (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      access_token TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'connected',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS smart_links (
      code TEXT PRIMARY KEY,
      flow_id TEXT,
      post_id TEXT,
      contact_id TEXT,
      label TEXT NOT NULL DEFAULT 'App Download',
      ios_url TEXT NOT NULL,
      android_url TEXT NOT NULL DEFAULT '',
      fallback_url TEXT NOT NULL,
      clicks INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS attribution_events (
      id TEXT PRIMARY KEY,
      click_code TEXT,
      flow_id TEXT,
      post_id TEXT,
      contact_id TEXT,
      provider TEXT NOT NULL DEFAULT 'flowchat',
      event_type TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'ios',
      revenue_cents INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'USD',
      product_id TEXT,
      created_at TEXT NOT NULL
    );
  `);

  // Safe, concurrency-tolerant column migrations for existing local SQLite databases
  const ensureColumn = (table: string, col: string, def: string) => {
    const existing = sqlite.prepare(`PRAGMA table_info(${table})`).all() as {
      name: string;
    }[];
    if (!existing.some((c) => c.name === col)) {
      try {
        sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
      } catch {
        // Already added by a concurrent worker
      }
    }
  };
  ensureColumn("contacts", "external_id", "TEXT");
  ensureColumn("smart_links", "post_id", "TEXT");
  ensureColumn("attribution_events", "post_id", "TEXT");

  // Backfill ig_accounts from legacy single-account settings if present
  const existingAccCount = sqlite
    .prepare("SELECT COUNT(*) as cnt FROM ig_accounts")
    .get() as { cnt: number };
  if (existingAccCount.cnt === 0) {
    const tokenRow = sqlite
      .prepare("SELECT value FROM settings WHERE key = 'ig_access_token'")
      .get() as { value: string } | undefined;
    const accRow = sqlite
      .prepare("SELECT value FROM settings WHERE key = 'ig_account_id'")
      .get() as { value: string } | undefined;
    const userRow = sqlite
      .prepare("SELECT value FROM settings WHERE key = 'ig_username'")
      .get() as { value: string } | undefined;
    if (tokenRow?.value && accRow?.value && accRow.value !== "me") {
      const ts = new Date().toISOString();
      sqlite
        .prepare(
          `INSERT OR IGNORE INTO ig_accounts (id, username, name, access_token, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'connected', ?, ?)`
        )
        .run(
          accRow.value,
          userRow?.value || "@instagram",
          userRow?.value || "",
          tokenRow.value,
          ts,
          ts
        );
    }
  }

  const countRow = sqlite.prepare("SELECT COUNT(*) as cnt FROM flows").get() as {
    cnt: number;
  };

  if (countRow.cnt === 0) {
    const now = Date.now();

    const insertFlow = sqlite.prepare(`
      INSERT OR IGNORE INTO flows (id, name, description, channel, status, nodes_json, edges_json, trigger_count, completed_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const f of STARTER_FLOWS) {
      const ts = new Date(now - 86400000).toISOString();
      insertFlow.run(
        f.id,
        f.name,
        f.description,
        f.channel,
        f.status,
        JSON.stringify(f.nodes),
        JSON.stringify(f.edges),
        f.triggerCount,
        f.completedCount,
        ts,
        ts
      );
    }

    const insertContact = sqlite.prepare(`
      INSERT OR IGNORE INTO contacts (id, first_name, last_name, username, avatar_color, channel, tags_json, custom_fields_json, subscribed, last_active_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const c of STARTER_CONTACTS) {
      const activeTs = new Date(now - c.minutesAgo * 60000).toISOString();
      const createdTs = new Date(now - (c.minutesAgo + 1440) * 60000).toISOString();
      insertContact.run(
        c.id,
        c.firstName,
        c.lastName,
        c.username,
        c.avatarColor,
        c.channel,
        JSON.stringify(c.tags),
        JSON.stringify(c.customFields),
        c.subscribed,
        activeTs,
        createdTs
      );
    }

    const insertMessage = sqlite.prepare(`
      INSERT OR IGNORE INTO messages (id, contact_id, flow_id, sender, channel, event_type, content, buttons_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const m of STARTER_MESSAGES) {
      const ts = new Date(now - m.minutesAgo * 60000).toISOString();
      insertMessage.run(
        m.id,
        m.contactId,
        m.flowId,
        m.sender,
        m.channel,
        m.eventType,
        m.content,
        JSON.stringify(m.buttons),
        ts
      );
    }

    const insertLog = sqlite.prepare(`
      INSERT OR IGNORE INTO execution_logs (id, flow_id, contact_id, trigger_type, trigger_text, nodes_executed_json, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertLog.run(
      "log-seed-1",
      "flow-reel-comment-dm",
      "contact-sarah",
      "ig_comment",
      "GUIDE please! This looks insane",
      JSON.stringify(["n-trigger-1", "n-action-1", "n-msg-1", "n-msg-2", "n-action-2"]),
      "completed",
      new Date(now - 6 * 60000).toISOString()
    );
    insertLog.run(
      "log-seed-2",
      "flow-pricing-keyword",
      "contact-marcus",
      "dm_keyword",
      "Hey what is the pricing for Pro?",
      JSON.stringify(["p-trigger", "p-cond", "p-msg-std"]),
      "waiting",
      new Date(now - 28 * 60000).toISOString()
    );
  }

  // Seed realistic mobile attribution demo data if attribution_events is empty
  const attrCount = sqlite
    .prepare("SELECT COUNT(*) as cnt FROM attribution_events")
    .get() as { cnt: number };

  if (attrCount.cnt === 0) {
    const now = Date.now();
    sqlite
      .prepare(
        `INSERT OR IGNORE INTO smart_links (code, flow_id, contact_id, label, ios_url, android_url, fallback_url, clicks, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        "fc_reel_ios",
        "flow-reel-comment-dm",
        "contact-sarah",
        "Reel Playbook → iOS App",
        "https://apps.apple.com/app/id000000000",
        "https://play.google.com/store/apps/details?id=com.flowchat.demo",
        "https://apps.apple.com/app/id000000000",
        184,
        new Date(now - 72 * 3600000).toISOString()
      );

    sqlite
      .prepare(
        `INSERT OR IGNORE INTO smart_links (code, flow_id, contact_id, label, ios_url, android_url, fallback_url, clicks, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        "fc_vip_trial",
        "flow-pricing-keyword",
        "contact-marcus",
        "VIP Pricing → 14-Day Trial",
        "https://apps.apple.com/app/id000000000",
        "https://play.google.com/store/apps/details?id=com.flowchat.demo",
        "https://apps.apple.com/app/id000000000",
        92,
        new Date(now - 48 * 3600000).toISOString()
      );

    const insertAttr = sqlite.prepare(`
      INSERT OR IGNORE INTO attribution_events (id, click_code, flow_id, contact_id, provider, event_type, platform, revenue_cents, currency, product_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const seedEvents = [
      ["attr-1", "fc_reel_ios", "flow-reel-comment-dm", "contact-sarah", "flowchat", "click", "ios", 0, "USD", null, 180],
      ["attr-2", "fc_reel_ios", "flow-reel-comment-dm", "contact-sarah", "appsflyer", "install", "ios", 0, "USD", null, 175],
      ["attr-3", "fc_reel_ios", "flow-reel-comment-dm", "contact-sarah", "revenuecat", "trial_started", "ios", 0, "USD", "pro_annual_3999", 170],
      ["attr-4", "fc_reel_ios", "flow-reel-comment-dm", "contact-sarah", "revenuecat", "purchase", "ios", 3999, "USD", "pro_annual_3999", 120],
      ["attr-5", "fc_reel_ios", "flow-reel-comment-dm", "contact-priya", "flowchat", "click", "ios", 0, "USD", null, 95],
      ["attr-6", "fc_reel_ios", "flow-reel-comment-dm", "contact-priya", "adapty", "install", "ios", 0, "USD", null, 90],
      ["attr-7", "fc_reel_ios", "flow-reel-comment-dm", "contact-priya", "adapty", "purchase", "ios", 5999, "USD", "pro_annual_5999", 60],
      ["attr-8", "fc_vip_trial", "flow-pricing-keyword", "contact-elena", "flowchat", "click", "ios", 0, "USD", null, 45],
      ["attr-9", "fc_vip_trial", "flow-pricing-keyword", "contact-elena", "superwall", "install", "ios", 0, "USD", null, 40],
      ["attr-10", "fc_vip_trial", "flow-pricing-keyword", "contact-elena", "superwall", "trial_started", "ios", 0, "USD", "vip_annual_2999", 35],
      ["attr-11", "fc_vip_trial", "flow-pricing-keyword", "contact-elena", "superwall", "purchase", "ios", 2999, "USD", "vip_annual_2999", 20],
      ["attr-12", "fc_vip_trial", "flow-pricing-keyword", "contact-marcus", "flowchat", "click", "android", 0, "USD", null, 15],
      ["attr-13", "fc_vip_trial", "flow-pricing-keyword", "contact-marcus", "revenuecat", "install", "android", 0, "USD", null, 12],
      ["attr-14", "fc_vip_trial", "flow-pricing-keyword", "contact-marcus", "revenuecat", "trial_started", "android", 0, "USD", "pro_monthly_999", 8],
    ] as const;

    for (const ev of seedEvents) {
      insertAttr.run(
        ev[0],
        ev[1],
        ev[2],
        ev[3],
        ev[4],
        ev[5],
        ev[6],
        ev[7],
        ev[8],
        ev[9],
        new Date(now - ev[10] * 60000).toISOString()
      );
    }
  }

  globalForDb.__dbInitialized = true;
}

initializeDatabase();
