import type { GitStatus, GitStatusEntry } from "@pierre/trees";
import type { ProjectEntry, ReviewDiffFileStat } from "@t3tools/contracts";
import { workspaceRelativeFilePath } from "@t3tools/shared/path";

type Change = Pick<ReviewDiffFileStat, "path" | "changeType" | "previousPath">;

export function fileGitStatus(
  entries: readonly ProjectEntry[],
  cwd: string,
  root: string,
  changes: readonly Change[],
  tracked: readonly { path: string }[] | undefined,
): GitStatusEntry[] {
  const indexed = tracked && new Set(tracked.map((file) => file.path));
  const statuses = new Map<string, GitStatus>();
  for (const file of changes) {
    const path = workspaceRelativeFilePath(root.replace(/[\\/]+$/, "") + "/" + file.path, cwd);
    if (!path || path === ".") continue;
    const status =
      file.changeType === "deleted"
        ? "deleted"
        : file.changeType === "new"
          ? indexed && !indexed.has(file.path)
            ? "untracked"
            : "added"
          : file.previousPath ||
              file.changeType === "rename-pure" ||
              file.changeType === "rename-changed"
            ? "renamed"
            : "modified";
    statuses.set(path, status);
  }
  for (const entry of entries) {
    if (entry.ignored)
      statuses.set(entry.kind === "directory" ? entry.path + "/" : entry.path, "ignored");
  }
  return Array.from(statuses, ([path, status]) => ({ path, status }));
}
