import { describe, expect, it, vi } from "vite-plus/test";

import {
  blockDictionaryDownloadsOnReady,
  resolveSpellCheckerLanguages,
} from "./SpellCheckerLanguages.ts";

// Chromium lists a bare "en" (the en-US dictionary) next to the regional ones.
const AVAILABLE = ["de-DE", "en", "en-AU", "en-GB", "en-US", "fr", "pt-BR", "pt-PT"];

describe("resolveSpellCheckerLanguages", () => {
  it("matches a regional dictionary even when the OS supplies locale extensions", () => {
    expect(
      resolveSpellCheckerLanguages(["en-US"], ["en-GB-u-hc-h23", "en", "pt-PT-x-local"], AVAILABLE),
    ).toEqual(["en-GB", "pt-PT"]);
  });

  it("replaces the packaged en-US default with the OS languages in order", () => {
    expect(resolveSpellCheckerLanguages(["en-US"], ["en-GB", "pt-BR"], AVAILABLE)).toEqual([
      "en-GB",
      "pt-BR",
    ]);
  });
});

describe("blockDictionaryDownloadsOnReady", () => {
  const fakeApp = (ready: boolean) => {
    let onReady: (() => void) | undefined;
    return {
      isReady: () => ready,
      once: vi.fn((_event: "ready", listener: () => void) => {
        onReady = listener;
      }),
      emitReady: () => onReady?.(),
    };
  };

  it("sets the dead download URL in the ready event, before anything else uses the session", () => {
    const app = fakeApp(false);
    const setUrl = vi.fn();
    const defaultSession = vi.fn(() => ({ setSpellCheckerDictionaryDownloadURL: setUrl }));
    blockDictionaryDownloadsOnReady(app as never, defaultSession);
    // The session must not be touched before ready: Electron cannot create it earlier.
    expect(defaultSession).not.toHaveBeenCalled();
    expect(app.once).toHaveBeenCalledWith("ready", expect.any(Function));
    app.emitReady();
    expect(setUrl.mock.calls).toEqual([["http://127.0.0.1:9/"]]);
  });

  it("sets it at once when the app is already ready", () => {
    const app = fakeApp(true);
    const setUrl = vi.fn();
    blockDictionaryDownloadsOnReady(app as never, () => ({
      setSpellCheckerDictionaryDownloadURL: setUrl,
    }));
    expect(app.once).not.toHaveBeenCalled();
    expect(setUrl.mock.calls).toEqual([["http://127.0.0.1:9/"]]);
  });
});
