// @ts-check
/**
 * storage.js — what this phone remembers (localStorage), with errors ignored: private browsing or a full disk
 * must never break a game. Keys used:
 *   sl.pid          this phone's player id          sl.nick        the name typed at the top
 *   sl.bell         '0' = all game sounds off       sl.vib         '0' = no vibration
 *   sl.hints        a player's own hints choice     sl.set         the host's last table settings (stored keys)
 *   sl.host.<code>  this phone created the table    sl.setup.<code>  show the setup screen for this new table
 *   sl.autoseat.<code>  seat the creator on arrival sl.lasthost    the last table this phone started
 *   sl.st.p / sl.st.d   first-visit stats already written (ever / today)
 *   sl.hkey         this browser's host key (A.24), from a key link or typed on the landing page
 *
 * Depends on: nothing. Never put here: anything but storage.
 */

export const storage = {
  /** @param {string} key @returns {string|null} */
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch (error) {
      return null;
    }
  },
  /** @param {string} key @param {string} value */
  set(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (error) {
      // nothing to do: the phone just won't remember it
    }
  },
};

/**
 * This phone's player id, made once and kept: it's how the table recognises a returning player.
 * @param {() => number} random
 * @returns {string}  'p' + 8 random letters and digits.
 */
export function loadPlayerId(random) {
  let playerId = storage.get('sl.pid');
  if (!playerId) {
    playerId = 'p' + random().toString(36).slice(2, 10);
    storage.set('sl.pid', playerId);
  }
  return playerId;
}
