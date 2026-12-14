#!/usr/bin/env bash
# Re-applies the fork's deletions. Run it during a rebase onto a new upstream tag to resolve modify/delete conflicts: upstream changed a path the fork deleted, and it stays deleted.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

paths=(
  # fork: remove out-of-scope apps
  apps/mobile
  apps/mobile-nitro
  apps/marketing
  apps/docs
  infra
  packages/tailscale
  .task-cache.json
  scripts/mobile-*
  scripts/export-android-icons.ts
  scripts/convert-device-model.py
  scripts/metrics/mobile
  scripts/lib/dev-share.ts
  scripts/lib/dev-share.test.ts
  .github/workflows/mobile-*.yml
  .github/workflows/relay-*.yml
  .github/workflows/deploy-relay.yml
  .github/workflows/publish-aur.yml
  .github/workflows/windows-tests.yml
  .github/actions/eas-local-build
  .github/actions/build-nitro-android
  .github/scripts/set-mobile-version.cjs
  .github/scripts/asc-next-build-number.mjs
  .github/scripts/asc-next-build-number.test.mjs
  .github/scripts/mirror-play-apk.cjs
  .github/scripts/mobile-*.cjs
  .github/scripts/relay-state-output.test.cjs
  .github/scripts/vercel-deployment-output.test.cjs
  .github/scripts/workflow-credentials.test.cjs
  .github/scripts/check-nightly-release.cjs
  .github/scripts/check-nightly-release.test.cjs
  .github/scripts/set-release-version.cjs
  .github/scripts/stage-preview-bundle.py
  .github/scripts/stage-preview-bundle.test.py
  # Upstream release and preview pipelines (npm, AUR, Vercel, desktop channels); the fork has its own release workflow.
  .github/workflows/release.yml
  .github/workflows/release-desktop.yml
  .github/workflows/web-preview.yml
  .github/workflows/desktop-macos-preview.yml
  .github/workflows/desktop-macos-preview-publish.yml
  packaging/aur
  scripts/aur-release.test.ts
  scripts/notify-discord-release.ts
  scripts/notify-discord-release.test.ts
  scripts/generate-release-notes.ts
  scripts/generate-release-notes.test.ts
  scripts/resolve-nightly-release.ts
  scripts/smoke-cli-archive.ts
  # Patches for dependencies that only mobile, docs or relay used.
  patches/@alchemy.run__*
  patches/@clerk__expo-*
  patches/@expo__*
  patches/@react-native*
  patches/@react-navigation*
  patches/alchemy@*
  patches/expo-*
  patches/nitro-ui-*
  patches/react-native-*
  packages/client-runtime/src/mobileTerminalInput.ts
  packages/client-runtime/src/mobileTerminalInput.test.ts
  apps/desktop/src/backend/tailscaleEndpointProvider.ts
  apps/desktop/src/backend/tailscaleEndpointProvider.test.ts
  # fork: branding
  scripts/install.sh
  scripts/install.ps1
  scripts/install.test.ts
  scripts/npm-launcher
  scripts/build-npm-launcher.ts
  scripts/build-npm-launcher.test.ts
)

shopt -s nullglob
for pattern in "${paths[@]}"; do
  # Unquoted on purpose so the globs above expand.
  for path in $pattern; do
    # Literal (non-glob) patterns survive the expansion even when absent; stay quiet for those.
    [[ -e $path || -n $(git ls-files -- "$path") ]] || continue
    git rm -r -q --ignore-unmatch -- "$path"
    rm -rf -- "$path"
    echo "deleted $path"
  done
done
