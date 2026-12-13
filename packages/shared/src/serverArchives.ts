import { parseChecksums } from "./cliRelease.ts";

export const REMOTE_SERVER_ARCHIVE_KEYS = ["linux-arm64", "linux-x64"] as const;
export type RemoteServerArchiveKey = (typeof REMOTE_SERVER_ARCHIVE_KEYS)[number];

export const SERVER_ARCHIVES_RESOURCE_DIR = "server-archives";
export const SERVER_ARCHIVE_CHECKSUMS_FILE = "SHA256SUMS";

export function isRemoteServerArchiveKey(value: string): value is RemoteServerArchiveKey {
  return REMOTE_SERVER_ARCHIVE_KEYS.some((key) => key === value);
}

export function serverArchiveFileName(version: string, key: RemoteServerArchiveKey): string {
  return `mooring-${version}-${key}.tar.gz`;
}

export function serverArchiveChecksums(
  version: string,
  sha256sums: string,
): ReadonlyMap<RemoteServerArchiveKey, string> {
  const byFileName = parseChecksums(sha256sums);
  const checksums = new Map<RemoteServerArchiveKey, string>();
  for (const key of REMOTE_SERVER_ARCHIVE_KEYS) {
    const sha256 = byFileName.get(serverArchiveFileName(version, key));
    if (sha256 !== undefined) checksums.set(key, sha256);
  }
  return checksums;
}
