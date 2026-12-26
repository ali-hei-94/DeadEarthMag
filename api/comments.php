<?php
/*
 * Comments.
 *   GET  ?page=/en/blog/introduction/   the approved comments of that page: {"ok":true,"comments":[{"name","body","at","reply","replyAt"}]}
 *        (reply and replyAt are empty when the magazine has not answered)
 *   POST page, name (optional), body, lang, opened (the time the page was loaded, in seconds), website (a trap: must stay empty)
 *        stores the comment as "pending" and mails the magazine a message with the Approve and Delete links.
 *        Answers {"ok":true} or {"ok":false,"error":"..."}; nothing shows on the site until it is approved.
 * Where it comes from: only our own pages may send a comment. See api/_lib/comments.php.
 */
declare(strict_types=1);

require __DIR__ . '/_lib/comments.php';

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
        $page = de_comment_page($_GET['page'] ?? '');
        if ($page === null) {
            done(false, 404, 'page');
        }
        $st = de_comments_db()->prepare('SELECT name, body, created_at, reply, replied_at FROM comments WHERE page = ? AND status = \'approved\' ORDER BY created_at ASC, id ASC LIMIT 200');
        $st->execute([$page]);
        $out = [];
        foreach ($st->fetchAll() as $r) {
            $has   = (string)$r['reply'] !== '';
            $out[] = [
                'name'    => (string)$r['name'],
                'body'    => (string)$r['body'],
                'at'      => gmdate('c', (int)$r['created_at']),
                'reply'   => $has ? (string)$r['reply'] : '',
                'replyAt' => $has ? gmdate('c', (int)$r['replied_at']) : '',
            ];
        }
        done(true, 200, '', ['comments' => $out]);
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

    $page = de_comment_page($_POST['page'] ?? '');
    if ($page === null) {
        done(false, 404, 'page');
    }
    // the trap: a person never sees this field; and a person needs more than three seconds to write something
    $opened = (int)($_POST['opened'] ?? 0);
    if ((string)($_POST['website'] ?? '') !== '' || ($opened > 0 && time() - $opened < 3)) {
        done(true); // answered as if it worked, so a robot learns nothing
    }

    $name = de_comment_clean(str_replace("\n", ' ', (string)($_POST['name'] ?? '')), DE_COMMENT_NAME_MAX);
    $body = de_comment_clean((string)($_POST['body'] ?? ''), DE_COMMENT_MAX);
    $lang = in_array($_POST['lang'] ?? '', DE_LANGS, true) ? (string)$_POST['lang'] : substr($page, 1, 2);
    if (mb_strlen($body) < 2) {
        done(false, 422, 'short');
    }
    // links are what spam is made of: none, or at most one
    if (preg_match_all('~(?:https?://|www\.)~i', $body . ' ' . $name) > 1) {
        done(false, 422, 'links');
    }

    $db  = de_comments_db();
    $who = de_comment_who();
    $now = time();

    // a brake: one comment a minute, five an hour, from the same visitor; and no more than 300 waiting in all
    $last = $db->prepare('SELECT COUNT(*) AS n, MAX(created_at) AS last FROM comments WHERE who = ? AND created_at > ?');
    $last->execute([$who, $now - 3600]);
    $r = $last->fetch();
    if ((int)$r['n'] >= 5 || ((int)$r['last'] > $now - 60)) {
        done(false, 429, 'wait');
    }
    if ((int)$db->query('SELECT COUNT(*) FROM comments WHERE status = \'pending\'')->fetchColumn() >= 300) {
        done(false, 503, 'busy');
    }
    // the same words twice on the same page are not stored again
    $dup = $db->prepare('SELECT 1 FROM comments WHERE page = ? AND body = ? LIMIT 1');
    $dup->execute([$page, $body]);
    if ($dup->fetchColumn()) {
        done(true);
    }

    $db->prepare('INSERT INTO comments (page, lang, name, body, status, created_at, who) VALUES (?, ?, ?, ?, \'pending\', ?, ?)')
       ->execute([$page, $lang, $name, $body, $now, $who]);
    $id = (int)$db->lastInsertId();

    // the message to the magazine, with one link for each answer (the link opens a page with a button: opening it changes nothing)
    $base    = rtrim((string)de_config()['site'], '/') . '/api/comment-admin.php';
    $approve = $base . '?id=' . $id . '&a=approve&t=' . de_comment_sign($id, 'approve');
    $reply   = $base . '?id=' . $id . '&a=reply&t=' . de_comment_sign($id, 'reply');
    $delete  = $base . '?id=' . $id . '&a=delete&t=' . de_comment_sign($id, 'delete');
    $url     = rtrim((string)de_config()['site'], '/') . $page;
    $text = "A new comment is waiting.\n\nPage: {$url}\nName: " . ($name !== '' ? $name : '(none)') . "\n\n{$body}\n\nApprove: {$approve}\nApprove + Reply: {$reply}\nDelete: {$delete}\n";
    $html = '<p>A new comment is waiting.</p><p>Page: <a href="' . htmlspecialchars($url, ENT_QUOTES) . '">' . htmlspecialchars($url) . '</a><br>Name: '
        . htmlspecialchars($name !== '' ? $name : '(none)') . '</p><blockquote style="margin:1em 0;padding:.6em 1em;border-inline-start:3px solid #999;white-space:pre-wrap">'
        . htmlspecialchars($body) . '</blockquote><p><a href="' . htmlspecialchars($approve, ENT_QUOTES) . '">Approve</a> &nbsp;|&nbsp; <a href="'
        . htmlspecialchars($reply, ENT_QUOTES) . '">Approve + Reply</a> &nbsp;|&nbsp; <a href="'
        . htmlspecialchars($delete, ENT_QUOTES) . '">Delete</a></p>';
    $to = (string)(de_config()['replyTo'] ?? 'Contact@deadearthmag.com');
    if (!de_mail($to, 'New comment: ' . mb_substr($name !== '' ? $name : 'reader', 0, 40), $text, $html)) {
        de_log('comment ' . $id . ': the e-mail to the magazine could not be sent');
    }
    done(true);
} catch (Throwable $e) {
    try {
        de_log('comments error: ' . $e->getMessage());
    } catch (Throwable $ignore) {
    }
    done(false, 500, 'server');
}
