import type { ContactRecord, MessageRecord } from "./types.ts";
import type { PostContext } from "./post-automation.ts";
import { interpolate } from "./rules.ts";

export interface DynamicReplyInput {
  contact: ContactRecord;
  recentMessages: MessageRecord[];
  systemPrompt?: string;
  fallbackText?: string;
  tone?: string;
  postContext?: PostContext | null;
  playbookContext?: string;
}

export async function generateDynamicAiReply(
  input: DynamicReplyInput
): Promise<{ text: string; provider: "openai" | "anthropic" | "fallback" }> {
  const fallback = interpolate(
    input.fallbackText ||
      "{Hey|Hi|Yo} {{first_name}}! Thanks for reaching out — happy to help with that.",
    input.contact
  );

  const threadSummary = input.recentMessages
    .slice(-10)
    .map((m) => `${m.sender === "user" ? input.contact.username : "You"}: ${m.content}`)
    .join("\n");

  const postContextBlock = input.postContext
    ? [
        "Video/Post Context the contact came from:",
        input.postContext.topic ? `- Topic: ${input.postContext.topic}` : "",
        input.postContext.hook ? `- Hook: ${input.postContext.hook}` : "",
        input.postContext.appName ? `- App/Product: ${input.postContext.appName}` : "",
        input.postContext.caption
          ? `- Caption: ${input.postContext.caption.slice(0, 400)}`
          : "",
        input.postContext.transcript
          ? `- Transcript: ${input.postContext.transcript.slice(0, 500)}`
          : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "";

  const system = [
    input.systemPrompt ||
      "You are a concise, friendly mobile app founder replying 1:1 in Instagram/TikTok DMs. Keep replies under 2 short sentences, natural, human, never spammy or robotic.",
    input.tone ? `Tone: ${input.tone}` : "",
    postContextBlock,
    input.playbookContext?.trim() ? input.playbookContext.trim() : "",
    `Contact: ${input.contact.firstName} (${input.contact.username}), tags: [${input.contact.tags.join(", ")}], memory: ${JSON.stringify(input.contact.customFields)}`,
  ]
    .filter(Boolean)
    .join("\n");

  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (openaiKey) {
    try {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || "gpt-4o-mini",
          max_tokens: 180,
          temperature: 0.7,
          messages: [
            { role: "system", content: system },
            {
              role: "user",
              content: `Recent 1:1 DM thread:\n${threadSummary}\n\nWrite the next natural 1:1 reply:`,
            },
          ],
        }),
      });
      const json = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const out = json.choices?.[0]?.message?.content?.trim();
      if (res.ok && out) return { text: out, provider: "openai" };
    } catch {
      // Fall through cleanly
    }
  }

  const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (anthropicKey) {
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": anthropicKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: process.env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest",
          max_tokens: 180,
          system,
          messages: [
            {
              role: "user",
              content: `Recent 1:1 DM thread:\n${threadSummary}\n\nWrite the next natural 1:1 reply:`,
            },
          ],
        }),
      });
      const json = (await res.json()) as {
        content?: { type?: string; text?: string }[];
      };
      const out = json.content?.find((c) => c.type === "text")?.text?.trim();
      if (res.ok && out) return { text: out, provider: "anthropic" };
    } catch {
      // Fall through cleanly
    }
  }

  return { text: fallback, provider: "fallback" };
}
