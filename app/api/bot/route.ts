import { NextRequest, NextResponse } from 'next/server';
import { Bot, Context, InlineKeyboard, webhookCallback } from 'grammy';
import { STOCK_TOKENS, StockTokenConfig } from '@/lib/tokens';
import { getTokenSnapshot } from '@/lib/market';

export const maxDuration = 25;

let cachedHandler: ((req: Request) => Promise<Response>) | null = null;

function formatUsd(val: number): string {
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return `$${val.toFixed(0)}`;
}

function formatPrice(price: number): string {
  if (price >= 1) return `$${price.toFixed(2)}`;
  if (price >= 0.01) return `$${price.toFixed(4)}`;
  return `$${price.toFixed(6)}`;
}

function buildSwapUrl(params: {
  chain: 'solana' | 'evm';
  evmChain?: string;
  tokenAddress?: string;
  symbol?: string;
}): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://example.com').replace(/\/$/, '');
  const qs = new URLSearchParams();
  qs.set('chain', params.chain);
  if (params.evmChain) qs.set('evmChain', params.evmChain);
  if (params.tokenAddress) qs.set('token', params.tokenAddress);
  if (params.symbol) qs.set('symbol', params.symbol);
  return `${base}/swap?${qs.toString()}`;
}

function getWebhookHandler() {
  if (cachedHandler) return cachedHandler;

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    throw new Error('TELEGRAM_BOT_TOKEN is missing in environment variables');
  }

  const bot = new Bot(token);
  bot.api.config.use(async (prev, method, payload, signal) => {
    const res = await prev(method, payload, signal);
    if (!res.ok && 'description' in res && typeof res.description === 'string' && res.description.includes("can't parse entities") && payload && typeof payload === 'object' && 'parse_mode' in payload) {
      const clean = { ...(payload as unknown as Record<string, unknown>) };
      delete clean.parse_mode;
      return prev(method, clean as unknown as typeof payload, signal);
    }
    return res;
  });

  const notifyAdmin = async (contextLabel: string, err: unknown) => {
    const adminId = process.env.ADMIN_TELEGRAM_ID;
    if (!adminId) return;
    try {
      const msg = err instanceof Error ? err.message : String(err);
      await bot.api.sendMessage(
        adminId,
        `🚨 StockRadar Bot Alert\nContext: ${contextLabel}\nError: ${msg}`
      );
    } catch {
      // Ignore secondary alert failure
    }
  };

  bot.command('start', async (ctx) => {
    const swapUrl = buildSwapUrl({ chain: 'solana', symbol: 'NVDA' });
    const kb = new InlineKeyboard().webApp('⚡ Open 1-Tap Multi-Chain Swap', swapUrl);

    await ctx.reply(
      `📡 *StockRadar AI — 24/7 Multi-Chain RWA Radar*\n\n` +
        `Track live cross-chain prices & spreads across *Solana, Base, BNB & Ethereum* directly inside Telegram.\n\n` +
        `*Available Commands:*\n` +
        `• /nvda — NVIDIA live price & spread\n` +
        `• /tsla — Tesla live price & spread\n` +
        `• /aapl — Apple live price & spread\n` +
        `• /googl — Google live price & spread\n` +
        `• /openai — OpenAI Pre-IPO tracker\n` +
        `• /spacex — SpaceX Pre-IPO tracker\n` +
        `• /swap — Launch Dual-Chain Swap Mini App\n\n` +
        `Add @StockRadar24AI\\_bot to any crypto group (no admin rights needed).`,
      { parse_mode: 'Markdown', reply_markup: kb }
    );
  });

  bot.command('swap', async (ctx) => {
    const solUrl = buildSwapUrl({ chain: 'solana', symbol: 'NVDA' });
    const evmUrl = buildSwapUrl({ chain: 'evm', evmChain: 'base', symbol: 'NVDA' });

    const kb = new InlineKeyboard()
      .webApp('⚡ Swap on Solana', solUrl)
      .row()
      .webApp('🔷 Swap on EVM (Base / BNB / ETH)', evmUrl);

    await ctx.reply(
      `⚡ *1-Tap Multi-Chain Swap Terminal*\nChoose your network below to launch the swap app:`,
      { parse_mode: 'Markdown', reply_markup: kb }
    );
  });

  const handleStockCommand = async (ctx: Context, cfg: StockTokenConfig) => {
    try {
      const snap = await getTokenSnapshot(cfg);

      const lines: string[] = [
        `📊 *${cfg.name}*`,
        `🏷️ _${cfg.category}_`,
        ``,
      ];

      if (snap.solana) {
        const arrow = snap.solana.change24h >= 0 ? '🟢' : '🔴';
        lines.push(
          `🟣 *Solana (${snap.solana.symbol}):* \`${formatPrice(snap.solana.priceUsd)}\` ${arrow} ${snap.solana.change24h.toFixed(2)}%`
        );
        lines.push(
          `   Liq: ${formatUsd(snap.solana.liquidityUsd)} | 24h Vol: ${formatUsd(snap.solana.volume24h)}`
        );
      } else {
        lines.push(`🟣 *Solana:* _No high-liquidity pool ($5K+) found right now_`);
      }

      if (snap.evm) {
        const arrow = snap.evm.change24h >= 0 ? '🟢' : '🔴';
        lines.push(
          `🔷 *${snap.evm.chainId.toUpperCase()} (${snap.evm.symbol}):* \`${formatPrice(snap.evm.priceUsd)}\` ${arrow} ${snap.evm.change24h.toFixed(2)}%`
        );
        lines.push(
          `   Liq: ${formatUsd(snap.evm.liquidityUsd)} | 24h Vol: ${formatUsd(snap.evm.volume24h)}`
        );
      } else {
        lines.push(`🔷 *EVM (Base/BNB/ETH):* _No high-liquidity pool ($5K+) found right now_`);
      }

      if (snap.spreadPct !== null && snap.cheaperChain) {
        lines.push(
          ``,
          `⚖️ *Cross-Chain Spread:* \`${snap.spreadPct.toFixed(2)}%\` _(Cheaper on ${snap.cheaperChain})_`
        );
      }

      lines.push(``, `🤖 *AI Radar:* ${snap.aiSummary}`);
      lines.push(``, `_Info only, not financial advice. Always verify token contract before swapping._`);

      const kb = new InlineKeyboard();
      if (snap.solana?.tokenAddress) {
        kb.webApp(
          `⚡ Swap ${cfg.symbol} (Solana)`,
          buildSwapUrl({
            chain: 'solana',
            tokenAddress: cfg.solanaMint || snap.solana.tokenAddress,
            symbol: cfg.symbol,
          })
        );
      }
      if (snap.evm?.tokenAddress) {
        kb.row().webApp(
          `🔷 Swap ${cfg.symbol} (${snap.evm.chainId.toUpperCase()})`,
          buildSwapUrl({
            chain: 'evm',
            evmChain: cfg.evmChain || snap.evm.chainId,
            tokenAddress: cfg.evmAddress || snap.evm.tokenAddress,
            symbol: cfg.symbol,
          })
        );
      }
      if (!snap.solana && !snap.evm) {
        kb.webApp('⚡ Open Multi-Chain Swap', buildSwapUrl({ chain: 'solana', symbol: cfg.symbol }));
      }

      await ctx.reply(lines.join('\n'), {
        parse_mode: 'Markdown',
        reply_markup: kb,
      });
    } catch (err) {
      await notifyAdmin(`/${cfg.command}`, err);
      await ctx.reply(`⚠️ Live price fetch failed for /${cfg.command}. Please try again in 30 seconds.`);
    }
  };

  Object.values(STOCK_TOKENS).forEach((cfg) => {
    bot.command(cfg.command, (ctx) => handleStockCommand(ctx, cfg));
  });

  /* GROUP_WEBAPP_FIX */
