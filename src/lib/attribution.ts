export type MobilePlatform = "ios" | "android" | "web";
export type AttributionEventType =
  | "click"
  | "install"
  | "trial_started"
  | "purchase"
  | "refund"
  | "ignored";

export function detectMobilePlatform(userAgent: string): MobilePlatform {
  const ua = (userAgent || "").toLowerCase();
  if (/iphone|ipad|ipod|ios/.test(ua)) return "ios";
  if (/android/.test(ua)) return "android";
  return "web";
}

export function extractOsMajorVersion(uaOrVersion: string): string | null {
  const raw = (uaOrVersion || "").trim();
  if (!raw) return null;

  // Direct OS version string from iOS/Android SDK, e.g. "18.2.1" or "18"
  const directMatch = raw.match(/^(\d{1,2})(?:\.\d+)*$/);
  if (directMatch) return directMatch[1];

  // iOS User-Agent, e.g. "CPU iPhone OS 18_2 like Mac OS X" or "CPU OS 17_6_1"
  const iosUaMatch = raw.match(/(?:iPhone\s+OS|CPU\s+OS)\s+(\d{1,2})[._]/i);
  if (iosUaMatch) return iosUaMatch[1];

  // Android User-Agent, e.g. "Android 15;" or "Android 14.0"
  const androidUaMatch = raw.match(/Android\s+(\d{1,2})(?:[.\s;)]|$)/i);
  if (androidUaMatch) return androidUaMatch[1];

  return null;
}

export function extractClientIp(headers: Headers): string | null {
  const candidates = [
    headers.get("cf-connecting-ip"),
    headers.get("x-forwarded-for")?.split(",")[0],
    headers.get("x-real-ip"),
  ];
  for (const raw of candidates) {
    const cleaned = (raw || "").trim().replace(/^::ffff:/i, "");
    if (cleaned) return cleaned;
  }
  return null;
}

function isLocalHostname(urlOrHost: string): boolean {
  const lower = urlOrHost.toLowerCase();
  return (
    lower.includes("localhost") ||
    lower.includes("127.0.0.1") ||
    lower.includes("[::1]")
  );
}

export function resolvePublicBaseUrl(
  request: Request,
  configuredPublicUrl?: string
): string | undefined {
  const explicit = (configuredPublicUrl || "").trim().replace(/\/$/, "");
  if (explicit) return explicit;

  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  if (forwardedHost && !isLocalHostname(forwardedHost)) {
    const proto =
      request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
      "https";
    return `${proto}://${forwardedHost}`.replace(/\/$/, "");
  }

  try {
    const origin = new URL(request.url).origin;
    if (!isLocalHostname(origin)) {
      return origin.replace(/\/$/, "");
    }
  } catch {
    // ignore invalid request URL
  }
  return undefined;
}

export function buildDeferredRedirectUrl(params: {
  platform: MobilePlatform;
  iosUrl: string;
  androidUrl?: string;
  fallbackUrl: string;
  clickCode: string;
  flowId?: string | null;
  postId?: string | null;
  contactId?: string | null;
  channel?: string | null;
}): string {
  const base =
    params.platform === "ios"
      ? params.iosUrl || params.fallbackUrl
      : params.platform === "android"
        ? params.androidUrl || params.fallbackUrl
        : params.fallbackUrl || params.iosUrl;

  try {
    const url = new URL(base);
    // 1. AppChat click attribution
    url.searchParams.set("fc_click", params.clickCode);
    if (params.flowId) url.searchParams.set("fc_flow", params.flowId);
    if (params.postId) url.searchParams.set("fc_post", params.postId);
    if (params.contactId) url.searchParams.set("fc_contact", params.contactId);

    // 2. Standard UTMs — auto-ingested by RevenueCat Web, Adapty FunnelFox & Superwall Web
    url.searchParams.set("utm_source", params.channel || "instagram");
    url.searchParams.set("utm_medium", "dm");
    url.searchParams.set(
      "utm_campaign",
      params.postId || params.flowId || params.clickCode
    );
    url.searchParams.set("utm_content", params.clickCode);

    // 3. Apple App Store Campaign Token (ct) for native App Store Connect attribution
    if (url.hostname.includes("apps.apple.com")) {
      url.searchParams.set(
        "ct",
        `fc_${(params.postId || params.flowId || params.clickCode).slice(0, 32)}`
      );
    }

    return url.toString();
  } catch {
    return base;
  }
}

