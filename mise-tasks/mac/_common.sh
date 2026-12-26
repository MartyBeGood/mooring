# Sourced by the mac:* tasks (not executable, so mise does not list it as a task).
[[ $(uname -s) == Darwin && $(uname -m) == arm64 ]] || { echo "error: needs macOS arm64" >&2; exit 1; }
tag=${usage_tag:-}
if [[ -z $tag ]]; then
  command -v gh >/dev/null || { echo "error: gh not found (needed to look up the latest release; pass a tag instead)" >&2; exit 1; }
  tag=$(gh release view --repo MartyBeGood/mooring --json tagName --jq .tagName)
  echo "using the latest release $tag" >&2
fi
if [[ ! $tag =~ ^v([0-9]+\.[0-9]+\.[0-9]+-fork\.[0-9]+)$ ]]; then
  echo "error: tag '$tag' does not match vX.Y.Z-fork.N" >&2
  exit 1
fi
version=${BASH_REMATCH[1]}
output=$HOME/Library/Caches/mooring-build/$tag
archives=$output/archives

# A fresh checkout has no vp of its own yet, so without a global one pnpm bootstraps it.
install_deps() {
  if command -v vp >/dev/null; then
    (cd "$1" && vp i)
  else
    command -v pnpm >/dev/null || { echo "error: needs vp or pnpm on PATH" >&2; exit 1; }
    (cd "$1" && pnpm install)
  fi
}

built_app() {
  local app
  app=$(find "$output/release" -maxdepth 2 -name Mooring.app -type d 2>/dev/null | head -n 1)
  [[ -n $app ]] || { echo "error: no Mooring.app under $output/release (run mise run mac:build $tag)" >&2; exit 1; }
  echo "$app"
}
