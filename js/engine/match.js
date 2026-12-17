// @ts-check
/**
 * match.js — the end of a round and of a match, and the seats: scoring, game length, standings and tie-breaks,
 * sudden death, a new game, and people leaving, returning and joining mid-match (A.9, A.12).
 *
 * House rules: first player out wins the round; everyone else scores the cards left in hand. Lowest running total
 * leads. A match of N rounds ends after round N; a points-limit match ends after the round in which anyone reaches
 * the limit. Ties for first: most rounds won, then fewer points in the last round, then a sudden-death round whose
 * points don't count towards the totals.
 *
 * Depends on: round.js (the board; the two import each other, functions only), model/settings.js, and the game
 * module in env (the round's points).
 * Used by: round.js, actions.js, sync (the host).
 * Never put here: DOM, Firebase, Date.now(), Math.random(), localStorage.
 */

import { clearBoard, nameOfSeat, seatNames, humanCount, seatOfPlayer } from './round.js?v=A.22';
import { settingsOf, lengthOf, AI_LEVELS } from '../model/settings.js?v=A.22';

/** @typedef {import('../model/schema.js').GameState} GameState */
/** @typedef {import('../model/schema.js').Seat} Seat */
/** @typedef {import('../model/schema.js').SeatRecord} SeatRecord */
/** @typedef {import('../model/schema.js').AiLevel} AiLevel */
/** @typedef {import('./round.js').EngineEnv} EngineEnv */

/** A table holds 3–8 players. */
export const MAX_SEATS = 8;

/**
 * How many seats this table has: MAX_SEATS, always. A stored `maxPlayers` (written by early A.21 test builds, which had
 * a players-per-table stepper, or by anyone: the state is open) is ignored, so every table seats up to 8 as before
 * A.21. Kept as one function so a later seat limit (open tables) has one place to go.
 * @param {GameState} _gameState
 * @returns {number}
 */
export function seatLimit(_gameState) {
  return MAX_SEATS;
}
/** Names given to AI players, in order; "(AI)" is added. */
export const AI_NAMES = ['Aaji', 'Kaka', 'Mavshi', 'Atya', 'Mama', 'Dada', 'Tai'];
/** Per-seat round points are kept for the averages and worst round; a match won't get near this. */
const ROUND_POINTS_KEPT = 200;
/** Host prompts kept at once (a backlog beyond this is dropped). */
const QUESTIONS_KEPT = 6;
/** A duration recorded for stats can't be over a week (a round left open that long was abandoned anyway). */
const MAX_ROUND_MS = 6048e5;

// ---------------------------------------------------------------------------------------------------------------
// Seats
// ---------------------------------------------------------------------------------------------------------------

/**
 * A short random id. Seats keep it for the whole match, so sudden death and prompts refer to the seat even when
 * seats are added or removed.
 * @param {EngineEnv} env
 */
export const newShortId = env => env.random().toString(36).slice(2, 8).padEnd(6, '0');

/**
 * @param {string} playerId
 * @param {string} name
 * @param {EngineEnv} env
 * @returns {Seat}
 */
export const newSeat = (playerId, name, env) => ({
  playerId,
  name,
  seatId: newShortId(env),
  record: { roundsWon: 0, roundPoints: [] },
});

/**
 * The seat's match record, created when missing (seats from before A.9 have none).
 * @param {Seat} seat
 * @returns {SeatRecord}
 */
export function seatRecord(seat) {
  if (!seat.record || !Array.isArray(seat.record.roundPoints))
    seat.record = { roundsWon: 0, roundPoints: [] };
  return seat.record;
}

/** @param {GameState} gameState @param {string} seatId */
export const seatIndexById = (gameState, seatId) => gameState.seats.findIndex(seat => seat.seatId === seatId);

/**
 * The level an AI player plays. AI players added before A.8 (or by an older host) have no level of their own and
 * play the table's level.
 * @param {GameState} gameState
 * @param {Seat} seat
 * @returns {AiLevel}
 */
export const aiLevelOf = (gameState, seat) =>
  seat.aiLevel && AI_LEVELS.includes(seat.aiLevel) ? seat.aiLevel : settingsOf(gameState).aiLevel;

/** @param {GameState} gameState @returns {string} The first AI name not in use, e.g. "Kaka (AI)". */
export function freeAiName(gameState) {
  const used = new Set(gameState.seats.map(seat => seat.name));
  return (AI_NAMES.find(name => !used.has(name + ' (AI)')) || 'Bot') + ' (AI)';
}

