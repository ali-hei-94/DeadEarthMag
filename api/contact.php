<?php
/*
 * Contact: receives the contact form (POST: name, email, topic, message, consent, lang) and mails it to the magazine.
 * The topic goes in the subject line, for example "[Technical issues] ...". The visitor's address is the Reply-To,
 * so answering the mail answers the visitor. Answers {"ok":true} or {"ok":false}. Nothing else is dynamic on the site.
 */
declare(strict_types=1);

const TO   = 'Contact@deadearthmag.com';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function done(bool $ok, int $status = 200): void
{
    http_response_code($ok ? $status : ($status === 200 ? 500 : $status));
    echo json_encode(['ok' => $ok]);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    done(false, 405);
}

// the five topics of the form, as they appear in the subject
$topics = [
    'general'     => 'General enquiries',
    'advertising' => 'Advertising & partnerships',
    'press'       => 'Press & media',
    'write'       => 'Write for us / guest posts',
    'technical'   => 'Technical issues',
];

$clean   = static fn(string $s): string => trim(preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/', '', $s) ?? '');
$name    = $clean((string)($_POST['name'] ?? ''));
$email   = trim((string)($_POST['email'] ?? ''));
$message = $clean((string)($_POST['message'] ?? ''));
$topic   = array_key_exists($_POST['topic'] ?? '', $topics) ? (string)$_POST['topic'] : 'general';
$lang    = in_array($_POST['lang'] ?? '', ['en', 'fa', 'ar'], true) ? (string)$_POST['lang'] : 'en';
$consent = ($_POST['consent'] ?? '') === '1';

if (!$consent || $name === '' || $message === '' || mb_strlen($name) > 120 || mb_strlen($message) > 5000
    || strlen($email) > 254 || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    done(false, 422);
}

// a light brake: one message per visitor every 20 seconds, and no more than 10 an hour
$private = dirname(__DIR__) . '/private';
if (!is_dir($private) && !@mkdir($private, 0750, true)) {
    done(false, 500);
}
$ip   = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
$rate = $private . '/contact-' . hash('sha256', $ip) . '.json';
$now  = time();
$hits = is_file($rate) ? (json_decode((string)file_get_contents($rate), true) ?: []) : [];
$hits = array_values(array_filter($hits, static fn($t) => is_int($t) && $t > $now - 3600));
if (count($hits) >= 10 || ($hits && end($hits) > $now - 20)) {
    done(false, 429);
}
$hits[] = $now;
file_put_contents($rate, json_encode($hits), LOCK_EX);

// no line break can get into a header
$headerSafe = static fn(string $s): string => str_replace(["\r", "\n"], ' ', $s);
$subject = '[' . $topics[$topic] . '] ' . mb_substr($headerSafe($name), 0, 60);
$body = "Name: {$name}\nEmail: {$email}\nTopic: {$topics[$topic]}\nLanguage of the page: {$lang}\n\n{$message}\n";

// this host has PHP's own mail() switched off: the message goes out through the noreply mailbox (SMTP) like the comment mails
require __DIR__ . '/_lib/subscribers.php';
$html = '<p>Name: ' . htmlspecialchars($name) . '<br>Email: ' . htmlspecialchars($email) . '<br>Topic: ' . htmlspecialchars($topics[$topic])
    . '<br>Language of the page: ' . $lang . '</p><div style="white-space:pre-wrap">' . htmlspecialchars($message) . '</div>';
try {
    $sent = de_mail(TO, $subject, $body, $html, [
        'Reply-To' => $headerSafe($name) . ' <' . $email . '>',
        'X-Mailer' => 'deadearthmag-contact',
    ]);
} catch (Throwable $e) {
    $sent = false;
}
if (!$sent) {
    try {
        de_log('contact: the e-mail to the magazine could not be sent');
    } catch (Throwable $e) {
    }
}
done($sent);
