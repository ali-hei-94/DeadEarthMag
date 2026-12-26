<?php
/*
 * Subscribe: receives the form of the Subscribe box and page (POST: email, consent, langs) and starts a double opt-in:
 * the address is kept as "pending" and a confirmation e-mail is sent; nobody gets the weekly e-mail before pressing the
 * link in it (api/confirm.php). "langs" is the language, or the languages (a list like "en,fa"), of the weekly PDF the person
 * chose; one address can have one, two or all three.
 *
 * - A new address, or one that unsubscribed, becomes pending and gets the confirmation e-mail.
 * - An address that is already active (whatever languages it has): answered with the error "already" (409), nothing is sent.
 *   (To change the languages: unsubscribe with the link in any e-mail and subscribe again, or write to the magazine; nobody
 *   can change somebody else's languages through this form.)
 * - An address that signed up but has not pressed the link yet: the error "pending" (409) for ten minutes after the last
 *   confirmation e-mail (nothing new is sent: this also stops the form from being used to flood somebody), after that the
 *   confirmation e-mail is sent again.
 * Answers {"ok":true} or {"ok":false,"error":"..."}. The list: see api/_lib/subscribers.php.
 */
declare(strict_types=1);

require __DIR__ . '/_lib/subscribers.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function done(bool $ok, int $status = 200, string $error = ''): void
{
    http_response_code($status);
    echo json_encode($error === '' ? ['ok' => $ok] : ['ok' => $ok, 'error' => $error]);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    done(false, 405);
}

$email   = trim((string)($_POST['email'] ?? ''));
$consent = ($_POST['consent'] ?? '') === '1';
$langs   = de_langs($_POST['langs'] ?? ($_POST['lang'] ?? ''));

if (!$consent || strlen($email) > 254 || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    done(false, 422);
}
if (!$langs) {
    done(false, 422, 'langs');
}
$list = implode(',', $langs);

try {
    $private = de_private_dir();

    // a light brake: one request per visitor per few seconds, and no more than 20 an hour per visitor
    $ip   = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    $rate = $private . '/rate-' . hash('sha256', $ip) . '.json';
    $now  = time();
    $hits = is_file($rate) ? (json_decode((string)file_get_contents($rate), true) ?: []) : [];
    $hits = array_values(array_filter($hits, static fn($t) => is_int($t) && $t > $now - 3600));
    if (count($hits) >= 20 || ($hits && end($hits) > $now - 3)) {
        done(false, 429);
    }
    $hits[] = $now;
    file_put_contents($rate, json_encode($hits), LOCK_EX);

    $db  = de_db();
    $sel = $db->prepare('SELECT * FROM subscribers WHERE email = ?');
    $sel->execute([$email]);
    $row = $sel->fetch();
    $sel->closeCursor();

    $token    = de_token();
    $previous = 0; // when the last confirmation e-mail went out, to put back if this one cannot be sent
    if (!$row) {
        $db->prepare('INSERT INTO subscribers (email, lang, langs, pending_lang, pending_langs, status, confirm_token, confirm_sent_at, unsub_token, created_at, consent_at, country) VALUES (?, ?, ?, ?, ?, \'pending\', ?, ?, ?, ?, ?, ?)')
           ->execute([$email, $langs[0], $list, $langs[0], $list, $token, $now, de_token(), $now, $now, de_country() ?: null]);
    } else {
        if ($row['status'] === 'active') {
            done(false, 409, 'already'); // this address is in the list already
        }
        $previous = (int)$row['confirm_sent_at'];
        if ($previous > 0 && $now - $previous < 600) {
            done(false, 409, 'pending'); // a confirmation e-mail was sent a moment ago
        }
        $token = $row['status'] === 'pending' && $row['confirm_token'] ? (string)$row['confirm_token'] : $token;
        $db->prepare('UPDATE subscribers SET pending_lang = ?, pending_langs = ?, confirm_token = ?, confirm_sent_at = ?, consent_at = ?, country = COALESCE(?, country), status = CASE WHEN status = \'unsubscribed\' THEN \'pending\' ELSE status END WHERE id = ?')
           ->execute([$langs[0], $list, $token, $now, $now, de_country() ?: null, $row['id']]);
    }

    [$subject, $text, $html] = de_confirm_message($langs, de_url('/api/confirm.php?t=' . $token));
    if (!de_mail($email, $subject, $text, $html, ['Auto-Submitted' => 'auto-generated'])) {
        de_log('confirmation e-mail could not be handed to the mail system for subscriber ' . hash('sha256', strtolower($email)));
        $db->prepare('UPDATE subscribers SET confirm_sent_at = ? WHERE email = ?')->execute([$previous, $email]);
        done(false, 500);
    }
} catch (Throwable $e) {
    try {
        de_log('subscribe error: ' . $e->getMessage());
    } catch (Throwable $ignore) {
    }
    done(false, 500);
}

done(true);
