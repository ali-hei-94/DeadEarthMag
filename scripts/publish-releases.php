<?php
/*
 * Scheduled publishing: puts a staged release on the site when its time has come.
 *
 * How it works. `npm run deploy` (scripts/deploy.mjs) uploads the site as it is NOW. For every article whose publishAt is in
 * the future it also builds the site "as it will look at that time" and uploads only the files that would change (the article
 * pages, the lists, the sitemap, the feeds, social-feed.json) into a closed folder next to this script:
 *
 *     releases/<id>/release.json     the list of files, their SHA-256, the files to remove, the deploy record after the release
 *     releases/<id>/files/...        the files themselves (same paths as on the site)
 *
 * This script runs from cron every 10 minutes (the host allows no faster job). For each release whose time has come it checks every file against its SHA-256,
 * copies the files into the site (each one under a temporary name, then renamed, so a visitor never gets half a file),
 * removes what the release removes, writes the new deploy record (.deploy-manifest.json) and deletes the release folder.
 * Releases are applied in time order. A release with a missing or damaged file is not applied (and the later ones wait).
 * Nothing is printed when there is nothing to do, so cron sends no mail.
 *
 *   php publish-releases.php             applies what is due
 *   php publish-releases.php --status    lists the staged releases and when each is due (changes nothing)
 *   php publish-releases.php --dry-run   shows what would be applied now (changes nothing)
 *
 * Cron (cPanel > Cron Jobs): Minute: the "Once Per Ten Minutes" preset, Hour/Day/Month/Weekday: *   (a star).
 * The command:   /usr/local/bin/php /home/USER/deadearthmag.com/scripts/publish-releases.php
 * (the same php path and folder as the Telegram job, only the file name differs).
 * Safety net: if the cron stops, api/hit.php (the visitor beacon every page sends) runs this script when a release is due and
 * this job has not run for 2 minutes. Nothing runs when no release is due, so releases.lastrun still shows only the cron.
 * This folder is closed to the web by the .htaccess next to it. PHP 7.4 or newer.
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli' && !defined('DEADEARTH_TICK')) { // DEADEARTH_TICK: only api/hit.php sets it (the safety net)
    http_response_code(404);
    exit;
}

$opts   = array_slice($argv ?? [], 1);
$dry    = in_array('--dry-run', $opts, true);
$status = in_array('--status', $opts, true);

$here = __DIR__;
$base = $here . '/releases';
// the site folder: the one that holds this scripts folder (the deploy puts the scripts folder inside the public one)
$root = rtrim((string)(getenv('DEADEARTH_SITE_ROOT') ?: dirname($here)), '/');

// proof for the deploy that this job runs and that this file is valid PHP (read over FTP by scripts/deploy.mjs)
if (!$dry && !$status) {
    @file_put_contents($here . '/releases.lastrun', gmdate('c') . PHP_EOL);
}

// the weekly e-mail rides on this job (it is known to run): on Sunday from 09:00 UTC newsletter-tick.php sends the next batch.
// Wrapped so that a problem there can never stop the releases.
if (PHP_SAPI === 'cli' && !$dry && !$status && is_file(__DIR__ . '/newsletter-tick.php')) {
    try {
        require __DIR__ . '/newsletter-tick.php';
    } catch (Throwable $e) {
        @file_put_contents(__DIR__ . '/newsletter-tick.log', gmdate('c') . ' ERROR ' . $e->getMessage() . PHP_EOL, FILE_APPEND | LOCK_EX);
    }
}

function say(string $line): void
{
    echo $line . PHP_EOL;
}

function note(string $line): void
{
    @file_put_contents(__DIR__ . '/releases.log', gmdate('c') . ' ' . $line . PHP_EOL, FILE_APPEND | LOCK_EX);
}

/** Delete a folder and everything in it. */
function rrmdir(string $dir): void
{
    if (!is_dir($dir)) {
        return;
    }
    foreach (scandir($dir) ?: [] as $name) {
        if ($name === '.' || $name === '..') {
            continue;
        }
        $path = $dir . '/' . $name;
        if (is_dir($path) && !is_link($path)) {
            rrmdir($path);
        } else {
            @unlink($path);
        }
    }
    @rmdir($dir);
}

/** A path inside the site: relative, no "..", no empty parts. */
function safePath(string $p): bool
{
    if ($p === '' || $p[0] === '/' || strpos($p, "\0") !== false || strpos($p, '\\') !== false) {
        return false;
    }
    foreach (explode('/', $p) as $part) {
        if ($part === '' || $part === '.' || $part === '..') {
            return false;
        }
    }
    return true;
}

if (!is_dir($base)) {
    if ($status) {
        say('No staged releases.');
    }
    exit(0);
}

$lock = fopen($here . '/releases.lock', 'c');
if ($lock === false || !flock($lock, LOCK_EX | LOCK_NB)) {
    exit(0); // another run is working
}

$releases = glob($base . '/*/release.json') ?: [];
sort($releases, SORT_STRING);

