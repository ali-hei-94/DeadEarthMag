<?php
/*
 * The visitor counter: every page of the site sends one tiny request here when it has loaded (see BaseLayout.astro).
 * It stores no address; its one cookie (de_dev, the device code, one year) is set in _lib/admin.php; see _lib/admin.php (de_record_visit). Always answers "204 no content". A page sends a small
 * message when it has loaded (a visit: device, the site it came from, the page; robots are counted too), one at its first real touch or
 * scroll (a person) and one when it is left (the seconds it was in use, for the visit and for that page).
 *
 * Safety net for scheduled publishing: after the answer is sent, a visit also publishes the staged releases whose time has come
 * when the cron job (scripts/publish-releases.php) has not run for 2 minutes. With a healthy host cron this never does anything.
 */
declare(strict_types=1);

require __DIR__ . '/_lib/admin.php';

header('Cache-Control: no-store');
header('X-Robots-Tag: noindex');

$tick = false;
try {
    $site = strtolower((string)parse_url((string)(de_config()['site'] ?? ''), PHP_URL_HOST));
    $from = strtolower((string)parse_url((string)($_SERVER['HTTP_ORIGIN'] ?? ''), PHP_URL_HOST));
    $fetch = (string)($_SERVER['HTTP_SEC_FETCH_SITE'] ?? 'same-origin');
    $mine = $from === '' || $site === '' || $from === $site || $from === 'www.' . $site; // only our own pages count visits
    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST' && $mine && in_array($fetch, ['same-origin', 'same-site', 'none'], true)) {
        de_record_visit();
        $tick = true;
    }
} catch (Throwable $e) {
    // a counter that fails must never bother a visitor; the panel (Audience card) shows the last error
    try {
        de_cache_set(de_stats_db(), 'hit:error', ['at' => time(), 'msg' => substr($e->getMessage(), 0, 200)]);
    } catch (Throwable $again) {
    }
}
http_response_code(204);
if (!$tick) {
    exit;
}

// answer first, then work: the visitor never waits for a release
ignore_user_abort(true);
header('Connection: close');
if (function_exists('fastcgi_finish_request')) {
    fastcgi_finish_request();
} elseif (function_exists('litespeed_finish_request')) {
    litespeed_finish_request();
} else {
    flush();
}

try {
    $dir  = dirname(__DIR__) . '/scripts';
    $now  = time();
    $last = (int)@filemtime($dir . '/releases.lastrun');
    if (is_dir($dir . '/releases') && $now - $last >= 120) {
        $due = false;
        foreach (glob($dir . '/releases/*/release.json') ?: [] as $file) {
            $meta = json_decode((string)@file_get_contents($file), true);
            $at   = is_array($meta) ? strtotime((string)($meta['at'] ?? '')) : false;
            if ($at !== false && $at <= $now) {
                $due = true;
                break;
            }
        }
        if ($due) {
            define('DEADEARTH_TICK', true);
            @set_time_limit(120);
            ob_start();
            require $dir . '/publish-releases.php'; // takes its own lock, so a cron run at the same moment is safe
            ob_end_clean();
        }
    }
} catch (Throwable $e) {
    // the cron is the main way; a failure here only means the next visit tries again
}
