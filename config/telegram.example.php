<?php
/*
 * Copy this file to  private/telegram.php  (the "private" folder sits next to the "scripts" folder, ABOVE public_html),
 * then put the bot token in it. Never put the token in the website folder, in this project, or in a chat.
 */
return [
    // from @BotFather: looks like 123456789:AAxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
    'token' => '',

    // one channel per language; leave a language empty ('') to not post it. The bot must be an admin with "Post messages".
    'channels' => [
        'en' => '@deadearthmag',
        'fa' => '@deadearthmag_fa',
        'ar' => '@deadearthmag_ar',
    ],

    // 'delayMinutes' => 30,   // wait this long after the article is on the site
    // 'maxAgeHours'  => 48,   // never post articles older than this
];
