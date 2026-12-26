// FIXED news poster layout (owner, 2026-10-27: one layout for every news story, the one of the first two posters).
// Fonts (owner, 2026-10-29): Liberation Serif Bold for the headline only; every other English line is the thinned Liberation Serif Regular (thinText); Estedad / Noto Kufi for fa / ar (unchanged).
// Logo top centre, everything centred: category, 2-line headline (second line sand), verdict, website, slogan.
// The photo is full bleed and sharp; only a transparent black gradient is laid over it for legibility.
//
//   node scripts/media-news-fixed.mjs [lang] [shape]     (a new story = one STORY entry above: article file, photo, kit folder; default: all langs and shapes)
//
// Output (brand/social): news-<SLUG>-<lang>-<wide|portrait>-<W>x<H>.jpg
import sharp from 'sharp';
import { readFile, mkdir, copyFile } from 'node:fs/promises';
import { OUT } from './lib/earth-media.mjs';

// Story setup. Owner rule (2026-11-01): poster text is READ from the article files, never written by hand: category = nav name of the front-matter `category`,
// headline = front-matter `title` (split at the colon: first part white, second part sand), small text = front-matter `summary` (one sentence per line).
// `file` = article path without .<lang>.md. starlink / robots are the two older posters whose hand-written text was approved before this rule (kept as they were).
const SLUG = process.env.STORY || 'robots';      // STORY=gas node scripts/media-news-fixed.mjs ...
const STORY = {
  // v2 = the redesign of 2026-12-14 (rounded corners, category pattern, category pill, Instagram frame). Older stories keep their look until the owner approves v2.
  starshipcatch: { v2: true, file: 'content/drafts/2026-12-24-cosmos-starship-double-catch/cosmos-starship-double-catch-earth', photo: 'assets/media/rocket-launch-source.jpg', kit: 'social-kit/categories/cosmos/2026-12-24', fullPattern: true, fx: { portrait: 0.48, short: 0.48 } },
  magnets: { v2: true, file: 'content/drafts/2026-12-23-sustainability-iondrive-magnet-recycling/sustainability-iondrive-magnet-recycling-earth', photo: 'assets/media/metal-shavings-source.jpg', kit: 'social-kit/categories/sustainability/2026-12-23', fx: { portrait: 0.5, short: 0.5 } },
  yenstable: { v2: true, leadWords: { en: 2, ar: 2 }, file: 'content/drafts/2026-12-22-decentralized-japan-megabanks-yen-stablecoin/decentralized-japan-megabanks-yen-stablecoin-earth', photo: 'assets/media/yen-banknote-stacks-source.jpg', kit: 'social-kit/categories/decentralized/2026-12-22', fx: { portrait: 0.5, short: 0.5 } },
  tsmctexas: { v2: true, file: 'content/drafts/2026-12-21-intelligence-tsmc-texas-fab/intelligence-tsmc-texas-fab-water-power-earth', photo: 'assets/media/tsmc-circuit-boards-source.jpg', kit: 'social-kit/categories/intelligence/2026-12-21', fx: { portrait: 0.5, short: 0.5 }, stops: { wide: [[0,0.55],[0.12,0.25],[0.3,0.22],[0.46,0.42],[0.6,0.6],[0.74,0.82],[1,0.92]], portrait: [[0,0.55],[0.1,0.25],[0.3,0.22],[0.44,0.42],[0.56,0.6],[0.7,0.8],[1,0.92]], short: [[0,0.55],[0.1,0.25],[0.3,0.22],[0.42,0.42],[0.54,0.62],[0.68,0.85],[1,0.93]] } },
  koreafarm: { v2: true, leadWords: { fa: 1 }, file: 'content/drafts/2026-12-25-robotics-korea-ai-farm-machines/robotics-korea-ai-farm-machines-earth', photo: 'assets/media/korea-farm-robots-source.jpg', kit: 'social-kit/categories/robotics/2026-12-25', fullPattern: true, fx: { portrait: 0.3, short: 0.3 }, stops: { wide: [[0,0.6],[0.12,0.3],[0.3,0.25],[0.5,0.3],[0.66,0.5],[0.78,0.82],[1,0.93]], portrait: [[0,0.6],[0.1,0.3],[0.3,0.25],[0.48,0.3],[0.62,0.5],[0.74,0.84],[1,0.93]], short: [[0,0.6],[0.1,0.3],[0.3,0.25],[0.44,0.3],[0.56,0.55],[0.68,0.88],[1,0.95]] } },
  seaweeddome: { v2: true, file: 'content/drafts/2026-12-18-robotics-mit-seaweed-dome/robotics-mit-seaweed-dome-earth', photo: 'assets/media/seaweed-dome-robot-source.jpg', kit: 'social-kit/categories/robotics/2026-12-18', fullPattern: true, fx: { portrait: 0.4, short: 0.36 }, stops: { wide: [[0,0.6],[0.12,0.3],[0.3,0.25],[0.5,0.3],[0.66,0.5],[0.78,0.82],[1,0.93]], portrait: [[0,0.6],[0.1,0.3],[0.3,0.25],[0.48,0.3],[0.62,0.5],[0.74,0.84],[1,0.93]], short: [[0,0.6],[0.1,0.3],[0.3,0.25],[0.44,0.3],[0.56,0.55],[0.68,0.88],[1,0.95]] } },
  metopsgb1: { v2: true, file: 'content/drafts/2026-12-17-cosmos-metop-sgb1/cosmos-metop-sgb1-weather-satellite-earth', photo: 'assets/media/space-station-sunrise-source.jpg', kit: 'social-kit/categories/cosmos/2026-12-17', fullPattern: true, fx: { portrait: 0.3, short: 0.36 }, stops: { wide: [[0,0.6],[0.12,0.3],[0.3,0.3],[0.45,0.38],[0.62,0.55],[0.74,0.85],[1,0.93]], portrait: [[0,0.6],[0.1,0.3],[0.3,0.3],[0.45,0.38],[0.6,0.55],[0.7,0.85],[1,0.93]], short: [[0,0.6],[0.1,0.3],[0.3,0.3],[0.42,0.38],[0.55,0.6],[0.66,0.88],[1,0.95]] } },
  saltcrete: { v2: true, file: 'content/drafts/2026-12-16-sustainability-saltcrete/sustainability-saltcrete-desalination-brine-earth', photo: 'assets/media/paving-blocks-mallet-source.jpg', kit: 'social-kit/categories/sustainability/2026-12-16', fx: { portrait: 0.85, short: 0.85 }, zoom: { wide: { s: 1.3, lx: 0.85, ly: 0.8 } } },
  btcdifficulty: { v2: true, file: 'content/news/2026/12/15/decentralized-bitcoin-difficulty-drop-earth', photo: 'assets/media/bitcoin-excavator-coins-source.jpg', kit: 'social-kit/categories/decentralized/2026-12-15', fx: { portrait: 0.58, short: 0.6 }, fy: { wide: 0.1 } },
  chatgptwater: { file: 'content/news/2026/12/14/intelligence-openai-chatgpt-water-power-earth', photo: 'assets/media/water-drop-earth-source.jpg', photos: { portrait: 'assets/media/water-drop-earth-tall-source.jpg', short: 'assets/media/water-drop-earth-tall-source.jpg' }, kit: 'social-kit/categories/intelligence/2026-12-14', fx: {}, zoom: { wide: { s: 1.3, lx: 0.5, ly: 1 }, portrait: { s: 1.9, lx: 0.5, ly: 0.467 }, short: { s: 1.6, lx: 0.5, ly: 0.569 } } },
  hartlepool: { file: 'content/drafts/2026-12-09-sustainability-hartlepool-nuclear-reactors/sustainability-hartlepool-nuclear-reactors-earth', photo: 'assets/media/nuclear-cooling-towers-dusk-source.jpg', kit: 'social-kit/categories/sustainability/2026-12-09', fx: { portrait: 0.45, short: 0.45 }, stops: { wide: [[0,0.55],[0.16,0.3],[0.3,0.12],[0.42,0.3],[0.52,0.52],[0.62,0.72],[1,0.9]], portrait: [[0,0.5],[0.1,0.25],[0.3,0.1],[0.42,0.3],[0.52,0.52],[0.62,0.72],[1,0.9]], short: [[0,0.5],[0.1,0.25],[0.3,0.1],[0.4,0.3],[0.5,0.55],[0.62,0.78],[1,0.92]] }, catColor: '#000' },
  qq8: { file: 'content/drafts/2026-12-10-cosmos-mini-moon-qq8/cosmos-mini-moon-qq8-earth', photo: 'assets/media/asteroid-over-italy-night-source.jpg', kit: 'social-kit/categories/cosmos/2026-12-10', fx: { portrait: 0.5, short: 0.5 }, stops: { wide: [[0,0.5],[0.16,0.3],[0.3,0.45],[0.42,0.75],[0.52,0.85],[0.62,0.85],[1,0.92]], portrait: [[0,0.5],[0.1,0.3],[0.28,0.5],[0.38,0.78],[0.49,0.88],[0.6,0.88],[1,0.93]], short: [[0,0.5],[0.1,0.3],[0.28,0.5],[0.38,0.8],[0.48,0.88],[0.6,0.9],[1,0.94]] } },
  haima: { file: 'content/drafts/2026-12-11-robotics-haima-rov/robotics-haima-deep-sea-robot-1000-dives-earth', photo: 'assets/media/clownfish-anemone-reef-source.jpg', kit: 'social-kit/categories/robotics/2026-12-11', fx: { portrait: 0.5, short: 0.5 }, zoom: { wide: { s: 1.3, lx: 0.5, ly: 1 } }, stops: { wide: [[0,0.45],[0.16,0.25],[0.3,0.2],[0.4,0.62],[0.5,0.8],[0.62,0.82],[1,0.9]], portrait: [[0,0.4],[0.1,0.2],[0.28,0.4],[0.38,0.68],[0.49,0.8],[0.6,0.82],[1,0.92]], short: [[0,0.4],[0.1,0.2],[0.28,0.4],[0.38,0.7],[0.48,0.82],[0.6,0.85],[1,0.93]] } },
  antchain: { file: 'content/drafts/2026-12-08-decentralized-antchain-zkdtvm-gpu/decentralized-antchain-zkdtvm-gpu-energy-earth', photo: 'assets/media/circuit-board-blue-source.jpg', kit: 'social-kit/categories/decentralized/2026-12-08', fx: { portrait: 0.47, short: 0.47 }, stops: { wide: [[0,0.7],[0.16,0.4],[0.3,0.4],[0.4,0.72],[0.5,0.88],[0.62,0.88],[1,0.94]], portrait: [[0,0.6],[0.1,0.35],[0.28,0.5],[0.38,0.8],[0.49,0.9],[0.6,0.9],[1,0.94]], short: [[0,0.6],[0.1,0.35],[0.28,0.5],[0.38,0.82],[0.48,0.9],[0.6,0.92],[1,0.95]] } },
  memory: { file: 'content/drafts/2026-12-07-intelligence-idc-memory-shortage-phones-pcs/intelligence-idc-memory-shortage-phones-pcs-earth', photo: 'assets/media/phone-display-stands-source.jpg', kit: 'social-kit/categories/intelligence/2026-12-07', fx: { portrait: 0.62, short: 0.64 }, stops: { wide: [[0,0.7],[0.16,0.4],[0.28,0.25],[0.4,0.45],[0.5,0.68],[0.62,0.82],[1,0.93]], portrait: [[0,0.6],[0.1,0.35],[0.22,0.2],[0.36,0.45],[0.46,0.7],[0.6,0.82],[1,0.93]], short: [[0,0.7],[0.1,0.4],[0.2,0.2],[0.34,0.45],[0.45,0.72],[0.6,0.86],[1,0.95]] } },
  timber: { file: 'content/drafts/2026-12-04-robotics-all3-simmozheim-timber-robot/robotics-all3-simmozheim-timber-robot-earth', photo: 'assets/media/timber-robot-drone-hardhat-source.jpg', kit: 'social-kit/categories/robotics/2026-12-04', fx: { portrait: 0.62, short: 0.62 }, stops: { wide: [[0,0.22],[0.2,0.1],[0.36,0.34],[0.46,0.6],[0.56,0.56],[0.72,0.56],[0.86,0.68],[1,0.82]], portrait: [[0,0.3],[0.08,0.32],[0.13,0.6],[0.2,0.5],[0.5,0.5],[0.7,0.56],[0.85,0.68],[1,0.84]], short: [[0,0.3],[0.1,0.32],[0.19,0.6],[0.27,0.5],[0.55,0.52],[0.7,0.58],[0.85,0.7],[1,0.86]] } },
  isar: { file: 'content/drafts/2026-12-03-cosmos-isar-spectrum-super-heavy/cosmos-isar-spectrum-super-heavy-earth', photo: 'assets/media/isar-rocket-launch-source.jpg', kit: 'social-kit/categories/cosmos/2026-12-03', fx: { portrait: 0.48, short: 0.48 }, stops: { wide: [[0,0.4],[0.14,0.22],[0.28,0.16],[0.38,0.42],[0.46,0.6],[0.58,0.64],[0.7,0.72],[1,0.86]], portrait: [[0,0.4],[0.1,0.3],[0.16,0.32],[0.24,0.56],[0.34,0.6],[0.5,0.64],[0.7,0.76],[1,0.86]], short: [[0,0.4],[0.1,0.3],[0.14,0.34],[0.22,0.58],[0.34,0.6],[0.5,0.66],[0.65,0.76],[1,0.88]] } },
  hydrogen: { file: 'content/drafts/2026-12-02-sustainability-green-hydrogen-castellon-spain/sustainability-green-hydrogen-castellon-spain-earth', photo: 'assets/media/green-hydrogen-plant-source.jpg', kit: 'social-kit/categories/sustainability/2026-12-02', fx: { portrait: 0.55, short: 0.57 }, stops: { wide: [[0,0.6],[0.14,0.35],[0.3,0.2],[0.44,0.5],[0.55,0.68],[0.65,0.74],[1,0.86]], portrait: [[0,0.55],[0.1,0.5],[0.22,0.5],[0.34,0.52],[0.46,0.62],[0.6,0.72],[1,0.84]], short: [[0,0.55],[0.1,0.5],[0.2,0.55],[0.3,0.56],[0.4,0.64],[0.55,0.74],[1,0.86]] } },
  kruger: { file: 'content/drafts/2026-11-27-robotics-kruger-ai-drone-wildlife-survey-earth/robotics-kruger-ai-drone-wildlife-survey-earth', photo: 'assets/media/kruger-elephants-aerial-source.jpg', kit: 'social-kit/categories/robotics/2026-11-27', fx: { portrait: 0.5, short: 0.5 }, stops: { wide: [[0,0.78],[0.16,0.45],[0.28,0.3],[0.42,0.52],[0.56,0.72],[0.62,0.82],[1,0.93]], portrait: [[0,0.6],[0.1,0.5],[0.2,0.58],[0.34,0.55],[0.5,0.55],[0.64,0.84],[1,0.93]], short: [[0,0.6],[0.1,0.5],[0.18,0.6],[0.3,0.6],[0.45,0.55],[0.58,0.8],[0.66,0.93],[1,0.95]] } },
  shenzhou24: { file: 'content/drafts/2026-11-26-cosmos-shenzhou-24-first-foreign-astronaut-earth/cosmos-shenzhou-24-first-foreign-astronaut-earth', photo: 'assets/media/shenzhou24-earth-window-source.jpg', kit: 'social-kit/categories/cosmos/2026-11-26', fx: { portrait: 0.40, short: 0.38 }, stops: { portrait: [[0,0.55],[0.1,0.3],[0.2,0.38],[0.34,0.36],[0.5,0.42],[0.64,0.82],[1,0.93]], short: [[0,0.6],[0.1,0.3],[0.18,0.4],[0.3,0.36],[0.45,0.42],[0.58,0.78],[0.66,0.93],[1,0.95]] } },
  tepco: { file: 'content/news/2026/11/30/intelligence-japan-tepco-ai-power-earth', photo: 'assets/media/tepco-datacentre-glass-source.jpg', kit: 'social-kit/categories/intelligence/2026-11-30', fx: { portrait: 0.25, short: 0.25 } },
  cop31: { file: 'content/drafts/2026-11-25-sustainability-cop31-antalya-no-deal-earth/sustainability-cop31-antalya-no-deal-earth', photo: 'assets/media/cop31-smoke-source.jpg', kit: 'social-kit/categories/sustainability/2026-11-25', fx: { portrait: 0.5, short: 0.5 } },
  texasbtc: { file: 'content/drafts/2026-11-24-decentralized-texas-bitcoin-mining-power-prices/decentralized-texas-bitcoin-mining-power-prices-earth', photo: 'assets/media/texas-bitcoin-miners-source.jpg', kit: 'social-kit/categories/decentralized/2026-11-24', fx: { portrait: 0.5, short: 0.5 }, stops: { portrait: [[0,0.7],[0.1,0.5],[0.17,0.68],[0.3,0.62],[0.45,0.7],[0.62,0.86],[1,0.93]], short: [[0,0.7],[0.1,0.4],[0.2,0.62],[0.3,0.68],[0.5,0.72],[0.62,0.86],[1,0.95]] } },
  canaan: { file: 'content/drafts/2026-12-01-decentralized-canaan-nordic-bitcoin-heat/decentralized-canaan-nordic-bitcoin-heat-earth', photo: 'assets/media/canaan-bitcoin-coal-source.jpg', kit: 'social-kit/categories/decentralized/2026-12-01', fx: { portrait: 0.33, short: 0.325 }, stops: { portrait: [[0,0.78],[0.16,0.5],[0.22,0.55],[0.3,0.62],[0.34,0.6],[0.44,0.72],[0.62,0.86],[1,0.93]], wide: [[0,0.78],[0.16,0.45],[0.28,0.4],[0.34,0.6],[0.4,0.66],[0.46,0.72],[0.54,0.82],[1,0.93]], short: [[0,0.78],[0.12,0.5],[0.2,0.55],[0.27,0.7],[0.34,0.76],[0.5,0.82],[0.66,0.93],[1,0.95]] } },
  starship: { file: 'content/drafts/2026-11-19-cosmos-starship-ship-catch/cosmos-starship-ship-catch-earth', photo: 'assets/media/starship-sunset-source.jpg', kit: 'social-kit/categories/cosmos/2026-11-19', fx: { portrait: 0.52, short: 0.52 } },
  scotdc: { file: 'content/drafts/2026-11-23-intelligence-scotland-data-centres/intelligence-scotland-data-centres-bills-earth', photo: 'assets/media/scotland-datacentre-aisle-source.jpg', kit: 'social-kit/categories/intelligence/2026-11-23', fx: { portrait: 0.3, short: 0.3 } },
  solarclean: { file: 'content/drafts/2026-11-20-robotics-solar-cleaning-robot-engie/robotics-solar-cleaning-robot-engie-earth', photo: 'assets/media/solar-cleaning-robot-source.jpg', kit: 'social-kit/categories/robotics/2026-11-20', fx: { portrait: 0.2, short: 0.2 } },
  floatsolar: { file: 'content/drafts/2026-11-18-sustainability-floating-solar-florida-ponds/sustainability-floating-solar-florida-ponds-earth', photo: 'assets/media/floating-solar-pond-source.jpg', kit: 'social-kit/categories/sustainability/2026-11-18', fx: { portrait: 0.4, short: 0.4 } },
  scotland: { file: 'content/drafts/2026-11-17-decentralized-scotland-wind-bitcoin-mining/decentralized-scotland-wind-bitcoin-mining-earth', photo: 'assets/media/scotland-wind-lighthouse-source.jpg', kit: 'social-kit/categories/decentralized/2026-11-17', fx: { portrait: 0.5, short: 0.6 }, zoom: { wide: { s: 1.3, lx: 0.43, ly: 0.85 } } },
  malaysia: { file: 'content/drafts/2026-11-16-intelligence-malaysia-data-centre-law/intelligence-malaysia-data-centre-law-earth', photo: 'assets/media/server-room-aisle-source.jpg', kit: 'social-kit/categories/intelligence/2026-11-16', fx: { portrait: 0.5, short: 0.5 }, stops: { wide: [[0,0.78],[0.16,0.45],[0.28,0.25],[0.42,0.42],[0.55,0.72],[0.62,0.82],[1,0.93]], portrait: [[0,0.6],[0.08,0.4],[0.2,0.38],[0.4,0.12],[0.62,0.4],[0.8,0.7],[1,0.88]], short: [[0,0.6],[0.1,0.3],[0.2,0.5],[0.5,0.3],[0.62,0.42],[0.8,0.7],[1,0.9]] }, oval: { portrait: { cy: 0.42, rx: 0.62, ry: 0.36, a: 0.78 }, short: { cy: 0.5, rx: 0.62, ry: 0.3, a: 0.78 } } },
  ubtech:  { file: 'content/drafts/2026-11-13-robotics-ubtech-humanoid-dealerships/robotics-ubtech-humanoid-dealerships-earth', photo: 'assets/media/robot-showroom-source.jpg', kit: 'social-kit/categories/robotics/2026-11-13', fx: { portrait: 0.575, short: 0.575 }, stops: { portrait: [[0,0.7],[0.12,0.3],[0.2,0.36],[0.3,0.52],[0.42,0.78],[1,0.93]], short: [[0,0.74],[0.12,0.3],[0.2,0.36],[0.3,0.52],[0.42,0.78],[0.66,0.93],[1,0.93]] } },
  globalstar: { file: 'content/drafts/2026-11-12-cosmos-globalstar-c3-satellites/cosmos-globalstar-c3-orbit-earth', photo: 'assets/media/radio-dish-source.jpg', kit: 'social-kit/categories/cosmos/2026-11-12', fx: { portrait: 0.25, short: 0.25 } },
  perth:   { file: 'content/news/2026/11/11/sustainability-electric-bus-perth-earth', photo: 'assets/media/perth-electric-bus-source.jpg', kit: 'social-kit/categories/sustainability/2026-11-11', fx: { portrait: 0.3, short: 0.3 }, stops: { portrait: [[0,0.75],[0.12,0.45],[0.2,0.5],[0.3,0.7],[0.42,0.86],[1,0.95]], short: [[0,0.78],[0.12,0.45],[0.2,0.5],[0.3,0.7],[0.42,0.86],[0.66,0.95],[1,0.95]] } },
  hk:     { file: 'content/news/2026/11/10/decentralized-hong-kong-tokenised-settlement-earth', photo: 'assets/media/hongkong-night-source.jpg', kit: 'social-kit/categories/decentralized/2026-11-10', fx: { portrait: 0.52, short: 0.52 } },
  aisin:   { file: 'content/drafts/2026-11-09-intelligence-aisin-ai-chip/intelligence-aisin-low-power-ai-chip-earth', photo: 'assets/media/ai-chip-glove-source.jpg', kit: 'social-kit/categories/intelligence/2026-11-09', fx: { portrait: 0.5, short: 0.5 } },
  drone:    { file: 'content/news/2026/11/06/robotics-drones-guard-nature-brazil-bill', photo: 'assets/media/drone-forest-source.jpg', kit: 'social-kit/categories/robotics/2026-11-06', fx: { portrait: 0.43, short: 0.43 } },
  otter:    { file: 'content/news/2026/11/05/cosmos-space-junk-otter-spacecraft-fails', photo: 'assets/media/space-junk-station-source.jpg', kit: 'social-kit/categories/cosmos/2026-11-05', fx: { portrait: 0.55, short: 0.55 } },
  scooter: { file: 'content/news/2026/11/04/sustainability-used-scooter-batteries-storage-freiburg', photo: 'assets/media/scooter-charging-source.jpg', kit: 'social-kit/categories/sustainability/2026-11-04', fx: { portrait: 0.6, short: 0.47 } },
  bitcoin:  { file: 'content/news/2026/11/03/decentralized-bitcoin-mining-electricity-earth', photo: 'assets/media/bitcoin-miners-source.jpg', kit: 'social-kit/categories/decentralized/2026-11-03', fx: { portrait: 0.62, short: 0.62 } },
  gas:      { file: 'content/news/2026/11/02/intelligence-ai-data-center-gas-power-emissions', photo: 'assets/media/gas-datacenter-source.jpg', kit: 'social-kit/categories/intelligence/2026-11-02', fx: { portrait: 0.5, short: 0.5 } },
  starlink: { photo: 'assets/media/starlink-satellite-source.jpg', kit: 'social-kit/categories/cosmos/2026-10-29', fx: { portrait: 0.64, short: 0.6 } },
  robots:   { photo: 'assets/media/delivery-robot-source.jpg', kit: 'social-kit/categories/robotics/2026-10-30', fx: { portrait: 0.42, short: 0.425 } },
}[SLUG];
const PHOTO = STORY.photo;
const CREAM = '#f8fae5', SAND = '#b19470';
const F = 'assets/fonts-src/';
const URL_TXT = 'Deadearthmag.com';
// Owner rule (2026-10-29): after rendering, every poster is also saved in its social-kit folder (poster-<lang>-<shape>-<W>x<H>.jpg).
const KIT = STORY.kit;

