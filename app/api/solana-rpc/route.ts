import { NextRequest, NextResponse } from 'next/server';


const UPSTREAM_RPCS = [
  'https://solana-rpc.publicnode.com',
  'https://solana.drpc.org',
  'https://api.mainnet-beta.solana.com',
];

export async function POST(req: NextRequest) {
  try {
    const body = await req.text();
    for (const rpcUrl of UPSTREAM_RPCS) {
      try {
        const upstream = await fetch(rpcUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body,
          cache: 'no-store',
          signal: AbortSignal.timeout(8000),
        });
        if (upstream.ok) {
          const text = await upstream.text();
          if (!text.includes('"code":429') && !text.includes('"code":-32005')) {
            return new NextResponse(text, {
              status: 200,
              headers: {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store',
              },
            });
          }
        }
      } catch {
        // Try next upstream RPC
      }
    }
    return NextResponse.json(
      { jsonrpc: '2.0', error: { code: -32000, message: 'Solana RPC unavailable' }, id: null },
      { status: 502 }
    );
  } catch {
    return NextResponse.json(
      { jsonrpc: '2.0', error: { code: -32700, message: 'Invalid JSON-RPC request' }, id: null },
      { status: 400 }
    );
  }
}
