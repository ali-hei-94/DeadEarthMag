// Everything that follows a YouTube upload, in order, stopping at the first failure:
//   node scripts/after-upload.mjs            polish the new videos, add 3 hashtags to new Short titles, send captions, refresh the website's video list, warn about missing questions
//   node scripts/after-upload.mjs --deploy   the same, then build and deploy the website (npm run deploy)
// Claude suggests this after every upload and runs it once the owner says yes (2026-11-05).
// Question comments are not part of it: a video must be public first (scripts/youtube-comments.mjs runs on its own schedule).
import { spawnSync } from 'node:child_process';

const DEPLOY = process.argv.includes('--deploy');
const steps = [
  ['Polish the new videos (titles, descriptions, tags)', 'node', ['scripts/youtube-polish.mjs', 'videos', '--apply']],
  ['Add 3 hashtags to the titles of the new Shorts (50 quota units each)', 'node', ['scripts/youtube-title-hashtags.mjs', '--apply'], true],   // true = a failure (quota) does not stop the routine
  ['Upload captions (up to 10 a day, quota)', 'node', ['scripts/youtube-captions.mjs', 'upload', '--apply', '--max', '10']],
  ['Refresh the website video list and covers', 'node', ['scripts/site-videos.mjs']],
];
if (DEPLOY) steps.push(['Build and deploy the website', 'npm', ['run', 'deploy']]);

for (const [label, cmd, args, soft] of steps) {
  console.log(`\n=== ${label} ===`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0 && soft) { console.error(`\nWarning: "${label}" did not finish (exit ${r.status}, usually the YouTube quota). Run it again later: node ${args.join(' ')}`); continue; }
  if (r.status !== 0) { console.error(`\nStopped: "${label}" failed (exit ${r.status}). Fix it and run again; every step is safe to repeat.`); process.exit(r.status || 1); }
}

// A story with no entry in video/youtube-questions.json cannot get its comment later: say so now.
const q = spawnSync('node', ['scripts/youtube-comments.mjs'], { encoding: 'utf8', shell: process.platform === 'win32' });
const missing = (q.stdout || '').split('\n').filter((l) => l.includes('no question in youtube-questions.json'));
if (missing.length) console.log(`\nAdd the question for these videos to video/youtube-questions.json:\n${missing.join('\n')}`);
else console.log('\nEvery video has its question in video/youtube-questions.json.');
console.log(DEPLOY ? '\nDone, website deployed.' : '\nDone. The website was not deployed (add --deploy).');
