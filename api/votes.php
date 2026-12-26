<?php
/*
 * Likes and dislikes (the buttons under an article and under each fact). See api/_lib/votes.php.
 *   GET  ?page=/en/blog/introduction/   {"ok":true,"up":12,"down":1,"mine":1}      (mine: 1 liked, -1 disliked, 0 no vote)
 *   GET  ?page=/en/facts/               {"ok":true,"items":{"2026-11-23":{"up":3,"down":0,"mine":0}, ...}}   every fact that has votes
 *   POST page (an article address, or /en/facts/#2026-11-23), vote (up, down or none)
 *        sets the vote of this device and answers the new numbers {"ok":true,"up":..,"down":..,"mine":..}
 * Where it comes from: only our own pages may vote; robots cannot.
 */
declare(strict_types=1);

require __DIR__ . '/_lib/votes.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('X-Robots-Tag: noindex');

function done(bool $ok, int $status = 200, string $error = '', array $extra = []): void
{
    http_response_code($status);
    echo json_encode(['ok' => $ok] + ($error !== '' ? ['error' => $error] : []) + $extra, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'] ?? '';

try {
    if ($method === 'GET') {
        $raw = trim((string)($_GET['page'] ?? ''));
        $db  = de_votes_db();
        $who = de_votes_who();
        if (preg_match('~^/(en|fa|ar)/facts/$~', $raw) === 1) {
            $items = [];
            foreach ($db->query('SELECT item, COALESCE(SUM(vote = 1), 0) AS up, COALESCE(SUM(vote = -1), 0) AS down FROM votes WHERE item LIKE \'facts/%\' GROUP BY item')->fetchAll() as $r) {
                $items[substr((string)$r['item'], 6)] = ['up' => (int)$r['up'], 'down' => (int)$r['down'], 'mine' => 0];
            }
            $st = $db->prepare('SELECT item, vote FROM votes WHERE who = ? AND item LIKE \'facts/%\'');
            $st->execute([$who]);
            foreach ($st->fetchAll() as $r) {
                $day = substr((string)$r['item'], 6);
                $items[$day] = ($items[$day] ?? ['up' => 0, 'down' => 0]) + ['mine' => 0];
                $items[$day]['mine'] = (int)$r['vote'];
            }
            done(true, 200, '', ['items' => (object)$items]);
        }
        $one = de_vote_item($raw);
        if ($one === null) {
            done(false, 404, 'page');
        }
        done(true, 200, '', de_votes_of($db, $one['item'], $who));
    }

    if ($method !== 'POST') {
        done(false, 405);
    }

    // only our own pages
    $site  = strtolower((string)parse_url((string)(de_config()['site'] ?? ''), PHP_URL_HOST));
    $from  = strtolower((string)parse_url((string)($_SERVER['HTTP_ORIGIN'] ?? ''), PHP_URL_HOST));
    $fetch = (string)($_SERVER['HTTP_SEC_FETCH_SITE'] ?? 'same-origin');
    if (($from !== '' && $from !== $site && $from !== 'www.' . $site) || !in_array($fetch, ['same-origin', 'same-site', 'none'], true)) {
        done(false, 403, 'origin');
    }
    // robots do not vote
    $ua = (string)($_SERVER['HTTP_USER_AGENT'] ?? '');
    if (strlen($ua) < 12 || strlen($ua) > 400 || preg_match(DE_BOT_PATTERN, $ua) === 1) {
        done(false, 403, 'robot');
    }

    $one = de_vote_item((string)($_POST['page'] ?? ''));
    if ($one === null) {
        done(false, 404, 'page');
    }
    $vote = ['up' => 1, 'down' => -1, 'none' => 0][(string)($_POST['vote'] ?? '')] ?? null;
    if ($vote === null) {
        done(false, 422, 'vote');
    }

    $db  = de_votes_db();
    $who = de_votes_who();
    $now = time();

    // a brake: sixty changes an hour from the same visitor
    $n = $db->prepare('SELECT COUNT(*) FROM votes WHERE who = ? AND at > ?');
    $n->execute([$who, $now - 3600]);
    if ((int)$n->fetchColumn() >= 60) {
        done(false, 429, 'wait');
    }

    if ($vote === 0) {
        $db->prepare('DELETE FROM votes WHERE item = ? AND who = ?')->execute([$one['item'], $who]);
    } else {
        $db->prepare('INSERT OR REPLACE INTO votes (item, who, vote, at) VALUES (?, ?, ?, ?)')->execute([$one['item'], $who, $vote, $now]);
    }
    done(true, 200, '', de_votes_of($db, $one['item'], $who));
} catch (Throwable $e) {
    try {
        de_log('votes error: ' . $e->getMessage());
    } catch (Throwable $ignore) {
    }
    done(false, 500, 'server');
}
