// The clock of the website-intro story (owner, 2026-11-16: "more slower", each scene shows its headline).
// One place for the picture (media-story-site-capture.mjs), the sound (media-story-site-sound.mjs) and the words (media-story-site.mjs).
// Hero progress p of the six scene stops (src/scripts/hero/timeline.ts: five moves of 85 vh, five rests of 20 vh, 525 vh in all).
const P = (vh) => vh / 525;
export const STOPS = [0, P(95), P(200), P(305), P(410), 1];
export const FIRST_REST = 2.0; // seconds on the dead Earth before the first move
export const MOVE = 3.3; // seconds of every camera move (was 1.9)
export const REST = 1.4; // seconds on each scene between two moves
// arrive[i] / leave[i]: when the story reaches scene i and when it sets off again
export const arrive = [0], leave = [FIRST_REST];
for (let i = 1; i < STOPS.length; i++) {
  arrive.push(leave[i - 1] + MOVE);
  leave.push(arrive[i] + REST);
}
export const MOVES = STOPS.slice(1).map((_, k) => [leave[k], MOVE]); // [start, duration] of move k (scene k -> k+1)
export const ARR5 = arrive[5]; // the healthy Earth
export const CAPTURE_S = +(ARR5 + 0.3).toFixed(2); // the picture is recorded to here; the last frame is held after it
export const TOTAL = +(ARR5 + 10.9).toFixed(2); // the whole story
// KEYS = [seconds, p] for the capture
export const KEYS = STOPS.flatMap((p, i) => (i === 0 ? [[0, p], [leave[0], p]] : i === STOPS.length - 1 ? [[arrive[i], p], [CAPTURE_S, p]] : [[arrive[i], p], [leave[i], p]]));
