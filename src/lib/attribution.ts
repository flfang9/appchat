export type MobilePlatform = "ios" | "android" | "web";
export type AttributionEventType =
  | "click"
  | "install"
  | "trial_started"
  | "purchase";

export function detectMobilePlatform(userAgent: string): MobilePlatform {
  const ua = (userAgent || "").toLowerCase();
  if (/iphone|ipad|ipod|ios/.test(ua)) return "ios";
  if (/android/.test(ua)) return "android";
  return "web";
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

    // 2. Standard UTMs — auto-ingested by RevenueCat Funnels & Adapty FunnelFox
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
  platform: MobilePlatform;
  revenueCents: number;
  currency: string;
  productId: string | null;
  clickCode: string | null;
  contactId: string | null;
  flowId: string | null;
  postId: string | null;
}

// Normalizes RevenueCat, Adapty, Superwall, or custom mobile app webhook payloads
export function normalizeMobileWebhook(
  body: Record<string, unknown>
): NormalizedMobileWebhook {
  // RevenueCat format: { event: { type, price_in_purchased_currency, product_id, store, subscriber_attributes } }
  if (body.event && typeof body.event === "object") {
    const ev = body.event as Record<string, unknown>;
    const rawType = String(ev.type || "").toUpperCase();
    const attrs = (ev.subscriber_attributes || {}) as Record<
      string,
      { value?: string }
    >;

    let eventType: AttributionEventType = "purchase";
    if (rawType.includes("TRIAL") || ev.period_type === "TRIAL") {
      eventType = "trial_started";
    } else if (rawType === "INSTALL" || rawType === "APP_OPEN") {
      eventType = "install";
    }

    const store = String(ev.store || "").toUpperCase();
    const platform: MobilePlatform = store.includes("PLAY")
      ? "android"
      : "ios";

    const priceNum = Number(
      ev.price_in_purchased_currency ?? ev.price ?? 0
    );
    const revenueCents =
      eventType === "purchase" && Number.isFinite(priceNum)
        ? Math.round(priceNum * 100)
        : 0;

    return {
      provider: "revenuecat",
      eventType,
      platform,
      revenueCents,
      currency: String(ev.currency || "USD"),
      productId: ev.product_id ? String(ev.product_id) : null,
      clickCode:
        attrs.$appchat_click?.value ||
        attrs.$flowchat_click?.value ||
        attrs.fc_click?.value ||
        null,
      contactId:
        attrs.$appchat_contact?.value ||
        attrs.$flowchat_contact?.value ||
        attrs.fc_contact?.value ||
        null,
      flowId:
        attrs.$appchat_flow?.value ||
        attrs.$flowchat_flow?.value ||
        attrs.fc_flow?.value ||
        null,
      postId:
        attrs.$appchat_post?.value ||
        attrs.$flowchat_post?.value ||
        attrs.fc_post?.value ||
        null,
    };
  }

  // Adapty native webhook format: { event_type, profile_id, event_properties: { price_usd, vendor_product_id, store, ... }, custom_attributes }
  if (
    typeof body.event_type === "string" &&
    (body.profile_id || body.event_properties)
  ) {
    const props = (body.event_properties || {}) as Record<string, unknown>;
    const custom = (body.custom_attributes ||
      props.custom_attributes ||
      {}) as Record<string, unknown>;
    const rawType = body.event_type.toLowerCase();

    let eventType: AttributionEventType = "install";
    if (
      rawType.includes("subscription_started") ||
      rawType.includes("subscription_renewed") ||
      rawType.includes("purchase") ||
      rawType.includes("trial_converted")
    ) {
      eventType = "purchase";
    } else if (rawType.includes("trial_started")) {
      eventType = "trial_started";
    }

    const store = String(props.store || body.store || "app_store").toLowerCase();
    const platform: MobilePlatform = store.includes("play")
      ? "android"
      : "ios";
    const priceUsd = Number(props.price_usd ?? props.price ?? 0);
    const revenueCents =
      eventType === "purchase" && Number.isFinite(priceUsd)
        ? Math.round(priceUsd * 100)
        : 0;

    return {
      provider: "adapty",
      eventType,
      platform,
      revenueCents,
      currency: String(props.currency || "USD"),
      productId: props.vendor_product_id
        ? String(props.vendor_product_id)
        : null,
      clickCode: custom.fc_click ? String(custom.fc_click) : null,
      contactId: custom.fc_contact ? String(custom.fc_contact) : null,
      flowId: custom.fc_flow ? String(custom.fc_flow) : null,
      postId: custom.fc_post ? String(custom.fc_post) : null,
    };
  }

  // Superwall native webhook format: { object: "event", type: "initial_purchase" | "renewal" | "trial_start", data: { price, currencyCode, store, productId, userAttributes } }
  if (
    typeof body.type === "string" &&
    body.data &&
    typeof body.data === "object"
  ) {
    const data = body.data as Record<string, unknown>;
    const attrs = (data.userAttributes ||
      data.user_attributes ||
      data.customAttributes ||
      {}) as Record<string, unknown>;
    const rawType = body.type.toLowerCase();

    let eventType: AttributionEventType = "install";
    if (
      rawType.includes("trial") ||
      String(data.periodType || data.period_type || "").toLowerCase() === "trial"
    ) {
      eventType = "trial_started";
    } else if (
      rawType.includes("purchase") ||
      rawType.includes("renewal") ||
      rawType.includes("conversion")
    ) {
      eventType = "purchase";
    }

    const store = String(data.store || "APP_STORE").toLowerCase();
    const platform: MobilePlatform = store.includes("play")
      ? "android"
      : store.includes("stripe") || store.includes("web")
      ? "web"
      : "ios";

    const priceNum = Number(data.price ?? data.proceeds ?? 0);
    const revenueCents =
      eventType === "purchase" && Number.isFinite(priceNum)
        ? Math.round(priceNum * 100)
        : 0;

    return {
      provider: "superwall",
      eventType,
      platform,
      revenueCents,
      currency: String(data.currencyCode || data.currency || "USD"),
      productId:
        data.productId || data.product_id
          ? String(data.productId || data.product_id)
          : null,
      clickCode: attrs.fc_click ? String(attrs.fc_click) : null,
      contactId: attrs.fc_contact ? String(attrs.fc_contact) : null,
      flowId: attrs.fc_flow ? String(attrs.fc_flow) : null,
      postId: attrs.fc_post ? String(attrs.fc_post) : null,
    };
  }

  // Adapty / Superwall / Custom flat format
  const providerRaw = String(body.provider || "custom").toLowerCase();
  const provider =
    providerRaw === "revenuecat" ||
    providerRaw === "adapty" ||
    providerRaw === "superwall"
      ? providerRaw
      : "custom";

  const rawType = String(body.eventType || body.event_type || "install").toLowerCase();
  let eventType: AttributionEventType = "install";
  if (rawType.includes("purchase") || rawType.includes("renewal") || rawType.includes("paid")) {
    eventType = "purchase";
  } else if (rawType.includes("trial")) {
    eventType = "trial_started";
  } else if (rawType.includes("click")) {
    eventType = "click";
  }

  const rawPlatform = String(body.platform || "ios").toLowerCase();
  const platform: MobilePlatform =
    rawPlatform === "android" ? "android" : rawPlatform === "web" ? "web" : "ios";

  const revenueCents =
    typeof body.revenueCents === "number"
      ? Math.round(body.revenueCents)
      : typeof body.revenue === "number"
      ? Math.round(body.revenue * 100)
      : 0;

  return {
    provider,
    eventType,
    platform,
    revenueCents: eventType === "purchase" ? revenueCents : 0,
    currency: String(body.currency || "USD"),
    productId: body.productId ? String(body.productId) : null,
    clickCode: body.clickCode ? String(body.clickCode) : null,
    contactId: body.contactId ? String(body.contactId) : null,
    flowId: body.flowId ? String(body.flowId) : null,
    postId: body.postId ? String(body.postId) : null,
  };
}

export function formatCurrency(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}