bot.api.config.use((prev, method, payload, signal) => {
  if ((method === 'sendMessage' || method === 'editMessageText' || method === 'editMessageReplyMarkup') && payload && typeof payload === 'object') {
    const p = payload as unknown as Record<string, unknown>;
    const chatId = Number(p.chat_id);
    const isGroupOrChannel = (!Number.isNaN(chatId) && chatId < 0) || (typeof p.chat_id === 'string' && p.chat_id.startsWith('@'));
    const markup = p.reply_markup as { inline_keyboard?: Array<Array<Record<string, unknown>>> } | undefined;
    if (isGroupOrChannel && Array.isArray(markup?.inline_keyboard)) {
      p.reply_markup = {
        inline_keyboard: markup.inline_keyboard.map((row) =>
          row.map((btn) => {
            if (btn && typeof btn === 'object' && 'web_app' in btn) {
              const { web_app, ...rest } = btn as { web_app?: { url?: string }; [k: string]: unknown };
              if (web_app?.url) return { ...rest, url: web_app.url };
            }
            return btn;
          })
        ),
      };
    }
  }
  return prev(method, payload, signal);
});

bot.catch((err) => {
    void notifyAdmin('bot.catch', err.error);
  });

  cachedHandler = webhookCallback(bot, 'std/http');
  return cachedHandler;
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    bot: 'StockRadar24AI_bot',
    status: 'Webhook endpoint ready',
  });
}

export async function POST(req: NextRequest) {
  try {
    const handler = getWebhookHandler();
    return await handler(req);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
