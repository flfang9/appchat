import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { eq } from "drizzle-orm";
import {
  buildDeferredRedirectUrl,
  detectMobilePlatform,
  extractClientIp,
  extractOsMajorVersion,
  formatCurrency,
  normalizeMobileWebhook,
  resolvePublicBaseUrl,
} from "../src/lib/attribution.ts";

// Isolate integration tests in a temporary SQLite file so local data/manychat.db is untouched
const tempDbFile = path.join(
  os.tmpdir(),
  `appchat-attr-test-${process.pid}-${Date.now()}.db`
);
process.env.APPCHAT_DB_PATH = tempDbFile;

const [{ db }, { attributionEvents, contacts, smartLinks }, server] =
  await Promise.all([
    import("../src/db/index.ts"),
    import("../src/db/schema.ts"),
    import("../src/lib/attribution-server.ts"),
  ]);

test.after(() => {
  for (const suffix of ["", "-wal", "-shm"]) {
    try {
      fs.unlinkSync(`${tempDbFile}${suffix}`);
    } catch {
      // ignore cleanup errors
    }
  }
});

test("detectMobilePlatform accurately classifies iOS, Android, and Web", () => {
  assert.equal(
    detectMobilePlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"),
    "ios"
  );
  assert.equal(
    detectMobilePlatform("Mozilla/5.0 (Linux; Android 15; Pixel 9)"),
    "android"
  );
  assert.equal(
    detectMobilePlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"),
    "web"
  );
});

test("extractOsMajorVersion parses iOS/Android UAs and direct SDK version strings", () => {
  assert.equal(
    extractOsMajorVersion("Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)"),
    "18"
  );
  assert.equal(extractOsMajorVersion("18.2.1"), "18");
  assert.equal(
    extractOsMajorVersion("Mozilla/5.0 (Linux; Android 15; Pixel 9)"),
    "15"
  );
  assert.equal(extractOsMajorVersion(""), null);
});

test("extractClientIp and resolvePublicBaseUrl handle reverse proxies cleanly", () => {
  const headers = new Headers({
    "cf-connecting-ip": "203.0.113.10",
    "x-forwarded-for": "198.51.100.2, 10.0.0.1",
  });
  assert.equal(extractClientIp(headers), "203.0.113.10");

  const xffOnly = new Headers({ "x-forwarded-for": "::ffff:198.51.100.7, 10.0.0.1" });
  assert.equal(extractClientIp(xffOnly), "198.51.100.7");

  const req = new Request("http://localhost:3001/api/webhooks/instagram", {
    headers: {
      "x-forwarded-proto": "https",
      "x-forwarded-host": "app.example.com",
    },
  });
  assert.equal(resolvePublicBaseUrl(req), "https://app.example.com");
  assert.equal(
    resolvePublicBaseUrl(req, "https://custom.example.com/"),
    "https://custom.example.com"
  );

  const localReq = new Request("http://localhost:3001/api/webhooks/instagram");
  assert.equal(resolvePublicBaseUrl(localReq), undefined);
});

test("buildDeferredRedirectUrl routes by OS and appends UTMs, Apple ct token, and fc_* params", () => {
  const iosDest = buildDeferredRedirectUrl({
    platform: "ios",
    iosUrl: "https://apps.apple.com/app/id123456",
    androidUrl: "https://play.google.com/store/apps/details?id=com.test",
    fallbackUrl: "https://example.com",
    clickCode: "fc_abc123",
    flowId: "flow-1",
    postId: "reel_991",
    contactId: "c-1",
    channel: "instagram",
  });
  assert.ok(iosDest.startsWith("https://apps.apple.com/app/id123456?"));
  assert.ok(iosDest.includes("fc_click=fc_abc123"));
  assert.ok(iosDest.includes("fc_flow=flow-1"));
  assert.ok(iosDest.includes("fc_post=reel_991"));
  assert.ok(iosDest.includes("fc_contact=c-1"));
  assert.ok(iosDest.includes("utm_source=instagram"));
  assert.ok(iosDest.includes("utm_medium=dm"));
  assert.ok(iosDest.includes("utm_campaign=reel_991"));
  assert.ok(iosDest.includes("ct=fc_reel_991"));

  const androidDest = buildDeferredRedirectUrl({
    platform: "android",
    iosUrl: "https://apps.apple.com/app/id123456",
    androidUrl: "https://play.google.com/store/apps/details?id=com.test",
    fallbackUrl: "https://example.com",
    clickCode: "fc_abc123",
  });
  assert.ok(androidDest.startsWith("https://play.google.com/store/apps/details"));
  assert.ok(androidDest.includes("fc_click=fc_abc123"));
  assert.ok(androidDest.includes("utm_medium=dm"));
  assert.ok(!androidDest.includes("ct="));
});

