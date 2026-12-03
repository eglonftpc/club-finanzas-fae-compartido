// One delayed public quote. No API key. MARKET_SYMBOL overrides the ticker; unset means T.
const TTL_OK = 10 * 60 * 1000;
const TTL_FAIL = 15 * 1000;
const UA = 'Ledgerlands/1.0 (teaching game; delayed public quotes)';

let cached = null;

function symbol() {
  const raw = (process.env.MARKET_SYMBOL || 'T').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9.-]{0,7}$/.test(raw)) {
    const error = new Error('MARKET_SYMBOL is not a ticker');
    error.status = 500;
    throw error;
  }
  return raw;
}

async function getJson(url) {
  const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': UA }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    const error = new Error('quote feed unavailable');
    error.status = 502;
    throw error;
  }
  return res.json();
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

export async function marketQuote() {
  const sym = symbol();
  const now = Date.now();
  if (cached && cached.symbol === sym && now - cached.at < (cached.ok ? TTL_OK : TTL_FAIL)) {
    if (!cached.ok) throw cached.error;
    return cached.quote;
  }
  try {
    const quote = await loadQuote(sym);
    cached = { symbol: sym, at: now, ok: true, quote };
    return quote;
  } catch (error) {
    cached = { symbol: sym, at: now, ok: false, error };
    throw error;
  }
}

async function loadQuote(sym) {
  const nowSec = Math.floor(Date.now() / 1000);
  const chartUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=6mo`;
  const earnUrl = `https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(sym)}?symbol=${encodeURIComponent(sym)}&type=trailingDilutedEPS&period1=${nowSec - 800 * 86400}&period2=${nowSec + 86400}`;
  const [chart, earningsFeed] = await Promise.all([getJson(chartUrl), getJson(earnUrl).catch(() => null)]);
  const result = chart?.chart?.result?.[0];
  const meta = result?.meta;
  const rawCloses = result?.indicators?.quote?.[0]?.close;
  if (!meta || !Array.isArray(rawCloses) || typeof meta.regularMarketPrice !== 'number') {
    const error = new Error('quote feed had no price');
    error.status = 502;
    throw error;
  }
  const closes = rawCloses.filter(n => typeof n === 'number' && Number.isFinite(n)).map(round2);
  if (closes.length < 2) {
    const error = new Error('quote feed had no history');
    error.status = 502;
    throw error;
  }
  const days = Math.min(20, closes.length);
  const window = closes.slice(-days);
  const average = round2(window.reduce((a, n) => a + n, 0) / window.length);
  const price = round2(meta.regularMarketPrice);
  const series = earningsFeed?.timeseries?.result?.find(row => Array.isArray(row.trailingDilutedEPS));
  const lastEarn = series?.trailingDilutedEPS?.filter(row => row?.reportedValue && typeof row.reportedValue.raw === 'number').at(-1) || null;
  const earnings = lastEarn ? round2(lastEarn.reportedValue.raw) : null;
  const multiple = earnings > 0 ? round2(price / earnings) : null;
  const asOf = typeof meta.regularMarketTime === 'number' ? new Date(meta.regularMarketTime * 1000).toISOString() : null;
  return {
    symbol: meta.symbol || sym,
    name: meta.longName || meta.shortName || sym,
    currency: meta.currency || 'USD',
    price,
    asOf,
    delayed: true,
    earnings,
    earningsAsOf: lastEarn?.asOfDate || null,
    multiple,
    average,
    averageDays: days,
    closes: closes.slice(-40),
  };
}
