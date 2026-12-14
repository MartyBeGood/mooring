import type * as Electron from "electron";

/** The only Chromium locale packaged builds ship, so Electron seeds the spellchecker with it. */
const PACKAGED_DEFAULT_LANGUAGE = "en-US";

const normalizeLanguageTag = (tag: string): string =>
  tag
    .split(/[.@]/)[0]!
    .replace(/_/g, "-")
    .replace(/-[a-z0-9]-.*/i, "")
    .toLowerCase();

const baseLanguage = (tag: string): string => tag.toLowerCase().split("-")[0]!;

const findExactLanguage = (tag: string, available: ReadonlyArray<string>): string | undefined =>
  available.find((language) => language.toLowerCase() === tag);

const findBaseLanguage = (base: string, available: ReadonlyArray<string>): string | undefined =>
  available.find((language) => language.toLowerCase() === base) ??
  available.find((language) => language.toLowerCase().startsWith(`${base}-`));

/**
 * The dictionaries to use instead of the packaged en-US default, or undefined to leave the
 * session alone. A list other than the seeded default is the user's own choice and is kept.
 */
export const resolveSpellCheckerLanguages = (
  current: ReadonlyArray<string>,
  preferredSystemLanguages: ReadonlyArray<string>,
  available: ReadonlyArray<string>,
): string[] | undefined => {
  if (current.length > 1 || (current[0] ?? PACKAGED_DEFAULT_LANGUAGE) !== PACKAGED_DEFAULT_LANGUAGE)
    return undefined;
  const tags = preferredSystemLanguages.map(normalizeLanguageTag);
  // GLib follows en_GB with a generated "en", and Chromium's "en" is the en-US dictionary, so a tag
  // without a region is only a fallback and must not add another dictionary for its language.
  const exactMatches = tags.map((tag) =>
    tag.includes("-") ? findExactLanguage(tag, available) : undefined,
  );
  const coveredBases = new Set(
    exactMatches.flatMap((match) => (match ? [baseLanguage(match)] : [])),
  );
  const languages: string[] = [];
  tags.forEach((tag, index) => {
    let match = exactMatches[index];
    if (!match) {
      const base = baseLanguage(tag);
      if (coveredBases.has(base)) return;
      match = findBaseLanguage(base, available);
      if (match) coveredBases.add(base);
    }
    if (match && !languages.includes(match)) languages.push(match);
  });
  if (languages.length === 0) return undefined;
  if (languages.length === 1 && languages[0] === PACKAGED_DEFAULT_LANGUAGE) return undefined;
  return languages;
};

/**
 * Points Chromium's dictionary downloads at a dead loopback port as soon as the app is ready. The default session's spellchecker starts loading dictionaries when the session is first used after ready, and fetches them from Google unless the URL is already set by then; the URL is process-wide.
 */
export const blockDictionaryDownloadsOnReady = (
  app: Pick<Electron.App, "isReady" | "once">,
  defaultSession: () => Pick<Electron.Session, "setSpellCheckerDictionaryDownloadURL">,
): void => {
  const block = () => defaultSession().setSpellCheckerDictionaryDownloadURL("http://127.0.0.1:9/");
  if (app.isReady()) block();
  else app.once("ready", block);
};
