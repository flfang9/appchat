# AppChat TODO

## Dynamic Replies & AI
- [ ] Wire live LLM `ai_reply` node execution (`generateDynamicAiReply` via BYOK OpenAI / Anthropic) into the async Instagram & TikTok webhook handlers (`src/app/api/webhooks/instagram/route.ts`, `src/app/api/webhooks/tiktok/route.ts`) so `ai_reply` flow nodes generate real-time context-aware replies using `postContext` + Playbook Memory instead of falling back to synchronous Spintax templates.
