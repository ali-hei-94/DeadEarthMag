/*
 * The donate box: choose a coin, set the amount (in US dollars or in the coin), then scan a QR code.
 * The QR code is made here, in the browser; nothing is sent anywhere. Only the live rate is asked for
 * (Binance, with CoinGecko as a backup, when the visitor reaches the amount step), and the box works without it by entering the amount in the coin.
 */
import { paymentUri, trimAmount, type Coin } from '../lib/donate';

interface DonateCoin extends Coin {
  address: string;
}

interface Data {
  coins: DonateCoin[];
  strings: Record<string, string>;
}

const fill = (tpl: string, vars: Record<string, string | number>) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));

const RATE_KEY = 'de-rates-v2';
const RATE_TTL = 10 * 60 * 1000;

/** Persian and Arabic digits and decimal marks -> the plain ones, then only one number with one dot */
function cleanNumber(raw: string, decimals: number): string {
  let s = raw
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[,٫٬]/g, '.')
    .replace(/[^\d.]/g, '');
  const dot = s.indexOf('.');
  if (dot >= 0) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '').slice(0, decimals);
  if (s.startsWith('.')) s = `0${s}`;
  return s.replace(/^0+(?=\d)/, '').slice(0, 16);
}

const usdText = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rateText = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: n >= 100 ? 0 : 2, maximumFractionDigits: n >= 100 ? 0 : 4 });

