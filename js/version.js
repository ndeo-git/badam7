// @ts-check
/**
 * version.js — the page's version, in one place for the scripts.
 *
 * index.html repeats it in its VER marker (older pages' update check reads that line) and in every ?v= query, so a
 * phone always loads one matching set of files; tests/lint.js checks they all agree.
 * Depends on: nothing. Never put here: anything else.
 */

/** Shown to the admin with feedback and stats; compared by the "New version available" check. */
export const VERSION = 'A.17';

/**
 * The page protocol in presence (`v`). Pages older than 2 have no Pass button, so a host passes for them.
 * It only changes when an older page would misbehave with the new data.
 */
export const PAGE_PROTOCOL = 2;