const LEGACY_EN = {
  starlink: { cat: 'COSMOS', lead: '439 Starlinks burned up.', tail: 'The ozone may pay.',
              sub: 'Burning satellites leave metal in the sky.\nWhat it means for the Earth.' },
  robots:   { cat: 'ROBOTICS', lead: 'Robots now deliver food.', tail: 'Good only if they replace cars.',
              sub: 'A robot emits 15 g of gas per order.\nA petrol car emits 981 g.' },
}[SLUG];
const LEGACY_FA = {
  starlink: { cat: 'کیهان', lead: '۴۳۹ استارلینک سوخت.', tail: 'اوزون شاید تاوانش را بدهد.',
              sub: 'ماهواره‌های سوخته در آسمان فلز به جا می‌گذارند.\nو معنای آن برای زمین.' },
  robots:   { cat: 'رباتیک', lead: 'ربات‌ها حالا غذا می‌رسانند.', tail: 'فقط اگر جای خودرو را بگیرند.',
              sub: 'ربات برای هر سفارش ۱۵ گرم گاز وارد هوا می‌کند.\nخودروی بنزینی ۹۸۱ گرم.' },
}[SLUG];
const LEGACY_AR = {
  starlink: { cat: 'الكون', lead: '439 قمر ستارلينك احترق.', tail: 'وقد يدفع الأوزون الثمن.',
              sub: 'الأقمار المحترقة تترك المعادن في السماء.\nوماذا يعني ذلك للأرض.' },
  robots:   { cat: 'الروبوتات', lead: 'الروبوتات توصّل الطعام الآن.', tail: 'تفيد فقط إن حلّت محل السيارات.',
              sub: 'يطلق الروبوت نحو 15 غرامًا من الغاز لكل طلب.\nوتطلق سيارة البنزين نحو 981 غرامًا.' },
}[SLUG];