export function initDonate() {
  const root = document.querySelector<HTMLElement>('[data-donate]');
  if (!root) return;
  const data = JSON.parse(root.querySelector('[data-donate-data]')!.textContent!) as Data;
  const S = data.strings;
  const q = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;

  const steps = {
    coin: q('[data-step="coin"]'),
    amount: q('[data-step="amount"]'),
    pay: q('[data-step="pay"]'),
  };
  const chosen = q('[data-chosen]');
  const presets = q('[data-presets]');
  const units = q('[data-units]');
  const amountLabel = q('[data-amount-label]');
  const input = q<HTMLInputElement>('[data-amount]');
  const sum = q('[data-sum]');
  const rateLine = q('[data-rate]');
  const goPay = q<HTMLButtonElement>('[data-go="pay"]');
  const qrBox = q('[data-qr]');
  const payLine = q('[data-pay]');
  const qrNote = q('[data-qr-note]');
  const switchBox = q('[data-switch]');
  const addressOnlyBox = q<HTMLInputElement>('[data-address-only]');
  const addressEl = q('[data-address]');
  const warn = q('[data-warn]');
  const shares = [...root.querySelectorAll<HTMLElement>('[data-share]')];
  /** the 60 % pledge in dollars, under the amount */
  const showShare = (usd: number | null) => {
    for (const el of shares) {
      el.hidden = usd === null;
      if (usd !== null) el.textContent = fill(S.pledgeShare, { usd: `${usdText(usd * 0.6)}` });
    }
  };

  let coin: DonateCoin | null = null;
  let mode: 'usd' | 'coin' = 'usd';
  let text = '';
  let prices: Record<string, number> = {};
  let ratesState: 'idle' | 'loading' | 'ok' | 'fail' = 'idle';
  let rateSource = '';

  const show = (name: keyof typeof steps) => {
    for (const [k, el] of Object.entries(steps)) el.hidden = k !== name;
    if (name === 'amount') input.focus({ preventScroll: true });
  };

  /* ---------------------------------------------------------------- rates */
  const price = () => (coin ? (coin.stable ? 1 : prices[coin.cg]) : undefined);

  async function getJson(url: string): Promise<unknown> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 5000);
    try {
      const res = await fetch(url, { signal: ctl.signal });
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  /** the price of every coin in US dollars (a Binance USDT price is a dollar price), keyed by the CoinGecko id; all or nothing */
  const listed = () => data.coins.filter((c) => !c.stable && c.bn);
  async function fromBinance(host: string): Promise<Record<string, number>> {
    const symbols = listed().map((c) => c.bn!);
    const json = (await getJson(`https://${host}/api/v3/ticker/price?symbols=${encodeURIComponent(JSON.stringify(symbols))}`)) as { symbol: string; price: string }[];
    const next: Record<string, number> = {};
    for (const c of listed()) {
      const v = Number(json.find((r) => r.symbol === c.bn)?.price);
      if (!(v > 0)) throw new Error('missing ' + c.bn);
      next[c.cg] = v;
    }
    return next;
  }
  async function fromCoinGecko(): Promise<Record<string, number>> {
    const ids = listed().map((c) => c.cg);
    const json = (await getJson(`https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(',')}&vs_currencies=usd`)) as Record<string, { usd?: number }>;
    const next: Record<string, number> = {};
    for (const id of ids) {
      const v = json[id]?.usd;
      if (!(typeof v === 'number' && v > 0)) throw new Error('missing ' + id);
      next[id] = v;
    }
    return next;
  }

  async function loadRates() {
    if (ratesState === 'loading' || ratesState === 'ok') return;
    const ids = listed().map((c) => c.cg);
    if (!ids.length) {
      ratesState = 'ok';
      return;
    }
    try {
      const cached = JSON.parse(localStorage.getItem(RATE_KEY) ?? 'null') as { t: number; p: Record<string, number>; s: string } | null;
      if (cached && Date.now() - cached.t < RATE_TTL && ids.every((id) => cached.p[id] > 0)) {
        prices = cached.p;
        rateSource = cached.s;
        ratesState = 'ok';
        refresh();
        return;
      }
    } catch {
      /* no storage: ask again */
    }
    ratesState = 'loading';
    refresh();
    try {
      let next: Record<string, number>;
      try {
        // two Binance addresses at once (the first to answer wins); CoinGecko only if Binance cannot be reached (it is blocked in some countries)
        next = await Promise.any([fromBinance('data-api.binance.vision'), fromBinance('api.binance.com')]);
        rateSource = 'Binance';
      } catch {
        next = await fromCoinGecko();
        rateSource = 'CoinGecko';
      }
      prices = next;
      ratesState = 'ok';
      try {
        localStorage.setItem(RATE_KEY, JSON.stringify({ t: Date.now(), p: next, s: rateSource }));
      } catch {
        /* fine */
      }
    } catch {
      ratesState = 'fail';
    }
    refresh();
  }

  /* ---------------------------------------------------------------- amounts */
  /** the amount in the coin (as a plain decimal string) and in US dollars, from what was typed */
  function amounts(): { amt: string | null; usd: number | null } {
    if (!coin || !text || !(Number(text) > 0)) return { amt: null, usd: null };
    const p = price();
    const n = Number(text);
    if (mode === 'coin') return { amt: trimAmount(Number(text).toFixed(coin.dec)) === '0' ? null : trimAmount(text), usd: p ? n * p : null };
    if (!p) return { amt: null, usd: n };
    const amt = trimAmount((n / p).toFixed(coin.dec));
    return { amt: Number(amt) > 0 ? amt : null, usd: n };
  }

  function refresh() {
    if (!coin) return;
    const p = price();
    // only when no rate can be had at all, a coin that moves is set in the coin itself (while the rate is still coming, USD stays)
    if (!p && mode === 'usd' && ratesState === 'fail') {
      mode = 'coin';
      text = '';
      input.value = '';
    }
    amountLabel.textContent = fill(S.amountIn, { unit: mode === 'usd' ? 'USD' : coin.label });
    input.placeholder = mode === 'usd' ? '0.00' : '0';
    presets.hidden = !p && ratesState === 'fail';
    units.hidden = !p && ratesState === 'fail';
    units.replaceChildren();
    for (const m of ['usd', 'coin'] as const) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = m === 'usd' ? 'USD' : coin.label;
      b.setAttribute('aria-pressed', String(mode === m));
      b.addEventListener('click', () => {
        if (mode === m) return;
        // keep the same value: re-write the typed number in the other unit
        const cur = amounts();
        mode = m;
        text = m === 'usd' ? (cur.usd ? cur.usd.toFixed(2).replace(/\.00$/, '') : '') : (cur.amt ?? '');
        input.value = text;
        refresh();
      });
      units.append(b);
    }
    presets.querySelectorAll<HTMLButtonElement>('[data-usd]').forEach((b) => b.setAttribute('aria-pressed', String(mode === 'usd' && text === b.dataset.usd)));

    const { amt, usd } = amounts();
    sum.textContent = amt
      ? `${S.youSend}: ${amt} ${coin.label}${usd !== null ? ` ≈ $${usdText(usd)}` : ''}`
      : S.enterAmount;
    sum.classList.toggle('is-empty', !amt);
    if (coin.stable) rateLine.textContent = S.approx;
    else if (p) rateLine.textContent = `${fill(S.rate, { coin: coin.label, price: rateText(p) })} (${rateSource}) · ${S.approx}`;
    else if (ratesState !== 'fail') rateLine.textContent = '…';
    else rateLine.textContent = fill(S.noRate, { coin: coin.label });
    goPay.disabled = !amt;
    showShare(amt ? usd : null);
  }

  input.addEventListener('input', () => {
    if (!coin) return;
    text = cleanNumber(input.value, mode === 'usd' ? 2 : coin.dec);
    if (input.value !== text) input.value = text;
    refresh();
  });
  presets.querySelectorAll<HTMLButtonElement>('[data-usd]').forEach((b) =>
    b.addEventListener('click', () => {
      mode = 'usd';
      text = b.dataset.usd!;
      input.value = text;
      refresh();
    }),
  );

  /* ---------------------------------------------------------------- the QR code */
  let qrToken = 0;
  async function drawQr(uri: string) {
    const token = ++qrToken;
    qrBox.classList.remove('is-failed');
    let qrcode: typeof import('qrcode-generator');
    try {
      qrcode = (await import('qrcode-generator')).default;
    } catch {
      // never an empty white box: say what to do instead
      if (token === qrToken) {
        qrBox.classList.add('is-failed');
        qrBox.textContent = S.qrFailed;
      }
      return;
    }
    if (token !== qrToken) return;
    const qr = qrcode(0, 'M');
    qr.addData(uri);
    qr.make();
    const n = qr.getModuleCount();
    const quiet = 3;
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
    const size = n + quiet * 2;
    qrBox.innerHTML = `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" aria-hidden="true"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  }

  function renderPay() {
    if (!coin) return;
    const { amt, usd } = amounts();
    const withAmount = coin.qr !== 'none' && !addressOnlyBox.checked;
    void drawQr(paymentUri(coin, coin.address, withAmount ? amt : null));
    switchBox.hidden = coin.qr === 'none';
    qrNote.textContent = withAmount ? S.withAmount : S.addressOnly;
    payLine.innerHTML = '';
    const strong = document.createElement('strong');
    strong.textContent = `${amt ?? ''} ${coin.label}`;
    payLine.append(strong);
    if (usd !== null) payLine.append(` ≈ $${usdText(usd)}`);
    addressEl.textContent = coin.address;
    showShare(usd);
    warn.textContent = fill(S.warn, { coin: coin.label, network: coin.network });
  }

  addressOnlyBox.addEventListener('change', renderPay);

  /* ---------------------------------------------------------------- steps and buttons */
  root.querySelectorAll<HTMLButtonElement>('[data-coin]').forEach((b) =>
    b.addEventListener('click', () => {
      const next = data.coins.find((c) => c.id === b.dataset.coin)!;
      if (coin?.id !== next.id) {
        coin = next;
        mode = 'usd';
        text = '';
        input.value = '';
        addressOnlyBox.checked = false;
      }
      chosen.textContent = `${coin.label} · ${coin.network}`;
      show('amount');
      void loadRates();
      refresh();
    }),
  );
  root.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) =>
    b.addEventListener('click', () => {
      const to = b.dataset.go as keyof typeof steps;
      if (to === 'pay') {
        if (b.disabled) return;
        show('pay');
        renderPay();
      } else show(to);
    }),
  );

  const copyWith = (btn: HTMLElement, value: () => string) =>
    btn.addEventListener('click', async () => {
      const label = btn.textContent;
      try {
        await navigator.clipboard.writeText(value());
        btn.textContent = btn.dataset.copied ?? 'OK';
        setTimeout(() => (btn.textContent = label), 1600);
      } catch {
        /* the address is on screen, it can be selected by hand */
      }
    });
  copyWith(q('[data-copy-address]'), () => coin?.address ?? '');
  copyWith(q('[data-copy-amount]'), () => amounts().amt ?? '');
}
