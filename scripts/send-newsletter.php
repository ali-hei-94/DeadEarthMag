<?php
/*
 * The weekly e-mail: sends this week's PDF to every active subscriber, in the language(s) they chose.
 *
 *  - Somebody who chose ONE language gets the e-mail in that language with that PDF attached.
 *  - Somebody who chose two or three gets the e-mail in English with the PDFs of all their languages attached.
 *  - Pending and unsubscribed addresses get nothing. Every e-mail has the subscriber's own unsubscribe link (and the
 *    one-click unsubscribe header that Gmail and others show as a button).
 *
 * THE ISSUE: a folder  <this script's folder>/issues/<name>/  (or <private>/issues/<name>/)  (for example 2026-W43) holding the PDFs en.pdf, fa.pdf, ar.pdf, and, once
 * everything is uploaded, an empty file called READY. Nothing is sent from a folder without READY (so a half-uploaded issue
 * never goes out). "<private>" is the private folder next to the public one (the one that holds newsletter.php).
 *
 * Every subscriber gets an issue once: what was sent is written down, so the script can run again and again (cron) and only
 * sends to those who have not received this issue yet, in small batches (the host limits how many e-mails an hour may send).
 *
 *   php send-newsletter.php --stats             how many subscribers, which languages, how many still wait for the latest issue
 *   php send-newsletter.php --dry-run           shows who would get what, sends nothing, changes nothing
 *   php send-newsletter.php --test=you@gmail.com:fa,ar   sends ONE test e-mail (languages after the colon; default all three)
 *                                               and changes nothing in the list; works without READY
 *   php send-newsletter.php                     sends the next batch of the latest issue (the newest folder)
 *   options:  --issue=2026-W43  --limit=40 (e-mails per run)  --pause=2 (seconds between e-mails)
 *
 * Cron (cPanel > Cron Jobs): every 30 minutes is plenty, e.g. Minute 0,30, Hour * (the script does nothing when everyone
 * has the latest issue):   /usr/local/bin/php /home/USER/deadearthmag.com/scripts/send-newsletter.php
 * Needs the SMTP entry of the noreply mailbox in private/newsletter.php (see README). PHP 7.4+ with pdo_sqlite.
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once (getenv('DEADEARTH_API') ?: dirname(__DIR__) . '/api') . '/_lib/subscribers.php';

$opt = [];
foreach (array_slice($argv, 1) as $a) {
    if (preg_match('/^--([a-z-]+)(?:=(.*))?$/', $a, $m) === 1) {
        $opt[$m[1]] = $m[2] ?? '1';
    }
}
$cfg      = de_config();
$perRun   = max(1, (int)($opt['limit'] ?? ($cfg['perRun'] ?? 40)));
$pause    = max(0, (int)($opt['pause'] ?? ($cfg['pauseSeconds'] ?? 2)));
$maxBytes = (int)(($cfg['maxAttachmentMB'] ?? 18) * 1048576); // Gmail refuses messages over 25 MB, and a message grows by a third when encoded
const NL_LANGS = ['en' => 'English', 'fa' => 'Persian', 'ar' => 'Arabic'];

/** ends the run: on its own the script exits with the code; when newsletter-tick.php includes it (NL_EMBEDDED) it only returns */
function nl_done(int $code): int
{
    if (!defined('NL_EMBEDDED')) {
        exit($code);
    }
    return $code;
}

function nl_say(string $line): void
{
    echo $line, PHP_EOL;
    de_log('newsletter: ' . $line);
}

$who = static fn(string $email): string => substr(hash('sha256', strtolower($email)), 0, 8); // a short code instead of the address, for the log

