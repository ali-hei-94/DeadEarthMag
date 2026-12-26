<?php
/*
 * Telegram: posts every published article to the Telegram channel of its language.
 *
 *   news (Monday-Friday) and blog (Saturday), one post per language, about 30 minutes after the article is on the site.
 *
 * It reads the list the site builds, https://deadearthmag.com/social-feed.json. For every article that is due and not
 * posted yet it sends:  the graphic + the short text the Content session wrote (frontmatter "socialText"), then
 * "you can read the whole story on our website" with the link of the article, the website address and the hashtags.
 * It never writes a text itself: an article without "socialText" is skipped (and reported) until the text exists.
 *
 * One post is ONE message, always inside Telegram's limit (1024 characters under a graphic): when the short text is
 * too long for the room left, it is cut at the end of the last sentence that fits (and the log says so).
 *
 * Run by ONE cPanel cron job a day, at 09:30 UTC (the articles go live at 09:00 UTC), plus a second run an hour later
 * that catches anything that failed the first time. cPanel > Cron Jobs: Minute 30, Hour 9,10, a star in the other
 * three fields. cPanel uses the SERVER's clock, not UTC: read the server time on that page and convert.
 * The command:   /usr/local/bin/php /home/USER/deadearth/scripts/telegram-post.php
 * (the php path may differ, ask the host). Nothing is printed when there is nothing to do.
 *
 *   php telegram-post.php --check      checks the token and that the bot can post in each channel (posts nothing)
 *   php telegram-post.php --dry-run    shows what would be posted, posts nothing, changes nothing
 *   php telegram-post.php --now        ignores the 30 minutes (use for a first test post of an article already live)
 *
 * Keep this file ABOVE the public folder (not in public_html). The token and the list of what was posted live in
 * ../private/ (telegram.php, telegram-state.json); see config/telegram.example.php. PHP 7.4 or newer, with curl.
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

const MAX_CAPTION = 1024; // characters Telegram allows under a photo
const SAFETY      = 24;   // kept free below that limit (Telegram may count some characters, like emoji, twice)
const MAX_TRIES = 3;      // an article that failed this many times is left alone (look at the log, then remove it from the state file)

// the fixed line before the link. FA and AR say exactly what the English says.
const READ_LINE = [
    'en' => ['news' => 'You can read the whole story on our website:',  'blog' => 'You can read the whole article on our website:'],
    'fa' => ['news' => 'می‌تونی کل خبر رو توی سایت ما بخونی:',         'blog' => 'می‌تونی کل مقاله رو توی سایت ما بخونی:'],
    'ar' => ['news' => 'يمكنك قراءة الخبر كاملاً على موقعنا:',          'blog' => 'يمكنك قراءة المقال كاملاً على موقعنا:'],
];

$opts   = array_slice($argv, 1);
$dry    = in_array('--dry-run', $opts, true);
$check  = in_array('--check', $opts, true);
$now_   = in_array('--now', $opts, true);

// The private folder: next to the folder that holds the scripts folder, or one level higher (when the scripts folder sits inside the public
// folder, as the deploy puts it, the private folder is next to the public one). The one that holds telegram.php wins.
$private = getenv('DEADEARTH_PRIVATE') ?: (static function (): string {
    $here  = dirname(__DIR__);
    $found = [];
    foreach ([$here . '/private', dirname($here) . '/private'] as $dir) {
        if (is_file($dir . '/telegram.php')) {
            return $dir;
        }
        if (is_dir($dir)) {
            $found[] = $dir;
        }
    }
    return $found[0] ?? $here . '/private';
})();
$cfg = [
    'token'        => '',
    'channels'     => ['en' => '@deadearthmag', 'fa' => '@deadearthmag_fa', 'ar' => '@deadearthmag_ar'],
    'feed'         => 'https://deadearthmag.com/social-feed.json',
    'site'         => 'https://deadearthmag.com',
    'delayMinutes' => 30,
    'maxAgeHours'  => 48, // older articles are never posted (so a first run does not flood the channels)
    'pauseSeconds' => 2,  // between two posts
    'apiBase'      => 'https://api.telegram.org', // for tests only
    'transport'    => null,                       // for tests only
    'curl'         => [],                         // extra curl options if the host needs them (a proxy, for example)
];
if (is_file($private . '/telegram.php')) {
    $own = require $private . '/telegram.php';
    if (is_array($own)) {
        $channels = array_replace($cfg['channels'], (array)($own['channels'] ?? [])); // a language left out keeps its channel
        $cfg = array_replace($cfg, $own);
        $cfg['channels'] = $channels;
    }
}
$token = (string)$cfg['token'];

/** Text that may be shown or kept: never with the token in it. */
function redact(string $text): string
{
    global $token;
    return $token === '' ? $text : str_replace($token, '<token>', $text);
}

