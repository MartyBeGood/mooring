# Sourced by the mac:* tasks (not executable, so mise does not list it as a task).
[[ $(uname -s) == Darwin && $(uname -m) == arm64 ]] || { echo "error: needs macOS arm64" >&2; exit 1; }
if [[ ! $usage_tag =~ ^v([0-9]+\.[0-9]+\.[0-9]+-fork\.[0-9]+)$ ]]; then
  echo "error: tag '$usage_tag' does not match vX.Y.Z-fork.N" >&2
  exit 1
fi
tag=$usage_tag
version=${BASH_REMATCH[1]}
output=$HOME/Library/Caches/mooring-build/$tag
archives=$output/archives

built_app() {
  local app
  app=$(find "$output/release" -maxdepth 2 -name Mooring.app -type d 2>/dev/null | head -n 1)
  [[ -n $app ]] || { echo "error: no Mooring.app under $output/release (run mise run mac:build $tag)" >&2; exit 1; }
  echo "$app"
}
