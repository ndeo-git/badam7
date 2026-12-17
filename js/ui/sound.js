// @ts-check
/**
 * sound.js — every game sound, made in the browser with Web Audio (no audio files, nothing copyrighted).
 * All of them go through playTones(), which respects 🔊 / 🔇 (saved per phone as sl.bell) and drops a sound that
 * would come late because the browser had audio locked until the first tap.
 *
 * Depends on: storage.js, ui/dom.js. Never put here: game rules.
 */

import { storage } from '../storage.js?v=A.23';
import { byId, toast, vibrate } from './dom.js?v=A.23';

/** @typedef {[number, number, number?]} Tone  Frequency (Hz), start (s from now), length (s; default per call). */

/** Sounds on, unless muted on this phone. */
let soundOn = storage.get('sl.bell') !== '0';
/** @type {AudioContext|null} */
let audioContext = null;
/** A sound waiting for the audio to unlock is dropped after this long: late sounds confuse more than they help. */
const LATE_SOUND_MS = 400;
/** When "your turn" last played (this phone's clock), so a join alert never lands on top of it (A.21). */
let turnSoundAt = 0;
/** The join alert's buzz: one short pulse, unlike the turn's double buzz. */
const JOIN_BUZZ_MS = 35;

/** @returns {boolean} */
export const isSoundOn = () => soundOn;

/** The audio context, created on first use and resumed if the browser suspended it. */
export function audio() {
  const Context = window.AudioContext || /** @type {*} */ (window).webkitAudioContext;
  audioContext = audioContext || new Context();
  if (audioContext.state === 'suspended') audioContext.resume();
  return audioContext;
}

/**
 * Plays a few tones.
 * @param {Tone[]} tones
 * @param {OscillatorType} [wave]
 * @param {number} [volume]
 * @param {number} [length]  Default tone length in seconds.
 */
export function playTones(tones, wave = 'sine', volume = 0.3, length = 0.6) {
  if (!soundOn) return;
  try {
    const context = audio();
    const askedAt = Date.now();
    const play = () => {
      const start = context.currentTime;
      tones.forEach(([frequency, delay, toneLength = length]) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = wave;
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0, start + delay);
        gain.gain.linearRampToValueAtTime(volume, start + delay + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, start + delay + toneLength);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(start + delay);
        oscillator.stop(start + delay + toneLength + 0.1);
      });
    };
    if (context.state === 'running') play();
    else
      context
        .resume()
        .then(() => {
          if (Date.now() - askedAt < LATE_SOUND_MS) play();
        })
        .catch(() => {});
  } catch (error) {
    // no audio on this browser
  }
}

/** Your turn: a soft chime and a short buzz. */
export const yourTurnChime = () => {
  turnSoundAt = Date.now();
  playTones(
    [
      [784, 0],
      [1175, 0.16],
    ],
    'sine',
    0.2,
    0.5
  );
  vibrate([60, 50, 60]);
};
/** How long ago "your turn" played, in ms (A.21). */
export const msSinceTurnSound = () => Date.now() - turnSoundAt;

/**
 * Someone joined (A.21): a short, soft rising chime and one brief buzz. Nothing at all with sounds off; the buzz
 * also follows the phone's Vibration setting and is skipped where browsers can't vibrate (iPhone).
 */
export const joinChime = () => {
  if (!soundOn) return;
  playTones(
    [
      [659, 0],
      [988, 0.12],
    ],
    'sine',
    0.12,
    0.45
  );
  vibrate(JOIN_BUZZ_MS);
};

/** You played a card (heard only on your phone). */
export const myPlaySound = () =>
  playTones(
    [
      [587, 0, 0.22],
      [880, 0.07, 0.3],
    ],
    'sine',
    0.14
  );
/** You passed: a gentle "wrong answer". */
export const myPassSound = () =>
  playTones(
    [
      [311, 0, 0.22],
      [233, 0.2, 0.45],
    ],
    'triangle',
    0.26
  );
