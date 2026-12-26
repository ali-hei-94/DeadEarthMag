<?php
/*
 * IndexNow: tells Bing (and Yandex, Naver, Seznam, which share it) that pages are new or changed, so they are fetched in minutes
 * instead of days. Google does not use IndexNow. publish-releases.php calls de_indexnow() after it has put a staged release on the
 * site (a new article goes live there, at its own time, not at the deploy); scripts/deploy.mjs does the same for pages a deploy
 * changes at once.
 *
 * The proof that the site is ours is a file in the site's root, named <key>.txt and holding the key (public/<key>.txt, deployed with
 * the site). The key is found here by looking for that file, so nothing else needs to be set. A failure only goes to indexnow.log
 * next to this file: it never stops a release.
 *
 * Only language pages are sent (en/fa/ar ... /index.html), at most 200 per call.
 */
declare(strict_types=1);

/** @param string[] $paths paths of files that were just published, relative to the site root; returns a one-line result */
function de_indexnow(array $paths): string
{
    $log = static function (string $line): string {
        @file_put_contents(__DIR__ . '/indexnow.log', gmdate('c') . ' ' . $line . PHP_EOL, FILE_APPEND | LOCK_EX);
        return $line;
    };
    $root = rtrim((string)(getenv('DEADEARTH_SITE_ROOT') ?: dirname(__DIR__)), '/');
    require_once (getenv('DEADEARTH_API') ?: dirname(__DIR__) . '/api') . '/_lib/subscribers.php';
    $site = rtrim((string)(de_config()['site'] ?? ''), '/');
    $host = (string)parse_url($site, PHP_URL_HOST);
    if ($host === '') {
        return $log('skipped: no site address in the configuration');
    }
    $key = '';
    foreach (glob($root . '/*.txt') ?: [] as $file) {
        $name = basename($file, '.txt');
        if (preg_match('/^[a-f0-9]{32}$/', $name) === 1 && trim((string)@file_get_contents($file)) === $name) {
            $key = $name;
            break;
        }
    }
    if ($key === '') {
        return $log('skipped: no key file (<key>.txt) in the site root');
    }
    $urls = [];
    foreach ($paths as $p) {
        $p = (string)$p;
        if (preg_match('~^((?:en|fa|ar)(?:/[^/]+)*)/index\.html$~', $p, $m) === 1 && strpos($p, 'search-index') === false) {
            $urls[$site . '/' . $m[1] . '/'] = true;
        } elseif (preg_match('~^(?:en|fa|ar)/index\.html$~', $p) === 1) {
            $urls[$site . '/' . substr($p, 0, 2) . '/'] = true;
        }
    }
    $urls = array_slice(array_keys($urls), 0, 200);
    if (!$urls) {
        return ''; // nothing a search engine reads
    }
    $body = json_encode(['host' => $host, 'key' => $key, 'keyLocation' => $site . '/' . $key . '.txt', 'urlList' => $urls], JSON_UNESCAPED_SLASHES);
    $code = 0;
    if (function_exists('curl_init')) {
        $ch = curl_init('https://api.indexnow.org/indexnow');
        curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8']]);
        curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
    } else {
        $ctx = stream_context_create(['http' => ['method' => 'POST', 'header' => "Content-Type: application/json; charset=utf-8\r\n", 'content' => $body, 'timeout' => 15, 'ignore_errors' => true]]);
        @file_get_contents('https://api.indexnow.org/indexnow', false, $ctx);
        foreach ($http_response_header ?? [] as $h) {
            if (preg_match('~^HTTP/\S+\s+(\d{3})~', $h, $m) === 1) {
                $code = (int)$m[1];
            }
        }
    }
    // 200 and 202 mean accepted (202: the key file is still being checked)
    return $log(count($urls) . ' page(s) sent to IndexNow, answer ' . ($code ?: 'none'));
}
