import { ThreadId, ProjectId, ProviderInstanceId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { defaults, laneFor, launchInput, type Card } from "./board";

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
