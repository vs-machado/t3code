import { deliverySchema } from "./delivery";
import * as Schema from "effect/Schema";
import {
  ThreadId,
  type ModelSelection,
  type ProjectId,
  type RuntimeMode,
} from "@t3tools/contracts";
import { newMessageId } from "~/lib/utils";

const savedStates = ["pending", "implementing", "review", "done"] as const;
export const lanes = [
  "pending",
  "implementing",
  "review",
  "checking",
  "ci",
  "deploying",
  "deployFailed",
  "done",
  "settled",
] as const;
export type Lane = (typeof lanes)[number];
export const settingsSchema = Schema.Struct({
  target: Schema.String,
  worktree: Schema.Boolean,
  push: Schema.Boolean,
  github: Schema.Boolean,
  ci: Schema.optional(Schema.String),
  autoResolveConflicts: Schema.optional(Schema.Boolean),
  autoCI: Schema.optional(Schema.Boolean),
  useCoolify: Schema.optional(Schema.Boolean),
  deploy: Schema.optional(Schema.String),
});
export type Settings = typeof settingsSchema.Type;
export const defaults: Settings = { target: "", worktree: true, push: false, github: false };
export const cardSchema = Schema.Struct({
  id: ThreadId,
  title: Schema.String,
  description: Schema.String,
  settings: settingsSchema,
  state: Schema.Literals(savedStates),
  base: Schema.String,
  previousRun: Schema.NullOr(Schema.String),
  receipt: Schema.String,
  delivery: Schema.optional(deliverySchema),
  conflict: Schema.optional(
    Schema.Struct({ head: Schema.String, source: Schema.String, target: Schema.String }),
  ),
});
export type Card = typeof cardSchema.Type;
export const boardSchema = Schema.Array(cardSchema);

type Run = { runId: string; status: string };
export function laneFor(
  card: Card,
  run: Run | null | undefined,
  thread?: {
    settledOverride: string | null;
    pullRequests: readonly {
      source: string;
      snapshot: { state: string; checksState?: string | null | undefined } | null;
    }[];
  },
): Lane {
  if (
    card.state === "done" &&
    card.delivery &&
    (!run || !card.previousRun || run.runId === card.previousRun)
  ) {
    if (card.delivery.phase !== "done") return card.delivery.phase;
    return thread?.settledOverride === "settled" ? "settled" : "done";
  }
  if (thread?.settledOverride === "settled") return "settled";
  if (
    !card.conflict &&
    thread?.pullRequests.some(
      (pr) =>
        pr.source !== "stack-dismissed" &&
        pr.snapshot?.state === "open" &&
        pr.snapshot.checksState === "failing",
    )
  )
    return "ci";
  if (
    !card.conflict &&
    thread?.pullRequests.some(
      (pr) =>
        pr.source !== "stack-dismissed" &&
        pr.snapshot?.state === "open" &&
        pr.snapshot.checksState === "pending",
    ) &&
    (!run || run.status === "completed")
  )
    return "checking";
  if (card.state === "done" && (!run || !card.previousRun || run.runId === card.previousRun))
    return "done";
  if (!run) return card.state;
  if (run.runId === card.previousRun && card.state === "implementing") return "implementing";
  return ["completed", "failed", "cancelled", "interrupted", "rolled_back"].includes(run.status)
    ? "review"
    : "implementing";
}

export function launchInput(
  card: Card,
  project: { id: ProjectId; workspaceRoot: string },
  modelSelection: ModelSelection,
  runtimeMode: RuntimeMode,
  base: string,
  current: string | null,
) {
  const createdAt = new Date().toISOString();
  const interactionMode = "default" as const;
  return {
    threadId: card.id,
    createdAt,
    modelSelection,
    runtimeMode,
    interactionMode,
    message: {
      messageId: newMessageId(),
      role: "user" as const,
      text: [card.title, card.description].filter(Boolean).join("\n\n"),
      attachments: [],
    },
    bootstrap: {
      createThread: {
        projectId: project.id,
        title: card.title,
        modelSelection,
        runtimeMode,
        interactionMode,
        branch: card.settings.worktree ? base : current,
        worktreePath: null,
        createdAt,
      },
      ...(card.settings.worktree
        ? {
            prepareWorktree: {
              projectCwd: project.workspaceRoot,
              baseBranch: base,
              requireWorktree: true,
            },
            runSetupScript: true,
          }
        : {}),
    },
  };
}

// Project threads are live rows. Only persist overrides when the user edits or completes a card.
export function projectCards(
  saved: readonly Card[],
  threads: readonly {
    id: ThreadId;
    title: string;
    archivedAt: string | null;
    worktreePath: string | null;
    lineage: { relationshipToParent: string | null };
    latestRun: Run | null;
  }[],
  settings: Settings,
): readonly Card[] {
  const seen = new Set(saved.map((card) => card.id));
  const cards = [...saved];
  for (const thread of threads) {
    if (
      seen.has(thread.id) ||
      thread.archivedAt !== null ||
      thread.lineage.relationshipToParent === "subagent"
    )
      continue;
    seen.add(thread.id);
    cards.push({
      id: thread.id,
      title: thread.title,
      description: "",
      settings: { ...settings, worktree: !!thread.worktreePath },
      base: settings.target,
      state: thread.latestRun ? "implementing" : "review",
      previousRun: null,
      receipt: "",
    });
  }
  return cards;
}
