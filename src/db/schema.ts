import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

export const projects = sqliteTable("projects", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  mode: text("mode").notNull().default("app_campaign"), // creator | app_campaign
  description: text("description").notNull().default(""),
  defaultIosUrl: text("default_ios_url").notNull().default(""),
  defaultAndroidUrl: text("default_android_url").notNull().default(""),
  inviteToken: text("invite_token"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const flows = sqliteTable("flows", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  channel: text("channel").notNull().default("instagram"),
  accountId: text("account_id"),
  projectId: text("project_id"),
  status: text("status").notNull().default("active"),
  nodesJson: text("nodes_json").notNull(),
  edgesJson: text("edges_json").notNull(),
  triggerCount: integer("trigger_count").notNull().default(0),
  completedCount: integer("completed_count").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const contacts = sqliteTable("contacts", {
  id: text("id").primaryKey(),
  externalId: text("external_id"),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull().default(""),
  username: text("username").notNull(),
  avatarColor: text("avatar_color").notNull(),
  channel: text("channel").notNull().default("instagram"),
  tagsJson: text("tags_json").notNull().default("[]"),
  customFieldsJson: text("custom_fields_json").notNull().default("{}"),
  subscribed: integer("subscribed").notNull().default(1),
  lastActiveAt: text("last_active_at").notNull(),
  createdAt: text("created_at").notNull(),
});

export const messages = sqliteTable("messages", {
  id: text("id").primaryKey(),
  contactId: text("contact_id").notNull(),
  flowId: text("flow_id"),
  accountId: text("account_id"),
  sender: text("sender").notNull(),
  channel: text("channel").notNull().default("instagram"),
  eventType: text("event_type").notNull().default("dm"),
  content: text("content").notNull(),
  buttonsJson: text("buttons_json").notNull().default("[]"),
  createdAt: text("created_at").notNull(),
});

export const executionLogs = sqliteTable("execution_logs", {
  id: text("id").primaryKey(),
  flowId: text("flow_id").notNull(),
  contactId: text("contact_id").notNull(),
  triggerType: text("trigger_type").notNull(),
  triggerText: text("trigger_text").notNull(),
  nodesExecutedJson: text("nodes_executed_json").notNull(),
  variant: text("variant"),
  status: text("status").notNull().default("completed"),
  createdAt: text("created_at").notNull(),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const webhookEvents = sqliteTable("webhook_events", {
  id: text("id").primaryKey(),
  eventType: text("event_type").notNull(),
  senderId: text("sender_id"),
  payloadJson: text("payload_json").notNull(),
  status: text("status").notNull().default("processed"),
  error: text("error"),
  createdAt: text("created_at").notNull(),
});

export const igAccounts = sqliteTable("ig_accounts", {
  id: text("id").primaryKey(), // IG Business Account ID (e.g. 17841400000000000)
  username: text("username").notNull(),
  name: text("name").notNull().default(""),
  accessToken: text("access_token").notNull(),
  tokenExpiresAt: text("token_expires_at"),
  projectId: text("project_id"),
  status: text("status").notNull().default("connected"), // connected | pending_invite | error
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const smartLinks = sqliteTable("smart_links", {
  code: text("code").primaryKey(),
  flowId: text("flow_id"),
  postId: text("post_id"),
  contactId: text("contact_id"),
  projectId: text("project_id"),
  channel: text("channel").notNull().default("instagram"),
  variant: text("variant"),
  label: text("label").notNull().default("App Download"),
  iosUrl: text("ios_url").notNull(),
  androidUrl: text("android_url").notNull().default(""),
  fallbackUrl: text("fallback_url").notNull(),
  clicks: integer("clicks").notNull().default(0),
  createdAt: text("created_at").notNull(),
});

export const attributionEvents = sqliteTable("attribution_events", {
  id: text("id").primaryKey(),
  externalEventId: text("external_event_id"),
  clickCode: text("click_code"),
  flowId: text("flow_id"),
  postId: text("post_id"),
  contactId: text("contact_id"),
  projectId: text("project_id"),
  provider: text("provider").notNull().default("appchat"),
  eventType: text("event_type").notNull(), // click | install | trial_started | purchase | refund
  platform: text("platform").notNull().default("ios"), // ios | android | web
  revenueCents: integer("revenue_cents").notNull().default(0),
  currency: text("currency").notNull().default("USD"),
  productId: text("product_id"),
  createdAt: text("created_at").notNull(),
});

export const clickFingerprints = sqliteTable("click_fingerprints", {
  id: text("id").primaryKey(),
  clickCode: text("click_code").notNull(),
  flowId: text("flow_id"),
  postId: text("post_id"),
  contactId: text("contact_id"),
  ipHash: text("ip_hash").notNull(),
  platform: text("platform").notNull().default("ios"),
  osMajor: text("os_major"),
  createdAt: text("created_at").notNull(),
  expiresAt: text("expires_at").notNull(),
  claimedAt: text("claimed_at"),
  claimedProfileId: text("claimed_profile_id"),
});

export const playbookMemories = sqliteTable("playbook_memories", {
  id: text("id").primaryKey(),
  projectId: text("project_id"),
  signal: text("signal").notNull(),
  pattern: text("pattern").notNull(),
  winningReply: text("winning_reply").notNull(),
  sourceFlowId: text("source_flow_id"),
  sourceContactId: text("source_contact_id"),
  revenueCents: integer("revenue_cents").notNull().default(0),
  conversions: integer("conversions").notNull().default(1),
  uses: integer("uses").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const scheduledJobs = sqliteTable("scheduled_jobs", {
  id: text("id").primaryKey(),
  flowId: text("flow_id").notNull(),
  contactId: text("contact_id").notNull(),
  nextNodeId: text("next_node_id").notNull(),
  accountId: text("account_id"),
  channel: text("channel").notNull().default("instagram"),
  postId: text("post_id"),
  publicBaseUrl: text("public_base_url"),
  triggerText: text("trigger_text").notNull().default(""),
  variant: text("variant"),
  runAt: text("run_at").notNull(),
  status: text("status").notNull().default("pending"), // pending | completed | failed | cancelled
  error: text("error"),
  createdAt: text("created_at").notNull(),
  executedAt: text("executed_at"),
});

export const learningRuns = sqliteTable("learning_runs", {
  id: text("id").primaryKey(),
  mode: text("mode").notNull().default("suggest"), // suggest | auto
  flowId: text("flow_id"),
  actionType: text("action_type").notNull(), // optimize_flow | calibrate_safety | demote_memory
  summary: text("summary").notNull(),
  beforeSnapshotJson: text("before_snapshot_json"),
  afterSnapshotJson: text("after_snapshot_json"),
  status: text("status").notNull().default("proposed"), // proposed | applied | rolled_back | dismissed
  createdAt: text("created_at").notNull(),
  appliedAt: text("applied_at"),
});