// Text from the article file of one language: { cat, lead, tail, sub }
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const field = (md, key) => { const m = md.match(new RegExp(`^${key}:\\s*(".*")\\s*$`, 'm')); if (!m) throw new Error(`no ${key} in article`); return JSON.parse(m[1]); };
async function articleText(lang) {
  const md = await readFile(`${STORY.file}.${lang}.md`, 'utf8');
  const opt = (k) => (new RegExp(`^${k}:`, 'm').test(md) ? field(md, k) : null);   // posterTitle / posterText (2026-11-03): a shorter poster-only title and line, used when the article has them
  const title = opt('posterTitle') ?? field(md, 'title'), summary = opt('posterText') ?? field(md, 'summary'), category = md.match(/^category:\s*["']?([^"'\s]+)/m)[1];   // quoted or bare
  const nav = JSON.parse(await readFile(`i18n/${lang}.json`, 'utf8')).nav[category];
  let lead, tail;
  const colon = title.search(/[:：]/);
  const firstWord = title.split(' ')[0];
  if (STORY.leadWords?.[lang]) { const w = title.split(' '); lead = w.slice(0, STORY.leadWords[lang]).join(' '); tail = w.slice(STORY.leadWords[lang]).join(' '); }   // owner choice per story: the first N words form the first row
  else if (STORY.v2 && colon < 0 && /^[\d$€£][\d.,]*[%a-zA-Z]{0,3}$/.test(firstWord) && title.includes(' ')) { lead = firstWord; tail = title.slice(firstWord.length); }   // v2: a leading figure stands alone on the first row
  else if (colon > 0) { lead = title.slice(0, colon + 1); tail = title.slice(colon + 1); }
  else {                                                       // no colon: break at the space nearest the middle
    const words = title.split(' '); let best = 1, diff = Infinity;
    for (let i = 1; i < words.length; i++) { const d = Math.abs(words.slice(0, i).join(' ').length - title.length / 2); if (d < diff) { diff = d; best = i; } }
    if (STORY.v2 && best > 1 && /^[\d۰-۹٠-٩][\d۰-۹٠-٩.,٫٬]*$/.test(words[best - 1])) best--;   // v2: a figure stays on the row of its unit ("۷٫۱۸ درصد")
    lead = words.slice(0, best).join(' '); tail = words.slice(best).join(' ');
  }
  return { catKey: category, cat: lang === 'en' ? nav.toUpperCase() : nav, lead: esc(lead.trim()), tail: esc(tail.trim()), sub: esc(summary.replace(/([.!؟?])\s+/g, '$1\n')).split('\n').map((r) => r.replace(/ (\S+)$/, ' $1')).join('\n') };   // last two words of a row stay together: no one-word last row
}
const [EN_TEXT, FA_TEXT, AR_TEXT] = STORY.file ? await Promise.all(['en', 'fa', 'ar'].map(articleText)) : [LEGACY_EN, LEGACY_FA, LEGACY_AR];
// horizontal centre of the subject for the tall crops (share of the scaled photo width)
const FX = STORY.fx;
const NEWS = {
  en: { dir: 'ltr', family: 'Liberation Serif', bold: F + 'LiberationSerif-Bold.ttf', reg: F + 'LiberationSerif-Regular.ttf', regFamily: 'Liberation Serif', thin: 2.2,
        ...EN_TEXT,
        slogan: 'The Earth pays first. <span foreground="' + SAND + '">We pay last.</span>', hs: 1, ss: 1, hg: 6, sg: 6, spacing: 4 },
  fa: { dir: 'rtl', family: 'Estedad', bold: F + 'Estedad-Bold.ttf', reg: F + 'Estedad-Regular.ttf', regFamily: 'Estedad',
        ...FA_TEXT,
        slogan: 'اول زمین بهاش رو می‌ده. <span foreground="' + SAND + '">آخرش خودمون.</span>', hs: 0.86, ss: 1, hg: -26, sg: 0, spacing: 0 },
  ar: { dir: 'rtl', family: 'Noto Kufi Arabic', bold: F + 'Kufi-700.ttf', reg: F + 'Kufi-400.ttf', regFamily: 'Noto Kufi Arabic',
        ...AR_TEXT,
        slogan: 'تدفع الأرض أولًا، <span foreground="' + SAND + '">ونحن في النهاية.</span>', hs: 0.82, ss: 0.92, hg: -34, sg: 0, spacing: 0 },
};

async function text(markup, { fontfile, family, weight = 'normal', px, color, alpha = '100%', width, spacing = 0, gap = 0 }) {
  const size = Math.round(px * 72 / 96 * 1024);
  const m = `<span font_family="${family}" font_weight="${weight}" size="${size}" foreground="${color}" alpha="${alpha}" letter_spacing="${spacing * 1024}">${markup}</span>`;
  return sharp({ text: { text: m, fontfile, width, dpi: 96, align: 'centre', rgba: true, spacing: gap } }).png().toBuffer();
}
// "Extra light" Liberation Serif (owner, 2026-10-29): Regular glyphs rendered large, thinned (blur + higher threshold), scaled down. Raster effect, not a font file.
const SS = 3;
async function thinText(markup, { fontfile, family, px, color, alpha = 1, width, spacing = 0, gap = 0, thin }) {
  const size = Math.round(px * SS * 72 / 96 * 1024);
  const m = `<span font_family="${family}" size="${size}" foreground="#fff" letter_spacing="${spacing * SS * 1024}">${markup}</span>`;
  const raw = await sharp({ text: { text: m, fontfile, width: width * SS, dpi: 96, align: 'centre', rgba: true, spacing: gap * SS } }).png().toBuffer();
  const pad = SS * 10;                                                   // pango crops to the ink box, which clipped the first letter ("d" of the website)
  const big = await sharp(raw).extend({ left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const k = thin * px / 96 * SS / 2;                                     // thinning scales with the type size
  const a = await sharp(big).extractChannel(3).blur(k).threshold(Math.round(128 + k * 14)).png().toBuffer();
  const { width: bw, height: bh } = await sharp(a).metadata();
  const mask = await sharp(a).resize(Math.round(bw / SS), Math.round(bh / SS), { kernel: 'lanczos3' }).linear(alpha).png().toBuffer();
  return sharp({ create: { width: Math.round(bw / SS), height: Math.round(bh / SS), channels: 3, background: color } }).joinChannel(mask).png().toBuffer();
}
const body = (markup, L, o) => (L.thin ? thinText(markup, { ...o, thin: L.thin }) : text(markup, { ...o, alpha: o.alpha ? Math.round(o.alpha * 100) + '%' : '100%' }));
const sz = async (b) => { const { width, height } = await sharp(b).metadata(); return { w: width, h: height }; };
const at = async (b, cx, top) => ({ input: b, left: Math.round(cx - (await sz(b)).w / 2), top: Math.round(top) });

const logoSvg = await readFile('brand/logo-cream.svg');
const logoAt = (h) => sharp(logoSvg, { density: 300 }).resize({ height: h }).png().toBuffer();

// Same positions as the first two posters (wide, portrait); short follows the same order. The slogan takes the line the photo credit used to have.
const HEAD_BOOST = { wide: 1.125 * 1.25, portrait: 1.125 * 1.25 * 1.25, short: 1.125 * 1.25 * 1.25 };   // owner 2026-11-03: headline +12.5% on every poster; portrait and short two further +25% steps (x1.758)
const SHAPES = {
  wide:     { W: 1920, H: 1080, logoH: 50, logoY: 40, catY: 575, headY: 625, headPx: 96, subY: 860, subPx: 40, urlY: 975, sloY: 1034, sloPx: 24 },
  portrait: { W: 1080, H: 1350, logoH: 58, logoY: 100, catY: 700, headY: 750, headPx: 92, subY: 1010, subPx: 35, urlY: 1218, sloY: 1284, sloPx: 24 },
  // Short (YouTube Shorts): words kept out of the app's bottom ~380 px, top ~170 px.
  short:    { W: 1080, H: 1920, logoH: 58, logoY: 200, catY: 985, headY: 1035, headPx: 92, subY: 1290, subPx: 35, urlY: 1415, sloY: 1470, sloPx: 24,
              stops: [[0, 0.78], [0.12, 0.45], [0.22, 0.2], [0.40, 0.3], [0.52, 0.78], [0.66, 0.93], [1, 0.95]] },
};

// Darkening only: soft top for the logo, strong bottom for the words (the website gradient).
const STOPS = [[0, 0.78], [0.16, 0.45], [0.28, 0.25], [0.42, 0.35], [0.62, 0.80], [1, 0.93]];
const shade = (W, H, stops = STOPS) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">${stops.map(([o, a]) => `<stop offset="${o}" stop-color="#000" stop-opacity="${a}"/>`).join('')}</linearGradient></defs>
  <rect width="100%" height="100%" fill="url(#g)"/></svg>`);

// ---- v2 design (owner, 2026-12-14) ----
const V2 = !!STORY.v2;
const rng = (seed) => { let s = seed; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
// One very light line pattern per category, drawn in the top-right and bottom-left corners and faded out toward the centre (the words stay clean).
function patternBody(cat, L) {
  const R = rng(11), o = [];
  if (cat === 'decentralized') {                                   // honeycomb of blocks, a few nodes
    const r = 46, dx = Math.sqrt(3) * r, dy = 1.5 * r;
    for (let j = -1; j * dy < L; j++) for (let i = -1; i * dx < L; i++) {
      const cx = i * dx + (j % 2 ? dx / 2 : 0), cy = j * dy;
      o.push(`<polygon points="${[0, 1, 2, 3, 4, 5].map((k) => { const a = Math.PI / 6 + k * Math.PI / 3; return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`; }).join(' ')}" fill="none" stroke="#f8fae5" stroke-width="1.3"/>`);
      if ((i * 7 + j * 3 + 20) % 9 === 0) o.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5" fill="#f8fae5"/>`);
    }
  } else if (cat === 'intelligence') {                             // circuit traces with pads
    for (let k = 0; k < 11; k++) {
      const x0 = 18 + k * 34, len = 160 + R() * 360, jog = 80 + R() * 160, dir = R() > 0.5 ? 1 : -1;
      const pts = [[x0, 0], [x0, jog], [x0 + dir * 34, jog + 34], [x0 + dir * 34, len]];
      o.push(`<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#f8fae5" stroke-width="1.3"/>`);
      o.push(`<circle cx="${pts[3][0]}" cy="${pts[3][1]}" r="5.5" fill="none" stroke="#f8fae5" stroke-width="1.3"/>`);
    }
  } else if (cat === 'sustainability') {                           // topographic contours
    for (let i = 1; i <= 9; i++) {
      const ri = 60 + i * 58, pts = [];
      for (let t = 0; t <= 64; t++) { const th = t / 64 * Math.PI * 2, rr = ri * (1 + 0.07 * Math.sin(3 * th + i) + 0.04 * Math.sin(5 * th + 2 * i)); pts.push(`${(rr * Math.cos(th)).toFixed(1)},${(rr * Math.sin(th)).toFixed(1)}`); }
      o.push(`<polygon points="${pts.join(' ')}" fill="none" stroke="#f8fae5" stroke-width="1.3"/>`);
    }
  } else if (cat === 'cosmos') {                                   // orbits, planets, a few stars
    for (let i = 1; i <= 8; i++) {
      const r = 50 + i * 62;
      o.push(`<ellipse cx="0" cy="0" rx="${r}" ry="${(r * 0.62).toFixed(1)}" transform="rotate(28)" fill="none" stroke="#f8fae5" stroke-width="1.3"/>`);
      const a = R() * Math.PI * 2, x = r * Math.cos(a), y = r * 0.62 * Math.sin(a), c = Math.cos(28 * Math.PI / 180), s = Math.sin(28 * Math.PI / 180);
      o.push(`<circle cx="${(x * c - y * s).toFixed(1)}" cy="${(x * s + y * c).toFixed(1)}" r="${3 + (i % 3)}" fill="#f8fae5"/>`);
    }
    for (let k = 0; k < 26; k++) o.push(`<circle cx="${(R() * L).toFixed(1)}" cy="${(R() * L).toFixed(1)}" r="1.6" fill="#f8fae5"/>`);
  } else {                                                         // robotics: engineering grid, crosshairs, dashed ring
    for (let y = 0; y < L; y += 34) for (let x = 0; x < L; x += 34) o.push(`<circle cx="${x}" cy="${y}" r="1.7" fill="#f8fae5"/>`);
    for (let k = 0; k < 9; k++) { const x = Math.round(R() * L / 34) * 34, y = Math.round(R() * L / 34) * 34; o.push(`<path d="M${x - 9} ${y}H${x + 9}M${x} ${y - 9}V${y + 9}" stroke="#f8fae5" stroke-width="1.6"/>`); }
    o.push(`<circle cx="0" cy="0" r="${L * 0.62}" fill="none" stroke="#f8fae5" stroke-width="1.3" stroke-dasharray="3 12"/>`);
  }
  return o.join('');
}
function patternSvg(cat, W, H) {
  const L = Math.round(Math.min(W, H) * 0.66), body = patternBody(cat, L);
  const g = (id, tf) => `<g transform="${tf}"><g mask="url(#m${id})" opacity="${cat === 'sustainability' ? 0.34 : 0.2}">${body}</g></g>`;
  const mask = (id) => `<radialGradient id="f${id}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="${L}"><stop offset="0" stop-color="#fff"/><stop offset="0.55" stop-color="#fff" stop-opacity="0.7"/><stop offset="1" stop-color="#000"/></radialGradient><mask id="m${id}" maskUnits="userSpaceOnUse" x="-10" y="-10" width="${L + 20}" height="${L + 20}"><rect x="-10" y="-10" width="${L + 20}" height="${L + 20}" fill="url(#f${id})"/></mask>`;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>${mask(1)}${mask(2)}</defs>${g(1, `translate(${W} 0) scale(-1 1)`)}${g(2, `translate(0 ${H}) scale(1 -1)`)}</svg>`);
}
// Full-page pattern (owner 2026-12-16, first used on cosmos): the lines cover the whole poster and fade out only behind each piece of content (logo, label, headline, summary, website, slogan).
function fullBody(cat, W, H) {
  const R = rng(7), o = [], D = Math.hypot(W, H);
  if (cat === 'cosmos') {                                          // one big tilted orbit system from the lower left, planets on some orbits, stars everywhere
    const cx = W * 0.12, cy = H * 0.92, tilt = -18, c = Math.cos(tilt * Math.PI / 180), s = Math.sin(tilt * Math.PI / 180);
    for (let i = 1, r = 90; r < D * 1.1; i++, r += 70 + i * 6) {
      o.push(`<ellipse cx="${cx}" cy="${cy}" rx="${r}" ry="${(r * 0.58).toFixed(1)}" transform="rotate(${tilt} ${cx} ${cy})" fill="none" stroke="#f8fae5" stroke-width="1.3"${i % 4 === 3 ? ' stroke-dasharray="4 10"' : ''}/>`);
      if (i % 2 === 0) {                                           // a planet on this orbit, somewhere on the page
        for (let t = 0; t < 40; t++) {
          const a = R() * Math.PI * 2, x = r * Math.cos(a), y = r * 0.58 * Math.sin(a), px = cx + x * c - y * s, py = cy + x * s + y * c;
          if (px > 30 && px < W - 30 && py > 30 && py < H - 30) { const pr = 4 + (i % 3) * 3; o.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${pr}" fill="#f8fae5"/>`); if (i % 3 === 1) o.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${pr + 9}" fill="none" stroke="#f8fae5" stroke-width="1"/>`); break; }
        }
      }
    }
    for (let k = 0; k < Math.round(W * H / 26000); k++) o.push(`<circle cx="${(R() * W).toFixed(1)}" cy="${(R() * H).toFixed(1)}" r="${(1 + R() * 1.4).toFixed(1)}" fill="#f8fae5"/>`);
    for (let k = 0; k < 5; k++) { const x = R() * W, y = R() * H; o.push(`<path d="M${(x - 8).toFixed(1)} ${y.toFixed(1)}H${(x + 8).toFixed(1)}M${x.toFixed(1)} ${(y - 8).toFixed(1)}V${(y + 8).toFixed(1)}" stroke="#f8fae5" stroke-width="1.3"/>`); }
  } else if (cat === 'robotics') {                                 // engineering sheet: dot grid, big dashed rings, crosshairs, ruler ticks along the edges
    const g = 34;
    for (let y = g; y < H; y += g) for (let x = g; x < W; x += g) o.push(`<circle cx="${x}" cy="${y}" r="1.6" fill="#f8fae5"/>`);
    const cx = Math.round(W * 0.82 / g) * g, cy = Math.round(H * 0.14 / g) * g;
    for (let i = 1, r = 120; r < D * 1.1; i++, r += 120) o.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#f8fae5" stroke-width="1.3"${i % 2 ? ' stroke-dasharray="3 12"' : ''}/>`);
    o.push(`<path d="M${cx} 0V${H}M0 ${cy}H${W}" stroke="#f8fae5" stroke-width="1" stroke-dasharray="14 8"/>`);
    for (let k = 0; k < Math.round(W * H / 40000); k++) { const x = Math.round(R() * W / g) * g, y = Math.round(R() * H / g) * g; o.push(`<path d="M${x - 11} ${y}H${x + 11}M${x} ${y - 11}V${y + 11}" stroke="#f8fae5" stroke-width="1.7"/>`); }
    for (let t = 0; t * 68 < Math.max(W, H); t++) { const p = t * 68, len = t % 5 === 0 ? 22 : 11; o.push(`<path d="M${p} 0v${len}M${p} ${H}v${-len}" stroke="#f8fae5" stroke-width="1.3"/><path d="M0 ${p}h${len}M${W} ${p}h${-len}" stroke="#f8fae5" stroke-width="1.3"/>`); }
  }
  return o.join('');
}
async function fullPatternSvg(cat, W, H, layers) {
  const holes = [];
  for (const l of layers) {
    if (l.left == null) continue;                                  // the hairline frame covers the page: no hole for it
    const m = await sharp(l.input).metadata(), p = 34;
    holes.push(`<rect x="${l.left - p}" y="${l.top - p}" width="${m.width + 2 * p}" height="${m.height + 2 * p}" rx="40" fill="#000"/>`);
  }
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><filter id="b" filterUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><feGaussianBlur stdDeviation="38"/></filter><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/><g filter="url(#b)">${holes.join('')}</g></mask></defs><g mask="url(#m)" opacity="0.26">${fullBody(cat, W, H)}</g></svg>`);
}
const roundMask = (w, h, r) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" ry="${r}" fill="#fff"/></svg>`);
const rounded = (buf, w, h, r) => sharp(buf).ensureAlpha().composite([{ input: roundMask(w, h, r), blend: 'dest-in' }]).png().toBuffer();
const FRAME = '#f8fae5', CORNER = '#0a0a0a';
// Final shape of a finished poster: wide = square (YouTube / link cards), short = rounded corners on black, portrait (Instagram, Telegram) = full bleed, square edges, no margin (owner 2026-12-15).
async function finish(png, shapeName, W, H) {
  if (!V2 || shapeName === 'wide') return png;
  if (shapeName === 'short') return sharp({ create: { width: W, height: H, channels: 3, background: CORNER } }).composite([{ input: await rounded(png, W, H, 64) }]).png().toBuffer();
  return png;
}
if (V2) for (const s of Object.values(SHAPES)) { s.urlY -= 22; s.sloY -= 26; }   // website and slogan sit clear of the inner hairline

