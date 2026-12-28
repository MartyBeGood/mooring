#!/usr/bin/env bash
# Shows how much of each fork commit upstream also changed between two tags: the files a rebase can conflict in.
# Usage: scripts/fork-overlap.sh <old-tag> <new-tag>
set -euo pipefail

[[ $# -eq 2 ]] || { echo "usage: $0 <old-tag> <new-tag>" >&2; exit 2; }
old=$1 new=$2
# Before a port the fork sits on the old tag, after it on the new one.
if git merge-base --is-ancestor "$new" HEAD; then base=$new; else base=$old; fi
git merge-base --is-ancestor "$base" HEAD || { echo "neither $old nor $new is an ancestor of HEAD" >&2; exit 2; }

upstream=$(git diff --no-renames --name-only "$old" "$new" | LC_ALL=C sort)
printf '%8s %8s  %s\n' modified overlap commit
for commit in $(git rev-list --reverse "$base..HEAD"); do
  files=$(git diff-tree -r --no-renames --diff-filter=M --name-only --no-commit-id "$commit" | LC_ALL=C sort)
  modified=$(grep -c . <<<"$files" || true)
  overlap=$(LC_ALL=C comm -12 <(echo "$files") <(echo "$upstream") | grep -c . || true)
  printf '%8s %8s  %s\n' "$modified" "$overlap" "$(git log -1 --format='%h %s' "$commit")"
done
