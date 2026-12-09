import type {
  ChannelType,
  ContactRecord,
  FlowEdge,
  FlowNode,
  FlowRecord,
  MessageButton,
  MessageRecord,
} from "./types.ts";

export function serializeFlow(row: {
  id: string;
  name: string;
  description: string;
  channel: string;
  accountId?: string | null;
  projectId?: string | null;
  status: string;
  nodesJson: string;
  edgesJson: string;
  triggerCount: number;
  completedCount: number;
  createdAt: string;
  updatedAt: string;
}): FlowRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    channel: row.channel as ChannelType,
    accountId: row.accountId ?? null,
    projectId: row.projectId ?? null,
    status: row.status as "active" | "draft",
    nodes: JSON.parse(row.nodesJson) as FlowNode[],
    edges: JSON.parse(row.edgesJson) as FlowEdge[],
    triggerCount: row.triggerCount,
    completedCount: row.completedCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function serializeContact(row: {
  id: string;
  externalId?: string | null;
  firstName: string;
  lastName: string;
  username: string;
  avatarColor: string;
  channel: string;
  tagsJson: string;
  customFieldsJson: string;
  subscribed: number;
  lastActiveAt: string;
  createdAt: string;
}): ContactRecord {
  return {
    id: row.id,
    externalId: row.externalId ?? null,
    firstName: row.firstName,
    lastName: row.lastName,
    username: row.username,
    avatarColor: row.avatarColor,
    channel: row.channel as ChannelType,
    tags: JSON.parse(row.tagsJson) as string[],
    customFields: JSON.parse(row.customFieldsJson) as Record<string, string>,
    subscribed: Boolean(row.subscribed),
    lastActiveAt: row.lastActiveAt,
    createdAt: row.createdAt,
  };
}

export function serializeMessage(row: {
  id: string;
  contactId: string;
  flowId: string | null;
  sender: string;
  channel: string;
  eventType: string;
  content: string;
  buttonsJson: string;
  createdAt: string;
}): MessageRecord {
  return {
    id: row.id,
    contactId: row.contactId,
    flowId: row.flowId,
    sender: row.sender as "user" | "bot" | "agent",
    channel: row.channel as ChannelType,
    eventType: row.eventType as
      | "dm"
      | "comment"
      | "story_reply"
      | "button_click"
      | "tt_comment"
      | "tt_dm",
    content: row.content,
    buttons: JSON.parse(row.buttonsJson || "[]") as MessageButton[],
    createdAt: row.createdAt,
  };
}