test("normalizeMobileWebhook parses RevenueCat purchases, trials, refunds, and ignores cancellations/expirations", () => {
  const purchase = normalizeMobileWebhook({
    event: {
      id: "rc_ev_01",
      type: "INITIAL_PURCHASE",
      store: "APP_STORE",
      price_in_purchased_currency: 39.99,
      currency: "USD",
      product_id: "pro_annual_3999",
      subscriber_attributes: {
        $appchat_click: { value: "fc_reel_ios" },
        $appchat_flow: { value: "flow-reel-comment-dm" },
        $appchat_contact: { value: "contact-sarah" },
      },
    },
  });
  assert.equal(purchase.provider, "revenuecat");
  assert.equal(purchase.eventType, "purchase");
  assert.equal(purchase.externalEventId, "rc_ev_01");
  assert.equal(purchase.revenueCents, 3999);
  assert.equal(purchase.clickCode, "fc_reel_ios");
  assert.equal(purchase.flowId, "flow-reel-comment-dm");
  assert.equal(purchase.contactId, "contact-sarah");

  const legacyAttrs = normalizeMobileWebhook({
    event: {
      id: "rc_ev_02",
      type: "INITIAL_PURCHASE",
      period_type: "TRIAL",
      store: "APP_STORE",
      price: 0,
      subscriber_attributes: {
        $flowchat_click: { value: "fc_legacy" },
      },
    },
  });
  assert.equal(legacyAttrs.eventType, "trial_started");
  assert.equal(legacyAttrs.revenueCents, 0);
  assert.equal(legacyAttrs.clickCode, "fc_legacy");

  const cancelNoRefund = normalizeMobileWebhook({
    event: {
      id: "rc_ev_03",
      type: "CANCELLATION",
      price_in_purchased_currency: 39.99,
      store: "APP_STORE",
    },
  });
  assert.equal(cancelNoRefund.eventType, "ignored");
  assert.equal(cancelNoRefund.revenueCents, 0);

  const refund = normalizeMobileWebhook({
    event: {
      id: "rc_ev_04",
      type: "CANCELLATION",
      price_in_purchased_currency: -39.99,
      store: "APP_STORE",
    },
  });
  assert.equal(refund.eventType, "refund");
  assert.equal(refund.revenueCents, -3999);

  const expiration = normalizeMobileWebhook({
    event: { id: "rc_ev_05", type: "EXPIRATION", price: 39.99, store: "APP_STORE" },
  });
  assert.equal(expiration.eventType, "ignored");
});

test("normalizeMobileWebhook parses Adapty purchases, trials, refunds, nested profile attrs, and ignores lifecycle noise", () => {
  const purchase = normalizeMobileWebhook({
    event_id: "ad_ev_01",
    event_type: "subscription_initial_purchase",
    profile_id: "adapty_prof_99",
    event_properties: {
      store: "app_store",
      price_usd: 29.99,
      currency: "USD",
      vendor_product_id: "app_annual_2999",
    },
    profile: {
      custom_attributes: {
        fc_click: "fc_reel_ios",
        fc_post: "reel_demo_01",
        fc_flow: "flow-reel-comment-dm",
        fc_contact: "contact-sarah",
      },
    },
  });
  assert.equal(purchase.provider, "adapty");
  assert.equal(purchase.eventType, "purchase");
  assert.equal(purchase.externalEventId, "ad_ev_01");
  assert.equal(purchase.revenueCents, 2999);
  assert.equal(purchase.productId, "app_annual_2999");
  assert.equal(purchase.postId, "reel_demo_01");
  assert.equal(purchase.clickCode, "fc_reel_ios");

  const refund = normalizeMobileWebhook({
    event_id: "ad_ev_02",
    event_type: "subscription_refunded",
    profile_id: "adapty_prof_99",
    event_properties: { store: "app_store", price_usd: 29.99 },
    custom_attributes: { fc_click: "fc_reel_ios" },
  });
  assert.equal(refund.eventType, "refund");
  assert.equal(refund.revenueCents, -2999);

  for (const noiseType of [
    "subscription_cancelled",
    "subscription_expired",
    "billing_issue_detected",
    "access_level_updated",
  ]) {
    const ignored = normalizeMobileWebhook({
      event_type: noiseType,
      profile_id: "adapty_prof_99",
      event_properties: { store: "app_store" },
    });
    assert.equal(ignored.eventType, "ignored", `expected ${noiseType} to be ignored`);
  }
});

