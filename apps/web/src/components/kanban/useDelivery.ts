import { useEffect, useRef, useState } from "react";
import type { EnvironmentId } from "@t3tools/contracts";
import { randomUUID } from "~/lib/utils";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useAtomCommand } from "~/state/use-atom-command";
import { terminalEnvironment } from "~/state/terminal";
import type { Card } from "./board";
import {
  applyDeployment,
  actionsCommand,
  actionsScript,
  decodeRuns,
  evaluateDelivery,
  type Delivery,
} from "./delivery";

export function useDelivery(
  environmentId: EnvironmentId,
  cwd: string,
  connection: string,
  watch: readonly Card[],
  update: (card: Card, previous: Delivery, next: Delivery) => void,
) {
  const open = useAtomCommand(terminalEnvironment.open, { reportFailure: false });
  const write = useAtomCommand(terminalEnvironment.write, { reportFailure: false });
  const close = useAtomCommand(terminalEnvironment.close, { reportFailure: false });
  const running = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useStableCallback(async () => {
    if (running.current) return;
    running.current = true;
    setRefreshing(true);
    try {
      for (const card of watch) {
        const job = card.delivery;
        if (!job) continue;
        const session = { threadId: card.id, terminalId: "actions-" + randomUUID() };
        const input = {
          ...session,
          cwd,
          cols: 240,
          rows: 60,
          env: { KANBAN_ACTIONS: actionsScript, KANBAN_SHA: job.sha },
        };
        let next: Delivery = { ...job, unavailable: true };
        try {
          const initial = await open({ environmentId, input });
          if (initial._tag === "Failure" || initial.value.status === "error") continue;
          const sent = await write({
            environmentId,
            input: { ...session, data: actionsCommand + "\recho T3_ACTIONS_EXIT\r" },
          });
          if (sent._tag === "Failure") continue;
          for (let i = 0; i < 20; i++) {
            await new Promise((resolve) => setTimeout(resolve, 750));
            const snapshot = await open({ environmentId, input });
            if (snapshot._tag === "Failure") break;
            const output = snapshot.value.history.replace(/\u001b\[[0-9;?]*[a-zA-Z]/g, "");
            const encoded = output.match(
              /^T3_ACTIONS_BEGIN\s+([a-zA-Z0-9+/=\s]+?)\s+T3_ACTIONS_END/m,
            )?.[1];
            if (encoded) {
              next = evaluateDelivery(job, decodeRuns(encoded));
              if (next.provider === "coolify" && next.phase === "deploying") {
                const repository = output.match(
                  /^T3_REPO ([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)$/m,
                )?.[1];
                const check = window.desktopBridge?.coolify;
                const result =
                  repository && connection && check
                    ? await check({
                        type: "check",
                        connection,
                        repository,
                        sha: job.sha,
                        branch: job.branch,
                      }).catch(() => null)
                    : null;
                next = applyDeployment(next, result ?? { state: "unavailable", name: "", url: "" });
              }
              break;
            }
            if (/^T3_ACTIONS_EXIT\s*$/m.test(output)) break;
          }
        } catch {
          // Preserve the last known phase when the terminal disconnects or returns partial JSON.
        } finally {
          await close({ environmentId, input: { ...session, deleteHistory: true } }).catch(
            () => undefined,
          );
          if (
            JSON.stringify(next.checks) !== JSON.stringify(job.checks) ||
            next.provider !== job.provider ||
            next.unmatched !== job.unmatched ||
            next.phase !== job.phase ||
            next.unavailable !== job.unavailable ||
            next.workflow !== job.workflow ||
            next.runUrl !== job.runUrl
          )
            update(card, job, next);
        }
      }
    } finally {
      running.current = false;
      setRefreshing(false);
    }
  });
  const key = watch.map((c) => c.id + ":" + c.delivery?.sha).join(",");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Poll GitHub Actions only while the board has unfinished remote deliveries.
  useEffect(() => {
    if (!key) return;
    const check = () => {
      if (!document.hidden) void refresh();
    };
    check();
    const interval = window.setInterval(check, 30000);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", check);
    };
  }, [key, refresh]);
  return { refresh, refreshing };
}
