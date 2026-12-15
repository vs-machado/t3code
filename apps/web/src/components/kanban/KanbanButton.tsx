import { lazy, Suspense, useRef, useState } from "react";
import { useGT } from "gt-react";
import { useNavigate } from "@tanstack/react-router";
import type { ModelSelection, RuntimeMode, ThreadId } from "@t3tools/contracts";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  ArrowLeft,
  Check,
  Columns3,
  GitBranch,
  Plus,
  Send,
  Settings2,
  ExternalLink,
  LoaderCircle,
  ChevronRight,
} from "lucide-react";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { newMessageId, newThreadId, cn } from "~/lib/utils";
import { useThreadShellsForProjectRefs } from "~/state/entities";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { threadEnvironment } from "~/state/threads";
import { vcsEnvironment } from "~/state/vcs";
import { useEnvironmentQuery } from "~/state/query";
import { buildThreadRouteParams } from "~/threadRoutes";
import { useDiffPanelStore } from "~/diffPanelStore";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  boardSchema,
  defaults,
  laneFor,
  lanes,
  launchInput,
  settingsSchema,
  type Card,
  type Lane,
  type Settings,
} from "./board";
import { TaskSettings, field } from "./TaskSettings";
import { useFinishTask } from "./useFinishTask";

const DiffPanel = lazy(() => import("../DiffPanel"));
type Props = {
  project: EnvironmentProject;
  readModel: () => ModelSelection;
  runtimeMode: RuntimeMode;
  canStart: boolean;
  canMerge: boolean;
};
const empty: readonly Card[] = [];
const dots = ["bg-slate-400", "bg-sky-500", "bg-amber-500", "bg-emerald-500"];

export function KanbanButton(props: Props) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const key = JSON.stringify([props.project.environmentId, props.project.id]);
  return (
    <>
      <SharedTooltipTrigger
        label={gt`Project Kanban`}
        render={
          <Button
            className="mr-2 [-webkit-app-region:no-drag]"
            variant="ghost"
            size="compact"
            aria-label={gt`Open Kanban`}
            onClick={() => setOpen(true)}
          >
            <Columns3 />
            <span className="hidden lg:inline">{gt`Kanban`}</span>
          </Button>
        }
      />
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <DialogPopup
          bottomStickOnMobile={false}
          showCloseButton={!busy}
          className="h-[92dvh] max-w-none overflow-hidden"
        >
          {open && (
            <Board
              {...props}
              key={key}
              storageKey={"t3:kanban:v1:" + key}
              close={() => setOpen(false)}
              lock={setBusy}
            />
          )}
        </DialogPopup>
      </Dialog>
    </>
  );
}

