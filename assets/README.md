# Brand icons

The three Icon Composer projects are the source of truth for full application icons:

- `dev/app-icon.icon`
- `nightly/app-icon.icon`
- `prod/app-icon.icon`

All three use the same Mooring layers (waves, cleat, rope and knot, numbered by stacking order). Only the background fill differs: a sand gradient for production, a blue gradient for development and a night-blue gradient for nightly. Copy layer changes from `prod` to the other two projects.

Run `vp run icons:export` from the repository root to regenerate the tracked iOS, Linux, Windows, and web assets. The development web exports are also copied to `apps/web/public` for the browser favicon, web app manifest icons, and splash screen. Run `vp run icons:check` to verify that the generated assets and public copies match their sources without changing files.

Exporting requires Icon Composer 2 or newer on macOS. The script selects the newest compatible exporter from Xcode or a standalone Icon Composer installation and pins design generation 26. Set `ICON_COMPOSER_TOOL` to the full path of `Icon Composer.app/Contents/Executables/ictool` to override automatic discovery.

## macOS exports

The packaged mac app compiles its icon from `prod/app-icon.icon` directly (`Assets.car`). The macOS PNGs below are only used by the dev launcher and by the desktop app when it runs from the source tree.

Icon Composer's command-line exporter does not expose the `macOS pre-Tahoe` preset, so the export script leaves the tracked macOS PNGs unchanged. After changing a project, export each one at 824×824 and pad it to the classic 1024×1024 safe area:

```sh
ictool <project> --export-image --output-file /tmp/icon-824.png --platform macOS --rendition Default --width 824 --height 824 --scale 1 --design-generation 26
sips -p 1024 1024 /tmp/icon-824.png --out <destination>
```

- `dev/app-icon.icon` -> `dev/blueprint-macos-1024.png`
- `nightly/app-icon.icon` -> `nightly/nightly-macos-1024.png`
- `prod/app-icon.icon` -> `prod/black-macos-1024.png`

This export is full bleed without the native shadow. For a pre-Tahoe icon with the shadow, export from the Icon Composer app with Platform `macOS pre-Tahoe`, Appearance `Default`, Size `1024pt` and Scale `1×` instead.

Do not edit the generated PNG or ICO files directly.
