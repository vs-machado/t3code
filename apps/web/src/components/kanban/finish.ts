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
  repo=$(gh api "repos/$repo" --jq .full_name) || fail github-repo
fi
dirty=$(git status --porcelain --untracked-files=normal) || fail status
if test -n "$dirty"; then
  test "$KANBAN_COMMIT" = yes || fail dirty
  git add -A -- . && git commit -m "$KANBAN_MESSAGE" || fail commit
fi
test -z "$(git status --porcelain)" || fail dirty
head=$(git rev-parse HEAD)
if test "$KANBAN_MODE" = github; then
  if test -n "$KANBAN_LEASE" && test "$KANBAN_LEASE" != "$head"; then
    printf '%s\n' "$KANBAN_LEASE" | grep -Eq '^[a-f0-9]{40,64}$' || fail push
    remote=$(git ls-remote --exit-code origin "refs/heads/$src" | cut -f1) || fail push
    if test "$remote" = "$KANBAN_LEASE"; then
      git push --force-with-lease="refs/heads/$src:$KANBAN_LEASE" origin "$head:refs/heads/$src" || fail push
    else
      git push origin "$head:refs/heads/$src" || fail push
    fi
  else
    git push origin "$head:refs/heads/$src" || fail push
  fi
  owner=$(echo "$repo" | cut -d/ -f1)
  pr=$(gh api -X GET "repos/$repo/pulls" -f state=open -f "head=$owner:$src" -f "base=$dst" --jq '.[0].number // empty') || fail pr
  if test -z "$pr"; then
    url=$(gh pr create --repo "$repo" --head "$src" --base "$dst" --fill) || fail pr
    pr=$(echo "$url" | tail -1 | cut -d/ -f7)
  fi
  case "$pr" in ''|*[!0-9]*) fail pr ;; esac
  echo "BOARD_PR https://github.com/$repo/pull/$pr"
  endpoint="repos/$repo/pulls/$pr"
  for delay in 0 1 2 3; do
    sleep "$delay"
    actual=$(gh api "$endpoint" --jq '[.state,.head.repo.full_name,.head.ref,.base.ref,.head.sha] | join(" ")') || fail pr-read
    test "$actual" != "open $repo $src $dst $head" || break
  done
  test "$actual" = "open $repo $src $dst $head" || fail pr-head
  mergeable=$(gh api "$endpoint" --jq '.mergeable | tostring') || fail pr-read
  if test "$mergeable" = false; then
    echo "BOARD_CONFLICT $head"
    fail conflict
  fi
  sha=$(gh api -X PUT "$endpoint/merge" -f "sha=$head" -f merge_method=rebase --jq 'select(.merged == true) | .sha') || {
    if test "$(gh api "$endpoint" --jq '.mergeable | tostring')" = false; then
      echo "BOARD_CONFLICT $head"
      fail conflict
    fi
    fail merge
  }
  printf '%s\n' "$sha" | grep -Eq '^[a-f0-9]{40,64}$' || fail queued
  echo "BOARD_SHA $sha"
  echo "BOARD_OK GitHub $src -> $dst"
  exit
fi
old=$(git rev-parse --verify "refs/heads/$dst") || fail missing-target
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
    git -C "$tmp" -c rebase.updateRefs=false rebase --no-autostash "$old" || {
      if test -n "$(git -C "$tmp" diff --name-only --diff-filter=U)"; then
        echo "BOARD_CONFLICT $head"
      fi
      fail conflict
    }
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

export function finishEnv(
  source: string,
  settings: Settings,
  message: string,
  commit: boolean,
  lease: string,
) {
  return {
    KANBAN_FINISH: finishScript,
    KANBAN_SOURCE: source,
    KANBAN_TARGET: settings.target,
    KANBAN_MODE: settings.github ? "github" : settings.push ? "push" : "local",
    KANBAN_COMMIT: commit ? "yes" : "no",
    KANBAN_MESSAGE: message,
    KANBAN_LEASE: lease,
  };
}