test("normalizeMobileWebhook parses Superwall purchases, trials, refunds, and ignores lifecycle noise", () => {
  const purchase = normalizeMobileWebhook({
    object: "event",
    id: "sw_ev_01",
    type: "initial_purchase",
    data: {
      store: "APP_STORE",
      price: 29.99,
      currencyCode: "USD",
      productId: "sw_pro_annual",
      userAttributes: {
        fc_click: "fc_sw_01",
        fc_post: "reel_sw_01",
        fc_flow: "flow-1",
      },
    },
  });
  assert.equal(purchase.provider, "superwall");
  assert.equal(purchase.eventType, "purchase");
  assert.equal(purchase.externalEventId, "sw_ev_01");
  assert.equal(purchase.revenueCents, 2999);
  assert.equal(purchase.clickCode, "fc_sw_01");

  const trial = normalizeMobileWebhook({
    object: "event",
    id: "sw_ev_02",
    type: "initial_purchase",
    data: { store: "APP_STORE", periodType: "TRIAL", price: 0 },
  });
  assert.equal(trial.eventType, "trial_started");

  const refund = normalizeMobileWebhook({
    object: "event",
    id: "sw_ev_03",
    type: "refund",
    data: { store: "APP_STORE", price: 29.99 },
  });
  assert.equal(refund.eventType, "refund");
  assert.equal(refund.revenueCents, -2999);

  const expired = normalizeMobileWebhook({
    object: "event",
    id: "sw_ev_04",
    type: "expiration",
    data: { store: "APP_STORE", price: 29.99 },
  });
  assert.equal(expired.eventType, "ignored");
});

test("verifyMobileWebhookAuth checks Bearer, custom header, and query secret safely", () => {
  const secret = "super-secret-token";
  assert.equal(
    server.verifyMobileWebhookAuth(
      new Request("https://example.com/api/webhooks/mobile"),
      ""
    ),
    true
  );
  assert.equal(
    server.verifyMobileWebhookAuth(
      new Request("https://example.com/api/webhooks/mobile", {
        headers: { authorization: `Bearer ${secret}` },
      }),
      secret
    ),
    true
  );
  assert.equal(
    server.verifyMobileWebhookAuth(
      new Request("https://example.com/api/webhooks/mobile", {
        headers: { "x-appchat-secret": secret },
      }),
      secret
    ),
    true
  );
  assert.equal(
    server.verifyMobileWebhookAuth(
      new Request(`https://example.com/api/webhooks/mobile?secret=${secret}`),
      secret
    ),
    true
  );
  assert.equal(
    server.verifyMobileWebhookAuth(
      new Request("https://example.com/api/webhooks/mobile", {
        headers: { authorization: "Bearer wrong" },
      }),
      secret
    ),
    false
  );
});