/**
 * Seats an AI player at its own level, with a starting total.
 * @param {GameState} gameState
 * @param {AiLevel} level
 * @param {number} score
 * @param {EngineEnv} env
 */
export function addAiPlayer(gameState, level, score, env) {
  gameState.seats.push({
    playerId: 'bot' + env.now(),
    name: freeAiName(gameState),
    isAI: true,
    aiLevel: level,
    seatId: newShortId(env),
    record: { roundsWon: 0, roundPoints: [] },
  });
  gameState.scores.push(score);
}

/**
 * People waiting for a new seat sit down at the next deal: a new seat changes the deal, so it can't happen
 * mid-round. They start at the highest total when the host chose that, or with the points they had.
 * @param {GameState} gameState
 * @param {EngineEnv} env
 */
export function seatWaitingPlayers(gameState, env) {
  for (const waiting of gameState.waitingSeats || []) {
    if (seatOfPlayer(gameState, waiting.playerId) >= 0 || gameState.seats.length >= seatLimit(gameState))
      continue;
    const seat = newSeat(waiting.playerId, waiting.name, env); // always draws an id, even when a returning seat's id replaces it
    if (waiting.seatId) seat.seatId = waiting.seatId;
    if (waiting.record) seat.record = waiting.record;
    gameState.seats.push(seat);
    gameState.scores.push(waiting.atHighestTotal ? Math.max(0, ...gameState.scores) : waiting.score || 0);
  }
  gameState.waitingSeats = [];
}

/**
 * A seat removed during a match is remembered, so that person gets their seat and points back if they return.
 * Any open prompt about the seat is dropped.
 * @param {GameState} gameState
 * @param {number} index
 */
export function forgetSeat(gameState, index) {
  const seat = gameState.seats[index];
  gameState.hostQuestions = (gameState.hostQuestions || []).filter(
    question => question.seatId !== seat.seatId
  );
  if (!isMatchOn(gameState)) return;
  const playerId = seat.isAI ? seat.formerPlayer && seat.formerPlayer.playerId : seat.playerId;
  if (!playerId) return;
  gameState.removedSeats = gameState.removedSeats || {};
  gameState.removedSeats[playerId] = {
    name: seat.isAI ? /** @type {*} */ (seat.formerPlayer).name : seat.name,
    score: gameState.scores[index] || 0,
    record: seatRecord(seat),
    seatId: /** @type {string} */ (seat.seatId),
  };
}

/**
 * The host removes a seat in the lobby. During a match the seat is remembered (forgetSeat), and a removed player
 * drops out of a pending sudden death; if only one tied player is left, they win first place.
 * @param {GameState} gameState
 * @param {number} index
 * @param {EngineEnv} env
 * @returns {boolean} Whether anything changed.
 */
export function removeSeat(gameState, index, env) {
  if (gameState.phase !== 'lobby' || !gameState.seats[index]) return false;
  const name = nameOfSeat(gameState, index);
  const duringMatch = isMatchOn(gameState);
  forgetSeat(gameState, index);
  gameState.seats.splice(index, 1);
  gameState.scores.splice(index, 1);
  if (duringMatch) gameState.statusLine = name + ' removed — the match goes on without them';
  if (gameState.suddenDeathSeats && gameState.suddenDeathSeats.length) {
    gameState.suddenDeathSeats = gameState.suddenDeathSeats.filter(
      seatId => seatIndexById(gameState, seatId) >= 0
    );
    if (gameState.suddenDeathSeats.length === 1) {
      finishMatch(gameState, 'won', seatIndexById(gameState, gameState.suddenDeathSeats[0]), 'sd', env);
    } else if (!gameState.suddenDeathSeats.length) {
      gameState.suddenDeathSeats = null;
    }
  }
  return true;
}

/**
 * A player leaves the table. In the lobby the seat goes. During a round the AI takes over at once so the round goes
 * on; the seat remembers who it was, so they get it back on return, and during a match the host is asked what to do
 * about the points. The AI that takes over plays Normal. If the creator leaves on purpose, the next host becomes
 * the creator.
 * @param {GameState} gameState
 * @param {string} playerId
 * @param {EngineEnv} env
 */
