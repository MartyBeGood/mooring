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
  infra/relay
  infra/task-cache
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
  scripts/resolve-nightly-release.ts
  scripts/smoke-cli-archive.ts
  # Patches for dependencies that only mobile, docs or relay used.
  patches/@alchemy.run__test@2.0.0-beta.85.patch
  patches/@clerk__expo-native-components@1.0.0.patch
  patches/@expo__ui@58.0.29.patch
  patches/@react-native-menu__menu@2.0.0.patch
  patches/@react-native__normalize-colors@0.88.1.patch
  patches/@react-navigation%2Fnative-stack@7.21.0.patch
  patches/alchemy@2.0.0-beta.85.patch
  patches/expo-audio@58.0.12.patch
  patches/expo-modules-core@58.1.0.patch
  patches/expo-network@58.0.5.patch
  patches/expo-sharing@58.0.23.patch
  patches/expo-video@58.0.14.patch
  patches/expo-widgets@58.0.29.patch
  patches/nitro-ui-cli@0.4.0.patch
  patches/nitro-ui-dev@0.4.0.patch
  patches/nitro-ui-navigation@0.4.0.patch
  patches/nitro-ui-renderer@0.4.0.patch
  patches/react-native-gesture-handler@3.5.0.patch
  patches/react-native-image-viewing@0.2.2.patch
  patches/react-native-keyboard-controller@1.23.0.patch
  patches/react-native-pdf-jsi@6.1.0.patch
  patches/react-native-reanimated@4.8.0.patch
  patches/react-native-svg@15.16.1.patch
  patches/react-native-webview@14.0.1.patch
  patches/react-native-worklets@0.14.0.patch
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
