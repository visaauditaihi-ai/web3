import Link from 'next/link';

export default function HomePage() {
  return (
    <main className="min-h-screen bg-[#07090f] text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl border border-cyan-500/30 bg-[#0d1220] p-6 text-center space-y-4 shadow-[0_0_30px_rgba(6,182,212,0.12)]">
        <h1 className="text-2xl font-bold text-cyan-300">📡 StockRadar AI</h1>
        <p className="text-sm text-slate-400">
          24/7 Multi-Chain Tokenized Stocks &amp; Pre-IPO Price Radar across Solana, Base, BNB Chain &amp; Ethereum.
        </p>
        <div className="space-y-2.5 pt-2">
          <Link
            href="/swap"
            className="block w-full py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-bold text-sm"
          >
            ⚡ Open 1-Tap Multi-Chain Swap
          </Link>
          <a
            href="https://t.me/StockRadar24AI_bot"
            target="_blank"
            rel="noreferrer"
            className="block w-full py-2.5 rounded-xl border border-fuchsia-500/40 text-fuchsia-300 font-semibold text-sm hover:bg-fuchsia-500/10"
          >
            🤖 Launch @StockRadar24AI_bot on Telegram
          </a>
        </div>
      </div>
    </main>
  );
}
