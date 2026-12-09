export type ChannelType = "instagram" | "tiktok" | "whatsapp" | "messenger";

export type TriggerType =
  | "ig_comment"
  | "dm_keyword"
  | "story_reply"
  | "tt_comment"
  | "tt_dm_keyword";

export type FlowNodeType =
  | "trigger"
  | "message"
  | "delay"
  | "condition"
  | "action"
  | "ab_split"
  | "ai_reply";

export interface MessageButton {
  id: string;
  label: string;
  type: "quick_reply" | "url";
  url?: string;
}

export interface TriggerNodeData {
  label: string;
  triggerType: TriggerType;
  keywords: string[];
  excludeKeywords?: string[];
  matchMode: "contains" | "exact" | "any";
  fuzzyMatch?: boolean;
  cooldownHours?: number;
  postId?: string;
  postCaption?: string;
  publicReply?: string;
  publicReplies?: string[];
  [key: string]: unknown;
}

export interface MessageNodeData {
  label: string;
  text: string;
  buttons: MessageButton[];
  imageUrl?: string;
  androidUrl?: string;
  [key: string]: unknown;
}

export interface DelayNodeData {
  label: string;
  duration: number;
  unit: "seconds" | "minutes" | "hours";
  [key: string]: unknown;
}

export interface ConditionNodeData {
  label: string;
  field: "tag" | "custom_field" | "last_message" | "clicked_link";
  operator: "has" | "not_has" | "equals" | "contains";
  key?: string;
  value: string;
  [key: string]: unknown;
}

export interface ActionNodeData {
  label: string;
  actionType: "add_tag" | "remove_tag" | "set_field" | "http_webhook";
  tag?: string;
  fieldKey?: string;
  fieldValue?: string;
  webhookUrl?: string;
  [key: string]: unknown;
}

export interface AbSplitNodeData {
  label: string;
  splitPercentA: number;
  labelA?: string;
  labelB?: string;
  [key: string]: unknown;
}

export interface AiReplyNodeData {
  label: string;
  systemPrompt: string;
  fallbackText: string;
  ctaLabel?: string;
  ctaUrl?: string;
  [key: string]: unknown;
}

export type AnyNodeData =
  | TriggerNodeData
  | MessageNodeData
  | DelayNodeData
  | ConditionNodeData
  | ActionNodeData
  | AbSplitNodeData
  | AiReplyNodeData;

export interface FlowNode {
  id: string;
  type: FlowNodeType;
  position: { x: number; y: number };
  data: AnyNodeData;
}

export interface FlowEdge {
  id: string;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
  animated?: boolean;
  label?: string;
}

export interface FlowRecord {
  id: string;
  name: string;
  description: string;
  channel: ChannelType;
  accountId?: string | null;
  projectId?: string | null;
  status: "active" | "draft";
  nodes: FlowNode[];
  edges: FlowEdge[];
  triggerCount: number;
  completedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ContactRecord {
  id: string;
  externalId?: string | null;
  firstName: string;
  lastName: string;
  username: string;
  avatarColor: string;
  channel: ChannelType;
  tags: string[];
  customFields: Record<string, string>;
  subscribed: boolean;
  lastActiveAt: string;
  createdAt: string;
  messageCount?: number;
  lastMessage?: string;
}

export interface MessageRecord {
  id: string;
  contactId: string;
  flowId: string | null;
  sender: "user" | "bot" | "agent";
  channel: ChannelType;
  eventType:
    | "dm"
    | "comment"
    | "story_reply"
    | "button_click"
    | "tt_comment"
    | "tt_dm";
  content: string;
  buttons: MessageButton[];
  createdAt: string;
}

export interface ExecutionStepTrace {
  nodeId: string;
  nodeType: FlowNodeType;
  label: string;
  detail: string;
  messageId?: string;
}

export interface SimulationResult {
  matchedFlowId: string | null;
  matchedFlowName: string | null;
  publicReply?: string;
  messages: MessageRecord[];
  trace: ExecutionStepTrace[];
  updatedContact: ContactRecord;
  skippedByCooldown?: boolean;
  scheduledJobId?: string;
  variant?: "A" | "B";
}