function say(string $line): void
{
    global $private;
    $line = redact($line);
    echo $line, PHP_EOL;
    if (is_dir($private)) {
        @file_put_contents($private . '/telegram.log', gmdate('c') . ' ' . $line . PHP_EOL, FILE_APPEND | LOCK_EX);
    }
}

function chars(string $s): int
{
    $parts = preg_split('//u', $s, -1, PREG_SPLIT_NO_EMPTY);
    return $parts === false ? strlen($s) : count($parts);
}

function esc(string $s, bool $attr = false): string
{
    return htmlspecialchars($s, ($attr ? ENT_COMPAT : ENT_NOQUOTES) | ENT_SUBSTITUTE, 'UTF-8');
}

/** One call to the Telegram Bot API. */
function tg(string $method, array $params): array
{
    global $token, $cfg;
    if (is_callable($cfg['transport'])) {
        return $cfg['transport']($method, $params);
    }
    for ($try = 0; $try < 2; $try++) {
        $ch = curl_init(rtrim((string)$cfg['apiBase'], '/') . '/bot' . $token . '/' . $method);
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_POSTFIELDS     => $params,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT        => 40,
        ] + (array)$cfg['curl']);
        $body = curl_exec($ch);
        $err  = curl_error($ch);
        curl_close($ch);
        if ($body === false) {
            return ['ok' => false, 'description' => 'network: ' . $err];
        }
        $reply = json_decode((string)$body, true);
        if (!is_array($reply)) {
            return ['ok' => false, 'description' => 'unreadable reply'];
        }
        $wait = (int)($reply['parameters']['retry_after'] ?? 0);
        if (($reply['ok'] ?? false) === false && $wait > 0 && $wait <= 30 && $try === 0) {
            sleep($wait + 1); // Telegram asks to slow down: wait once, then try again
            continue;
        }
        return $reply;
    }
    return ['ok' => false, 'description' => 'gave up'];
}

function readFeed(string $source): ?array
{
    if (preg_match('~^https?://~i', $source) === 1) {
        $ch = curl_init($source);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_TIMEOUT => 30, CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 3] + (array)$GLOBALS['cfg']['curl']);
        $raw  = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        if ($raw === false || $code !== 200) {
            return null;
        }
    } else {
        $raw = is_file($source) ? file_get_contents($source) : false;
        if ($raw === false) {
            return null;
        }
    }
    $feed = json_decode((string)$raw, true);
    return is_array($feed) && isset($feed['items']) && is_array($feed['items']) ? $feed : null;
}

/** Cuts a text to $room characters: after the last full sentence that fits, else at the last word, with "…". */
function fit(string $text, int $room): string
{
    if (chars($text) <= $room) {
        return $text;
    }
    $all = preg_split('//u', $text, -1, PREG_SPLIT_NO_EMPTY) ?: [];
    $cut = array_slice($all, 0, max(0, $room - 1));
    for ($i = count($cut) - 1; $i >= 0; $i--) {
        $next = $all[$i + 1] ?? '';
        if (in_array($cut[$i], ['.', '!', '?', '؟', '۔', '…'], true) && ($next === '' || preg_match('/^\s$/u', $next) === 1) && $i + 1 >= count($cut) / 2) {
            return rtrim(implode('', array_slice($cut, 0, $i + 1)));
        }
    }
    for ($i = count($cut) - 1; $i > 0; $i--) {
        if (preg_match('/^\s$/u', $cut[$i]) === 1) {
            return rtrim(implode('', array_slice($cut, 0, $i)), " \t\n.,;:،؛-") . '…';
        }
    }
    return implode('', $cut) . '…';
}

