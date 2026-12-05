// @ts-check
/**
 * host.js — who hosts a table. One phone is the host: it runs the engine and writes the state; everyone else only
 * draws it and sends actions. The host holds a lease, t/<code>/host = {k: player id, at: server time}, and refreshes
 * it every few seconds. If it goes quiet, another seated, online person takes over, so a round never freezes when a
 * phone dies or someone switches apps.
 *
 * Since A.13 the table's creator gets it back: a stand-in hands the lease over between rounds once the creator has
 * been back for a while. In the lobby nothing is urgent, so others wait longer before taking over: a quick trip to
 * WhatsApp shouldn't move the table.
 *
 * Depends on: nothing (the decisions are plain functions; table.js runs the Firebase transaction).
 * Never put here: DOM code or game rules.
 */

/** Every phone runs the lease check this often. */
export const LEASE_CHECK_MS = 5000;
/** A lease not refreshed for this long may be taken over (mid-round, and always by the creator). */
export const TAKEOVER_GRACE_MS = 20000;
/** In the lobby, others wait this long (since A.13): a phone switching apps drops its lease at once. */
export const LOBBY_TAKEOVER_MS = 90000;
/** The creator must have been back this long before a stand-in hands the table back (no ping-pong on a shaky line). */
export const CREATOR_BACK_MS = 10000;
/** The creator's "I'm back" ping (t/<code>/own) counts as fresh for this long; it's sent every LEASE_CHECK_MS. */
export const CREATOR_PING_FRESH_MS = 12000;
/** A host whose lease wasn't confirmed for this long checks it before writing (it may have been asleep). */
export const HOST_WRITE_STALE_MS = 15000;
/** The host's turn loop runs this often (AI moves, timers, away players). */
export const HOST_LOOP_MS = 250;
/** A gap this long between turn-loop runs means the phone was asleep (backgrounded)… */
export const WAKE_GAP_MS = 3000;
/** …so it waits this long before enforcing any timeout, to let queued taps arrive first. */
export const WAKE_HOLD_MS = 2500;

/**
 * @typedef {{k: string, at: number}|null} Lease  As stored (k = the host's player id).
 */

/**
 * The lease this phone should write, or undefined to leave it alone. Runs inside a Firebase transaction, so it
 * must be a plain decision on its inputs.
 * - The holder keeps it by refreshing `at`.
 * - Anyone allowed to host may take an empty or stale lease. Mid-round "stale" is TAKEOVER_GRACE_MS; in the lobby
 *   others wait LOBBY_TAKEOVER_MS, counting an empty lease from when this phone first saw it empty.
 * - The creator may always take an empty lease, or one stale for TAKEOVER_GRACE_MS.
 * @param {Lease} lease
 * @param {object} me
 * @param {string} me.playerId
 * @param {boolean} me.mayHost       Online and seated as a person, or the table's creator on this phone.
 * @param {boolean} me.isCreator
 * @param {boolean} inLobby
 * @param {number} emptySince        When this phone first saw the lease empty (0 = it isn't).
 * @param {number} now               Server time.
 * @returns {Lease|undefined}
 */
export function nextLease(lease, { playerId, mayHost, isCreator }, inLobby, emptySince, now) {
  if (lease && lease.k === playerId) return { k: playerId, at: now };
  if (!mayHost) return undefined;
  const othersWaitMs = inLobby ? LOBBY_TAKEOVER_MS : TAKEOVER_GRACE_MS;
  if (lease)
    return now - (lease.at || 0) > (isCreator ? TAKEOVER_GRACE_MS : othersWaitMs)
      ? { k: playerId, at: now }
      : undefined;
  const emptyLongEnough = !!emptySince && now - emptySince >= othersWaitMs;
  return isCreator || othersWaitMs === TAKEOVER_GRACE_MS || emptyLongEnough
    ? { k: playerId, at: now }
    : undefined;
}

/**
 * Should this stand-in host hand the table back to its creator now? Only between rounds (a round in progress keeps
 * its host), and only once the creator is online and has pinged recently for CREATOR_BACK_MS in a row.
 * @param {object} input
 * @param {boolean} input.creatorOnline
 * @param {number} input.creatorPingAt   Server time of the creator's last "I'm back" ping.
 * @param {number} input.backSince       When this phone first saw the creator back (0 = not back).
 * @param {boolean} input.roundInProgress
 * @param {number} input.now
 * @returns {{handBack: boolean, backSince: number}}
 */
export function creatorHandBack({ creatorOnline, creatorPingAt, backSince, roundInProgress, now }) {
  const back = creatorOnline && now - creatorPingAt < CREATOR_PING_FRESH_MS;
  const since = back ? backSince || now : 0;
  return { handBack: back && now - since >= CREATOR_BACK_MS && !roundInProgress, backSince: since };
}
