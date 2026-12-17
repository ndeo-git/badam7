// @ts-check
/**
 * access.js — who may start a table (A.24): the master pause (cfg/pause) and host keys (cfg/keys, keys at
 * hk/<key>). The database rules enforce both when a table's first write arrives; this file lets the page know in
 * advance, so it can explain instead of hanging on refused writes. It also keeps this browser's host key.
 *
 * Both switches are off unless admin turns them on; while off, nothing here changes how a table starts.
 *
 * Depends on: storage.js, sync/stats.js (the key's shape). Never put here: DOM code or wording shown to players
 * (the screens own it).
 */

import { storage } from '../storage.js?v=A.23';
import { HOST_KEY_PATTERN } from './stats.js?v=A.23';

/** Where this browser keeps its host key (per browser, like the developer-device mark). */
const HOST_KEY_STORAGE = 'sl.hkey';

/** The link parameter that carries a key: …/badam7/?key=<key>. */
const KEY_PARAM = 'key';

/** @typedef {{paused: boolean, keysRequired: boolean}} Access */

/** Both switches off: what a page assumes when cfg can't be read (the rules still decide). */
const OPEN_ACCESS = { paused: false, keysRequired: false };

/**
 * Reads the two switches once.
 * @param {*} db  The Firebase database.
 * @returns {Promise<Access>}  Off when cfg is missing or unreadable: the rules refuse the writes anyway.
 */
export function readAccess(db) {
  return db
    .ref('cfg')
    .once('value')
    .then(
      /** @param {*} snapshot */ snapshot => {
        const cfg = snapshot.val() || {};
        return { paused: cfg.pause === true, keysRequired: cfg.keys === true };
      },
      () => OPEN_ACCESS
    );
}

/**
 * A key as typed or linked, tidied: trimmed and lowercase.
 * @param {*} text
 * @returns {string}  The key, or '' if it isn't one.
 */
export function cleanHostKey(text) {
  const key = String(text || '')
    .trim()
    .toLowerCase();
  return HOST_KEY_PATTERN.test(key) ? key : '';
}

/** @returns {string} This browser's host key, or ''. */
export const savedHostKey = () => cleanHostKey(storage.get(HOST_KEY_STORAGE));

/**
 * Keeps a key on this browser.
 * @param {*} text  The key as typed or linked.
 * @returns {boolean}  Whether it looked like a key (only then is it kept).
 */
export function saveHostKey(text) {
  const key = cleanHostKey(text);
  if (key) storage.set(HOST_KEY_STORAGE, key);
  return !!key;
}

/** Forgets this browser's key (the rules refused it: revoked). */
export const forgetHostKey = () => storage.set(HOST_KEY_STORAGE, '');

/**
 * The key in a link, if any.
 * @param {string} search  location.search.
 * @returns {string}  The key, or '' (none, or not a key).
 */
export function hostKeyFromLink(search) {
  return cleanHostKey(new URLSearchParams(search).get(KEY_PARAM));
}

/**
 * The same address without the key, so it doesn't stay in the address bar or get shared on by mistake.
 * @param {string} href  location.href.
 * @returns {string}
 */
export function linkWithoutKey(href) {
  const url = new URL(href);
  url.searchParams.delete(KEY_PARAM);
  return url.pathname + url.search + url.hash;
}
