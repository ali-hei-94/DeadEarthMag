/*
 * The coins of the donate box. The wallet addresses live in config/donate.json (one per network);
 * everything else about a coin is here. A coin whose address is empty in the config is not shown.
 */
export type Chain = 'btc' | 'evm' | 'tron' | 'solana';

export interface Coin {
  id: 'usdt' | 'usdc' | 'btc' | 'eth' | 'sol' | 'bnb';
  label: string;
  name: string;
  network: string;
  chain: Chain;
  /** CoinGecko id and Binance symbol, for the live rate (stable coins are counted as 1 US dollar and need no rate) */
  cg: string;
  bn?: string;
  stable: boolean;
  /** decimals of the amount shown to the visitor and written in the QR code */
  dec: number;
  /** how the QR code carries the amount: nothing (address only), or the kind of payment link */
  qr: 'none' | 'bitcoin' | 'evm' | 'evm-token' | 'solana';
  chainId?: number;
  contract?: string;
  /** decimals of the token on its chain (native coins: 18 for EVM) */
  units?: number;
}

export const COINS: Coin[] = [
  { id: 'usdt', label: 'USDT', name: 'Tether', network: 'Tron (TRC-20)', chain: 'tron', cg: 'tether', stable: true, dec: 2, qr: 'none' },
  {
    id: 'usdc',
    label: 'USDC',
    name: 'USD Coin',
    network: 'Base',
    chain: 'evm',
    cg: 'usd-coin',
    stable: true,
    dec: 2,
    qr: 'evm-token',
    chainId: 8453,
    contract: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    units: 6,
  },
  { id: 'btc', label: 'BTC', name: 'Bitcoin', network: 'Bitcoin', chain: 'btc', cg: 'bitcoin', bn: 'BTCUSDT', stable: false, dec: 8, qr: 'bitcoin' },
  { id: 'eth', label: 'ETH', name: 'Ethereum', network: 'Ethereum', chain: 'evm', cg: 'ethereum', bn: 'ETHUSDT', stable: false, dec: 6, qr: 'evm', chainId: 1, units: 18 },
  { id: 'sol', label: 'SOL', name: 'Solana', network: 'Solana', chain: 'solana', cg: 'solana', bn: 'SOLUSDT', stable: false, dec: 5, qr: 'solana' },
  { id: 'bnb', label: 'BNB', name: 'BNB', network: 'BNB Smart Chain', chain: 'evm', cg: 'binancecoin', bn: 'BNBUSDT', stable: false, dec: 5, qr: 'evm', chainId: 56, units: 18 },
];

/** "0.00120000" -> "0.0012" */
export function trimAmount(s: string): string {
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

/** a decimal string in whole units of the coin -> the integer in its smallest unit (no floating point involved) */
export function toUnits(amount: string, decimals: number): string {
  const [whole = '0', frac = ''] = amount.split('.');
  const digits = (whole + frac.padEnd(decimals, '0').slice(0, decimals)).replace(/^0+(?=\d)/, '');
  return digits || '0';
}

/**
 * What the QR code holds. With an amount, the payment links the wallets understand:
 *  bitcoin:ADDRESS?amount=0.001          (BIP 21)
 *  ethereum:ADDRESS@CHAIN?value=WEI      (EIP 681; the chain is left out for Ethereum itself)
 *  ethereum:TOKEN@CHAIN/transfer?address=ADDRESS&uint256=UNITS
 *  solana:ADDRESS?amount=0.5             (Solana Pay)
 * Tron has no common standard for token amounts, so USDT is the address alone.
 */
export function paymentUri(coin: Coin, address: string, amount: string | null): string {
  if (!amount || !(Number(amount) > 0)) return address;
  switch (coin.qr) {
    case 'bitcoin':
      return `bitcoin:${address}?amount=${amount}`;
    case 'evm': {
      const at = coin.chainId && coin.chainId !== 1 ? `@${coin.chainId}` : '';
      return `ethereum:${address}${at}?value=${toUnits(amount, coin.units ?? 18)}`;
    }
    case 'evm-token':
      return `ethereum:${coin.contract}@${coin.chainId}/transfer?address=${address}&uint256=${toUnits(amount, coin.units ?? 6)}`;
    case 'solana':
      return `solana:${address}?amount=${amount}`;
    default:
      return address;
  }
}
