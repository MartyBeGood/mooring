#!/usr/bin/env bash
# Builds a signed (ad hoc) Mooring.app for a fork tag in a temporary worktree and installs it to /Applications.
# Usage: scripts/fork-build-mac.sh <tag> [--archives <dir>] [--no-install]
set -euo pipefail

usage() {
  echo "usage: $0 <vX.Y.Z-fork.N> [--archives <dir>] [--no-install] (the tag must exist locally)" >&2
  exit 2
}

tag=""
archives_src=""
install=1
while [[ $# -gt 0 ]]; do
  case $1 in
    --archives)
      [[ $# -ge 2 ]] || usage
      archives_src=$2
      shift 2
      ;;
    --no-install)
      install=0
      shift
      ;;
    -*) usage ;;
    *)
      [[ -z $tag ]] || usage
      tag=$1
      shift
      ;;
  esac
done
[[ -n $tag ]] || usage

if [[ ! $tag =~ ^v([0-9]+\.[0-9]+\.[0-9]+-fork\.[0-9]+)$ ]]; then
  echo "error: tag '$tag' does not match vX.Y.Z-fork.N" >&2
  exit 1
fi
version=${BASH_REMATCH[1]}

repo=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)

[[ $(uname -s) == Darwin && $(uname -m) == arm64 ]] || { echo "error: needs macOS arm64" >&2; exit 1; }
command -v git >/dev/null || { echo "error: git not found" >&2; exit 1; }
if [[ -z $archives_src ]]; then
  command -v gh >/dev/null || { echo "error: gh not found (needed to download the release archives; pass --archives <dir> to skip)" >&2; exit 1; }
fi
[[ -d /Applications/Xcode.app ]] || { echo "error: /Applications/Xcode.app is required (actool compiles the app icon)" >&2; exit 1; }
git -C "$repo" rev-parse -q --verify "refs/tags/$tag^{commit}" >/dev/null || { echo "error: tag $tag does not exist locally" >&2; exit 1; }
if [[ -n $archives_src ]]; then
  archives_src=$(cd "$archives_src" && pwd)
fi

output=$HOME/Library/Caches/mooring-build/$tag
worktree=$(dirname "$repo")/mooring-build-$tag

rm -rf "$output"
mkdir -p "$output/archives"

cleanup() {
  git -C "$repo" worktree remove --force "$worktree" 2>/dev/null || true
}
trap cleanup EXIT

git -C "$repo" worktree remove --force "$worktree" 2>/dev/null || true
git -C "$repo" worktree prune
git -C "$repo" worktree add --detach "$worktree" "$tag"

if [[ -n $archives_src ]]; then
  cp "$archives_src"/mooring-*.tar.gz "$archives_src"/SHA256SUMS "$output/archives/"
else
  gh release download "$tag" --repo MartyBeGood/mooring --pattern 'mooring-*.tar.gz' --pattern SHA256SUMS --dir "$output/archives"
fi

(
  cd "$output/archives"
  for key in linux-x64 linux-arm64; do
    file=mooring-$version-$key.tar.gz
    grep -Fq "  $file" SHA256SUMS || { echo "error: $file is not listed in SHA256SUMS" >&2; exit 1; }
    grep -F "  $file" SHA256SUMS | shasum -a 256 -c -
  done
)

cd "$worktree"
if command -v vp >/dev/null; then vp i; else "$repo/node_modules/.bin/vp" i; fi
# build-desktop-artifact.ts spawns `vp`, so it must be on PATH even when the caller has no global vp.
export PATH="$worktree/node_modules/.bin:$PATH"
# Flags are explicit; stray T3CODE_DESKTOP_* variables (SKIP_BUILD, SIGNED, ...) must not change the build.
while IFS= read -r name; do unset "$name"; done < <(compgen -e | grep "^T3CODE_DESKTOP_" || true)
node scripts/build-desktop-artifact.ts --platform mac --arch arm64 --target dir --build-version "$version" --server-archives "$output/archives" --output-dir "$output/release"

app=$(find "$output/release" -maxdepth 2 -name Mooring.app -type d | head -n 1)
[[ -n $app ]] || { echo "error: no Mooring.app under $output/release" >&2; exit 1; }

codesign --force --deep -s - "$app"
codesign --verify --deep --strict "$app"

node scripts/fork-verify.ts "$app" "$output"/archives/mooring-"$version"-linux-*.tar.gz

if [[ $install -eq 1 ]]; then
  osascript -e 'quit app "Mooring"' || true
  rm -rf /Applications/Mooring.app
  ditto "$app" /Applications/Mooring.app
fi

echo "$app"
