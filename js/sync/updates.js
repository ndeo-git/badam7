// @ts-check
/**
 * updates.js — "New version available": is the live page newer than this one? (A.10)
 *
 * The host's page fetches index.html with a cache-busting query (GitHub Pages lets browsers keep a page for up to
 * 10 minutes) and reads the VER marker in it. Pages before A.15 read the same marker, so it must stay in index.html.
 *
 * Depends on: fetch. Used by: the host's update banner.
 * Never put here: game rules.
 */

/**
 * Splits 'A.10' into ['A', 10], so versions compare by phase letter, then number (A.10 is newer than A.9).
 * @param {*} version
 * @returns {[string, number]|null}
 */
function versionParts(version) {
  const match = String(version || '').match(/^([A-Z])\.(\d+)$/);
  return match ? [match[1], +match[2]] : null;
}

/**
 * @param {string} candidate
 * @param {string} current
 * @returns {boolean} Whether candidate is a newer version than current. Unreadable versions are never newer.
 */
export function isNewerVersion(candidate, current) {
  const a = versionParts(candidate);
  const b = versionParts(current);
  return !!a && !!b && (a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]));
}

/**
 * The version of the page that's live right now, or null when it can't be fetched.
 * @param {string} pagePath  location.pathname
 * @param {number} cacheBuster  Any value that changes per call.
 * @returns {Promise<string|null>}
 */
export function fetchLiveVersion(pagePath, cacheBuster) {
  return fetch(pagePath + '?vc=' + cacheBuster, { cache: 'no-store' })
    .then(response => (response.ok ? response.text() : ''))
    .then(text => {
      const match = text.match(/VER='([^']+)'/);
      return match ? match[1] : null;
    });
}
