import type { Settings } from "./board";

// Git runs shell aliases with its own sh on Windows too. The script is fixed;
// names and messages travel separately in the environment, never as shell code.
export const finishCommand = "git -c 'alias.t3board=!printenv KANBAN_FINISH | sh' t3board";
export const finishScript = String.raw`
set -eu
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE GIT_PREFIX GIT_COMMON_DIR
export GIT_TERMINAL_PROMPT=0 GH_PROMPT_DISABLED=1 GIT_EDITOR=true
fail() { echo "BOARD_ERROR $1"; exit 1; }
src="$KANBAN_SOURCE"
dst="$KANBAN_TARGET"
git check-ref-format "refs/heads/$src" && git check-ref-format "refs/heads/$dst" || fail invalid-ref
test "$(git symbolic-ref -q --short HEAD)" = "$src" || fail wrong-branch
git rev-parse --verify HEAD >/dev/null || fail no-commit
for state in MERGE_HEAD REBASE_HEAD CHERRY_PICK_HEAD REVERT_HEAD rebase-apply rebase-merge; do
  test ! -e "$(git rev-parse --git-path "$state")" || fail git-busy
done
old=$(git rev-parse --verify "refs/heads/$dst") || fail missing-target
if test "$KANBAN_MODE" = github; then
  test "$src" != "$dst" || fail same-branch
  command -v gh >/dev/null && gh auth status >/dev/null 2>&1 || fail github-auth
  url=$(git remote get-url --push origin) || fail github-repo
  case "$url" in
    https://github.com/*|ssh://git@github.com/*) repo=$(printf '%s' "$url" | cut -d/ -f4-) ;;
    git@github.com:*) repo=$(printf '%s' "$url" | cut -d: -f2-) ;;
    *) fail github-repo ;;
  esac
  repo=$(printf '%s' "$repo" | sed 's/\.git$//')
  printf '%s\n' "$repo" | grep -Eq '^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$' || fail github-repo
  export GH_HOST=github.com
  gh repo view "$repo" --json nameWithOwner >/dev/null || fail github-repo
fi
dirty=$(git status --porcelain --untracked-files=normal) || fail status
if test -n "$dirty"; then
  test "$KANBAN_COMMIT" = yes || fail dirty
  git add -A -- . && git commit -m "$KANBAN_TITLE" || fail commit
fi
test -z "$(git status --porcelain)" || fail dirty
head=$(git rev-parse HEAD)
if test "$KANBAN_MODE" = github; then
  git push origin "$head:refs/heads/$src" || fail push
  pr=$(gh pr list --repo "$repo" --head "$src" --base "$dst" --state open --json number --jq '.[0].number // empty') || fail pr
  if test -z "$pr"; then
    pr=$(gh pr create --repo "$repo" --head "$src" --base "$dst" --fill) || fail pr
  fi
  test "$(gh pr view "$pr" --repo "$repo" --json headRefOid --jq .headRefOid)" = "$head" || fail pr-head
  test "$(gh pr view "$pr" --repo "$repo" --json baseRefName --jq .baseRefName)" = "$dst" || fail pr-head
  echo "BOARD_PR $(gh pr view "$pr" --repo "$repo" --json url --jq .url)"
  gh pr merge "$pr" --repo "$repo" --rebase --match-head-commit "$head" || fail merge
  test "$(gh pr view "$pr" --repo "$repo" --json state --jq .state)" = MERGED || fail queued
  echo "BOARD_SHA $(gh pr view "$pr" --repo "$repo" --json mergeCommit --jq .mergeCommit.oid)"
  echo "BOARD_OK GitHub $src -> $dst"
  exit
fi
if test "$src" != "$dst"; then
  target=$(git worktree list --porcelain | awk -v ref="refs/heads/$dst" '/^worktree / {path=substr($0,10)} /^branch / && substr($0,8)==ref {print path}')
  if test -n "$target"; then
    test -d "$target" && test -z "$(git -C "$target" status --porcelain)" || fail target-dirty
  fi
  git merge-base "$old" "$head" >/dev/null || fail unrelated
  if git merge-base --is-ancestor "$head" "$old"; then
    next=$old
  else
    tmp=$(mktemp -d) || fail temp
    git worktree add --detach "$tmp" "$head" || fail temp
    cleanup() { git worktree remove --force "$tmp" >/dev/null 2>&1 || true; }
    trap cleanup EXIT
    git -C "$tmp" -c rebase.updateRefs=false rebase --no-autostash "$old" || fail conflict
    next=$(git -C "$tmp" rev-parse HEAD)
    git merge-base --is-ancestor "$old" "$next" || fail conflict
    test "$(git rev-parse HEAD)" = "$head" || fail wrong-branch
    if test -n "$target"; then
      test "$(git -C "$target" symbolic-ref --short HEAD)" = "$dst" && test "$(git -C "$target" rev-parse HEAD)" = "$old" || fail moved
      git -C "$target" merge --ff-only "$next" || fail moved
    else
      git update-ref -m "Kanban rebase" "refs/heads/$dst" "$next" "$old" || fail moved
    fi
  fi
else
  next=$head
fi
if test "$KANBAN_MODE" = push; then
  git push origin "$next:refs/heads/$dst" || fail push-target
fi
echo "BOARD_SHA $next"
echo "BOARD_RANGE $old:$next"
echo "BOARD_OK $dst $(git rev-parse --short "$next")"
`;

export function finishEnv(source: string, settings: Settings, title: string, commit: boolean) {
  return {
    KANBAN_FINISH: finishScript,
    KANBAN_SOURCE: source,
    KANBAN_TARGET: settings.target,
    KANBAN_MODE: settings.github ? "github" : settings.push ? "push" : "local",
    KANBAN_COMMIT: commit ? "yes" : "no",
    KANBAN_TITLE: title,
  };
}
