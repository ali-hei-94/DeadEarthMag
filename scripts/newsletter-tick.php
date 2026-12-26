<?php
/*
 * The weekly e-mail, started by the job that is known to run: scripts/publish-releases.php (cron, every 10 minutes) requires this
 * file on every run. On SUNDAY, from 09:00 UTC, it sends the next batch (40 e-mails) of the newest issue by running
 * send-newsletter.php inside this process; the sender itself only sends from an issue folder that has the READY file, and every
 * subscriber gets an issue once, so running every 10 minutes all Sunday is safe: it sends batch after batch until everybody has it,
 * and then it does nothing. No separate cron job is needed (the old Sunday cron may stay: it can only find "nothing left to send").
 *
 * What happened is written to newsletter-tick.log next to this file (readable by FTP): one line when something was sent or went
 * wrong, and one "checked" line an hour while there is nothing to send, so a quiet Sunday can be told apart from a job that did not run.
 * The sender also writes to private/newsletter.log and api/diag/newsletter.log as before.
 *
 * A failure here must never stop the release job: publish-releases.php wraps the require in try/catch.
 */
declare(strict_types=1);

(static function (): void {
    $now = time();
    $logFile = __DIR__ . '/newsletter-tick.log';
    $log = static function (string $line) use ($logFile): void {
        @file_put_contents($logFile, gmdate('c') . ' ' . $line . PHP_EOL, FILE_APPEND | LOCK_EX);
    };
    // "send now": an empty file called send-now in this folder lets the newest issue go out on any day (for an issue that missed its
    // Sunday). It removes itself when everybody has the issue, and after 24 hours at the latest.
    $flag   = __DIR__ . '/send-now';
    $manual = is_file($flag);
    if ($manual && $now - (int)@filemtime($flag) > 86400) {
        @unlink($flag);
        $log('send-now expired after 24 hours and was removed');
        $manual = false;
    }
    if (!$manual && (gmdate('w', $now) !== '0' || (int)gmdate('G', $now) < 9)) {
        return; // Sunday, 09:00 UTC or later
    }
    $lock = @fopen(__DIR__ . '/newsletter.lock', 'c');
    if ($lock === false || !flock($lock, LOCK_EX | LOCK_NB)) {
        return; // a batch of the previous run is still going
    }
    @set_time_limit(280);
    define('NL_EMBEDDED', true);
    $argv = ['send-newsletter.php', '--limit=40', '--pause=2'];
    ob_start();
    $out = '';
    try {
        include __DIR__ . '/send-newsletter.php';
    } catch (Throwable $e) {
        echo 'ERROR ', get_class($e), ': ', $e->getMessage(), ' (', basename($e->getFile()), ':', $e->getLine(), ')', PHP_EOL;
    } finally {
        $out = trim((string)ob_get_clean());
    }
    if ($out !== '') {
        foreach (explode("\n", $out) as $line) {
            $log('send: ' . trim($line));
        }
        if ($manual && preg_match('/no active subscriber is waiting|still waiting 0\b/', $out) === 1) {
            @unlink($flag);
            $log('send-now done: everybody has the issue, the flag was removed');
        }
    } elseif ((int)gmdate('i', $now) < 10) {
        $log('checked: nothing to send (everybody has the latest issue)');
    }
    flock($lock, LOCK_UN);
})();
