import * as Schema from "effect/Schema";
import { usePullRequestLinking } from "~/hooks/usePullRequestLinking";
import { useGT } from "gt-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { randomUUID } from "~/lib/utils";
import { useAtomCommand } from "~/state/use-atom-command";
import { terminalEnvironment } from "~/state/terminal";
import type { Card } from "./board";
import { finishCommand, finishEnv } from "./finish";

export class KanbanMergeConflict extends Schema.TaggedError<KanbanMergeConflict>()(
  "KanbanMergeConflict",
  { head: Schema.String, message: Schema.String },
) {}

export function useFinishTask(environmentId: EnvironmentId) {
  const gt = useGT();
  const links = usePullRequestLinking(environmentId);
  const open = useAtomCommand(terminalEnvironment.open, { reportFailure: false });
  const write = useAtomCommand(terminalEnvironment.write, { reportFailure: false });
  const close = useAtomCommand(terminalEnvironment.close, { reportFailure: false });
  return async (card: Card, cwd: string, source: string, commitMessage: string) => {
    const session = { threadId: card.id, terminalId: "kanban-" + randomUUID() };
    const input = {
      ...session,
      cwd,
      cols: 240,
      rows: 60,
      env: finishEnv(
        source,
        card.settings,
        commitMessage,
        !!commitMessage,
        card.conflict?.target === card.settings.target && card.conflict.source === source
          ? card.conflict.head
          : "",
      ),
    };
    const failed = gt`Could not verify the result. Check Git and the pull request before retrying.`;
    const messages: Record<string, string> = {
      dirty: gt`Commit or stash the remaining changes first.`,
      "target-dirty": gt`The destination worktree has uncommitted changes. Commit or stash them first.`,
      "wrong-branch": gt`The checked out branch changed. Refresh the task and check the branch.`,
      "same-branch": gt`A pull request needs a different destination branch.`,
      "git-busy": gt`Finish the current Git operation first.`,
      "missing-target": gt`Choose an existing local destination branch.`,
      "github-auth": gt`Install GitHub CLI and sign in with gh auth login on the project host.`,
      "github-repo": gt`The GitHub repository must match the push URL of origin.`,
      conflict: gt`Rebase conflict. The destination was not updated. Resolve the conflict in the task branch before retrying.`,
      "push-target": gt`Local integration succeeded but the push failed. Check origin before retrying.`,
      push: gt`The task branch could not be pushed. Check its upstream and permissions.`,
      pr: gt`The branch was pushed but the pull request could not be opened. Check GitHub.`,
      "pr-read": gt`Could not read the pull request after pushing. Check GitHub access.`,
      "pr-head": gt`The open PR must match the pushed commit, source repository and destination branch. Refresh before retrying.`,
      merge: gt`GitHub refused the rebase merge. Check reviews, conflicts and required checks.`,
      queued: gt`The pull request has not merged yet. Check the merge queue.`,
      commit: gt`Git could not create the commit. Check the index and hooks.`,
    };
    try {
      const initial = await open({ environmentId, input });
      if (initial._tag === "Failure" || initial.value.status === "error")
        throw new Error(gt`Cannot open the task terminal.`);
      const sent = await write({
        environmentId,
        input: { ...session, data: finishCommand + "\recho BOARD_EXIT\r" },
      });
      if (sent._tag === "Failure") throw new Error(failed);
      let linked = false;
      for (let n = 0; n < 90; n++) {
        await new Promise((resolve) => setTimeout(resolve, n < 5 ? 500 : 1000));
        const snapshot = await open({ environmentId, input });
        if (snapshot._tag === "Failure") throw new Error(failed);
        const output = snapshot.value.history.replace(/\u001b\[[0-9;?]*[a-zA-Z]/g, "");
        const url = output.match(
          /^BOARD_PR (https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+)\s*$/m,
        )?.[1];
        if (card.settings.github && url && !linked && links.canLink(url)) {
          linked = true;
          // Merge confirmation remains authoritative even if this server cannot attach the PR.
          await links
            .changeLink({ environmentId, threadId: card.id }, url, true)
            .catch(() => undefined);
        }
        const failure = output.match(/^BOARD_ERROR ([\w-]+)/m)?.[1];
        const conflict = output.match(/^BOARD_CONFLICT ([a-f0-9]{40,64})$/m)?.[1];
        if (failure === "conflict" && conflict)
          throw new KanbanMergeConflict({ head: conflict, message: messages.conflict! });
        if (failure)
          throw new Error(
            messages[failure] ?? gt`Git stopped at ${{ step: failure }}. Check the task branch.`,
          );
        const receipt = output.match(/^BOARD_OK ([^\r\n]+)/m)?.[1];
        if (receipt)
          return {
            receipt,
            sha: output.match(/^BOARD_SHA ([a-f0-9]{40,64})$/m)?.[1] ?? "",
            range: card.settings.github
              ? (url ?? "")
              : (output.match(/^BOARD_RANGE ([a-f0-9]{40,64}:[a-f0-9]{40,64})$/m)?.[1] ?? ""),
          };
        if (/^BOARD_EXIT\s*$/m.test(output)) break;
      }
      throw new Error(failed);
    } finally {
      await close({ environmentId, input: { ...session, deleteHistory: true } });
    }
  };
}
