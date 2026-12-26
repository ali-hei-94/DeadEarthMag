<?php
/*
 * The unsubscribe link in every weekly e-mail: /api/unsubscribe.php?t=<token> (the token belongs to the subscriber for good).
 * GET (the link): unsubscribes and sends the visitor to the Subscribe page, which says "you are unsubscribed".
 * POST (the "one-click unsubscribe" that mail programs offer next to the e-mail, RFC 8058): unsubscribes and answers 200.
 * The address stays in the list marked "unsubscribed", so nothing is ever sent again unless the person subscribes anew.
 */
declare(strict_types=1);

require __DIR__ . '/_lib/subscribers.php';

$token  = (string)($_GET['t'] ?? $_POST['t'] ?? '');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$lang   = 'en';
$ok     = false;

if (preg_match('/^[0-9a-f]{32}$/', $token) === 1) {
    try {
        $db  = de_db();
        $sel = $db->prepare('SELECT * FROM subscribers WHERE unsub_token = ?');
        $sel->execute([$token]);
        $row = $sel->fetch();
        if ($row) {
            $lang = in_array($row['lang'], DE_LANGS, true) ? $row['lang'] : 'en';
            $db->prepare('UPDATE subscribers SET status = \'unsubscribed\', unsubscribed_at = ?, pending_lang = NULL, pending_langs = NULL, confirm_token = NULL, confirm_sent_at = 0 WHERE id = ?')
               ->execute([time(), $row['id']]);
            $ok = true;
        }
    } catch (Throwable $e) {
        try {
            de_log('unsubscribe error: ' . $e->getMessage());
        } catch (Throwable $ignore) {
        }
    }
}

header('Cache-Control: no-store');
if ($method === 'POST') {
    http_response_code($ok ? 200 : 400);
    header('Content-Type: text/plain; charset=utf-8');
    echo $ok ? 'unsubscribed' : 'invalid';
    exit;
}
header('Location: /' . $lang . '/subscribe/?status=' . ($ok ? 'unsubscribed' : 'error'), true, 302);
