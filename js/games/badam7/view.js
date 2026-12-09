// @ts-check
/**
 * view.js — how Badam 7 looks in the middle of the table: the four suit piles, A at the top down to K, each card
 * showing its top strip, the highest card fully visible, the 7s aligned, and the last-played card outlined in its
 * player's colour with a name tag (A.1). The rest of the screen (chips, hand, turn bar) is the same for every game.
 *
 * Depends on: engine/cards.js, ui/dom.js, ui/view.js. Used by: ui/game-views.js.
 * Never put here: game rules (they're in ./index.js and ./rules.js).
 */

import { SUITS, SUIT_SYMBOL, RANK_LABEL, isRedSuit } from '../../engine/cards.js?v=A.17';
import { escapeHtml } from '../../ui/dom.js?v=A.17';
import { seatColor, nameOf } from '../../ui/view.js?v=A.17';

/** @typedef {import('../../model/schema.js').GameState} GameState */

/**
 * The four suit piles, as HTML.
 * @param {GameState} state
 * @returns {string}
 */
export function centerHtml(state) {
  const lastCard = state.lastMove && state.lastMove.card;
  return SUITS.map(suit => {
    const pile = state.piles[suit];
    let html = `<span class="ph" style="--i:6">7${SUIT_SYMBOL[suit]}</span>`;
    if (pile) {
      for (let rank = pile[0]; rank <= pile[1]; rank++) {
        const card = rank + suit;
        const isLast = card === lastCard;
        const label = RANK_LABEL[rank] + SUIT_SYMBOL[suit];
        const outline = isLast ? ';--pc:' + seatColor(/** @type {*} */ (state.lastMove).seat) : '';
        const nameTag = isLast
          ? `<em class="who ${rank === pile[1] ? 'btm' : ''}">${escapeHtml(nameOf(/** @type {*} */ (state.lastMove).seat))}</em>`
          : '';
        html += `<span class="pc ${isRedSuit(suit) ? 'r' : ''} ${isLast ? 'hot' : ''}" data-c="${card}" style="--i:${rank - 1};z-index:${rank + 1}${outline}"><b>${label}</b><i>${label}</i>${nameTag}</span>`;
      }
    }
    return `<div class="col" aria-label="${suit} pile"><div class="stack">${html}</div></div>`;
  }).join('');
}
