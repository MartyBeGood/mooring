import * as NetAddress from "effect/net/NetAddress";
import * as Result from "effect/Result";
import type * as Electron from "electron";

// `*://` matches only http and https, so WebSocket schemes are listed separately.
const REMOTE_REQUEST_URL_PATTERNS = ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"];

export interface MainWindowRequestHeaderPolicy {
  readonly desktopOrigin: string;
  readonly mainWebContentsId: number;
  /** Thread pop-outs: the main window's page draws them, so their remote media follows its cookie rule. */
  readonly popoutWebContentsIds?: ReadonlySet<number> | undefined;
  readonly devServerOrigin?: string | undefined;
  readonly isDevelopment: boolean;
}

export interface MainWindowRequestHeaderDetails {
  readonly url: string;
  readonly webContentsId?: number | undefined;
  readonly frame?: { readonly parent: unknown } | null | undefined;
  readonly requestHeaders: Record<string, string>;
  readonly resourceType?: string | undefined;
}

function normalizeHostname(hostname: string): string {
  return hostname
    .toLowerCase()
    .replace(/^\[(.*)\]$/, "$1")
    .replace(/\.$/, "");
}

function isLoopbackHostname(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    Result.match(NetAddress.ipFromString(hostname), {
      onSuccess: NetAddress.isLoopback,
      onFailure: () => false,
    })
  );
}

export function isLoopbackUrl(url: URL): boolean {
  return isLoopbackHostname(normalizeHostname(url.hostname));
}

function toHttpOrigin(url: URL): string {
  if (url.protocol === "ws:") {
    return `http://${url.host}`;
  }
  if (url.protocol === "wss:") {
    return `https://${url.host}`;
  }
  return url.origin;
}

function isSubframe(details: MainWindowRequestHeaderDetails): boolean {
  try {
    return details.frame != null && details.frame.parent !== null;
  } catch {
    return true;
  }
}

function hasExactDesktopOriginHeader(
  requestHeaders: Record<string, string>,
  desktopOrigin: string,
): boolean {
  let matched = false;
  for (const [name, value] of Object.entries(requestHeaders)) {
    if (name.toLowerCase() !== "origin") continue;
    if (value !== desktopOrigin) return false;
    matched = true;
  }
  return matched;
}

function shouldPreserveOriginHeader(policy: MainWindowRequestHeaderPolicy, url: URL): boolean {
  if (!policy.isDevelopment) return false;
  if (policy.devServerOrigin !== undefined && toHttpOrigin(url) === policy.devServerOrigin) {
    return true;
  }
  return isLoopbackHostname(normalizeHostname(url.hostname));
}

/**
 * Strips Electron's synthetic `Origin` (`mooring://app`) and `Sec-Fetch-*` headers on outbound
 * main-window requests so origin-checking reverse proxies treat Desktop like native T3 clients.
 */
export function stripDesktopOriginHeaders(
  policy: MainWindowRequestHeaderPolicy,
  details: MainWindowRequestHeaderDetails,
): Record<string, string> | undefined {
  if (details.webContentsId !== policy.mainWebContentsId) return undefined;
  if (isSubframe(details)) return undefined;
  if (!hasExactDesktopOriginHeader(details.requestHeaders, policy.desktopOrigin)) {
    return undefined;
  }

  const parsedUrl = URL.parse(details.url);
  if (parsedUrl === null || shouldPreserveOriginHeader(policy, parsedUrl)) {
    return undefined;
  }

  const nextHeaders: Record<string, string> = {};
  for (const [name, value] of Object.entries(details.requestHeaders)) {
    const lowerName = name.toLowerCase();
    if (lowerName === "origin" || lowerName.startsWith("sec-fetch-")) continue;
    nextHeaders[name] = value;
  }
  return nextHeaders;
}

function isRemoteMediaRequest(
  policy: MainWindowRequestHeaderPolicy,
  details: { url: string; webContentsId?: number | undefined; resourceType?: string | undefined },
): boolean {
  const id = details.webContentsId;
  if (id === undefined) return false;
  if (id !== policy.mainWebContentsId && policy.popoutWebContentsIds?.has(id) !== true)
    return false;
  if (details.resourceType !== "image" && details.resourceType !== "media") return false;
  const parsedUrl = URL.parse(details.url);
  if (parsedUrl === null) return false;
  return !isLoopbackHostname(normalizeHostname(parsedUrl.hostname));
}

/** Drops `Cookie` from the main window's (and its pop-outs') remote image and media requests so public hosts cannot track the user. */
export function stripRemoteMediaCookie(
  policy: MainWindowRequestHeaderPolicy,
  details: MainWindowRequestHeaderDetails,
): Record<string, string> | undefined {
  if (!isRemoteMediaRequest(policy, details)) return undefined;
  if (!Object.keys(details.requestHeaders).some((name) => name.toLowerCase() === "cookie")) {
    return undefined;
  }
  const nextHeaders: Record<string, string> = {};
  for (const [name, value] of Object.entries(details.requestHeaders)) {
    if (name.toLowerCase() !== "cookie") nextHeaders[name] = value;
  }
  return nextHeaders;
}

/** Drops `Set-Cookie` from remote image and media responses so Chromium stores no third-party cookies. */
export function dropRemoteMediaSetCookie(
  policy: MainWindowRequestHeaderPolicy,
  details: {
    url: string;
    webContentsId?: number | undefined;
    resourceType?: string | undefined;
    responseHeaders?: Record<string, string[]> | undefined;
  },
): Record<string, string[]> | undefined {
  if (!isRemoteMediaRequest(policy, details)) return undefined;
  const responseHeaders = details.responseHeaders ?? {};
  if (!Object.keys(responseHeaders).some((name) => name.toLowerCase() === "set-cookie")) {
    return undefined;
  }
  const nextHeaders: Record<string, string[]> = {};
  for (const [name, value] of Object.entries(responseHeaders)) {
    if (name.toLowerCase() !== "set-cookie") nextHeaders[name] = value;
  }
  return nextHeaders;
}

export function installMainWindowRemoteRequestHeaderPolicy(
  session: Pick<Electron.Session, "webRequest">,
  policy: MainWindowRequestHeaderPolicy,
): () => void {
  session.webRequest.onBeforeSendHeaders(
    { urls: REMOTE_REQUEST_URL_PATTERNS },
    (details, callback) => {
      const stripped = stripDesktopOriginHeaders(policy, details);
      const cookieless = stripRemoteMediaCookie(policy, {
        ...details,
        requestHeaders: stripped ?? details.requestHeaders,
      });
      const requestHeaders = cookieless ?? stripped;
      callback(requestHeaders === undefined ? {} : { requestHeaders });
    },
  );
  session.webRequest.onHeadersReceived(
    { urls: REMOTE_REQUEST_URL_PATTERNS, types: ["image", "media"] },
    (details, callback) => {
      const responseHeaders = dropRemoteMediaSetCookie(policy, details);
      callback(responseHeaders === undefined ? {} : { responseHeaders });
    },
  );
  return () => {
    session.webRequest.onBeforeSendHeaders(null);
    session.webRequest.onHeadersReceived(null);
  };
}