export function leaveSeat(gameState, playerId, env) {
  if (gameState.creatorId === playerId) gameState.creatorId = '';
  const index = seatOfPlayer(gameState, playerId);
  if (index < 0) return;
  if (gameState.phase === 'lobby') {
    forgetSeat(gameState, index);
    gameState.seats.splice(index, 1);
    gameState.scores.splice(index, 1);
    return;
  }
  const seat = gameState.seats[index];
  if (!seat.isAI) {
    seat.formerPlayer = { playerId: seat.playerId, name: seat.name };
    seat.aiLevel = 'normal';
  }
  seat.isAI = true;
  seat.playerId = 'bot' + env.now() + index;
  if (!/\(AI\)$/.test(seat.name)) seat.name += ' (AI)';
  gameState.statusLine = seat.name.replace(' (AI)', '') + ' left — AI takes over';
  if (isMatchOn(gameState) && seat.formerPlayer) {
    gameState.hostQuestions = (gameState.hostQuestions || [])
      .filter(question => question.seatId !== seat.seatId)
      .concat([{ id: newShortId(env), type: 'left', seatId: seat.seatId, name: seat.formerPlayer.name }])
      .slice(-QUESTIONS_KEPT);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Match state
// ---------------------------------------------------------------------------------------------------------------

/**
 * Is the game-over screen showing? The round number guards against a stale one an older host may have left.
 * @param {GameState} gameState
 */
export const isGameOverShown = gameState =>
  !!gameState.matchOver && gameState.matchOver.round === gameState.round;

/** @param {GameState} gameState @returns {boolean} Round 1 has been dealt and the match hasn't ended. */
export const isMatchOn = gameState => gameState.round > 0 && !isGameOverShown(gameState);

/** @param {GameState} gameState @param {number} index @returns {number} Points in this seat's last finished round. */
function lastRoundPointsOf(gameState, index) {
  const points = seatRecord(gameState.seats[index]).roundPoints;
  return points.length ? points[points.length - 1] : 0;
}

/**
 * Seat indexes, best first: lowest total, then more rounds won, then fewer points in the last round.
 * @param {GameState} gameState
 * @returns {number[]}
 */
export function standings(gameState) {
  return gameState.seats
    .map((_, index) => index)
    .sort(
      (a, b) =>
        (gameState.scores[a] || 0) - (gameState.scores[b] || 0) ||
        seatRecord(gameState.seats[b]).roundsWon - seatRecord(gameState.seats[a]).roundsWon ||
        lastRoundPointsOf(gameState, a) - lastRoundPointsOf(gameState, b) ||
        a - b
    );
}

/** @param {GameState} gameState @param {number} a @param {number} b @returns {boolean} Tied on every tie-break. */
function tiedOnEverything(gameState, a, b) {
  return (
    (gameState.scores[a] || 0) === (gameState.scores[b] || 0) &&
    seatRecord(gameState.seats[a]).roundsWon === seatRecord(gameState.seats[b]).roundsWon &&
    lastRoundPointsOf(gameState, a) === lastRoundPointsOf(gameState, b)
  );
}

// ---------------------------------------------------------------------------------------------------------------
// End of a round
// ---------------------------------------------------------------------------------------------------------------

/**
 * The round is over: the winner went out first. Everyone else scores the cards left in hand. Records the round for
 * stats and the event log, then checks the game length: the match may be over, or tied and off to sudden death.
 * In a sudden-death round the totals don't change; the round only decides first place among the tied players.
 * @param {GameState} gameState
 * @param {number} winner
 * @param {EngineEnv} env
 */
export function endRound(gameState, winner, env) {
  const stats = gameState.roundStats;
  if (stats && stats.round === gameState.round) {
    env.emit({
      type: 'roundFinished',
      roundStatsId: stats.id,
      durationMs: Math.max(0, Math.min(MAX_ROUND_MS, env.now() - stats.dealtAt)),
      players: gameState.seats.length,
      humans: humanCount(gameState),
      aiWon: !!gameState.seats[winner].isAI,
    });
  }
  gameState.phase = 'over';
  gameState.winner = winner;
  gameState.lastRoundPoints = env.game.roundPoints(gameState);
  gameState.statusLine = nameOfSeat(gameState, winner) + ' finished first!';
  gameState.limitBust = null;
  const isSuddenDeath =
    gameState.suddenDeathRound === gameState.round &&
    !!(gameState.suddenDeathSeats && gameState.suddenDeathSeats.length);
  const durationMs = stats && stats.round === gameState.round ? Math.max(0, env.now() - stats.dealtAt) : 0;
  env.emit({
    type: 'log',
    entry: {
      kind: 'round',
      round: gameState.round,
      suddenDeath: isSuddenDeath,
      durationMs,
      winner: nameOfSeat(gameState, winner),
      names: seatNames(gameState),
      points: gameState.lastRoundPoints.slice(),
      // totals after this round
      totals: gameState.scores.map(
        (total, index) => (total || 0) + (isSuddenDeath ? 0 : gameState.lastRoundPoints[index] || 0)
      ),
    },
  });
  if (isSuddenDeath) {
    finishSuddenDeath(gameState, env);
    return;
  }
  gameState.lastRoundPoints.forEach(
    (points, index) => (gameState.scores[index] = (gameState.scores[index] || 0) + points)
  );
  gameState.finishedRounds = (gameState.finishedRounds || 0) + 1;
  gameState.seats.forEach((seat, index) => {
    const record = seatRecord(seat);
    record.roundPoints = record.roundPoints
      .concat([gameState.lastRoundPoints[index] || 0])
      .slice(-ROUND_POINTS_KEPT);
    if (index === winner) record.roundsWon++;
  });
  const length = lengthOf(gameState);
  if (length.type === 'pts') noteLimitBusters(gameState, length.value);
  const roundsDone = length.type === 'rounds' && gameState.finishedRounds >= length.value;
  const limitReached = length.type === 'pts' && gameState.scores.some(total => total >= length.value);
  if (roundsDone || limitReached) decideMatchEnd(gameState, env);
}

/**
 * Who crossed the points limit in this round, for the light teasing at round end (A.11): below the limit before
 * the round, at or above it after.
 * @param {GameState} gameState
 * @param {number} limit
 */
function noteLimitBusters(gameState, limit) {
  const busters = gameState.seats
    .map((_, index) => index)
    .filter(
      index =>
        gameState.scores[index] >= limit &&
        gameState.scores[index] - (gameState.lastRoundPoints[index] || 0) < limit
    );
  if (!busters.length) return;
  gameState.limitBust = {
    round: gameState.round,
    limit,
    busters: busters.map(index => ({
      seatId: /** @type {string} */ (gameState.seats[index].seatId),
      playerId: gameState.seats[index].playerId,
      name: nameOfSeat(gameState, index),
      total: gameState.scores[index],
    })),
  };
}

/**
 * A sudden-death round ended: the tied player with fewer points in it wins first place. Still tied: another
 * sudden-death round. If every tied player has left, the match ends without a champion.
 * @param {GameState} gameState
 * @param {EngineEnv} env
 */
function finishSuddenDeath(gameState, env) {
  const tied = /** @type {string[]} */ (gameState.suddenDeathSeats)
    .map(seatId => seatIndexById(gameState, seatId))
    .filter(index => index >= 0);
  if (!tied.length) {
    finishMatch(gameState, 'early', -1, '', env);
    return;
  }
  const fewest = Math.min(...tied.map(index => gameState.lastRoundPoints[index]));
  const leaders = tied.filter(index => gameState.lastRoundPoints[index] === fewest);
  if (leaders.length === 1) {
    finishMatch(gameState, 'won', leaders[0], 'sd', env);
    return;
  }
  gameState.suddenDeathSeats = leaders.map(index => /** @type {string} */ (gameState.seats[index].seatId));
  gameState.statusLine +=
    ' Still tied — another sudden-death round: ' +
    leaders.map(index => nameOfSeat(gameState, index)).join(' vs ');
}

// ---------------------------------------------------------------------------------------------------------------
// End of a match
// ---------------------------------------------------------------------------------------------------------------

/**
 * The match reached its length: crown the leader, or go to sudden death when first place is tied on every
 * tie-break. The tie-break that decided it is remembered for the standings ("on rounds won", "on the last round").
 * @param {GameState} gameState
 * @param {EngineEnv} env
 * @returns {boolean} Whether the match ended (false: sudden death).
 */
export function decideMatchEnd(gameState, env) {
  const order = standings(gameState);
  const tied = order.filter(index => tiedOnEverything(gameState, index, order[0]));
  if (tied.length > 1) {
    gameState.suddenDeathSeats = tied.map(index => /** @type {string} */ (gameState.seats[index].seatId));
    gameState.statusLine +=
      ' Tie for first! Sudden death: ' + tied.map(index => nameOfSeat(gameState, index)).join(' vs ');
    return false;
  }
  const first = order[0];
  const second = order[1];
  let tieBreak = '';
  if (second != null && (gameState.scores[second] || 0) === (gameState.scores[first] || 0)) {
    tieBreak =
      seatRecord(gameState.seats[second]).roundsWon !== seatRecord(gameState.seats[first]).roundsWon
        ? 'wins'
        : 'last';
  }
  finishMatch(gameState, 'won', first, tieBreak, env);
  return true;
}

/**
 * Ends the match and fills in the game-over snapshot every phone shows (champion, podium, standings). The phase
 * stays 'over', so older pages just see a normal round-end screen. Join requests stay open; other prompts go.
 * @param {GameState} gameState
 * @param {'won'|'early'} how
 * @param {number} champion  Seat index, or -1 (ended early).
 * @param {string} tieBreak  '', 'wins', 'last' or 'sd'.
 * @param {EngineEnv} env
 */
export function finishMatch(gameState, how, champion, tieBreak, env) {
  const order = standings(gameState);
  if (champion >= 0) {
    order.splice(order.indexOf(champion), 1);
    order.unshift(champion);
  }
  const crowned = how === 'won' && champion >= 0;
  if (gameState.matchStatsId) {
    env.emit({
      type: 'matchFinished',
      matchStatsId: gameState.matchStatsId,
      how,
      finishedRounds: gameState.finishedRounds || 0,
      championIsAI: crowned && !!gameState.seats[champion].isAI,
      tieBreak: tieBreak || '',
    });
    gameState.matchStatsId = null;
  }
  env.emit({
    type: 'log',
    entry: {
      kind: 'match',
      how,
      length: lengthOf(gameState),
      finishedRounds: gameState.finishedRounds || 0,
      champion: crowned ? nameOfSeat(gameState, champion) : '',
      championIsAI: crowned && !!gameState.seats[champion].isAI,
      tieBreak: tieBreak || '',
    },
  });
  gameState.matchOver = {
    id: newShortId(env),
    round: gameState.round,
    how,
    tieBreak: tieBreak || '',
    finishedRounds: gameState.finishedRounds || 0,
    length: lengthOf(gameState),
    standings: order.map(index => {
      const seat = gameState.seats[index];
      const record = seatRecord(seat);
      const rounds = record.roundPoints.length;
      return {
        playerId: seat.playerId,
        name: seat.name,
        isAI: !!seat.isAI,
        total: gameState.scores[index] || 0,
        roundsWon: record.roundsWon,
        averagePoints: rounds ? record.roundPoints.reduce((sum, points) => sum + points, 0) / rounds : null,
        worstRound: rounds ? Math.max(...record.roundPoints) : null,
      };
    }),
  };
  gameState.suddenDeathSeats = null;
  gameState.hostQuestions = (gameState.hostQuestions || []).filter(question => question.type === 'join');
  gameState.statusLine =
    how === 'won' ? nameOfSeat(gameState, champion) + ' wins the match!' : 'Match ended early';
}

/** The status line when the host ends a match before any round finished; every phone shows a "Match ended" note. */
export const NO_ROUND_MATCH_END = 'Match ended — no round was finished';

/**
 * The host ends the match. An open-ended game gets its champion (that's how an open game naturally ends); a
 * fixed-length one, or `early`, is marked "Match ended early" with no champion. With no finished round there's
 * nothing to show, so it simply starts a new game.
 * @param {GameState} gameState
 * @param {boolean} early
 * @param {EngineEnv} env
 */
export function endMatch(gameState, early, env) {
  if (!isMatchOn(gameState)) return;
  if (gameState.phase === 'play') {
    clearBoard(gameState, env.game);
    gameState.phase = 'lobby';
  }
  if (!gameState.finishedRounds) {
    startNewGame(gameState, env);
    gameState.statusLine = NO_ROUND_MATCH_END;
    return;
  }
  const suddenDeathPending = !!(gameState.suddenDeathSeats && gameState.suddenDeathSeats.length);
  if (!early && lengthOf(gameState).type === 'open' && !suddenDeathPending) decideMatchEnd(gameState, env);
  else finishMatch(gameState, 'early', -1, '', env);
}

/**
 * A new game with everyone at 0: people waiting or asking to join get their seats, records and remembered seats
 * are cleared, and the match length unlocks.
 * @param {GameState} gameState
 * @param {EngineEnv} env
 */
export function startNewGame(gameState, env) {
  gameState.phase = 'lobby';
  clearBoard(gameState, env.game);
  seatWaitingPlayers(gameState, env);
  const joiners = (gameState.hostQuestions || []).filter(
    question =>
      question.type === 'join' && seatOfPlayer(gameState, /** @type {string} */ (question.playerId)) < 0
  );
  for (const question of joiners) {
    if (gameState.seats.length < seatLimit(gameState)) {
      gameState.seats.push(newSeat(/** @type {string} */ (question.playerId), question.name, env));
      gameState.scores.push(0);
    }
  }
  gameState.scores = gameState.seats.map(() => 0);
  gameState.seats.forEach(seat => {
    seat.record = { roundsWon: 0, roundPoints: [] };
    delete seat.formerPlayer;
  });
  gameState.round = 0;
  gameState.finishedRounds = 0;
  gameState.matchOver = null;
  // a match ended before any round finished keeps its start record without an end: admin counts it as not finished
  gameState.matchStatsId = null;
  gameState.suddenDeathSeats = null;
  gameState.suddenDeathRound = 0;
  gameState.removedSeats = {};
  gameState.hostQuestions = [];
  gameState.waitingSeats = [];
  gameState.statusLine = 'New game — scores cleared';
  env.emit({ type: 'log', entry: { kind: 'reset' } });
}

// ---------------------------------------------------------------------------------------------------------------
// Host prompts about seats (A.9)
// ---------------------------------------------------------------------------------------------------------------

/**
 * The host answers a prompt. For someone who left: keep the points ('ok'), start at the highest total ('hi'), or
 * end the match ('end'). For someone asking to join: take over an AI seat with its points ('seat:<seatId>'; mid-round
 * they get its hand at once), a new seat at the highest total ('new'; mid-round, from the next deal), end the match
 * and start a new game with them seated ('end'), or not now ('no').
 * @param {GameState} gameState
 * @param {string} questionId
 * @param {string} choice
 * @param {EngineEnv} env
 */
export function answerHostQuestion(gameState, questionId, choice, env) {
  const question = (gameState.hostQuestions || []).find(q => q.id === questionId);
  if (!question) return;
  gameState.hostQuestions = /** @type {*} */ (gameState.hostQuestions).filter(
    /** @param {*} q */ q => q !== question
  );
  const playerId = /** @type {string} */ (question.playerId);
  if (choice === 'end') {
    endMatch(gameState, true, env);
    if (
      question.type === 'join' &&
      seatOfPlayer(gameState, playerId) < 0 &&
      gameState.seats.length < seatLimit(gameState)
    ) {
      gameState.seats.push(newSeat(playerId, question.name, env));
      gameState.scores.push(0);
    }
    return;
  }
  if (question.type === 'left') {
    const index = seatIndexById(gameState, /** @type {string} */ (question.seatId));
    if (choice === 'hi' && index >= 0 && isMatchOn(gameState)) {
      gameState.scores[index] = Math.max(0, ...gameState.scores);
      gameState.statusLine =
        nameOfSeat(gameState, index) + ' now starts at the highest total, ' + gameState.scores[index];
    }
    return;
  }
  const alreadyWaiting = (gameState.waitingSeats || []).some(waiting => waiting.playerId === playerId);
  // since A.21 asks also come outside a match (a full table), so the answers work there too
  if (seatOfPlayer(gameState, playerId) >= 0 || alreadyWaiting) return;
  if (choice.startsWith('seat:')) {
    const index = seatIndexById(gameState, choice.slice(5));
    const seat = gameState.seats[index];
    if (!seat || !seat.isAI) return;
    seat.playerId = playerId;
    seat.isAI = false;
    seat.name = question.name;
    delete seat.formerPlayer;
    delete seat.aiLevel;
    gameState.hostQuestions = /** @type {*} */ (gameState.hostQuestions).filter(
      /** @param {*} q */ q => q.seatId !== seat.seatId
    );
    if (gameState.phase === 'play' && gameState.turn === index) gameState.turnStartsAt = env.now();
    gameState.statusLine =
      question.name + ' takes over the seat with ' + (gameState.scores[index] || 0) + ' points';
  } else if (choice === 'new') {
    if (gameState.seats.length + (gameState.waitingSeats || []).length >= seatLimit(gameState)) return;
    if (gameState.phase === 'play') {
      gameState.waitingSeats = (gameState.waitingSeats || []).concat([
        { playerId, name: question.name, atHighestTotal: true },
      ]);
      gameState.statusLine = question.name + ' joins at the next deal';
    } else {
      const highest = Math.max(0, ...gameState.scores);
      gameState.seats.push(newSeat(playerId, question.name, env));
      gameState.scores.push(highest);
      gameState.statusLine = question.name + ' joins with ' + highest + ' points';
    }
  }
}
