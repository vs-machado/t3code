import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { TooltipScrollDismissArea } from "./ui/tooltip";
import { randomUUID } from "~/lib/utils";
import { useDiffPanelStore } from "~/diffPanelStore";
import { useRightPanelStore } from "~/rightPanelStore";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useEffect, useEffectEvent, useState } from "react";
import { useGT } from "gt-react";
import { GitGraph, RefreshCw, X } from "lucide-react";
import { terminalEnvironment } from "~/state/terminal";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "./ui/button";
import { graphCommand, graphLimit, graphRows, parseGraph, type GraphCommit } from "./graphHistory";

export type GraphTarget = ScopedThreadRef & { cwd: string };
const colors = ["#38a1db", "#d69136", "#21b589", "#b77ce8", "#e46d89"];
const color = (lane: number) => colors[lane % colors.length];
const x = (lane: number) => 10 + lane * 13;

export function LocalGraph({ target, close }: { target: GraphTarget; close: () => void }) {
  const gt = useGT();
  const open = useAtomCommand(terminalEnvironment.open, { reportFailure: false });
  const write = useAtomCommand(terminalEnvironment.write, { reportFailure: false });
  const dispose = useAtomCommand(terminalEnvironment.close, { reportFailure: false });
  const [commits, setCommits] = useState<GraphCommit[]>([]);
  const [branch, setBranch] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const openCommit = (sha: string) => {
    const ref = { environmentId: target.environmentId, threadId: target.threadId };
    useDiffPanelStore.getState().selectCommit(ref, sha, null);
    useRightPanelStore.getState().open(ref, "diff");
    setSelected(sha);
  };
  const load = async () => {
    const { environmentId, threadId, cwd } = target;
    const session = { threadId, terminalId: "graph-" + randomUUID() };
    const request = { environmentId, input: { ...session, cwd, cols: 1000, rows: 400 } };
    setBusy(true);
    setError(false);
    try {
      const initial = await open(request);
      if (initial._tag === "Failure" || initial.value.status === "error") throw new Error();
      // Never send user or repository text to the shell. Use a fresh PTY so
      // a running command in a user's terminal cannot receive this input.
      const sent = await write({
        environmentId,
        input: { ...session, data: graphCommand + "\recho T3_GRAPH_DONE\r" },
      });
      if (sent._tag === "Failure") throw new Error();
      for (let i = 0; i < 16; i++) {
        await new Promise((resolve) => setTimeout(resolve, i === 0 ? 350 : 500));
        const snapshot = await open(request);
        if (snapshot._tag === "Failure") throw new Error();
        const history = snapshot.value.history.replace(/\u001b\[[0-9;?]*[a-zA-Z]/g, "");
        const data = parseGraph(history);
        if (
          /(?:^|[\r\n])\s*T3_GRAPH_DONE\s*(?:[\r\n]|$)/.test(history) ||
          (i === 15 && data.length)
        ) {
          if (!data.length && /fatal:|not recognized|not found/i.test(history)) throw new Error();
          setCommits(data);
          setBranch((current) => (data.some((c) => c.refs.includes(current)) ? current : ""));
          return;
        }
      }
      throw new Error();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
      await dispose({ environmentId, input: { ...session, deleteHistory: true } });
    }
  };
  const initialLoad = useEffectEvent(load);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- start the temporary Git terminal once when the graph opens
  useEffect(() => {
    const timer = setTimeout(() => void initialLoad(), 0);
    return () => clearTimeout(timer);
  }, []);
  const rows = graphRows(commits, branch);
  const width = x(Math.max(0, ...rows.map((r) => r.lane))) + 12;
  return (
    <section className="@container/graph flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b px-2 text-xs">
        <GitGraph className="size-4" />
        <strong className="hidden shrink-0 @[360px]/graph:block">{gt`Git Graph`}</strong>
        <select
          className="min-w-0 flex-1 truncate rounded border bg-background p-1"
          aria-label={gt`Local branches`}
          value={branch}
          onChange={(e) => setBranch(e.target.value)}
        >
          <option value="">{gt`All local branches`}</option>
          {commits
            .flatMap((c) => c.refs)
            .map((ref) => (
              <option key={ref} value={ref}>
                {ref}
              </option>
            ))}
        </select>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={gt`Refresh graph`}
          disabled={busy}
          onClick={() => void load()}
        >
          <RefreshCw className={busy ? "animate-spin" : ""} />
        </Button>
        <Button variant="ghost" size="icon-xs" aria-label={gt`Close graph`} onClick={close}>
          <X />
        </Button>
      </div>
      {error && (
        <p
          role="alert"
          className="p-3 text-xs text-destructive"
        >{gt`Could not read Git history. Check the repository and terminal access, then refresh.`}</p>
      )}
      {!busy && !error && !commits.length && (
        <p className="p-4 text-sm">{gt`No local commits yet.`}</p>
      )}
      <TooltipScrollDismissArea className="min-h-0 overflow-auto">
        {rows.map(({ commit: c, lane, incoming, edges }) => (
          <SharedTooltipTrigger
            key={c.hash}
            side="right"
            sideOffset={8}
            className="max-w-96"
            label={
              <div className="max-h-[min(50vh,24rem)] overflow-y-auto py-1 text-left leading-relaxed wrap-anywhere">
                <strong className="block">{c.subject}</strong>
                {c.body && (
                  <div className="mt-1.5 whitespace-pre-wrap text-muted-foreground">{c.body}</div>
                )}
              </div>
            }
            render={
              <button
                aria-pressed={selected === c.hash}
                className="flex h-12 w-full items-center gap-2 px-2 text-left hover:bg-muted aria-pressed:bg-primary/10 border-l-2 border-transparent aria-pressed:border-primary"
                aria-label={gt`Open diff for ${{ sha: c.hash.slice(0, 8) }} ? ${{ subject: c.subject }}`}
                onClick={() => openCommit(c.hash)}
              >
                <svg aria-hidden width={width} height={48} className="shrink-0 overflow-visible">
                  {incoming && <path d={`M${x(lane)} 0v24`} stroke={color(lane)} strokeWidth="2" />}
                  {edges.map(({ from, to, start }) => (
                    <path
                      key={from + "-" + to}
                      d={`M${x(from)} ${start} V24 C${x(from)} 40 ${x(to)} 32 ${x(to)} 48`}
                      stroke={color(to)}
                      fill="none"
                      strokeWidth="2"
                    />
                  ))}
                  <circle
                    cx={x(lane)}
                    cy={24}
                    r={4}
                    fill={color(lane)}
                    stroke="var(--background)"
                    strokeWidth="1.5"
                  />
                </svg>
                <span className="min-w-0 flex-1 text-xs">
                  <span className="block truncate">
                    {c.refs.length > 0 && (
                      <span className="mr-2 rounded bg-primary/10 px-1 text-primary">
                        {c.refs.join(", ")}
                      </span>
                    )}
                    {c.subject}
                  </span>
                  <span className="mt-1 block truncate text-muted-foreground">
                    <code>{c.hash.slice(0, 8)}</code> · {c.author} ·{" "}
                    {new Date(c.time).toLocaleDateString()}
                  </span>
                </span>
              </button>
            }
          />
        ))}
      </TooltipScrollDismissArea>
      <div className="mt-auto shrink-0 border-t px-3 py-2 text-xs text-muted-foreground">{gt`Local history · up to ${{ count: graphLimit }} commits`}</div>
    </section>
  );
}
