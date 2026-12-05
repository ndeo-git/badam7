// @ts-check
/**
 * firebase.js — the connection to Firebase Realtime Database (project badam7-90b56) and the server clock.
 *
 * The Firebase "compat" library (10.14.1) is loaded from the CDN by <script> tags and is the page's only global;
 * main.js reads it once and passes it here. The config is public by design: the database rules decide who may
 * read and write what (database.rules.json).
 *
 * Depends on: the Firebase compat global, passed in. Used by: the rest of sync/, admin.
 * Never put here: game rules or DOM code.
 */

/** The web app's Firebase config (Firebase console → Project settings → Your apps → Web app). */
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyB-AgTdLsovWlfc8xIvSJGMA6azeXGHWF0',
  authDomain: 'badam7-90b56.firebaseapp.com',
  databaseURL: 'https://badam7-90b56-default-rtdb.firebaseio.com',
  projectId: 'badam7-90b56',
  storageBucket: 'badam7-90b56.firebasestorage.app',
  messagingSenderId: '160409091789',
  appId: '1:160409091789:web:7506c82ca66aae3a747384',
};

/**
 * Starts Firebase and keeps track of the difference between this phone's clock and the server's. Every time a
 * host writes is compared with serverNow(), never with the phone's own clock, which may be minutes off.
 * @param {*} firebase  The compat global.
 * @returns {{db: *, serverNow: () => number, serverTimestamp: () => object}}
 */
export function connectFirebase(firebase) {
  firebase.initializeApp(FIREBASE_CONFIG);
  const db = firebase.database();
  let offsetMs = 0;
  db.ref('.info/serverTimeOffset').on(
    'value',
    /** @param {*} snapshot */ snapshot => {
      offsetMs = snapshot.val() || 0;
    }
  );
  return {
    db,
    serverNow: () => Date.now() + offsetMs,
    // filled in by the server when written; used for stats and logs that must not trust the phone's clock
    serverTimestamp: () => firebase.database.ServerValue.TIMESTAMP,
  };
}
