import { ThreadId, ProjectId, ProviderInstanceId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { defaults, projectCards, laneFor, launchInput, type Card } from "./board";

const task: Card = {
  id: ThreadId.make("task"),
  state: "pending",
  title: "Fix",
  description: "Details",
  settings: defaults,
  previousRun: null,
  receipt: "",
  base: "",
};
it("waits for a new run before returning a follow-up to review", () => {
  const previous = { runId: "old", status: "completed" };
  const active = { ...task, state: "implementing" as const, previousRun: "old" };
  expect(laneFor(task, null)).toBe("pending");
  expect(laneFor(active, previous)).toBe("implementing");
  expect(laneFor(active, { runId: "next", status: "running" })).toBe("implementing");
  expect(laneFor(active, { runId: "next", status: "completed" })).toBe("review");
  expect(laneFor({ ...task, state: "done" }, previous)).toBe("done");
});
it("requires an isolated checkout by default and supports opting out", () => {
  const launch = (card: Card) =>
    launchInput(
      card,
      { id: ProjectId.make("project"), workspaceRoot: "/repo" },
      { instanceId: ProviderInstanceId.make("codex"), model: "test" },
      "full-access",
      "main",
      "dev",
    );
  const first = launch(task);
  expect(first.bootstrap.prepareWorktree).toMatchObject({
    baseBranch: "main",
    requireWorktree: true,
  });
  expect(first.message.text).toBe("Fix\n\nDetails");
  const shared = launch({ ...task, settings: { ...defaults, worktree: false } });
  expect(shared.bootstrap.prepareWorktree).toBeUndefined();
  expect(shared.bootstrap.createThread.branch).toBe("dev");
  expect(defaults.push).toBe(false);
});

it("includes open project chats once, preserving saved cards and the actual checkout", () => {
  const chat = {
    id: ThreadId.make("outside"),
    title: "From chat",
    worktreePath: null,
    archivedAt: null,
    lineage: { relationshipToParent: null },
    latestRun: { runId: "r", status: "completed" },
  };
  const cards = projectCards(
    [task],
    [
      chat,
      chat,
      { ...chat, id: task.id },
      { ...chat, id: ThreadId.make("archived"), archivedAt: "yesterday" },
      { ...chat, id: ThreadId.make("child"), lineage: { relationshipToParent: "subagent" } },
    ],
    { ...defaults, target: "main" },
  );
  expect(cards).toHaveLength(2);
  expect(cards[0]).toBe(task);
  const imported = cards.find((c) => c.id === chat.id);
  expect(imported).toMatchObject({
    title: chat.title,
    settings: { worktree: false, target: "main" },
  });
  if (!imported) throw new Error("Missing project chat");
  expect(laneFor(imported, chat.latestRun)).toBe("review");
  expect(laneFor(imported, { runId: "next", status: "running" })).toBe("implementing");
});

it("uses the thread settlement and current open PR checks before the last agent turn", () => {
  const run = { runId: "turn", status: "completed" };
  const linked = (checksState: string, state = "open") => ({
    source: "manual",
    snapshot: { state, checksState },
  });
  const thread = { settledOverride: null, pullRequests: [linked("failing")] };
  expect(laneFor(task, run, thread)).toBe("ci");
  expect(laneFor(task, run, { ...thread, settledOverride: "settled" })).toBe("settled");
  expect(
    laneFor({ ...task, state: "done" }, run, { settledOverride: "settled", pullRequests: [] }),
  ).toBe("settled");
  expect(laneFor(task, run, { ...thread, pullRequests: [linked("passing")] })).toBe("review");
  expect(laneFor(task, run, { ...thread, pullRequests: [linked("failing", "closed")] })).toBe(
    "review",
  );
});
