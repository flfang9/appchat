import crypto from "node:crypto";
import type {
  ConditionNodeData,
  ContactRecord,
  TriggerNodeData,
  TriggerType,
} from "./types";

/**
 * Resolves single-brace spintax like "{Hey|Hi|Yo}" into a random variant
 * while leaving double-brace {{variables}} untouched.
 */
export function resolveSpintax(text: string): string {
  return text.replace(/(?<!\{)\{([^{}|]+\|[^{}]+)\}(?!\})/g, (_, group: string) => {
    const options = group
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean);
    if (options.length === 0) return "";
    return options[Math.floor(Math.random() * options.length)];
  });
}

const OPT_OUT_REGEX =
  /^\s*(stop|unsubscribe|opt\s*out|cancel\s*dms?|remove\s*me|stop\s+messaging(\s+me)?|leave\s+me\s+alone|dont\s+dm\s+me|don't\s+dm\s+me|spam)\s*[!.]*\s*$/i;

export function isOptOutMessage(text: string): boolean {
  return OPT_OUT_REGEX.test(text.trim());
}

export function interpolate(text: string, contact: ContactRecord): string {
  const withVars = text
    .replace(/\{\{\s*first_name\s*\}\}/gi, contact.firstName)
    .replace(/\{\{\s*last_name\s*\}\}/gi, contact.lastName)
    .replace(/\{\{\s*username\s*\}\}/gi, contact.username)
    .replace(/\{\{\s*custom\.([a-zA-Z0-9_]+)\s*\}\}/gi, (_, key: string) => {
      return contact.customFields[key] ?? "";
    });
  return resolveSpintax(withVars);
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 3;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => i);
  for (let j = 1; j <= b.length; j++) {
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= a.length; i++) {
      const temp = dp[i];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i] = Math.min(dp[i] + 1, dp[i - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[a.length];
}

export function matchesTrigger(
  triggerData: TriggerNodeData,
  eventType: TriggerType,
  text: string,
  postId?: string
): { matched: boolean; viaFuzzy?: boolean; exactPostMatch?: boolean } {
  if (triggerData.triggerType !== eventType) return { matched: false };

  // Enforce post-specific scoping on comment triggers
  const configuredPostId =
    typeof triggerData.postId === "string" ? triggerData.postId.trim() : "";
  const hasSpecificPost =
    configuredPostId !== "" && configuredPostId.toLowerCase() !== "any";

  let exactPostMatch = false;
  if (eventType === "ig_comment" || eventType === "tt_comment") {
    if (hasSpecificPost) {
      if (!postId || postId.trim() !== configuredPostId) {
        return { matched: false };
      }
      exactPostMatch = true;
    } else {
      // Prevent pre-built "upcoming" post automations from firing on unrelated live posts
      const postCtx = triggerData.postContext as { status?: string } | undefined;
      if (postCtx?.status === "upcoming" && postId) {
        return { matched: false };
      }
    }
  }

  const normalized = text.trim().toLowerCase();

  // Exclude keywords guard (prevents auto-DMing spam/negative comments)
  const excludeKws = (triggerData.excludeKeywords || [])
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
  if (excludeKws.some((k) => normalized.includes(k))) {
    return { matched: false };
  }

  const matchResult = (viaFuzzy?: boolean) => ({
    matched: true,
    ...(viaFuzzy ? { viaFuzzy: true } : {}),
    ...(exactPostMatch ? { exactPostMatch: true } : {}),
  });

  if (triggerData.matchMode === "any") {
    return matchResult();
  }

  const keywords = (triggerData.keywords || [])
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);

  if (keywords.length === 0) return matchResult();

  if (triggerData.matchMode === "exact") {
    if (keywords.some((k) => normalized === k)) {
      return matchResult();
    }
  } else {
    if (keywords.some((k) => normalized.includes(k))) {
      return matchResult();
    }
  }

  if (triggerData.fuzzyMatch !== false) {
    const words = normalized
      .replace(/[^a-z0-9\s]/gi, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    for (const kw of keywords) {
      if (kw.length < 4) continue;
      for (const word of words) {
        if (levenshtein(word, kw) <= 1) {
          return matchResult(true);
        }
      }
    }
  }

  return { matched: false };
}

export function pickPublicReply(
  data: TriggerNodeData,
  contact: ContactRecord
): string | undefined {
  const variants = (data.publicReplies || [])
    .map((r) => r.trim())
    .filter(Boolean);
  if (variants.length > 0) {
    const chosen = variants[Math.floor(Math.random() * variants.length)];
    return interpolate(chosen, contact);
  }
  if (data.publicReply?.trim()) {
    return interpolate(data.publicReply, contact);
  }
  return undefined;
}

export function evaluateCondition(
  cond: ConditionNodeData,
  contact: ContactRecord,
  lastText: string,
  ctx?: { clickedLink?: boolean }
): boolean {
  const targetVal = (cond.value || "").trim().toLowerCase();

  if (cond.field === "clicked_link") {
    const clicked = Boolean(ctx?.clickedLink);
    return cond.operator === "not_has" ? !clicked : clicked;
  }

  if (cond.field === "tag") {
    const hasTag = contact.tags.some((t) => t.toLowerCase() === targetVal);
    return cond.operator === "not_has" ? !hasTag : hasTag;
  }

  if (cond.field === "custom_field") {
    const actual = (contact.customFields[cond.key || ""] || "").toLowerCase();
    if (cond.operator === "contains") return actual.includes(targetVal);
    return actual === targetVal;
  }

  const msg = lastText.toLowerCase();
  if (cond.operator === "equals") return msg === targetVal;
  return msg.includes(targetVal);
}

export function verifyMetaHmac(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string
): boolean {
  if (!appSecret) return true;
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;
  const expected =
    "sha256=" +
    crypto.createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(signatureHeader, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyTikTokHmac(
  rawBody: string,
  signatureHeader: string | null,
  clientSecret: string
): boolean {
  if (!clientSecret) return true;
  if (!signatureHeader) return false;
  const parts = Object.fromEntries(
    signatureHeader.split(",").map((kv) => kv.split("=").map((s) => s.trim()))
  );
  if (!parts.t || !parts.s) return false;
  const expected = crypto
    .createHmac("sha256", clientSecret)
    .update(`${parts.t}.${rawBody}`, "utf8")
    .digest("hex");
  const a = Buffer.from(parts.s, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