if ($status) {
    if (!$releases) {
        say('No staged releases.');
    }
    foreach ($releases as $file) {
        $meta = json_decode((string)file_get_contents($file), true);
        $at   = is_array($meta) ? (string)($meta['at'] ?? '?') : '?';
        $due  = is_array($meta) && ($t = strtotime($at)) !== false && $t <= time();
        say(basename(dirname($file)) . '  at ' . $at . '  ' . ($due ? 'DUE' : 'waiting') . '  files: ' . (is_array($meta) ? count((array)($meta['files'] ?? [])) : '?'));
    }
    exit(0);
}

if (!$releases) {
    exit(0);
}

if (!is_file($root . '/index.html') || !is_file($root . '/.deploy-manifest.json')) {
    say('publish-releases: the site folder was not found at ' . $root . ' (set DEADEARTH_SITE_ROOT).');
    note('site folder not found: ' . $root);
    exit(1);
}

$code = 0;
foreach ($releases as $file) {
    $dir  = dirname($file);
    $id   = basename($dir);
    $meta = json_decode((string)file_get_contents($file), true);
    if (!is_array($meta) || (int)($meta['version'] ?? 0) !== 1 || !isset($meta['at'], $meta['files'], $meta['manifestAfter'])) {
        say("release $id: release.json is not valid; skipped.");
        note("release $id: release.json not valid");
        $code = 1;
        break;
    }
    $at = strtotime((string)$meta['at']);
    if ($at === false) {
        say("release $id: the time \"{$meta['at']}\" is not valid; skipped.");
        note("release $id: bad time");
        $code = 1;
        break;
    }
    if ($at > time()) {
        break; // the list is in time order: nothing later is due either
    }

    // 1. everything must be there and unharmed before anything is touched
    $files   = (array)$meta['files'];
    $removed = (array)($meta['removed'] ?? []);
    $problem = '';
    foreach ($files as $f) {
        $path = (string)($f['path'] ?? '');
        $src  = $dir . '/files/' . $path;
        if (!safePath($path)) {
            $problem = "unsafe path \"$path\"";
        } elseif (!is_file($src)) {
            $problem = "missing file $path";
        } elseif (hash_file('sha256', $src) !== (string)($f['sha'] ?? '')) {
            $problem = "damaged file $path";
        }
        if ($problem !== '') {
            break;
        }
    }
    foreach ($removed as $path) {
        if ($problem === '' && !safePath((string)$path)) {
            $problem = "unsafe path to remove \"$path\"";
        }
    }
    if ($problem !== '') {
        say("release $id: not applied ($problem). Run npm run deploy again to upload it fresh.");
        note("release $id: not applied ($problem)");
        $code = 1;
        break;
    }

    if ($dry) {
        say("release $id (due $meta[at]): would copy " . count($files) . ' file(s) and remove ' . count($removed) . '.');
        continue;
    }

    // 2. copy: each file under a temporary name, then renamed into place
    $done = 0;
    foreach ($files as $f) {
        $path = (string)$f['path'];
        $dest = $root . '/' . $path;
        $dir2 = dirname($dest);
        if (!is_dir($dir2) && !@mkdir($dir2, 0755, true) && !is_dir($dir2)) {
            say("release $id: could not create the folder for $path; stopped.");
            note("release $id: mkdir failed for $path");
            $code = 1;
            break 2;
        }
        $tmp = $dest . '.releasetmp';
        if (!@copy($dir . '/files/' . $path, $tmp) || !@rename($tmp, $dest)) {
            @unlink($tmp);
            say("release $id: could not write $path; stopped after $done file(s). The next run tries again.");
            note("release $id: write failed for $path after $done file(s)");
            $code = 1;
            break 2;
        }
        @chmod($dest, 0644);
        $done++;
    }
    foreach ($removed as $path) {
        @unlink($root . '/' . $path);
    }

    // 3. the new deploy record, so the next `npm run deploy` knows what is on the site
    $record = json_encode(
        ['version' => 1, 'deployedAt' => gmdate('c'), 'files' => $meta['manifestAfter']],
        JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT
    );
    if ($record !== false && @file_put_contents($root . '/.deploy-manifest.json.releasetmp', $record) !== false) {
        @rename($root . '/.deploy-manifest.json.releasetmp', $root . '/.deploy-manifest.json');
    }

    rrmdir($dir);
    say("release $id: published $done file(s), removed " . count($removed) . '.');
    note("release $id: published $done file(s), removed " . count($removed));

    // tell Bing & co. (IndexNow) about the new pages; a problem here never stops a release
    try {
        require_once __DIR__ . '/indexnow.php';
        $pinged = de_indexnow(array_map(static fn($f) => (string)($f['path'] ?? ''), $files));
        if ($pinged !== '') {
            note("release $id: indexnow: $pinged");
        }
    } catch (Throwable $e) {
        note("release $id: indexnow failed: " . $e->getMessage());
    }
}

flock($lock, LOCK_UN);
exit($code);
