import * as Schema from "effect/Schema";
import type { EnvironmentId } from "@t3tools/contracts";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { randomUUID } from "~/lib/utils";
import { useAtomCommand } from "~/state/use-atom-command";
import { terminalEnvironment } from "~/state/terminal";
import type { Card } from "./board";
import {
  resultsSchema,
  decodeIdeas,
  suggestionCommand,
  suggestionScript,
  type Batch,
} from "./suggestions";

const empty: readonly Batch[] = [];
export function useSuggestions(key: string, environmentId: EnvironmentId, cwd: string) {
  const [enabled, setEnabled] = useLocalStorage(key + ":suggest", true, Schema.Boolean);
  const [batches, setBatches] = useLocalStorage(key + ":ideas", empty, resultsSchema);
  const open = useAtomCommand(terminalEnvironment.open, { reportFailure: false });
  const write = useAtomCommand(terminalEnvironment.write, { reportFailure: false });
  const close = useAtomCommand(terminalEnvironment.close, { reportFailure: false });
  const generate = async (card: Card, range: string) => {
    if (!enabled || !range) return;
    const id = randomUUID();
    const batch: Batch = {
      id,
      target: card.settings.target,
      source: card.title,
      started: Date.now(),
      state: "running",
      ideas: [],
    };
    setBatches((old) => [batch, ...old].slice(0, 10));
    const session = { threadId: card.id, terminalId: "ideas-" + id };
    const input = {
      ...session,
      cwd,
      cols: 240,
      rows: 60,
      env: { KANBAN_IDEAS: suggestionScript, KANBAN_RANGE: range },
    };
    let ideas: Batch["ideas"] | undefined;
    try {
      const initial = await open({ environmentId, input });
      if (initial._tag === "Failure" || initial.value.status === "error") return;
      const sent = await write({
        environmentId,
        input: { ...session, data: suggestionCommand + "\recho BOARD_IDEAS_EXIT\r" },
      });
      if (sent._tag === "Failure") return;
      for (let i = 0; i < 90; i++) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        const snapshot = await open({ environmentId, input });
        if (snapshot._tag === "Failure") break;
        const output = snapshot.value.history.replace(/\u001b\[[0-9;?]*[a-zA-Z]/g, "");
        const encoded = output.match(
          /^BOARD_IDEAS_BEGIN\s+([a-zA-Z0-9+/=\s]+?)\s+BOARD_IDEAS_END/m,
        )?.[1];
        if (encoded) {
          ideas = decodeIdeas(encoded);
          break;
        }
        if (/^BOARD_IDEAS_EXIT\s*$/m.test(output)) break;
      }
    } finally {
      const result = ideas;
      setBatches((old) =>
        old.map((b) =>
          b.id === id ? { ...b, state: result ? "ready" : "failed", ideas: result ?? [] } : b,
        ),
      );
      await close({ environmentId, input: { ...session, deleteHistory: true } });
    }
  };
  const dismiss = (id: string) => setBatches((old) => old.filter((b) => b.id !== id));
  return { enabled, setEnabled, batches, dismiss, generate };
}
