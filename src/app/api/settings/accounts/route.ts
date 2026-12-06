import { NextResponse } from "next/server";
import {
  deleteInstagramAccount,
  listInstagramAccounts,
  upsertInstagramAccount,
} from "@/lib/instagram";

function mask(val: string): string {
  if (!val) return "";
  if (val.length <= 10) return "••••••••";
  return `${val.slice(0, 6)}••••••${val.slice(-4)}`;
}

export async function GET() {
  const accounts = listInstagramAccounts().map((a) => ({
    id: a.id,
    username: a.username,
    name: a.name,
    status: a.status,
    maskedToken: mask(a.accessToken),
    updatedAt: a.updatedAt,
  }));
  return NextResponse.json({ accounts });
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const id = String(body.id || "").trim();
  const username = String(body.username || "").trim();
  const accessToken = String(body.accessToken || "").trim();
  const name = body.name ? String(body.name).trim() : undefined;
  const status = body.status ? String(body.status).trim() : "connected";

  if (!id || !username) {
    return NextResponse.json(
      { error: "id and username are required" },
      { status: 400 }
    );
  }

  upsertInstagramAccount({ id, username, name, accessToken, status });
  return NextResponse.json({ ok: true, id, username }, { status: 201 });
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }
  deleteInstagramAccount(id);
  return NextResponse.json({ ok: true });
}
