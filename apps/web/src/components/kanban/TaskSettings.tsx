import { useGT } from "gt-react";
import type { Settings } from "./board";

export const field =
  "w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:inset-ring-2 focus:inset-ring-ring";
export function TaskSettings({
  value,
  change,
  branches,
  locked = false,
}: {
  value: Settings;
  change: (s: Settings) => void;
  branches: readonly string[];
  locked?: boolean;
}) {
  const gt = useGT();
  return (
    <div className="grid gap-3 text-sm">
      <label className="grid gap-1 text-xs text-muted-foreground">
        {gt`Destination branch`}
        <input
          className={field}
          list="kanban-refs"
          value={value.target}
          onChange={(e) => change({ ...value, target: e.target.value })}
        />
        <datalist id="kanban-refs">
          {branches.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </label>
      <label className="flex gap-2">
        <input
          type="checkbox"
          disabled={locked}
          checked={value.worktree}
          onChange={(e) => change({ ...value, worktree: e.target.checked })}
        />
        {gt`Isolated worktree`}
      </label>
      {!value.worktree && (
        <p className="text-xs text-muted-foreground">{gt`Uses the current project checkout. Changes are shared with other work there.`}</p>
      )}
      <label className="flex gap-2">
        <input
          type="checkbox"
          checked={value.github}
          onChange={(e) => change({ ...value, github: e.target.checked })}
        />
        {gt`Push task branch and rebase merge a GitHub PR`}
      </label>
      {!value.github && (
        <label className="flex gap-2">
          <input
            type="checkbox"
            checked={value.push}
            onChange={(e) => change({ ...value, push: e.target.checked })}
          />
          {gt`Push destination to origin after local rebase`}
        </label>
      )}
    </div>
  );
}
