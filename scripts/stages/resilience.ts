/** Stage 7: resilience scenarios on the local stack (tests/resilience), not a gate. */
import { c } from "../lib/proc.js";
import type { Stage } from "../lib/stage.js";
import { ensureDir } from "../lib/tools.js";
import { SCENARIOS } from "../../tests/resilience/scenarios.js";
import { setup } from "../../tests/resilience/lib.js";
import { down } from "../local-stack.js";
import { ensureStack, saveStackArtefacts, tailServices } from "./local.js";

export const stage7: Stage = {
  id: 7,
  name: "Resilience",
  gate: false,
  timeoutMs: 8 * 60_000 + 6 * 60_000, // two scenarios wait out a full 30 s window plus payouts
  async run(ctx) {
    ensureDir(ctx.dir);
    const fresh = !(await import("../local-stack.js")).readState();
    await ensureStack(ctx);
    if (fresh) ctx.note("Stage 7 brought the local stack up itself (stage 5 did not run in this invocation).");
    const stopTail = tailServices(true);
    try {
      const r = await setup((m) => ctx.log(c.dim(`   · ${m}`)));
      for (const sc of SCENARIOS) {
        ctx.log(c.bold(`▸ ${sc.name}`) + c.dim(` — ${sc.steps}`));
        const t0 = Date.now();
        try {
          const result = await sc.run(r);
          ctx.add({ name: `7 ${sc.name}`, status: "passed", message: result, durationMs: Date.now() - t0, gate: false });
          if (sc.kind === "expected-limit") ctx.note(`${sc.name}: ${result}. This is an expected limit, documented in [LIMITS.md](LIMITS.md).`);
        } catch (err) {
          ctx.add({ name: `7 ${sc.name}`, status: "failed", message: err instanceof Error ? err.message : String(err), durationMs: Date.now() - t0, gate: false });
        }
      }
    } finally {
      stopTail();
      saveStackArtefacts(ctx);
      if (!ctx.flags.keepStack) {
        await down({ log: (m) => ctx.log(c.dim(`[stack] ${m}`)) });
      } else {
        ctx.note("--keep-stack: the local stack is left running (npm run stack:down).");
      }
    }
  },
};