/**
 * The post: the plain version (for the dry run) and the Telegram HTML version. The short text is cut when needed so
 * that the whole post, with the link, the address and the hashtags, is never longer than Telegram allows.
 */
function compose(array $it, string $site): array
{
    $read = READ_LINE[$it['lang']][$it['kind']];
    $host = preg_replace('~^https?://~i', '', rtrim($site, '/'));
    // the links carry where they were posted (the visitor counter reads utm_source), so the panel can say how many came from Telegram
    $it['url'] = $it['url'] . (strpos((string)$it['url'], '?') === false ? '?utm_source=telegram' : '');
    $home = rtrim($site, '/') . '/' . $it['lang'] . '/?utm_source=telegram';
    $tags = implode(' ', array_map('strval', $it['hashtags']));

    $rest  = [$read . "\n" . $it['url'], $host];
    $restH = [esc($read) . "\n" . esc($it['url']), '<a href="' . esc($home, true) . '">' . esc($host) . '</a>'];
    if ($tags !== '') {
        $rest[]  = $tags;
        $restH[] = esc($tags);
    }
    $room = MAX_CAPTION - SAFETY - chars(implode("\n\n", $rest)) - 2;
    $text = fit($it['text'], max(0, $room));
    return [
        'plain'   => $text . "\n\n" . implode("\n\n", $rest),
        'html'    => esc($text) . "\n\n" . implode("\n\n", $restH),
        'trimmed' => $text === $it['text'] ? null : [chars($it['text']), chars($text)],
    ];
}

/** Sends one article to one channel as one message. Returns [ok, message id or error text]. */
function send(array $it, string $channel, array $post): array
{
    if (!empty($it['image'])) {
        $r = tg('sendPhoto', ['chat_id' => $channel, 'photo' => $it['image'], 'caption' => $post['html'], 'parse_mode' => 'HTML']);
        if (!empty($r['ok'])) {
            return [true, $r['result']['message_id'] ?? 0];
        }
        say('photo failed for ' . $it['id'] . ' (' . ($r['description'] ?? '?') . '), sending the text with the link instead');
    }
    $r = tg('sendMessage', ['chat_id' => $channel, 'text' => $post['html'], 'parse_mode' => 'HTML']);
    return !empty($r['ok']) ? [true, $r['result']['message_id'] ?? 0] : [false, (string)($r['description'] ?? 'unknown error')];
}

// ---------------------------------------------------------------------------------------------------------------

if ($check) {
    if ($token === '') {
        say('No token: put it in ' . $private . '/telegram.php (see config/telegram.example.php).');
        exit(1);
    }
    $me = tg('getMe', []);
    if (empty($me['ok'])) {
        say('The token does not work: ' . ($me['description'] ?? '?'));
        exit(1);
    }
    say('Bot: @' . ($me['result']['username'] ?? '?'));
    $bad = false;
    foreach ($cfg['channels'] as $lang => $channel) {
        if ($channel === '') {
            say(strtoupper($lang) . ': no channel set, this language is not posted.');
            continue;
        }
        $m = tg('getChatMember', ['chat_id' => $channel, 'user_id' => $me['result']['id'] ?? 0]);
        if (empty($m['ok'])) {
            say(strtoupper($lang) . ' ' . $channel . ': NOT OK, ' . ($m['description'] ?? '?') . ' (is the bot an admin of this channel?)');
            $bad = true;
            continue;
        }
        $can = $m['result']['status'] === 'creator' || !empty($m['result']['can_post_messages']);
        say(strtoupper($lang) . ' ' . $channel . ': ' . ($can ? 'OK, the bot can post.' : 'NOT OK, the bot is in the channel but may not post (turn on "Post messages").'));
        $bad = $bad || !$can;
    }
    exit($bad ? 1 : 0);
}

if (!$dry && $token === '') {
    say('No token: put it in ' . $private . '/telegram.php (see config/telegram.example.php).');
    exit(1);
}
if (!$dry && !is_dir($private) && !@mkdir($private, 0750, true)) {
    say('Cannot create ' . $private);
    exit(1);
}

if (!$dry && is_dir($private) && !is_file($private . '/.htaccess')) {
    @file_put_contents($private . '/.htaccess', "Require all denied\n"); // should this folder ever sit inside the public one
}