function Board({
  project,
  readModel,
  runtimeMode,
  canStart,
  canMerge,
  storageKey,
  close,
  lock,
}: Props & { storageKey: string; close: () => void; lock: (busy: boolean) => void }) {
  const gt = useGT();
  const navigate = useNavigate();
  const { environmentId, id: projectId, workspaceRoot } = project;
  const [cards, setCards] = useLocalStorage(storageKey, empty, boardSchema);
  const [settings, setSettings] = useLocalStorage(
    storageKey + ":defaults",
    defaults,
    settingsSchema,
  );
  const threads = useThreadShellsForProjectRefs([{ environmentId, projectId }]);
  const byId = new Map(threads.map((t) => [t.id, t]));
  const status = useEnvironmentQuery(
    vcsEnvironment.status({ environmentId, input: { cwd: workspaceRoot } }),
  );
  const refs = useEnvironmentQuery(
    vcsEnvironment.listRefs({ environmentId, input: { cwd: workspaceRoot, refKind: "local" } }),
  );
  const branches = refs.data?.refs.map((r) => r.name) ?? [];
  const current = status.data?.refName ?? refs.data?.refs.find((r) => r.current)?.name ?? null;
  const config = { ...settings, target: settings.target || current || "" };
  const start = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const integrate = useFinishTask(environmentId);
  const [busy, setBusy] = useState<ThreadId | null>(null);
  const pending = useRef(false);
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<Card | null>(null);
  const [preferences, setPreferences] = useState<Settings | null>(null);
  const [selected, setSelected] = useState<ThreadId | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [commit, setCommit] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [over, setOver] = useState<Lane | null>(null);
  const [drag, setDrag] = useState<ThreadId | null>(null);
  const names: Record<Lane, string> = {
    pending: gt`Pending`,
    implementing: gt`Implementation`,
    review: gt`Agent turn done`,
    done: gt`Completed`,
  };
  const lane = (c: Card) => laneFor(c, byId.get(c.id)?.latestRun);
  const task = cards.find((c) => c.id === selected);
  const thread = task ? byId.get(task.id) : undefined;
  const ref = task ? { environmentId, threadId: task.id } : null;
  const cwd =
    thread?.worktreePath ?? (task && !task.settings.worktree && thread ? workspaceRoot : null);
  const checkout = useEnvironmentQuery(
    cwd
      ? vcsEnvironment.status({ environmentId, input: { cwd, omitWorkingTreeFiles: false } })
      : null,
  );
  const source = checkout.data?.refName;
  const dirty = checkout.data?.hasWorkingTreeChanges;
  const save = (card: Card) =>
    setCards((old) =>
      old.some((c) => c.id === card.id)
        ? old.map((c) => (c.id === card.id ? card : c))
        : [...old, card],
    );
  const back = () => {
    setSelected(null);
    setEditor(null);
    setPreferences(null);
    setError("");
    setPrompt("");
    setFinishing(false);
    setCommit(false);
  };
  const inspect = (card: Card, finish = false) => {
    back();
    if (lane(card) === "pending") {
      setEditor(card);
      return;
    }
    useDiffPanelStore
      .getState()
      .selectBranchBaseRef({ environmentId, threadId: card.id }, card.base || null);
    setSelected(card.id);
    setFinishing(finish);
  };
  const execute = async (card: Card, action: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(card.id);
    lock(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : gt`Task action failed. Check the thread and try again.`,
      );
    } finally {
      pending.current = false;
      setBusy(null);
      lock(false);
    }
  };
  const launch = (card: Card) =>
    execute(card, async () => {
      if (!canStart) throw new Error(gt`This environment cannot start a thread.`);
      if (byId.has(card.id)) {
        inspect(card);
        return;
      }
      const base = card.settings.target.trim() || current || "";
      if (card.settings.worktree && !base)
        throw new Error(gt`Choose a local base branch for this worktree.`);
      const result = await start({
        environmentId,
        input: launchInput(card, project, readModel(), runtimeMode, base, current),
      });
      if (result._tag === "Failure") throw squashAtomCommandFailure(result);
      save({ ...card, settings: { ...card.settings, target: base }, base, state: "implementing" });
      back();
    });
  const resume = (card: Card) =>
    execute(card, async () => {
      if (!thread || !prompt.trim() || !canStart || !cwd) return;
      const result = await start({
        environmentId,
        input: {
          threadId: card.id,
          message: {
            messageId: newMessageId(),
            role: "user",
            text: prompt.trim(),
            attachments: [],
          },
          runtimeMode: thread.runtimeMode,
          interactionMode: "default",
          createdAt: new Date().toISOString(),
          dispatchMode: "start",
        },
      });
      if (result._tag === "Failure") throw squashAtomCommandFailure(result);
      save({
        ...card,
        state: "implementing",
        previousRun: thread.latestRun?.runId ?? null,
        receipt: "",
      });
      back();
    });
  const finish = (card: Card) =>
    execute(card, async () => {
      if (!canMerge || !cwd || !source || lane(card) !== "review" || !card.settings.target.trim())
        throw new Error(gt`Check the task checkout and destination before merging.`);
      if (thread?.branch && thread.branch !== source)
        throw new Error(gt`The task checkout changed branches. Verify the branch in the thread.`);
      const receipt = await integrate(card, cwd, source, commit && !!dirty);
      save({ ...card, state: "done", receipt });
      back();
    });
  const move = (card: Card, to: Lane) => {
    const from = lane(card);
    if (from === to || busy) return;
    setError("");
    if (from === "pending" && to === "implementing") {
      void launch(card);
      return;
    }
    if (from === "review" && to === "done") {
      inspect(card, true);
      return;
    }
    if ((from === "review" || from === "done") && to === "implementing") {
      inspect(card);
      return;
    }
    if (from === "done" && to === "review") {
      save({ ...card, state: "review", receipt: "" });
      return;
    }
    setError(
      gt`Start a pending task in Implementation. Wait for the turn to finish before completing it.`,
    );
  };
  const detail = !!(task || editor || preferences);
  const create = () => {
    back();
    setEditor({
      id: newThreadId(),
      title: "",
      description: "",
      settings: config,
      state: "pending",
      base: "",
      previousRun: null,
      receipt: "",
    });
  };
  const setOptions = (value: Settings) => {
    if (task) save({ ...task, settings: value });
    setCommit(false);
    setError("");
  };
  return (
    <>
      <header className="flex shrink-0 items-center gap-3 border-b py-3 pl-5 pr-14">
        {detail ? (
          <Button
            aria-label={gt`Back to board`}
            variant="ghost"
            size="icon-sm"
            disabled={!!busy}
            onClick={back}
          >
            <ArrowLeft />
          </Button>
        ) : (
          <Columns3 className="size-5" />
        )}
        <DialogTitle className="min-w-0">
          <span className="block truncate">
            {task?.title ??
              (preferences ? gt`Project defaults` : editor ? gt`Pending task` : gt`Kanban`)}
          </span>
        </DialogTitle>
        <span className="truncate text-xs text-muted-foreground">{project.title}</span>
        <div className="ml-auto flex items-center gap-2">
          {busy && <LoaderCircle className="size-4 animate-spin" />}
          {!detail && (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={!!busy}
                onClick={() => setPreferences(config)}
              >
                <Settings2 />
                {gt`Defaults`}
              </Button>
              <Button size="sm" disabled={!!busy} onClick={create}>
                <Plus />
                {gt`New task`}
              </Button>
            </>
          )}
          {task && ref && thread && (
            <Button
              size="sm"
              variant="outline"
              disabled={!!busy}
              onClick={() => {
                close();
                void navigate({
                  to: "/$environmentId/$threadId",
                  params: buildThreadRouteParams(ref),
                });
              }}
            >
              <ExternalLink />
              {gt`Open thread`}
            </Button>
          )}
        </div>
      </header>
      {error && (
        <p
          role="alert"
          className="shrink-0 border-b bg-destructive/5 px-5 py-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {preferences || editor ? (
        <div className="min-h-0 overflow-auto scrollbar-gutter-both">
          <form
            className="mx-auto grid max-w-xl gap-5 p-7"
            onSubmit={(e) => {
              e.preventDefault();
              if (preferences) setSettings({ ...preferences, target: preferences.target.trim() });
              if (editor && editor.title.trim())
                save({
                  ...editor,
                  title: editor.title.trim(),
                  description: editor.description.trim(),
                  settings: { ...editor.settings, target: editor.settings.target.trim() },
                });
              back();
            }}
          >
            {editor ? (
              <>
                <label className="grid gap-2 text-sm">
                  {gt`Task title`}
                  <input
                    className={field}
                    required
                    maxLength={120}
                    value={editor.title}
                    onChange={(e) => setEditor({ ...editor, title: e.target.value })}
                  />
                </label>
                <label className="grid gap-2 text-sm">
                  {gt`Instructions for the agent`}
                  <textarea
                    className={field}
                    rows={6}
                    value={editor.description}
                    onChange={(e) => setEditor({ ...editor, description: e.target.value })}
                  />
                </label>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">{gt`Defaults apply to new cards in this project. Leave the destination empty to use the current branch.`}</p>
            )}
            <TaskSettings
              value={preferences ?? editor!.settings}
              branches={branches}
              change={(value) =>
                editor ? setEditor({ ...editor, settings: value }) : setPreferences(value)
              }
            />
            {editor && (
              <p className="text-xs text-muted-foreground">{gt`Moving this card to Implementation starts a thread with the current composer model. The destination is also the base of a new worktree.`}</p>
            )}
            {editor && cards.some((c) => c.id === editor.id) && (
              <Button
                type="button"
                disabled={!!busy || !editor.title.trim() || !canStart}
                onClick={() => void launch({ ...editor, title: editor.title.trim() })}
              >{gt`Start implementation`}</Button>
            )}
            <Button
              type="submit"
              disabled={!!busy || (!!editor && !editor.title.trim())}
            >{gt`Save`}</Button>
          </form>
        </div>
      ) : task && ref ? (
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <aside className="flex max-h-80 shrink-0 flex-col gap-4 overflow-y-auto border-r p-4 md:max-h-none md:w-80">
            <div className="text-xs font-medium text-muted-foreground">
              {names[lane(task)]} · {thread?.latestRun?.status}
            </div>
            <p className="text-sm whitespace-pre-wrap wrap-anywhere">
              {task.description || task.title}
            </p>
            <div className="rounded-lg border bg-muted/30 p-3 text-xs break-all">
              <GitBranch className="mr-1 inline size-3" />
              {source ?? thread?.branch} → {task.settings.target}
              <div className="mt-1 text-muted-foreground">{cwd}</div>
            </div>
            {task.receipt && <p className="text-xs text-foreground">{task.receipt}</p>}
            {thread && (thread.hasPendingApprovals || thread.hasPendingUserInput) && (
              <p className="text-xs text-muted-foreground">{gt`Open the thread to answer the agent’s request.`}</p>
            )}
            {finishing ? (
              <>
                <TaskSettings
                  locked
                  value={task.settings}
                  change={setOptions}
                  branches={branches}
                />
                {dirty && (
                  <label className="flex gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={commit}
                      onChange={(e) => setCommit(e.target.checked)}
                    />
                    {gt`Commit all changes in this checkout, including new files, using the task title.`}
                  </label>
                )}
                <p className="text-xs text-muted-foreground">
                  {task.settings.github
                    ? gt`Push to origin, open or reuse a pull request and rebase merge on GitHub.`
                    : source === task.settings.target
                      ? gt`Already on the destination. No rebase is needed.`
                      : gt`Replay the task commits onto the local destination and advance it without a merge commit.`}
                </p>
                {!canMerge && (
                  <p className="text-xs text-destructive">{gt`Terminal and Git write access are required.`}</p>
                )}
                <Button
                  disabled={
                    !!busy ||
                    !source ||
                    !canMerge ||
                    !task.settings.target.trim() ||
                    (!!dirty && !commit) ||
                    lane(task) !== "review"
                  }
                  onClick={() => void finish(task)}
                >
                  <GitBranch />
                  {task.settings.github
                    ? gt`Push and merge PR`
                    : task.settings.push
                      ? gt`Complete and push`
                      : gt`Complete locally`}
                </Button>
                <Button
                  variant="outline"
                  disabled={!!busy}
                  onClick={() => setFinishing(false)}
                >{gt`Cancel`}</Button>
              </>
            ) : (
              <>
                {lane(task) !== "implementing" && (
                  <>
                    <label className="grid gap-2 text-sm">
                      {gt`Next prompt`}
                      <textarea
                        rows={4}
                        className={field}
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                      />
                    </label>
                    <Button
                      variant="outline"
                      disabled={!!busy || !prompt.trim() || !canStart || !cwd}
                      onClick={() => void resume(task)}
                    >
                      <Send />
                      {gt`Continue in this thread`}
                    </Button>
                  </>
                )}
                {lane(task) === "review" && (
                  <Button disabled={!!busy} onClick={() => setFinishing(true)}>
                    <Check />
                    {gt`Review and complete`}
                  </Button>
                )}
              </>
            )}
          </aside>
          <div className="min-h-0 min-w-0 flex-1">
            {cwd ? (
              <Suspense fallback={<LoaderCircle className="m-auto animate-spin" />}>
                <DiffPanel
                  kanban
                  mode="embedded"
                  threadRef={ref}
                  composerDraftTarget={ref}
                  workspaceMutationId={thread?.updatedAt ?? null}
                  visible
                />
              </Suspense>
            ) : (
              <p className="p-6 text-sm text-muted-foreground">{gt`Waiting for the task checkout. Open the thread to check its status.`}</p>
            )}
          </div>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 gap-3 overflow-auto bg-muted/20 p-4 [grid-template-columns:repeat(4,minmax(15rem,1fr))]">
          {lanes.map((column, index) => {
            const items = cards.filter((c) => lane(c) === column);
            return (
              <section
                key={column}
                aria-label={names[column]}
                className={cn(
                  "flex min-h-0 flex-col gap-3 rounded-xl border bg-muted/30 p-3",
                  over === column && "border-primary bg-primary/5",
                )}
                onDragOver={(e) => {
                  if (drag) {
                    e.preventDefault();
                    setOver(column);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver(null);
                  setDrag(null);
                  const c = cards.find((c) => c.id === drag);
                  if (c) move(c, column);
                }}
              >
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <span className={cn("size-2 rounded-full", dots[index])} />
                  {names[column]}
                  <span className="ml-auto text-xs text-muted-foreground">{items.length}</span>
                </h3>
                <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
                  {items.map((c) => {
                    const t = byId.get(c.id);
                    return (
                      <button
                        type="button"
                        key={c.id}
                        draggable={!busy}
                        disabled={!!busy}
                        onDragStart={(e) => {
                          e.dataTransfer.setData("text/plain", c.id);
                          e.dataTransfer.effectAllowed = "move";
                          setDrag(c.id);
                        }}
                        onDragEnd={() => {
                          setOver(null);
                          setDrag(null);
                        }}
                        onClick={() => inspect(c)}
                        className={cn(
                          "group shrink-0 cursor-grab rounded-lg border bg-background p-3 text-left shadow-sm hover:border-primary/50 active:cursor-grabbing",
                          drag === c.id && "opacity-50",
                        )}
                      >
                        <span className="flex items-center gap-2 text-sm font-medium wrap-anywhere">
                          {c.title}
                          {busy === c.id ? (
                            <LoaderCircle className="ml-auto size-4 animate-spin" />
                          ) : (
                            <ChevronRight className="ml-auto size-4 shrink-0 text-muted-foreground" />
                          )}
                        </span>
                        {c.description && (
                          <span className="mt-2 line-clamp-3 text-xs leading-relaxed text-muted-foreground wrap-anywhere">
                            {c.description}
                          </span>
                        )}
                        <span className="mt-3 flex items-center gap-1 truncate text-xs text-muted-foreground">
                          <GitBranch className="size-3 shrink-0" />
                          <span className="truncate">
                            {t?.branch ??
                              (c.settings.worktree ? gt`New worktree` : gt`Shared checkout`)}{" "}
                            → {c.settings.target || current}
                          </span>
                        </span>
                        {t && (
                          <span className="mt-2 block text-xs text-muted-foreground">
                            {t.hasPendingApprovals || t.hasPendingUserInput
                              ? gt`Input needed`
                              : t.latestRun?.status}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {column === "pending" && (
                    <Button
                      variant="ghost"

                      disabled={!!busy}
                      onClick={create}
                    >
                      <Plus />
                      {gt`New task`}
                    </Button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