// The issues folder sits next to this script (<scripts folder>/issues, put there by "npm run pdf:publish": the FTP account cannot reach
// the private folder above the site); when there is none, it is <private>/issues as before.
$issuesDir = is_dir(__DIR__ . '/issues') ? __DIR__ . '/issues' : de_private_dir() . '/issues';
$issues    = is_dir($issuesDir) ? array_values(array_filter(scandir($issuesDir) ?: [], static fn($d) => $d[0] !== '.' && is_dir($issuesDir . '/' . $d))) : [];
rsort($issues);
$issue = isset($opt['issue']) ? (string)$opt['issue'] : ($issues[0] ?? '');
if ($issue !== '' && preg_match('/^[A-Za-z0-9._-]+$/', $issue) !== 1) {
    fwrite(STDERR, "The issue name may only have letters, digits, dots, dashes.\n");
    return nl_done(1);
}
$issueDir = $issuesDir . '/' . $issue;
$pdfs     = [];
foreach (DE_LANGS as $l) {
    if ($issue !== '' && is_file($issueDir . '/' . $l . '.pdf')) {
        $pdfs[$l] = $issueDir . '/' . $l . '.pdf';
    }
}

// The name of the attached files: "DeadEarth-Week-1-en.pdf" when the issue folder has a NUMBER file (the number of the edition,
// written by "npm run pdf:publish"), otherwise the folder name.
$issueNo    = ($issue !== '' && is_file($issueDir . '/NUMBER')) ? preg_replace('/\D/', '', (string)file_get_contents($issueDir . '/NUMBER')) : '';
$issueLabel = $issueNo !== '' ? 'Week-' . $issueNo : $issue;

$db = de_db();

// ---------------------------------------------------------------------------------------------- --stats
if (isset($opt['stats'])) {
    $by = [];
    foreach ($db->query('SELECT status, langs, COUNT(*) AS n FROM subscribers GROUP BY status, langs ORDER BY status, langs')->fetchAll() as $r) {
        $by[$r['status']][$r['langs'] ?? '?'] = (int)$r['n'];
    }
    foreach (['active', 'pending', 'unsubscribed'] as $st) {
        $n = array_sum($by[$st] ?? []);
        echo str_pad($st, 13), $n, $n ? '   (' . implode(', ', array_map(static fn($k, $v) => $k . ': ' . $v, array_keys($by[$st]), $by[$st])) . ')' : '', PHP_EOL;
    }
    echo "latest issue: ", $issue !== '' ? $issue : '(none yet)', $issue !== '' && !is_file($issueDir . '/READY') ? '   NOT READY (no READY file)' : '', PHP_EOL;
    echo "PDFs found:   ", $pdfs ? implode(', ', array_keys($pdfs)) : 'none', PHP_EOL;
    if ($issue !== '') {
        $left = $db->prepare('SELECT COUNT(*) FROM subscribers WHERE status = \'active\' AND (last_issue IS NULL OR last_issue != ?)');
        $left->execute([$issue]);
        echo "still waiting for it: ", (int)$left->fetchColumn(), PHP_EOL;
    }
    return nl_done(0);
}

/** the whole message for a list of languages: [subject, text, html, headers, attachments] ; null when no PDF exists for any of them */
$prepare = static function (array $langs, string $token) use ($pdfs, $issueLabel, $maxBytes): ?array {
    $files = [];
    $size  = 0;
    foreach ($langs as $l) {
        if (isset($pdfs[$l])) {
            $files[] = ['name' => 'DeadEarth-' . $issueLabel . '-' . $l . '.pdf', 'type' => 'application/pdf', 'path' => $pdfs[$l]];
            $size   += (int)filesize($pdfs[$l]);
        }
    }
    if (!$files || $size > $maxBytes) {
        return null;
    }
    $unsub = de_url('/api/unsubscribe.php?t=' . $token);
    [$subject, $text, $html] = de_weekly_message($langs, $unsub);
    $headers = [
        'List-Unsubscribe'      => '<' . $unsub . '>, <mailto:' . de_config()['replyTo'] . '?subject=unsubscribe>',
        'List-Unsubscribe-Post' => 'List-Unsubscribe=One-Click',
        'Precedence'            => 'bulk',
    ];
    return [$subject, $text, $html, $headers, $files];
};

