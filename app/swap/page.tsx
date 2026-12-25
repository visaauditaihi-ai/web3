'use client';

import { Suspense, useEffect, useState } from 'react';
import Script from 'next/script';
import { useSearchParams } from 'next/navigation';
import { EVM_CHAINS } from '@/lib/tokens';

interface JupiterInstance {
  init: (config: Record<string, unknown>) => void;
}

interface EthereumProvider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

interface TelegramWebApp {
  ready: () => void;
  expand: () => void;
}

interface RouteSummary {
  amountInUsd?: string | number;
  amountOutUsd?: string | number;
  gasUsd?: string | number;
  [key: string]: unknown;
}

interface QuoteData {
  routeSummary?: RouteSummary;
}

interface BuildTxData {
  routerAddress: string;
  data: string;
  transactionValue?: string;
}

declare global {
  interface Window {
    Jupiter?: JupiterInstance;
    ethereum?: EthereumProvider;
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

type EvmChainKey = keyof typeof EVM_CHAINS;

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg) return msg;
  }
  return fallback;
}

function SwapAppInner() {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get('chain') === 'evm' ? 'evm' : 'solana';
  const rawEvmChain = searchParams.get('evmChain') || '';
  const initialEvmChain = (
    ['bsc', 'base', 'ethereum'].includes(rawEvmChain) ? rawEvmChain : 'base'
  ) as EvmChainKey;
  const initialToken = searchParams.get('token') || '';
  const initialSymbol = searchParams.get('symbol') || 'RWA Token';

  const [activeTab, setActiveTab] = useState<'solana' | 'evm'>(initialTab);
  const [jupScriptReady, setJupScriptReady] = useState(false);
  const [currentUrlNoProtocol, setCurrentUrlNoProtocol] = useState('');

  const [evmChain, setEvmChain] = useState<EvmChainKey>(initialEvmChain);
  const [tokenOut, setTokenOut] = useState<string>(/^0x[a-fA-F0-9]{40}$/.test(initialToken) ? initialToken : '');
  const [amountInNative, setAmountInNative] = useState<string>('0.01');
  const [walletAddress, setWalletAddress] = useState<string>('');
  const [quoteData, setQuoteData] = useState<QuoteData | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);

  const referralKey = (process.env.NEXT_PUBLIC_JUPITER_REFERRAL_KEY || '').trim();
  const evmFeeWallet = (process.env.NEXT_PUBLIC_EVM_FEE_WALLET || '').trim();

  useEffect(() => {
    setCurrentUrlNoProtocol(window.location.href.replace(/^https?:\/\//, ''));
    if (window.Telegram?.WebApp) {
      window.Telegram.WebApp.ready();
      window.Telegram.WebApp.expand();
    }
  }, []);

  useEffect(() => {
    if (activeTab !== 'solana' || !jupScriptReady || !window.Jupiter) return;

    const config: Record<string, unknown> = {
      displayMode: 'integrated',
      integratedTargetId: 'jupiter-terminal-container',
      endpoint: typeof window !== 'undefined' ? window.location.origin + '/api/solana-rpc' : 'https://solana-rpc.publicnode.com',
      formProps: {
        initialInputMint: 'So11111111111111111111111111111111111111112',
        initialOutputMint:
          initialToken && !initialToken.startsWith('0x')
            ? initialToken
            : 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      },
    };

    if (referralKey) {
      config.platformFeeAndAccounts = {
        referralAccount: referralKey,
        feeBps: 50,
      };
    }

    try {
      window.Jupiter.init(config);
    } catch {
      // Fallback link remains available below
    }
  }, [activeTab, jupScriptReady, initialToken, referralKey]);

  const connectMetaMask = async () => {
    if (!window.ethereum) {
      setStatusMsg('MetaMask browser extension not detected. Use "Open in MetaMask App" below on mobile.');
      return;
    }
    try {
      const accounts = (await window.ethereum.request({
        method: 'eth_requestAccounts',
      })) as string[];
      setWalletAddress(accounts[0] || '');
      setStatusMsg('Wallet connected.');
    } catch (e: unknown) {
      setStatusMsg(getErrorMessage(e, 'Wallet connection cancelled.'));
    }
  };

  const fetchEvmQuote = async () => {
    if (!tokenOut.startsWith('0x') || tokenOut.length !== 42) {
      setStatusMsg('Enter a valid 0x EVM token contract address.');
      return;
    }
    const parsed = Number(amountInNative);
    if (!parsed || parsed <= 0) {
      setStatusMsg('Enter a valid swap amount.');
      return;
    }

    setLoading(true);
    setStatusMsg('');
    setQuoteData(null);

    try {
      const microAmount = Math.round(parsed * 1_000_000);
      const weiAmount = (BigInt(microAmount) * BigInt('1000000000000')).toString();
      const chainCfg = EVM_CHAINS[evmChain];
      const res = await fetch('/api/evm-quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'quote',
          chain: evmChain,
          tokenIn: chainCfg.nativeAddress,
          tokenOut: tokenOut.trim(),
          amountIn: weiAmount,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; data?: QuoteData };
      if (!res.ok || !json.ok || !json.data) {
        setStatusMsg(json.error || 'Could not fetch quote.');
      } else {
        setQuoteData(json.data);
        setStatusMsg('Live quote ready (includes 0.5% routing fee).');
      }
    } catch {
      setStatusMsg('Network error fetching quote.');
    } finally {
      setLoading(false);
    }
  };

  const executeEvmSwap = async () => {
    if (!window.ethereum || !walletAddress) {
      await connectMetaMask();
      return;
    }
    if (!quoteData?.routeSummary) {
      setStatusMsg('Get a live quote first.');
      return;
    }

    setLoading(true);
    try {
      const targetChainHex = EVM_CHAINS[evmChain].chainIdHex;
      await window.ethereum.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: targetChainHex }],
      });

      const res = await fetch('/api/evm-quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'build',
          chain: evmChain,
          sender: walletAddress,
          routeSummary: quoteData.routeSummary,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; tx?: BuildTxData };
      if (!res.ok || !json.ok || !json.tx) {
        setStatusMsg(json.error || 'Failed to build transaction.');
        return;
      }

      const txHash = (await window.ethereum.request({
        method: 'eth_sendTransaction',
        params: [
          {
            from: walletAddress,
            to: json.tx.routerAddress,
            data: json.tx.data,
            value: '0x' + BigInt(json.tx.transactionValue || '0').toString(16),
          },
        ],
      })) as string;
      setStatusMsg(`✅ Swap submitted! Tx: ${txHash}`);
    } catch (e: unknown) {
      setStatusMsg(getErrorMessage(e, 'Swap cancelled or failed.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#07090f] text-slate-100 p-4 flex flex-col items-center">
      <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" />
      <Script
        src="https://plugin.jup.ag/plugin-v1.js"
        strategy="afterInteractive"
        onLoad={() => setJupScriptReady(true)}
      />

      <div className="w-full max-w-md space-y-4">
        <div className="rounded-2xl border border-cyan-500/30 bg-[#0d1220] p-4 shadow-[0_0_25px_rgba(6,182,212,0.12)]">
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-bold tracking-wide text-cyan-300">
              ⚡ StockRadar 1-Tap Swap
            </h1>
            <span className="text-xs px-2 py-1 rounded-full bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-500/40">
              {initialSymbol}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Non-custodial DEX routing across Solana, Base, BNB Chain & Ethereum.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 bg-[#0d1220] p-1.5 rounded-xl border border-slate-800">
          <button
            onClick={() => setActiveTab('solana')}
            className={`py-2.5 rounded-lg text-sm font-semibold transition ${
              activeTab === 'solana'
                ? 'bg-gradient-to-r from-purple-600 to-cyan-500 text-white shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            🟣 Solana (Jupiter)
          </button>
          <button
            onClick={() => setActiveTab('evm')}
            className={`py-2.5 rounded-lg text-sm font-semibold transition ${
              activeTab === 'evm'
                ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            🔷 EVM (Base/BNB/ETH)
          </button>
        </div>

        {activeTab === 'solana' && (
          <div className="rounded-2xl border border-purple-500/30 bg-[#0d1220] p-4 space-y-3">
            <div className="flex justify-between text-xs text-slate-400">
              <span>Router: Jupiter Aggregator</span>
              <span>Fee: {referralKey ? '0.5% Active' : 'Standard (0% App Fee)'}</span>
            </div>

            <div
              id="jupiter-terminal-container"
              className="min-h-[420px] rounded-xl overflow-hidden bg-[#07090f] border border-slate-800"
            />

            <a
              href={`https://jup.ag/swap/SOL-${
                initialToken && !initialToken.startsWith('0x') ? initialToken : 'USDC'
              }`}
              target="_blank"
              rel="noreferrer"
              className="block w-full text-center py-2.5 rounded-xl text-xs font-semibold border border-purple-500/40 text-purple-300 hover:bg-purple-500/10"
            >
              Mobile Wallet Issue? Open Direct on Jupiter ↗
            </a>
          </div>
        )}

        {activeTab === 'evm' && (
          <div className="rounded-2xl border border-cyan-500/30 bg-[#0d1220] p-4 space-y-3">
            <div className="flex justify-between items-center text-xs text-slate-400">
              <span>Router: KyberSwap Aggregator</span>
              <span className="text-emerald-400">
                {evmFeeWallet ? '0.5% Fee Active' : '0% Fee'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(['base', 'bsc', 'ethereum'] as EvmChainKey[]).map((key) => (
                <button
                  key={key}
                  onClick={() => {
                    setEvmChain(key);
                    setQuoteData(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-semibold border ${
                    evmChain === key
                      ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  {EVM_CHAINS[key].name}
                </button>
              ))}
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">
                Target Token Contract (0x...)
              </label>
              <input
                value={tokenOut}
                onChange={(e) => setTokenOut(e.target.value)}
                placeholder="0x... token contract address"
                className="w-full rounded-xl bg-[#07090f] border border-slate-700 px-3 py-2.5 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">
                Pay Amount ({EVM_CHAINS[evmChain].nativeSymbol})
              </label>
              <input
                type="number"
                step="0.005"
                value={amountInNative}
                onChange={(e) => setAmountInNative(e.target.value)}
                className="w-full rounded-xl bg-[#07090f] border border-slate-700 px-3 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            {quoteData?.routeSummary && (
              <div className="rounded-xl bg-[#07090f] border border-emerald-500/30 p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-400">Est. USD Input:</span>
                  <span className="text-white font-semibold">
                    ${Number(quoteData.routeSummary.amountInUsd || 0).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Est. USD Output:</span>
                  <span className="text-emerald-400 font-semibold">
                    ${Number(quoteData.routeSummary.amountOutUsd || 0).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Est. Gas:</span>
                  <span className="text-slate-300">
                    ${Number(quoteData.routeSummary.gasUsd || 0).toFixed(4)}
                  </span>
                </div>
              </div>
            )}

            <div className="space-y-2 pt-1">
              <button
                onClick={fetchEvmQuote}
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-cyan-500/40 text-cyan-200 text-sm font-semibold disabled:opacity-50"
              >
                {loading ? 'Fetching Live Route...' : '1. Get Live Quote'}
              </button>

              {!walletAddress ? (
                <button
                  onClick={connectMetaMask}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-bold"
                >
                  2. Connect MetaMask Wallet
                </button>
              ) : (
                <button
                  onClick={executeEvmSwap}
                  disabled={loading || !quoteData}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 text-slate-950 text-sm font-bold disabled:opacity-50"
                >
                  2. Execute 1-Tap Swap ({walletAddress.slice(0, 6)}...{walletAddress.slice(-4)})
                </button>
              )}

              {currentUrlNoProtocol && (
                <a
                  href={`https://metamask.app.link/dapp/${currentUrlNoProtocol}`}
                  target="_blank"
                  rel="noreferrer"
                  className="block w-full text-center py-2 rounded-xl text-xs border border-slate-700 text-slate-300 hover:border-cyan-500/40"
                >
                  On Mobile Telegram? Open in MetaMask App ↗
                </a>
              )}
            </div>

            {statusMsg && (
              <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2.5 break-all">
                {statusMsg}
              </p>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

export default function SwapPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#07090f] text-cyan-300 flex items-center justify-center text-sm">
          Loading StockRadar Swap Terminal...
        </div>
      }
    >
      <SwapAppInner />
    </Suspense>
  );
}
