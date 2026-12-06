import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDeferredRedirectUrl,
  detectMobilePlatform,
  formatCurrency,
  normalizeMobileWebhook,
} from "../src/lib/attribution.ts";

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

test("normalizeMobileWebhook parses RevenueCat INITIAL_PURCHASE payloads", () => {
  const normalized = normalizeMobileWebhook({
    event: {
      type: "INITIAL_PURCHASE",
      store: "APP_STORE",
      price_in_purchased_currency: 39.99,
      currency: "USD",
      product_id: "pro_annual_3999",
      subscriber_attributes: {
        $flowchat_click: { value: "fc_reel_ios" },
        $flowchat_flow: { value: "flow-reel-comment-dm" },
        $flowchat_contact: { value: "contact-sarah" },
      },
    },
  });

  assert.equal(normalized.provider, "revenuecat");
  assert.equal(normalized.eventType, "purchase");
  assert.equal(normalized.platform, "ios");
  assert.equal(normalized.revenueCents, 3999);
  assert.equal(normalized.clickCode, "fc_reel_ios");
  assert.equal(normalized.flowId, "flow-reel-comment-dm");
  assert.equal(normalized.contactId, "contact-sarah");
});

test("normalizeMobileWebhook parses Adapty / Superwall / custom flat payloads", () => {
  const normalized = normalizeMobileWebhook({
    provider: "superwall",
    eventType: "trial_started",
    platform: "android",
    productId: "trial_7d",
    clickCode: "fc_vip_trial",
  });

  assert.equal(normalized.provider, "superwall");
  assert.equal(normalized.eventType, "trial_started");
  assert.equal(normalized.platform, "android");
  assert.equal(normalized.revenueCents, 0);
  assert.equal(normalized.clickCode, "fc_vip_trial");
});

test("normalizeMobileWebhook parses Adapty native webhook payloads", () => {
  const normalized = normalizeMobileWebhook({
    event_type: "subscription_started",
    profile_id: "adapty_prof_99",
    event_properties: {
      store: "app_store",
      price_usd: 49.99,
      currency: "USD",
      vendor_product_id: "app_annual_4999",
    },
    custom_attributes: {
      fc_click: "fc_reel_ios",
      fc_post: "reel_demo_01",
      fc_flow: "flow-reel-comment-dm",
      fc_contact: "contact-sarah",
    },
  });

  assert.equal(normalized.provider, "adapty");
  assert.equal(normalized.eventType, "purchase");
  assert.equal(normalized.platform, "ios");
  assert.equal(normalized.revenueCents, 4999);
  assert.equal(normalized.productId, "app_annual_4999");
  assert.equal(normalized.postId, "reel_demo_01");
  assert.equal(normalized.clickCode, "fc_reel_ios");
});

test("normalizeMobileWebhook parses Superwall native webhook payloads", () => {
  const normalized = normalizeMobileWebhook({
    object: "event",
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

  assert.equal(normalized.provider, "superwall");
  assert.equal(normalized.eventType, "purchase");
  assert.equal(normalized.platform, "ios");
  assert.equal(normalized.revenueCents, 2999);
  assert.equal(normalized.productId, "sw_pro_annual");
  assert.equal(normalized.clickCode, "fc_sw_01");
  assert.equal(normalized.postId, "reel_sw_01");
});

test("formatCurrency formats cents cleanly", () => {
  assert.equal(formatCurrency(3999), "$39.99");
  assert.equal(formatCurrency(12000), "$120");
  assert.equal(formatCurrency(0), "$0");
});