$lock = @fopen($private . '/telegram.lock', 'cb');
if ($lock && !flock($lock, LOCK_EX | LOCK_NB)) {
    exit(0); // the previous run is still going
}

$feed = readFeed((string)$cfg['feed']);
if ($feed === null) {
    say('Cannot read the list of articles: ' . $cfg['feed']);
    exit(1);
}

$stateFile = $private . '/telegram-state.json';
$state = is_file($stateFile) ? (json_decode((string)file_get_contents($stateFile), true) ?: []) : [];
$save = static function () use (&$state, $stateFile): void {
    $tmp = $stateFile . '.tmp';
    file_put_contents($tmp, json_encode($state, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE), LOCK_EX);
    rename($tmp, $stateFile);
};

$items = array_values(array_filter($feed['items'], static fn($i) => is_array($i)));
usort($items, static fn($a, $b) => strcmp((string)($a['publishAt'] ?? ''), (string)($b['publishAt'] ?? '')));

$now   = time();
$delay = (int)$cfg['delayMinutes'] * 60;
$limit = (int)$cfg['maxAgeHours'] * 3600;
$sent  = 0;

foreach ($items as $it) {
    $ok = isset($it['id'], $it['kind'], $it['lang'], $it['publishAt'], $it['url'])
        && in_array($it['kind'], ['news', 'blog'], true)
        && isset(READ_LINE[$it['lang']])
        && preg_match('~^https://~', (string)$it['url']) === 1
        && ($at = strtotime((string)$it['publishAt'])) !== false;
    if (!$ok) {
        continue;
    }
    $id = (string)$it['id'];
    $channel = (string)($cfg['channels'][$it['lang']] ?? '');
    if ($channel === '' || isset($state[$id]['at']) || (int)($state[$id]['tries'] ?? 0) >= MAX_TRIES) {
        continue;
    }
    if (is_array($it['done'] ?? null) && in_array('telegram', $it['done'], true)) {
        continue; // "socialDone" in the article file: this post was made by hand
    }
    if (!$now_ && $now < $at + $delay) {
        continue; // not yet: 30 minutes after the article went live
    }
    if ($now - $at > $limit) {
        continue; // too old
    }
    $it['text']     = trim((string)($it['text'] ?? ''));
    $it['hashtags'] = is_array($it['hashtags'] ?? null) ? $it['hashtags'] : [];
    if ($it['text'] === '') {
        say('Skipped ' . $id . ': the article has no "socialText" yet.');
        continue;
    }
    $it['image'] = is_string($it['image'] ?? null) && preg_match('~^https://~', $it['image']) === 1 ? $it['image'] : null;
    $post = compose($it, (string)$cfg['site']);

    if ($dry) {
        say('--- ' . $id . ' -> ' . $channel . ($it['image'] ? '  [graphic: ' . $it['image'] . ']' : '  [no graphic]'));
        say($post['plain']);
        say('(' . chars($post['plain']) . ' of ' . MAX_CAPTION . ' characters' . ($post['trimmed'] ? '; the text was cut from ' . $post['trimmed'][0] . ' to ' . $post['trimmed'][1] . ' characters' : '') . ')');
        continue;
    }

    if ($post['trimmed']) {
        say('The text of ' . $id . ' was too long and was cut from ' . $post['trimmed'][0] . ' to ' . $post['trimmed'][1] . ' characters.');
    }
    [$done, $result] = send($it, $channel, $post);
    if ($done) {
        $state[$id] = ['at' => gmdate('c'), 'channel' => $channel, 'message_id' => $result];
        $sent++;
        say('Posted ' . $id . ' to ' . $channel);
    } else {
        $tries = (int)($state[$id]['tries'] ?? 0) + 1;
        $state[$id] = ['tries' => $tries, 'error' => redact((string)$result), 'last' => gmdate('c')];
        say('FAILED ' . $id . ' (try ' . $tries . ' of ' . MAX_TRIES . '): ' . $result . ($tries >= MAX_TRIES ? ' - giving up on this one' : ''));
    }
    $save();
    sleep((int)$cfg['pauseSeconds']); // a pause between posts, Telegram does not like bursts
}