const [onlyLang, onlyShape] = process.argv.slice(2);
await mkdir(OUT, { recursive: true });
for (const [shapeName, S] of Object.entries(SHAPES)) {
  if (onlyShape && onlyShape !== shapeName) continue;
  const { W, H } = S;
  let pic = sharp(STORY.photos?.[shapeName] ?? PHOTO);
  if (FX[shapeName]) {                           // tall shapes: fit the height, then crop a window centred on the subject
    const meta = await sharp(PHOTO).metadata(), w = Math.round(meta.width * H / meta.height), left = Math.min(w - W, Math.max(0, Math.round(FX[shapeName] * w - W / 2)));
    pic = sharp(await pic.resize({ height: H, kernel: 'lanczos3' }).png().toBuffer()).extract({ left, top: 0, width: W, height: H });
  } else if (STORY.zoom?.[shapeName]) {          // wide: zoom in s times, then crop a window (lx, ly = 0..1 of the spare room, left to right / top to bottom)
    const { s, lx, ly } = STORY.zoom[shapeName], zw = Math.round(W * s), zh = Math.round(H * s);
    pic = sharp(await pic.resize(zw, zh, { fit: 'cover', kernel: 'lanczos3' }).png().toBuffer()).extract({ left: Math.round((zw - W) * lx), top: Math.round((zh - H) * ly), width: W, height: H });
  } else if (STORY.fy?.[shapeName] != null) {    // cover, then a vertical window (share of the spare height: 0 = top)
    const m = await sharp(STORY.photos?.[shapeName] ?? PHOTO).metadata(), sc = Math.max(W / m.width, H / m.height), zw = Math.round(m.width * sc), zh = Math.round(m.height * sc);
    pic = sharp(await pic.resize(zw, zh, { kernel: 'lanczos3' }).png().toBuffer()).extract({ left: Math.round((zw - W) / 2), top: Math.round((zh - H) * STORY.fy[shapeName]), width: W, height: H });
  } else pic = pic.resize(W, H, { fit: 'cover', position: 'centre', kernel: 'lanczos3' });
  const ov = STORY.oval?.[shapeName], ovSvg = ov && Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><radialGradient id="r" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(${W / 2} ${H * ov.cy}) scale(${W * ov.rx} ${H * ov.ry})"><stop offset="0" stop-color="#000" stop-opacity="${ov.a}"/><stop offset="0.6" stop-color="#000" stop-opacity="${ov.a * 0.8}"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#r)"/></svg>`);
  const cat0 = NEWS.en.catKey;
  const base = await pic.composite([{ input: shade(W, H, STORY.stops?.[shapeName] ?? S.stops) }, ...(ovSvg ? [{ input: ovSvg }] : []), ...(V2 && !STORY.fullPattern ? [{ input: patternSvg(cat0, W, H) }] : [])]).png().toBuffer();

  for (const [code, L] of Object.entries(NEWS)) {
    if (onlyLang && onlyLang !== code) continue;
    const layers = [];
    layers.push(await at(await logoAt(S.logoH), W / 2, S.logoY));
    const hm = `${L.lead}\n<span foreground="${SAND}">${L.tail}</span>`;
    const hOpt = { fontfile: L.bold, family: L.family, weight: 'bold', px: S.headPx * L.hs * (S.W < 1500 && L.dir === 'ltr' ? 0.86 : 1), color: CREAM, width: W - 160, gap: L.hg };
    const natural = (await sz(await text(hm, { ...hOpt, width: W * 4 }))).w;   // widest line at full size; shrink so each line stays on one row
    const fit = Math.min(1, (W - 150) / natural);
    hOpt.px *= fit; hOpt.gap = Math.round(hOpt.gap * fit);                 // the line gap shrinks with the type, or the two lines crowd when the headline is scaled down
    let head = await text(hm, { ...hOpt, width: W - 100 }), catY = S.catY, headY = S.headY;
    const h0 = (await sz(head)).h, px0 = hOpt.px, gap0 = hOpt.gap, minCat = S.logoY + S.logoH + 28;   // the category label must stay clear of the logo
    for (let boost = HEAD_BOOST[shapeName]; ; boost -= 0.04) {   // headline boost (a long headline that would climb into the logo gets the largest boost that clears it): a line that no longer fits on one row breaks at the space nearest its middle, and the block grows upward
      hOpt.px = px0 * boost; hOpt.gap = Math.round(gap0 * boost);
      const wOf = async (t) => (await sz(await text(t, { ...hOpt, width: W * 4 }))).w;
      const balance = async (line) => {   // fewest rows that fit, with the words spread evenly (no one-word last row)
        const words = line.split(' ');
        for (let n = 1; n <= words.length; n++) {
          if (n === 1 && (await wOf(line)) <= W - 150) return line;
          if (n === 1) continue;
          const rows = [], per = line.length / n; let cur = [];
          for (const w of words) { if (cur.length && rows.length < n - 1 && Math.abs(cur.concat(w).join(' ').length - per) > Math.abs(cur.join(' ').length - per)) { rows.push(cur.join(' ')); cur = []; } cur.push(w); }
          if (cur.length) rows.push(cur.join(' '));
          let ok = true; for (const r of rows) if ((await wOf(r)) > W - 150) ok = false;
          if (ok) return rows.join('\n');
        }
        return line;
      };
      head = await text(`${await balance(L.lead)}\n<span foreground="${SAND}">${await balance(L.tail)}</span>`, { ...hOpt, width: W - 100 });
      const h1 = (await sz(head)).h, grow = h1 - h0 + (h1 > h0 ? 28 : 0); catY -= grow + (boost - 1) * 90; headY -= grow;
      if (catY >= minCat || boost <= 1) break;
      catY = S.catY; headY = S.headY;
    }
    if (V2) catY -= 18;                              // room for the pill around the category label
    const catImg = await body(L.cat, L, { fontfile: L.reg, family: L.regFamily, px: L.dir === 'rtl' ? 32 : 30, color: STORY.catColor || SAND, width: 700, spacing: L.spacing });
    if (V2) {                                        // category pill: thin sand outline, soft dark fill
      const { w: cw, h: ch } = await sz(catImg), pw = cw + 30, ph = ch + 22;
      layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}"><rect x="1" y="1" width="${pw - 2}" height="${ph - 2}" rx="${(ph - 2) / 2}" fill="#000" fill-opacity="0.34" stroke="${SAND}" stroke-width="1.6" stroke-opacity="0.9"/></svg>`), left: Math.round(W / 2 - pw / 2), top: Math.round(catY - 11) });
    }
    layers.push(await at(catImg, W / 2, catY));
    layers.push(await at(head, W / 2, headY));
    // the summary can be long: wrap it at the frame width; it keeps its place when it fits, otherwise it grows upward into the free space under the headline, and only then does the type shrink
    let sub, k = 1;
    for (; k > 0.5; k -= 0.04) {
      sub = await body(L.sub, L, { fontfile: L.reg, family: L.regFamily, px: S.subPx * L.ss * (L.thin ? 1.08 : 1) * k, color: CREAM, alpha: 0.9, width: W - 150, gap: Math.round(L.sg * k) });
      { const o = { fontfile: L.reg, family: L.regFamily, px: S.subPx * L.ss * (L.thin ? 1.08 : 1) * k, color: CREAM, alpha: 0.9, gap: Math.round(L.sg * k) }, h = (await sz(sub)).h;
        for (let w = W - 170; w > 400; w -= 20) { const t = await body(L.sub, L, { ...o, width: w }); if ((await sz(t)).h > h) break; sub = t; } }
      if ((await sz(sub)).h <= S.urlY - 30 - (headY + (await sz(head)).h + 24)) break;
    }
    layers.push(await at(sub, W / 2, Math.min(S.subY, S.urlY - 30 - (await sz(sub)).h)));
    layers.push(await at(await body(URL_TXT, L, { fontfile: L.thin ? L.reg : F + 'LiberationSans-Regular.ttf', family: L.thin ? L.regFamily : 'Liberation Sans', px: L.thin ? 28 : 24, color: SAND, width: 600, spacing: 2 }), W / 2, S.urlY));
    if (L.thin) {                                  // slogan in two colours: thinText keeps only the mask, so colour each half
      const [, a, b] = L.slogan.match(/^(.*?)\s*<span[^>]*>(.*)<\/span>$/), o = { fontfile: L.reg, family: L.regFamily, px: S.sloPx * 1.15, width: W - 160, thin: L.thin };
      const A = await thinText(a, { ...o, color: CREAM }), B = await thinText(b, { ...o, color: SAND }), gapW = 9 - 20;   // minus the 10 px padding thinText adds on each side
      const wa = (await sz(A)).w, wb = (await sz(B)).w, x0 = W / 2 - (wa + gapW + wb) / 2;
      layers.push({ input: A, left: Math.round(x0), top: S.sloY }, { input: B, left: Math.round(x0 + wa + gapW), top: S.sloY });
    } else layers.push(await at(await (text(L.slogan, { fontfile: L.bold, family: L.family, weight: 'bold', px: S.sloPx, color: CREAM, width: W - 160 })), W / 2, S.sloY));
    if (V2) {                                        // hairline frame inside the picture
      const ins = 26;
      layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect x="${ins}" y="${ins}" width="${W - 2 * ins}" height="${H - 2 * ins}" rx="${shapeName === 'wide' ? 22 : 40}" fill="none" stroke="#f8fae5" stroke-opacity="0.26" stroke-width="1.5"/></svg>`) });
    }
    if (V2 && STORY.fullPattern) layers.unshift({ input: await fullPatternSvg(cat0, W, H, layers) });   // under the words, over the photo
    const png = await finish(await sharp(base).composite(layers).png().toBuffer(), shapeName, W, H);
    await mkdir(KIT, { recursive: true });
    if (V2) {                                        // owner 2026-12-14: social media = PNG; website = WebP of the wide poster (same pixels as the wide PNG that also goes to X)
      const file = `${OUT}/news-${SLUG}-${code}-${shapeName}-${W}x${H}.png`;
      await sharp(png).removeAlpha().png({ compressionLevel: 9 }).toFile(file);
      await copyFile(file, `${KIT}/poster-${code}-${shapeName}-${W}x${H}.png`);
      if (shapeName === 'short') await sharp(png).removeAlpha().jpeg({ quality: 92, mozjpeg: true }).toFile(`${KIT}/poster-${code}-${shapeName}-${W}x${H}.jpg`);   // video-short.mjs reads the .jpg for the Short cover
      if (shapeName === 'wide') await sharp(png).webp({ quality: 92, smartSubsample: true }).toFile(`${KIT}/poster-${code}-${shapeName}-${W}x${H}.webp`);
    } else {
      const file = `${OUT}/news-${SLUG}-${code}-${shapeName}-${W}x${H}.jpg`;
      await sharp(png).jpeg({ quality: 93, chromaSubsampling: '4:4:4', mozjpeg: true }).toFile(file);
      await copyFile(file, `${KIT}/poster-${code}-${shapeName}-${W}x${H}.jpg`);
    }
    console.log('saved', SLUG, code, shapeName);
  }
}
