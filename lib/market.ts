import { StockTokenConfig } from './tokens';

interface DexPair {
  chainId?: string;
  dexId?: string;
  priceUsd?: string | number;
  priceChange?: { h24?: number };
  liquidity?: { usd?: number };
  volume?: { h24?: number };
  baseToken?: { address?: string; symbol?: string };
  url?: string;
}

export interface ChainQuote {
  chainId: string;
  dexId: string;
  priceUsd: number;
  change24h: number;
  liquidityUsd: number;
  volume24h: number;
  tokenAddress: string;
  pairUrl: string;
  symbol: string;
}

export interface MarketSnapshot {
  solana: ChainQuote | null;
  evm: ChainQuote | null;
  spreadPct: number | null;
  cheaperChain: string | null;
  aiSummary: string;
  updatedAt: number;
}

const cache = new Map<string, MarketSnapshot>();
const CACHE_TTL_MS = 60_000;

function pickTopPair(pairs: DexPair[], chainIds: string[]): ChainQuote | null {
  const filtered = pairs
    .filter((p) => {
      const liq = Number(p?.liquidity?.usd || 0);
      const price = Number(p?.priceUsd || 0);
      return Boolean(p?.chainId && chainIds.includes(p.chainId) && price > 0 && liq >= 5000);
    })
    .sort((a, b) => Number(b?.liquidity?.usd || 0) - Number(a?.liquidity?.usd || 0));

  const best = filtered[0];
  if (!best || !best.chainId) return null;

  return {
    chainId: best.chainId,
    dexId: best.dexId || 'DEX',
    priceUsd: Number(best.priceUsd),
    change24h: Number(best?.priceChange?.h24 || 0),
    liquidityUsd: Number(best?.liquidity?.usd || 0),
    volume24h: Number(best?.volume?.h24 || 0),
    tokenAddress: best?.baseToken?.address || '',
    pairUrl: best?.url || '',
    symbol: best?.baseToken?.symbol || '',
  };
}

async function generateAiInsight(
  token: StockTokenConfig,
  sol: ChainQuote | null,
  evm: ChainQuote | null,
  spreadPct: number | null
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return 'Live on-chain liquidity tracked. Compare spread and verify contract before swapping.';
  }

  const prompt = `You are a concise crypto RWA market radar. Give a sharp 2-line neutral market note (max 32 words total, no financial advice, no hashtags) for ${token.name} (${token.symbol}):
Solana price: ${sol ? `$${sol.priceUsd.toFixed(4)} (24h: ${sol.change24h}%, Liq: $${Math.round(sol.liquidityUsd)})` : 'N/A'}
EVM price: ${evm ? `${evm.chainId.toUpperCase()} $${evm.priceUsd.toFixed(4)} (24h: ${evm.change24h}%, Liq: $${Math.round(evm.liquidityUsd)})` : 'N/A'}
Cross-chain spread: ${spreadPct !== null ? `${spreadPct.toFixed(2)}%` : 'N/A'}`;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { thinkingConfig: { thinkingBudget: 0 }, maxOutputTokens: 200, temperature: 0.3 },
        }),
        signal: AbortSignal.timeout(5000),
      }
    );

    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return text || 'Cross-chain RWA liquidity active. Check spread & slippage before execution.';
  } catch {
    return 'Live DEX pricing active. Compare chain liquidity and slippage before swapping.';
  }
}

export async function getTokenSnapshot(token: StockTokenConfig): Promise<MarketSnapshot> {
  const cached = cache.get(token.command);
  if (cached && Date.now() - cached.updatedAt < CACHE_TTL_MS) {
    return cached;
  }

  const url = `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(token.searchQuery)}`;
  const res = await fetch(url, { next: { revalidate: 30 } });
  if (!res.ok) {
    throw new Error(`DexScreener HTTP ${res.status}`);
  }

  const json = (await res.json()) as { pairs?: DexPair[] };
  const pairs: DexPair[] = Array.isArray(json?.pairs) ? json.pairs : [];

  const solana = pickTopPair(pairs, ['solana']);
  const evm = pickTopPair(pairs, ['base', 'bsc', 'ethereum']);

  let spreadPct: number | null = null;
  let cheaperChain: string | null = null;

  if (solana && evm && solana.priceUsd > 0 && evm.priceUsd > 0) {
    const minP = Math.min(solana.priceUsd, evm.priceUsd);
    const maxP = Math.max(solana.priceUsd, evm.priceUsd);
    spreadPct = ((maxP - minP) / minP) * 100;
    cheaperChain = solana.priceUsd < evm.priceUsd ? 'Solana' : evm.chainId.toUpperCase();
  }

  const aiSummary = await generateAiInsight(token, solana, evm, spreadPct);

  const snapshot: MarketSnapshot = {
    solana,
    evm,
    spreadPct,
    cheaperChain,
    aiSummary,
    updatedAt: Date.now(),
  };

  cache.set(token.command, snapshot);
  return snapshot;
}