/** Someone else played: very soft. */
export const otherPlaySound = () => playTones([[1175, 0, 0.1]], 'sine', 0.07);
/** Someone else passed: a quick low sound. */
export const otherPassSound = () =>
  playTones(
    [
      [247, 0, 0.09],
      [196, 0.08, 0.12],
    ],
    'triangle',
    0.11
  );
/** A card that can't be played, or a pass while holding a playable card. */
export const errorBuzz = () =>
  playTones(
    [
      [170, 0],
      [130, 0.16],
    ],
    'square',
    0.16,
    0.2
  );
/** The last 5 seconds of your turn timer. */
export const timerTick = () => playTones([[1050, 0]], 'square', 0.09, 0.06);
/** A Not-sure call, a seat prompt, sounds back on. */
export const ding = () =>
  playTones(
    [
      [880, 0],
      [1320, 0.18],
    ],
    'sine',
    0.35,
    1.2
  );
/** A Sure call. */
export const sureDing = () =>
  playTones(
    [
      [988, 0],
      [1319, 0.12],
      [1760, 0.24],
    ],
    'triangle'
  );
/** Someone busted the points limit: comic. */
export const boing = () =>
  playTones(
    [
      [330, 0.35, 0.12],
      [220, 0.47, 0.14],
      [392, 0.62, 0.1],
      [262, 0.72, 0.12],
      [175, 0.84, 0.45],
    ],
    'sine',
    0.22
  );
/** The final card is on its way. */
export const finaleSound = () =>
  playTones(
    [
      [392, 0, 0.5],
      [440, 0.6, 0.5],
      [494, 1.2, 0.5],
      [523, 1.8, 0.4],
      [784, 2.3, 1.2],
    ],
    'triangle',
    0.2
  );
/** The round's winner banner. */
export const winnerFanfare = () =>
  playTones(
    [
      [523, 0, 0.18],
      [659, 0.15, 0.18],
      [784, 0.3, 0.18],
      [1047, 0.45, 0.5],
      [784, 0.8, 0.16],
      [1047, 0.95, 1.1],
      [1319, 0.95, 1.1],
    ],
    'triangle',
    0.22
  );
/** One player revealed in the round show; it rises with each player. @param {number} step */
export const revealSound = step =>
  playTones(
    [
      [440 + step * 45, 0],
      [660 + step * 45, 0.1],
    ],
    'triangle',
    0.18,
    0.35
  );
/** The match champion. */
export const championFanfare = () =>
  playTones(
    [
      [523, 0, 0.22],
      [523, 0.22, 0.12],
      [523, 0.36, 0.12],
      [659, 0.5, 0.5],
      [523, 1, 0.22],
      [659, 1.22, 0.22],
      [784, 1.45, 1.3],
      [1047, 1.45, 1.3],
      [1319, 1.45, 1.3],
    ],
    'triangle',
    0.22
  );

/** Shows the 🔊 / 🔇 state on the header button. */
export function showSoundButton() {
  const button = byId('bell');
  button.textContent = soundOn ? '🔊' : '🔇';
  button.title = soundOn ? 'Mute all game sounds' : 'Turn game sounds on';
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-pressed', String(!soundOn));
}

/** 🔊 / 🔇: mutes every game sound on this phone (vibration is separate). */
export function toggleSound() {
  soundOn = !soundOn;
  storage.set('sl.bell', soundOn ? '1' : '0');
  showSoundButton();
  if (soundOn) ding();
  else if (audioContext) audioContext.suspend();
  toast(soundOn ? 'Game sounds on' : 'All game sounds muted on this phone');
}

/** Browsers only allow audio after a tap: unlock it on the first one, so the next sound plays on time. */
export function unlockAudioOnTap() {
  document.addEventListener('pointerdown', () => {
    if (soundOn && (!audioContext || audioContext.state === 'suspended')) {
      try {
        audio();
      } catch (error) {
        // no audio on this browser
      }
    }
  });
}
