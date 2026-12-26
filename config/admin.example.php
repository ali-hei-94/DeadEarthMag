<?php
/*
 * Copy this file to  private/admin.php  (the "private" folder sits next to the site folder, ABOVE it; it is the folder that already
 * holds newsletter.php). Fill in what you have; leave the rest empty. Never put these values in the website folder or in a chat.
 * Then open https://deadearthmag.com/admin/
 */
return [
    // THE PASSWORD of the admin panel: at least 10 characters (a few words are fine). Nothing works without it.
    'password' => '',

    // YouTube: a free API key (Google Cloud console -> YouTube Data API v3) and your channel.
    'youtube' => [
        'apiKey'    => '',
        'channelId' => '',        // looks like UCxxxxxxxxxxxxxxxxxxxxxx; or use 'handle' => '@deadearthmag' instead
    ],

    // X: a bearer token from developer.x.com. Reading numbers needs a paid X API plan.
    'x' => [
        'bearer'   => '',
        'username' => 'deadearthmag',
    ],

    // Instagram: an access token of a Business or Creator account (Instagram API with Instagram login). The panel renews it by itself.
    // Not needed when Instagram is read through Composio (see "composio" below); Composio is used first when it is filled in.
    'instagram' => [
        'token' => '',
    ],

    // Instagram and Facebook Page through Composio (composio.dev). Composio holds the connected accounts and asks Meta from its own
    // servers. Only two values are needed:
    //   apiKey         Composio dashboard > Settings > API Keys
    //   facebookPageId the number of the Page, e.g. 1394355857096050
    // The connected accounts (ca_... ids) are found by the panel itself. Only if it picks the wrong one, or Composio says a user is
    // missing, add: 'instagramAccount' => 'ca_...', 'facebookAccount' => 'ca_...', 'userId' => '...'. (The user id is read from the account itself.)
    'composio' => [
        'apiKey'         => '',
        'facebookPageId' => '',
    ],
    // Donations: ETH is found without a key. USDC on Base and BNB need a free key from alchemy.com (one key covers both).
    'alchemyKey' => '',

    // Optional: 'minimum' => ['usdt' => 0.5, ...] (smaller gifts are ignored), 'trongridKey' => '', 'solanaRpc' => 'https://...',
    //           'wallets' => [...] to use other addresses than the ones of the donate box.
];
