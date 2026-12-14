import { assert, describe, it } from "@effect/vitest";

import {
  dropRemoteMediaSetCookie,
  installMainWindowRemoteRequestHeaderPolicy,
  stripDesktopOriginHeaders,
  stripRemoteMediaCookie,
  type MainWindowRequestHeaderPolicy,
} from "./RemoteRequestHeaders.ts";

const packagedPolicy: MainWindowRequestHeaderPolicy = {
  desktopOrigin: "mooring://app",
  mainWebContentsId: 42,
  isDevelopment: false,
};

describe("RemoteRequestHeaders", () => {
  it.each(["https://remote.example.com/.well-known/t3/environment"])(
    "strips Origin and Sec-Fetch-* on outbound main-window %s requests",
    (url) => {
      const headers = stripDesktopOriginHeaders(packagedPolicy, {
        url,
        webContentsId: 42,
        frame: { parent: null },
        requestHeaders: {
          Origin: "mooring://app",
          "Sec-Fetch-Site": "cross-site",
          "Sec-Fetch-Mode": "cors",
          "Sec-Fetch-Dest": "empty",
          "sec-fetch-user": "?1",
          Authorization: "Bearer secret",
          DPoP: "proof-jwt",
        },
      });

      assert.deepEqual(headers, {
        Authorization: "Bearer secret",
        DPoP: "proof-jwt",
      });
    },
  );

  it("strips lowercase origin headers and allows null frames (WebSocket upgrades and workers)", () => {
    const headers = stripDesktopOriginHeaders(packagedPolicy, {
      url: "wss://remote.example.com/ws",
      webContentsId: 42,
      frame: null,
      requestHeaders: {
        origin: "mooring://app",
        "Sec-Fetch-Site": "cross-site",
        Upgrade: "websocket",
      },
    });

    assert.deepEqual(headers, {
      Upgrade: "websocket",
    });
  });

  it("never touches sandboxed iframes (Origin: null), subframes, or other webContents", () => {
    assert.isUndefined(
      stripDesktopOriginHeaders(packagedPolicy, {
        url: "https://remote.example.com/api/test",
        webContentsId: 42,
        frame: { parent: null },
        requestHeaders: {
          Origin: "null",
          "Sec-Fetch-Site": "cross-site",
        },
      }),
    );

    assert.isUndefined(
      stripDesktopOriginHeaders(packagedPolicy, {
        url: "https://remote.example.com/api/test",
        webContentsId: 42,
        frame: { parent: {} },
        requestHeaders: {
          Origin: "mooring://app",
          "Sec-Fetch-Site": "cross-site",
        },
      }),
    );

    assert.isUndefined(
      stripDesktopOriginHeaders(packagedPolicy, {
        url: "https://remote.example.com/api/test",
        webContentsId: 99,
        frame: { parent: null },
        requestHeaders: {
          Origin: "mooring://app",
          "Sec-Fetch-Site": "cross-site",
        },
      }),
    );

    assert.isUndefined(
      stripDesktopOriginHeaders(packagedPolicy, {
        url: "https://remote.example.com/api/test",
        webContentsId: undefined,
        frame: null,
        requestHeaders: {
          Origin: "mooring://app",
          "Sec-Fetch-Site": "cross-site",
        },
      }),
    );

    assert.isUndefined(
      stripDesktopOriginHeaders(packagedPolicy, {
        url: "https://remote.example.com/api/test",
        webContentsId: 42,
        frame: { parent: null },
        requestHeaders: {
          "Sec-Fetch-Site": "cross-site",
        },
      }),
    );
  });

  describe("remote media cookies", () => {
    const developmentPolicy: MainWindowRequestHeaderPolicy = {
      ...packagedPolicy,
      isDevelopment: true,
    };

    const installAndCapture = () => {
      let beforeSend: ((details: any, callback: (response: any) => void) => void) | null = null;
      let headersReceived: ((details: any, callback: (response: any) => void) => void) | null =
        null;
      const patterns: unknown[] = [];
      const session: any = {
        webRequest: {
          onBeforeSendHeaders: (filter: unknown, listener: typeof beforeSend) => {
            if (filter !== null) patterns.push(filter);
            beforeSend = listener ?? null;
          },
          onHeadersReceived: (filter: unknown, listener: typeof headersReceived) => {
            if (filter !== null) patterns.push(filter);
            headersReceived = listener ?? null;
          },
        },
      };
      const dispose = installMainWindowRemoteRequestHeaderPolicy(session, packagedPolicy);
      return {
        dispose,
        patterns,
        send: (details: unknown) => {
          let result: unknown;
          beforeSend?.(details, (response) => (result = response));
          return result;
        },
        receive: (details: unknown) => {
          let result: unknown;
          headersReceived?.(details, (response) => (result = response));
          return result;
        },
        registered: () => ({ beforeSend, headersReceived }),
      };
    };

    it("drops Cookie from an Origin-less image request through the installed listener", () => {
      const harness = installAndCapture();
      assert.deepEqual(
        harness.send({
          url: "https://www.google.com/s2/favicons?domain=x&sz=32",
          webContentsId: 42,
          resourceType: "image",
          requestHeaders: { Cookie: "NID=1", Accept: "image/*" },
        }),
        { requestHeaders: { Accept: "image/*" } },
      );
      assert.deepEqual(
        harness.send({
          url: "https://www.google.com/s2/favicons",
          webContentsId: 42,
          resourceType: "xhr",
          requestHeaders: { Cookie: "NID=1" },
        }),
        {},
      );
    });

    it("composes with the Origin strip and clears both listeners on dispose", () => {
      const harness = installAndCapture();
      assert.deepEqual(
        harness.send({
          url: "https://remote.example.com/img.png",
          webContentsId: 42,
          frame: { parent: null },
          resourceType: "image",
          requestHeaders: { Origin: "mooring://app", Cookie: "a=b", Accept: "image/*" },
        }),
        { requestHeaders: { Accept: "image/*" } },
      );
      assert.lengthOf(harness.patterns, 2);
      harness.dispose();
      assert.isNull(harness.registered().beforeSend);
      assert.isNull(harness.registered().headersReceived);
    });

    it("drops Set-Cookie from image responses through the installed listener", () => {
      const harness = installAndCapture();
      assert.deepEqual(
        harness.receive({
          url: "https://t0.gstatic.com/faviconV2",
          webContentsId: 42,
          resourceType: "image",
          responseHeaders: { "Set-Cookie": ["a=b"], "Content-Type": ["image/png"] },
        }),
        { responseHeaders: { "Content-Type": ["image/png"] } },
      );
      assert.deepEqual(
        harness.receive({
          url: "https://t0.gstatic.com/faviconV2",
          webContentsId: 42,
          resourceType: "xhr",
          responseHeaders: { "Set-Cookie": ["a=b"] },
        }),
        {},
      );
    });

    it("leaves a remote image response without Set-Cookie and a request without Cookie as-is", () => {
      const harness = installAndCapture();
      assert.deepEqual(
        harness.receive({
          url: "https://t0.gstatic.com/faviconV2",
          webContentsId: 42,
          resourceType: "image",
          responseHeaders: { "Content-Type": ["image/png"] },
        }),
        {},
      );
      assert.isUndefined(
        stripRemoteMediaCookie(packagedPolicy, {
          url: "https://avatars.githubusercontent.com/u/1",
          webContentsId: 42,
          resourceType: "media",
          requestHeaders: { Range: "bytes=0-" },
        }),
      );
    });

    it("drops Cookie from a media request", () => {
      assert.deepEqual(
        stripRemoteMediaCookie(packagedPolicy, {
          url: "https://avatars.githubusercontent.com/u/1",
          webContentsId: 42,
          resourceType: "media",
          requestHeaders: { cookie: "a=b", Range: "bytes=0-" },
        }),
        { Range: "bytes=0-" },
      );
    });

    it("keeps Cookie on non-media requests, loopback images and other webContents", () => {
      assert.isUndefined(
        stripRemoteMediaCookie(packagedPolicy, {
          url: "https://remote.example.com/api",
          webContentsId: 42,
          resourceType: "xhr",
          requestHeaders: { Cookie: "a=b" },
        }),
      );
      for (const policy of [packagedPolicy, developmentPolicy]) {
        assert.isUndefined(
          stripRemoteMediaCookie(policy, {
            url: "http://127.0.0.1:3773/x",
            webContentsId: 42,
            resourceType: "image",
            requestHeaders: { Cookie: "a=b" },
          }),
        );
      }
      assert.isUndefined(
        stripRemoteMediaCookie(packagedPolicy, {
          url: "https://www.google.com/favicon.ico",
          webContentsId: 7,
          resourceType: "image",
          requestHeaders: { Cookie: "a=b" },
        }),
      );
    });

    it("treats a thread pop-out's remote images like the main window's", () => {
      const popouts = new Set<number>();
      const policy = { ...packagedPolicy, popoutWebContentsIds: popouts };
      const image = {
        url: "https://remote.example.com/a.png",
        webContentsId: 9,
        resourceType: "image",
      };
      assert.isUndefined(
        stripRemoteMediaCookie(policy, { ...image, requestHeaders: { Cookie: "a=b" } }),
      );
      popouts.add(9);
      assert.deepEqual(
        stripRemoteMediaCookie(policy, {
          ...image,
          requestHeaders: { Cookie: "a=b", Accept: "*/*" },
        }),
        { Accept: "*/*" },
      );
      assert.deepEqual(
        dropRemoteMediaSetCookie(policy, { ...image, responseHeaders: { "Set-Cookie": ["a=b"] } }),
        {},
      );
    });

    it("drops Set-Cookie from remote image responses only", () => {
      assert.deepEqual(
        dropRemoteMediaSetCookie(packagedPolicy, {
          url: "https://t0.gstatic.com/faviconV2",
          webContentsId: 42,
          resourceType: "image",
          responseHeaders: {
            "Set-Cookie": ["a=b"],
            "set-cookie": ["c=d"],
            "Content-Type": ["image/png"],
          },
        }),
        { "Content-Type": ["image/png"] },
      );
      assert.isUndefined(
        dropRemoteMediaSetCookie(packagedPolicy, {
          url: "https://t0.gstatic.com/faviconV2",
          webContentsId: 42,
          resourceType: "xhr",
          responseHeaders: { "Set-Cookie": ["a=b"] },
        }),
      );
      assert.isUndefined(
        dropRemoteMediaSetCookie(packagedPolicy, {
          url: "http://localhost:3773/x.png",
          webContentsId: 42,
          resourceType: "image",
          responseHeaders: { "Set-Cookie": ["a=b"] },
        }),
      );
    });
  });
});
