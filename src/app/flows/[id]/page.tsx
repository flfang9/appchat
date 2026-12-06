import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { flows } from "@/db/schema";
import { serializeFlow } from "@/lib/serializers";
import { AppShell } from "@/components/AppShell";
import { FlowBuilder } from "@/components/flow/FlowBuilder";

export const dynamic = "force-dynamic";

export default async function FlowEditorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const row = db.select().from(flows).where(eq(flows.id, id)).get();
  if (!row) {
    notFound();
  }

  const flow = serializeFlow(row);

  return (
    <AppShell fullBleed>
      <FlowBuilder initialFlow={flow} />
    </AppShell>
  );
}
