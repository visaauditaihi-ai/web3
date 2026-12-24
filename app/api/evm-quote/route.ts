import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const ALLOWED_CHAINS = new Set(['bsc', 'base', 'ethereum']);

interface EvmQuoteRequest {
  action?: 'quote' | 'build';
  chain?: string;
  tokenIn?: string;
  tokenOut?: string;
  amountIn?: string;
  sender?: string;
  routeSummary?: Record<string, unknown>;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as EvmQuoteRequest;
    const { action, chain, tokenIn, tokenOut, amountIn, sender, routeSummary } = body;

    if (!chain || !ALLOWED_CHAINS.has(chain)) {
      return NextResponse.json({ error: 'Unsupported EVM chain' }, { status: 400 });
    }

    const feeWallet = (process.env.NEXT_PUBLIC_EVM_FEE_WALLET || '').trim();
    const clientId = 'stockradar24ai';

    if (action === 'quote') {
      if (!tokenIn || !tokenOut || !amountIn) {
        return NextResponse.json({ error: 'Missing quote parameters' }, { status: 400 });
      }

      const qs = new URLSearchParams({
        tokenIn,
        tokenOut,
        amountIn,
      });

      if (feeWallet.startsWith('0x') && feeWallet.length === 42) {
        qs.set('feeAmount', '50');
        qs.set('feeReceiver', feeWallet);
        qs.set('isInBps', 'true');
        qs.set('chargeFeeBy', 'currency_in');
      }

      const res = await fetch(
        `https://aggregator-api.kyberswap.com/${chain}/api/v1/routes?${qs.toString()}`,
        { headers: { 'x-client-id': clientId } }
      );
      const data = (await res.json()) as { code?: number; message?: string; data?: unknown };
      if (!res.ok || data.code !== 0) {
        return NextResponse.json(
          { error: data?.message || 'No swap route found for this token/amount' },
          { status: 400 }
        );
      }
      return NextResponse.json({ ok: true, data: data.data });
    }

    if (action === 'build') {
      const res = await fetch(
        `https://aggregator-api.kyberswap.com/${chain}/api/v1/route/build`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-client-id': clientId,
          },
          body: JSON.stringify({
            routeSummary,
            sender,
            recipient: sender,
            slippageTolerance: 100,
            source: clientId,
          }),
        }
      );
      const data = (await res.json()) as { code?: number; message?: string; data?: unknown };
      if (!res.ok || data.code !== 0) {
        return NextResponse.json(
          { error: data?.message || 'Failed to build swap transaction' },
          { status: 400 }
        );
      }
      return NextResponse.json({ ok: true, tx: data.data });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Swap API error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
