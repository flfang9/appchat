import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema.ts";

const customDbPath = (process.env.APPCHAT_DB_PATH || "").trim();
const dbPath = customDbPath || path.join(process.cwd(), "data", "manychat.db");
const dataDir = path.dirname(dbPath);
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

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
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'app_campaign',
      description TEXT NOT NULL DEFAULT '',
      default_ios_url TEXT NOT NULL DEFAULT '',
      default_android_url TEXT NOT NULL DEFAULT '',
      invite_token TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS flows (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      channel TEXT NOT NULL DEFAULT 'instagram',
      account_id TEXT,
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
      external_event_id TEXT,
      click_code TEXT,
      flow_id TEXT,
      post_id TEXT,
      contact_id TEXT,
      provider TEXT NOT NULL DEFAULT 'appchat',
      event_type TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'ios',
      revenue_cents INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'USD',
      product_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS click_fingerprints (
      id TEXT PRIMARY KEY,
      click_code TEXT NOT NULL,
      flow_id TEXT,
      post_id TEXT,
      contact_id TEXT,
      ip_hash TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'ios',
      os_major TEXT,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      claimed_at TEXT,
      claimed_profile_id TEXT
    );

    CREATE TABLE IF NOT EXISTS waitlist_signups (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      plan TEXT NOT NULL DEFAULT 'indie',
      app_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS playbook_memories (
      id TEXT PRIMARY KEY,
      signal TEXT NOT NULL,
      pattern TEXT NOT NULL,
      winning_reply TEXT NOT NULL,
      source_flow_id TEXT,
      source_contact_id TEXT,
      revenue_cents INTEGER NOT NULL DEFAULT 0,
      conversions INTEGER NOT NULL DEFAULT 1,
      uses INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scheduled_jobs (
      id TEXT PRIMARY KEY,
      flow_id TEXT NOT NULL,
      contact_id TEXT NOT NULL,
      next_node_id TEXT NOT NULL,
      account_id TEXT,
      channel TEXT NOT NULL DEFAULT 'instagram',
      post_id TEXT,
      public_base_url TEXT,
      trigger_text TEXT NOT NULL DEFAULT '',
      variant TEXT,
      run_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      error TEXT,
      created_at TEXT NOT NULL,
      executed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS learning_runs (
      id TEXT PRIMARY KEY,
      mode TEXT NOT NULL DEFAULT 'suggest',
      flow_id TEXT,
      action_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      before_snapshot_json TEXT,
      after_snapshot_json TEXT,
      status TEXT NOT NULL DEFAULT 'proposed',
      created_at TEXT NOT NULL,
      applied_at TEXT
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
  ensureColumn("projects", "invite_token", "TEXT");
  ensureColumn("messages", "account_id", "TEXT");
  ensureColumn("flows", "account_id", "TEXT");
  ensureColumn("flows", "project_id", "TEXT");
  ensureColumn("ig_accounts", "project_id", "TEXT");
  ensureColumn("smart_links", "project_id", "TEXT");
  ensureColumn("attribution_events", "project_id", "TEXT");
  ensureColumn("playbook_memories", "project_id", "TEXT");
  ensureColumn("contacts", "external_id", "TEXT");
  ensureColumn("smart_links", "post_id", "TEXT");
  ensureColumn("smart_links", "channel", "TEXT NOT NULL DEFAULT 'instagram'");
  ensureColumn("smart_links", "variant", "TEXT");
  ensureColumn("execution_logs", "variant", "TEXT");
  ensureColumn("ig_accounts", "token_expires_at", "TEXT");
  ensureColumn("attribution_events", "post_id", "TEXT");
  ensureColumn("attribution_events", "external_event_id", "TEXT");

  try {
    sqlite.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_attr_provider_ext_id
        ON attribution_events(provider, external_event_id)
        WHERE external_event_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_click_fp_lookup
        ON click_fingerprints(ip_hash, platform, claimed_at, expires_at);
      CREATE INDEX IF NOT EXISTS idx_click_fp_profile
        ON click_fingerprints(claimed_profile_id)
        WHERE claimed_profile_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_due
        ON scheduled_jobs(status, run_at);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_invite_token
        ON projects(invite_token)
        WHERE invite_token IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_messages_account_created
        ON messages(account_id, created_at);
    `);
  } catch {
    // Ignore concurrent index creation races across Next.js build workers
  }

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

  globalForDb.__dbInitialized = true;
}

initializeDatabase();