test("direct-link fingerprint matching claims once and Adapty webhook dedupes & tracks refunds", () => {
  const now = new Date().toISOString();
  const contactId = "c-test-1";
  const flowId = "flow-test-1";
  const postId = "reel-test-1";
  const clickCode = "fc_live_01";

  db.insert(contacts)
    .values({
      id: contactId,
      externalId: "ig_1001",
      firstName: "Alex",
      lastName: "Kim",
      username: "@alex",
      avatarColor: "#000",
      channel: "instagram",
      tagsJson: "[]",
      customFieldsJson: "{}",
      subscribed: 1,
      lastActiveAt: now,
      createdAt: now,
    })
    .run();

  db.insert(smartLinks)
    .values({
      code: clickCode,
      flowId,
      postId,
      contactId,
      label: "Test App Link",
      iosUrl: "https://apps.apple.com/app/id999",
      androidUrl: "",
      fallbackUrl: "https://apps.apple.com/app/id999",
      clicks: 1,
      createdAt: now,
    })
    .run();

  server.recordClickFingerprint({
    clickCode,
    flowId,
    postId,
    contactId,
    ip: "203.0.113.55",
    platform: "ios",
    osMajor: "18",
  });

  // First app launch claims fingerprint and logs install
  const match1 = server.claimClickAttribution({
    ip: "203.0.113.55",
    platform: "ios",
    osMajor: "18",
    profileId: "adapty_user_1",
  });
  assert.equal(match1.matched, true);
  assert.equal(match1.matchMethod, "fingerprint");
  assert.equal(match1.clickCode, clickCode);
  assert.equal(match1.flowId, flowId);
  assert.equal(match1.postId, postId);
  assert.equal(match1.contactId, contactId);

  // Second launch from same IP does not double-claim
  const match2 = server.claimClickAttribution({
    ip: "203.0.113.55",
    platform: "ios",
    osMajor: "18",
    profileId: "adapty_user_2",
  });
  assert.equal(match2.matched, false);

  // Adapty purchase webhook with only fc_click backfills flowId/postId/contactId & updates LTV
  const purchaseRes = server.recordMobileAttributionEvent({
    event_id: "adapty_tx_100",
    event_type: "subscription_initial_purchase",
    profile_id: "adapty_user_1",
    event_properties: {
      store: "app_store",
      price_usd: 29.99,
      currency: "USD",
      vendor_product_id: "annual_2999",
    },
    custom_attributes: { fc_click: clickCode },
  });
  assert.equal(purchaseRes.ignored, undefined);
  assert.equal(purchaseRes.duplicate, undefined);
  assert.equal(purchaseRes.flowId, flowId);
  assert.equal(purchaseRes.contactId, contactId);
  assert.equal(purchaseRes.revenueCents, 2999);

  // Retried Adapty webhook with same event_id is deduped
  const dupRes = server.recordMobileAttributionEvent({
    event_id: "adapty_tx_100",
    event_type: "subscription_initial_purchase",
    profile_id: "adapty_user_1",
    event_properties: { store: "app_store", price_usd: 29.99 },
    custom_attributes: { fc_click: clickCode },
  });
  assert.equal(dupRes.duplicate, true);

  let contactRow = db.select().from(contacts).where(eq(contacts.id, contactId)).get();
  assert.ok(contactRow);
  assert.equal(JSON.parse(contactRow.customFieldsJson).ltv_usd, "29.99");
  assert.ok(JSON.parse(contactRow.tagsJson).includes("app-installed"));
  assert.ok(JSON.parse(contactRow.tagsJson).includes("paid-subscriber"));

  // Cancellation noise is ignored
  const cancelRes = server.recordMobileAttributionEvent({
    event_id: "adapty_tx_101",
    event_type: "subscription_cancelled",
    profile_id: "adapty_user_1",
    event_properties: { store: "app_store" },
    custom_attributes: { fc_click: clickCode },
  });
  assert.equal(cancelRes.ignored, true);

  // Refund deducts net revenue and LTV
  const refundRes = server.recordMobileAttributionEvent({
    event_id: "adapty_tx_102",
    event_type: "subscription_refunded",
    profile_id: "adapty_user_1",
    event_properties: { store: "app_store", price_usd: 29.99 },
    custom_attributes: { fc_click: clickCode },
  });
  assert.equal(refundRes.eventType, "refund");
  assert.equal(refundRes.revenueCents, -2999);

  contactRow = db.select().from(contacts).where(eq(contacts.id, contactId)).get();
  assert.ok(contactRow);
  assert.equal(JSON.parse(contactRow.customFieldsJson).ltv_usd, "0.00");
  assert.ok(JSON.parse(contactRow.tagsJson).includes("refunded"));

  const allEvents = db.select().from(attributionEvents).all();
  assert.equal(allEvents.length, 3); // 1 install + 1 purchase + 1 refund
  const netCents = allEvents.reduce((s, e) => s + e.revenueCents, 0);
  assert.equal(netCents, 0);

  // Renewal webhook with ONLY profile_id (no custom_attributes) still attributes via claimedProfileId
  const renewalRes = server.recordMobileAttributionEvent({
    event_id: "adapty_tx_103",
    event_type: "subscription_renewed",
    profile_id: "adapty_user_1",
    event_properties: {
      store: "app_store",
      price_usd: 29.99,
      currency: "USD",
      vendor_product_id: "annual_2999",
    },
  });
  assert.equal(renewalRes.eventType, "purchase");
  assert.equal(renewalRes.flowId, flowId);
  assert.equal(renewalRes.postId, "reel-test-1");
  assert.equal(renewalRes.contactId, contactId);
  assert.equal(renewalRes.revenueCents, 2999);
});

test("formatCurrency formats positive and negative cents cleanly", () => {
  assert.equal(formatCurrency(3999), "$39.99");
  assert.equal(formatCurrency(12000), "$120");
  assert.equal(formatCurrency(-2999), "-$29.99");
  assert.equal(formatCurrency(0), "$0");
});
