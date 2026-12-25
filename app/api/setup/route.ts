import { NextRequest, NextResponse } from 'next/server';

export async function GET(req: NextRequest) {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim().replace(/^bot/i, '');
  const rawUrl = (process.env.NEXT_PUBLIC_APP_URL || '').trim().replace(/\/$/, '');
  const appUrl = rawUrl
    ? rawUrl.startsWith('http')
      ? rawUrl
      : `https://${rawUrl}`
    : req.nextUrl.origin;

  if (!token) {
    return NextResponse.json(
      { ok: false, error: 'Vercel project mein TELEGRAM_BOT_TOKEN linked nahi hai' },
      { status: 500 }
    );
  }

  const webhookUrl = `${appUrl}/api/bot`;
  const res = await fetch(
    `https://api.telegram.org/bot${token}/setWebhook?url=${encodeURIComponent(webhookUrl)}`
  );
  const data: unknown = await res.json();
  return NextResponse.json({ webhookUrl, telegramResponse: data });
}
