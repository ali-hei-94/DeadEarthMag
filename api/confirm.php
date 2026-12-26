<?php
/*
 * The link in the confirmation e-mail: /api/confirm.php?t=<token>. Makes the subscription active (and applies the language
 * that was asked for), then sends the visitor to the Subscribe page, which shows "your address is confirmed".
 * A token is good for 14 days. Anything wrong sends the visitor to the same page with an error message.
 */
declare(strict_types=1);

require __DIR__ . '/_lib/subscribers.php';

function go(string $lang, string $status): void
{
    header('Cache-Control: no-store');
    header('Location: /' . (in_array($lang, DE_LANGS, true) ? $lang : 'en') . '/subscribe/?status=' . $status, true, 302);
    exit;
}

$token = (string)($_GET['t'] ?? '');
if (preg_match('/^[0-9a-f]{32}$/', $token) !== 1) {
    go('en', 'error');
}

try {
    $db  = de_db();
    $sel = $db->prepare('SELECT * FROM subscribers WHERE confirm_token = ?');
    $sel->execute([$token]);
    $row = $sel->fetch();
    if (!$row) {
        go('en', 'error');
    }
    // the link was pressed before (by the person, or by the mail program that opens links to check them): it says "confirmed" again
    if ($row['status'] === 'active' && empty($row['pending_langs'])) {
        go(de_langs($row['langs'] ?? $row['lang'])[0] ?? 'en', 'confirmed');
    }
    if (time() - (int)$row['confirm_sent_at'] > 14 * 86400) {
        go('en', 'error');
    }
    $langs = de_langs($row['pending_langs'] ?? '') ?: de_langs($row['langs'] ?? $row['lang']);
    $langs = $langs ?: ['en'];
    $db->prepare('UPDATE subscribers SET status = \'active\', lang = ?, langs = ?, pending_lang = NULL, pending_langs = NULL, confirm_sent_at = 0, confirmed_at = ?, unsubscribed_at = NULL WHERE id = ?')
       ->execute([$langs[0], implode(',', $langs), time(), $row['id']]);
    go($langs[0], 'confirmed');
} catch (Throwable $e) {
    try {
        de_log('confirm error: ' . $e->getMessage());
    } catch (Throwable $ignore) {
    }
    go('en', 'error');
}