export interface NormalizedMobileWebhook {
  provider: "revenuecat" | "adapty" | "superwall" | "custom";
  eventType: AttributionEventType;
  rawEventType: string;
  externalEventId: string | null;
  profileId: string | null;
  platform: MobilePlatform;
  revenueCents: number;
  currency: string;
  productId: string | null;
  clickCode: string | null;
  contactId: string | null;
  flowId: string | null;
  postId: string | null;
}

function pickAttr(
  sources: Array<Record<string, unknown> | null | undefined>,
  keys: string[]
): string | null {
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    for (const key of keys) {
      const raw = src[key];
      if (raw === null || raw === undefined) continue;
      if (typeof raw === "object" && "value" in (raw as Record<string, unknown>)) {
        const val = (raw as { value?: unknown }).value;
        if (val !== null && val !== undefined && String(val).trim() !== "") {
          return String(val).trim();
        }
      } else if (String(raw).trim() !== "") {
        return String(raw).trim();
      }
    }
  }
  return null;
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === "object" && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function pickString(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s ? s : null;
}

const CLICK_KEYS = ["$appchat_click", "$flowchat_click", "appchat_click", "fc_click"];
const CONTACT_KEYS = [
  "$appchat_contact",
  "$flowchat_contact",
  "appchat_contact",
  "fc_contact",
];
const FLOW_KEYS = ["$appchat_flow", "$flowchat_flow", "appchat_flow", "fc_flow"];
const POST_KEYS = ["$appchat_post", "$flowchat_post", "appchat_post", "fc_post"];

