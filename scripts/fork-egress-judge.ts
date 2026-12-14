import type { EgressEvent } from "./fork-egress-sink.ts";
import {
  EGRESS_ALLOWLIST,
  ID_LIKE_HEADER,
  ID_LIKE_QUERY_PARAM,
  ID_LIKE_VALUE,
} from "./fork-privacy-policy.ts";

export interface EgressViolation {
  readonly event: EgressEvent;
  readonly reason: string;
}

const VALUE_EXEMPT_HEADERS = new Set(["host", "if-none-match", "if-match"]);

export function isAllowedHost(host: string): boolean {
  const name = host.toLowerCase();
  return EGRESS_ALLOWLIST.some((entry) =>
    entry.startsWith("*.") ? name.endsWith(entry.slice(1)) : name === entry,
  );
}

function isLocalName(name: string): boolean {
  const lower = name.toLowerCase();
  return lower === "localhost" || lower.endsWith(".localhost");
}

function words(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

function judgeHttp(event: Extract<EgressEvent, { kind: "http" }>): string | undefined {
  if (event.host === null) return "http request without a Host header";
  if (!isAllowedHost(event.host)) return `http request to ${event.host}, not in the allowlist`;
  if (event.method !== "GET") return `${event.method} request to ${event.host}`;
  if (event.bodyBytes > 0) return `request body of ${event.bodyBytes} bytes to ${event.host}`;
  for (const [name, value] of Object.entries(event.headers)) {
    const lower = name.toLowerCase();
    if (ID_LIKE_HEADER.test(words(name))) return `ID-like header ${lower}`;
    if (!VALUE_EXEMPT_HEADERS.has(lower) && ID_LIKE_VALUE.test(value)) {
      return `ID-like value in header ${lower}`;
    }
  }
  const query = new URL(event.target, "http://sink.invalid").searchParams;
  for (const [name, value] of query) {
    if (ID_LIKE_QUERY_PARAM.test(words(name))) return `ID-like query parameter ${name}`;
    if (ID_LIKE_VALUE.test(value)) return `ID-like value in query parameter ${name}`;
  }
  return undefined;
}

function judgeOne(event: EgressEvent): string | undefined {
  switch (event.kind) {
    case "dns":
      return isAllowedHost(event.name) || isLocalName(event.name)
        ? undefined
        : `DNS lookup of ${event.name}, not in the allowlist`;
    case "tls":
      if (event.sni === null) return "TLS connection without SNI";
      if (!isAllowedHost(event.sni)) return `TLS connection to ${event.sni}, not in the allowlist`;
      return event.handshake === "failed"
        ? `TLS handshake with ${event.sni} failed, so the request could not be inspected`
        : undefined;
    case "http":
      return judgeHttp(event);
    case "tcp":
      return "raw TCP connection that is neither TLS nor HTTP";
    case "udp":
      return "UDP datagram";
  }
}

export function judgeEgress(events: ReadonlyArray<EgressEvent>): ReadonlyArray<EgressViolation> {
  return events.flatMap((event) => {
    const reason = judgeOne(event);
    return reason === undefined ? [] : [{ event, reason }];
  });
}

export function allowlistHostsInForkMd(forkMd: string): ReadonlyArray<string> {
  const lines = forkMd.split("\n");
  const start = lines.findIndex((line) => line.startsWith("### A."));
  if (start === -1) return [];
  const hosts = new Set<string>();
  let inTable = false;
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("|")) {
      inTable = true;
      const firstCell = line.split("|")[1] ?? "";
      for (const token of firstCell.matchAll(/`([^`]+)`/g)) {
        hosts.add(token[1]!.split("/")[0]!);
      }
    } else if (inTable) {
      break;
    }
  }
  return [...hosts].sort();
}
