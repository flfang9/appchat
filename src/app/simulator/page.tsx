import { AppShell } from "@/components/AppShell";
import { InstagramSimulator } from "@/components/simulator/InstagramSimulator";

export default function SimulatorPage() {
  return (
    <AppShell>
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="pb-6 border-b border-zinc-200/80">
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-zinc-950">
            Simulator
          </h1>
          <p className="text-xs text-zinc-500 mt-1">
            Test Instagram and TikTok comment triggers, DM keywords, quick-reply
            branches, and live execution traces locally.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7">
            <InstagramSimulator />
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-xl bg-white border border-zinc-200/80 p-5 space-y-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Test Scenarios
              </div>

              <div className="space-y-3 text-xs text-zinc-600">
                <div className="rounded-lg bg-zinc-50 border border-zinc-200/60 p-3.5 space-y-1">
                  <div className="font-semibold text-zinc-950">
                    1. Comment-to-DM + Typo Tolerance
                  </div>
                  <p>
                    In <strong>Reel Comment</strong> mode, try{" "}
                    <code className="px-1.5 py-0.5 rounded bg-white border border-zinc-200 font-mono text-zinc-900">
                      GUIDE
                    </code>{" "}
                    or even a typo like{" "}
                    <code className="px-1.5 py-0.5 rounded bg-white border border-zinc-200 font-mono text-zinc-900">
                      GUDE
                    </code>
                    . Watch the rotating public reply fire and the DM thread
                    open automatically.
                  </p>
                </div>

                <div className="rounded-lg bg-zinc-50 border border-zinc-200/60 p-3.5 space-y-1">
                  <div className="font-semibold text-zinc-950">
                    2. Condition Branching
                  </div>
                  <p>
                    In <strong>Direct DM</strong> mode, send{" "}
                    <code className="px-1.5 py-0.5 rounded bg-white border border-zinc-200 font-mono text-zinc-900">
                      PRICE
                    </code>{" "}
                    as <strong>Sarah Chen</strong> (has <code className="font-mono">#vip</code>) vs{" "}
                    <strong>Marcus Rivera</strong> (standard trial path).
                  </p>
                </div>

                <div className="rounded-lg bg-zinc-50 border border-zinc-200/60 p-3.5 space-y-1">
                  <div className="font-semibold text-zinc-950">
                    3. Persisted to SQLite
                  </div>
                  <p>
                    Every run updates Contacts, Live Chat, and per-node canvas
                    conversion stats immediately.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