// ---------------------------------------------------------------------------------------------- --test
if (isset($opt['test'])) {
    [$to, $given] = array_pad(explode(':', (string)$opt['test'], 2), 2, 'en,fa,ar');
    $langs = de_langs($given) ?: ['en'];
    if (!filter_var($to, FILTER_VALIDATE_EMAIL)) {
        fwrite(STDERR, "--test needs an address, for example --test=you@gmail.com:fa,ar\n");
        return nl_done(1);
    }
    $msg = $prepare($langs, str_repeat('0', 32)); // the unsubscribe link of a test does nothing
    if ($msg === null) {
        fwrite(STDERR, 'No PDF for ' . implode(', ', $langs) . ' in ' . $issueDir . " (or the PDFs are too big to attach).\n");
        return nl_done(1);
    }
    $ok = de_mail($to, $msg[0], $msg[1], $msg[2], $msg[3], $msg[4]);
    echo $ok ? "Test e-mail handed to the mail system for " . $to . ' (' . implode(', ', $langs) . ', ' . count($msg[4]) . " PDF attached).\n" : "The mail system did not accept it: see the log.\n";
    return nl_done($ok ? 0 : 1);
}

// ---------------------------------------------------------------------------------------------- a batch
if ($issue === '') {
    fwrite(STDERR, "No issue yet: put the PDFs in " . $issuesDir . "/<name>/ (en.pdf, fa.pdf, ar.pdf) and add an empty READY file.\n");
    return nl_done(0);
}
$dry = isset($opt['dry-run']);
if (!is_file($issueDir . '/READY') && !$dry) {
    echo 'Issue ', $issue, " is not READY (no READY file in its folder): nothing sent.\n";
    return nl_done(0);
}

$sel = $db->prepare('SELECT * FROM subscribers WHERE status = \'active\' AND (last_issue IS NULL OR last_issue != ?) ORDER BY id LIMIT ' . $perRun);
$sel->execute([$issue]);
$rows = $sel->fetchAll();
if (!$rows) {
    if (defined('NL_EMBEDDED')) {
        echo 'no active subscriber is waiting for ', $issue, PHP_EOL; // the weekly tick keeps this in its log, so an empty list is not a silent mystery
    }
    return nl_done(0); // everybody has this issue: nothing to say (on its own, cron stays quiet)
}

$sent = 0;
$skipped = 0;
$failed = 0;
$streak = 0;
foreach ($rows as $row) {
    $langs = de_langs($row['langs'] ?? $row['lang']) ?: ['en'];
    $msg   = $prepare($langs, (string)$row['unsub_token']);
    if ($msg === null) {
        // this issue has no PDF for them (a language is missing in the folder, or the PDFs are too big to attach): they miss this one
        // issue, and are marked as done with it so they do not hold the queue up
        nl_say('skipped ' . $who($row['email']) . ' (' . implode(',', $langs) . '): no PDF of these languages in ' . $issue . ' (or too big to attach)');
        if (!$dry) {
            $db->prepare('UPDATE subscribers SET last_issue = ? WHERE id = ?')->execute([$issue, $row['id']]);
        }
        $skipped++;
        continue;
    }
    if ($dry) {
        echo $who($row['email']), '  ', implode('+', $langs), '  e-mail in ', count($langs) === 1 ? NL_LANGS[$langs[0]] : 'English', ', attached: ', implode(', ', array_map(static fn($f) => $f['name'], $msg[4])), PHP_EOL;
        continue;
    }
    if (de_mail($row['email'], $msg[0], $msg[1], $msg[2], $msg[3], $msg[4])) {
        $db->prepare('UPDATE subscribers SET last_issue = ? WHERE id = ?')->execute([$issue, $row['id']]);
        $sent++;
        $streak = 0;
        if ($pause > 0) {
            sleep($pause);
        }
    } else {
        $failed++;
        nl_say('FAILED ' . $who($row['email']) . ': the mail system did not accept the message (it is tried again next run)');
        if (++$streak >= 5) {
            nl_say('stopped: five failures in a row (the mail server or the password may be the problem)');
            break;
        }
    }
}
if ($dry) {
    echo count($rows), ' subscriber(s) in this batch (limit ', $perRun, ").\n";
} else {
    $left = $db->prepare('SELECT COUNT(*) FROM subscribers WHERE status = \'active\' AND (last_issue IS NULL OR last_issue != ?)');
    $left->execute([$issue]);
    nl_say('issue ' . $issue . ': sent ' . $sent . ', skipped ' . $skipped . ', failed ' . $failed . ', still waiting ' . (int)$left->fetchColumn());
}