// Normalizes RevenueCat, Adapty, Superwall, or custom mobile app webhook payloads
export function normalizeMobileWebhook(
  body: Record<string, unknown>
): NormalizedMobileWebhook {
  // 1. RevenueCat native format: { event: { id, type, period_type, price_in_purchased_currency, product_id, store, subscriber_attributes } }
  const rcEvent = asRecord(body.event);
  if (rcEvent) {
    const rawType = String(rcEvent.type || "").toUpperCase();
    const periodType = String(rcEvent.period_type || "").toUpperCase();
    const attrs = asRecord(rcEvent.subscriber_attributes);
    const priceNum = Number(
      rcEvent.price_in_purchased_currency ?? rcEvent.price ?? 0
    );

    let eventType: AttributionEventType = "ignored";
    let revenueCents = 0;

    if (
      rawType === "TRIAL_STARTED" ||
      (rawType === "INITIAL_PURCHASE" && periodType === "TRIAL")
    ) {
      eventType = "trial_started";
    } else if (
      rawType === "INITIAL_PURCHASE" ||
      rawType === "RENEWAL" ||
      rawType === "NON_RENEWING_PURCHASE"
    ) {
      eventType = "purchase";
      revenueCents = Number.isFinite(priceNum)
        ? Math.max(0, Math.round(priceNum * 100))
        : 0;
    } else if (
      (rawType === "CANCELLATION" || rawType === "REFUND") &&
      Number.isFinite(priceNum) &&
      priceNum < 0
    ) {
      eventType = "refund";
      revenueCents = -Math.abs(Math.round(priceNum * 100));
    } else if (rawType === "INSTALL" || rawType === "APP_OPEN") {
      eventType = "install";
    }

    const store = String(rcEvent.store || "").toUpperCase();
    const platform: MobilePlatform = store.includes("PLAY")
      ? "android"
      : store.includes("STRIPE") || store.includes("RC_BILLING") || store.includes("WEB")
        ? "web"
        : "ios";

    return {
      provider: "revenuecat",
      eventType,
      rawEventType: rawType || "UNKNOWN",
      externalEventId:
        pickString(rcEvent.id) || pickString(rcEvent.transaction_id),
      profileId:
        pickString(rcEvent.app_user_id) ||
        pickString(rcEvent.original_app_user_id),
      platform,
      revenueCents,
      currency: String(rcEvent.currency || "USD"),
      productId: pickString(rcEvent.product_id),
      clickCode: pickAttr([attrs], CLICK_KEYS),
      contactId: pickAttr([attrs], CONTACT_KEYS),
      flowId: pickAttr([attrs], FLOW_KEYS),
      postId: pickAttr([attrs], POST_KEYS),
    };
  }

  // 2. Adapty native webhook format: { event_type, event_id, profile_id, profile?, event_properties: { price_usd, vendor_product_id, store, ... }, custom_attributes? }
  if (
    typeof body.event_type === "string" &&
    (body.profile_id || body.event_properties || body.profile)
  ) {
    const props = asRecord(body.event_properties) || {};
    const profile = asRecord(body.profile);
    const attrSources = [
      asRecord(body.custom_attributes),
      asRecord(profile?.custom_attributes),
      asRecord(props.custom_attributes),
    ];
    const rawType = body.event_type.toLowerCase();
    const priceUsd = Number(
      props.price_usd ?? props.proceeds_usd ?? props.price ?? 0
    );

    let eventType: AttributionEventType = "ignored";
    let revenueCents = 0;

    if (rawType.includes("refund")) {
      eventType = "refund";
      revenueCents = Number.isFinite(priceUsd)
        ? -Math.abs(Math.round(priceUsd * 100))
        : 0;
    } else if (rawType === "trial_started") {
      eventType = "trial_started";
    } else if (
      rawType === "subscription_initial_purchase" ||
      rawType === "subscription_started" ||
      rawType === "subscription_renewed" ||
      rawType === "non_subscription_purchase" ||
      rawType === "trial_converted"
    ) {
      eventType = "purchase";
      revenueCents = Number.isFinite(priceUsd)
        ? Math.max(0, Math.round(priceUsd * 100))
        : 0;
    } else if (rawType === "profile_created" || rawType === "install") {
      eventType = "install";
    }

    const store = String(props.store || body.store || "app_store").toLowerCase();
    const platform: MobilePlatform = store.includes("play")
      ? "android"
      : store.includes("stripe") || store.includes("web")
        ? "web"
        : "ios";

    return {
      provider: "adapty",
      eventType,
      rawEventType: body.event_type,
      externalEventId:
        pickString(body.event_id) ||
        pickString(props.transaction_id) ||
        pickString(body.id),
      profileId:
        pickString(body.profile_id) ||
        pickString(profile?.profile_id) ||
        pickString(body.customer_user_id) ||
        pickString(profile?.customer_user_id),
      platform,
      revenueCents,
      currency: String(props.currency || "USD"),
      productId: pickString(props.vendor_product_id),
      clickCode: pickAttr(attrSources, CLICK_KEYS),
      contactId: pickAttr(attrSources, CONTACT_KEYS),
      flowId: pickAttr(attrSources, FLOW_KEYS),
      postId: pickAttr(attrSources, POST_KEYS),
    };
  }

  // 3. Superwall native webhook format: { object: "event", id?, type: "initial_purchase" | "renewal" | "trial_start", data: { price, currencyCode, store, productId, userAttributes } }
  const swData = asRecord(body.data);
  if (typeof body.type === "string" && swData) {
    const attrSources = [
      asRecord(swData.userAttributes),
      asRecord(swData.user_attributes),
      asRecord(swData.customAttributes),
    ];
    const rawType = body.type.toLowerCase();
    const periodType = String(
      swData.periodType || swData.period_type || ""
    ).toLowerCase();
    const priceNum = Number(swData.price ?? swData.proceeds ?? 0);

    let eventType: AttributionEventType = "ignored";
    let revenueCents = 0;

    if (rawType.includes("refund")) {
      eventType = "refund";
      revenueCents = Number.isFinite(priceNum)
        ? -Math.abs(Math.round(priceNum * 100))
        : 0;
    } else if (
      rawType === "trial_start" ||
      rawType === "trial_started" ||
      (rawType === "initial_purchase" && periodType === "trial")
    ) {
      eventType = "trial_started";
    } else if (
      rawType === "initial_purchase" ||
      rawType === "renewal" ||
      rawType === "non_renewing_purchase" ||
      rawType === "trial_conversion" ||
      rawType === "conversion"
    ) {
      eventType = "purchase";
      revenueCents = Number.isFinite(priceNum)
        ? Math.max(0, Math.round(priceNum * 100))
        : 0;
    } else if (rawType === "app_install" || rawType === "install") {
      eventType = "install";
    }

    const store = String(swData.store || "APP_STORE").toLowerCase();
    const platform: MobilePlatform = store.includes("play")
      ? "android"
      : store.includes("stripe") || store.includes("web")
        ? "web"
        : "ios";

    return {
      provider: "superwall",
      eventType,
      rawEventType: body.type,
      externalEventId:
        pickString(body.id) ||
        pickString(swData.id) ||
        pickString(swData.transactionId) ||
        pickString(swData.transaction_id),
      profileId:
        pickString(swData.appUserId) ||
        pickString(swData.originalAppUserId) ||
        pickString(swData.userId),
      platform,
      revenueCents,
      currency: String(swData.currencyCode || swData.currency || "USD"),
      productId: pickString(swData.productId ?? swData.product_id),
      clickCode: pickAttr(attrSources, CLICK_KEYS),
      contactId: pickAttr(attrSources, CONTACT_KEYS),
      flowId: pickAttr(attrSources, FLOW_KEYS),
      postId: pickAttr(attrSources, POST_KEYS),
    };
  }

  // 4. Custom flat format (also used by studio simulator & bespoke server webhooks)
  const providerRaw = String(body.provider || "custom").toLowerCase();
  const provider =
    providerRaw === "revenuecat" ||
    providerRaw === "adapty" ||
    providerRaw === "superwall"
      ? providerRaw
      : "custom";

  const rawType = String(
    body.eventType || body.event_type || "install"
  ).toLowerCase();
  let eventType: AttributionEventType = "ignored";
  if (rawType.includes("refund")) {
    eventType = "refund";
  } else if (
    rawType.includes("purchase") ||
    rawType.includes("renewal") ||
    rawType.includes("paid")
  ) {
    eventType = "purchase";
  } else if (rawType.includes("trial")) {
    eventType = "trial_started";
  } else if (rawType.includes("click")) {
    eventType = "click";
  } else if (rawType.includes("install")) {
    eventType = "install";
  }

  const rawPlatform = String(body.platform || "ios").toLowerCase();
  const platform: MobilePlatform =
    rawPlatform === "android" ? "android" : rawPlatform === "web" ? "web" : "ios";

  const rawCents =
    typeof body.revenueCents === "number"
      ? Math.round(body.revenueCents)
      : typeof body.revenue === "number"
        ? Math.round(body.revenue * 100)
        : 0;

  const revenueCents =
    eventType === "purchase"
      ? Math.max(0, rawCents)
      : eventType === "refund"
        ? -Math.abs(rawCents)
        : 0;

  return {
    provider,
    eventType,
    rawEventType: rawType,
    externalEventId: pickString(body.externalEventId ?? body.eventId),
    profileId: pickString(body.profileId ?? body.profile_id),
    platform,
    revenueCents,
    currency: String(body.currency || "USD"),
    productId: pickString(body.productId),
    clickCode: pickString(body.clickCode),
    contactId: pickString(body.contactId),
    flowId: pickString(body.flowId),
    postId: pickString(body.postId),
  };
}

export function formatCurrency(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: Math.abs(cents) % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}
