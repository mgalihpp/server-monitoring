import { NextResponse } from "next/server";
import {
  prismaAlertsDb,
  prismaDigestDb,
} from "@/features/alerts/lib/prisma-jobs";
import { runAlertsJob, runDigestJob } from "@/features/alerts/lib/run-jobs";
import { sendTelegramMessage } from "@/features/alerts/lib/telegram";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (
    !process.env.CRON_SECRET ||
    request.headers.get("x-cron-secret") !== process.env.CRON_SECRET
  ) {
    return NextResponse.json(
      { ok: false, error: "unauthorized" },
      { status: 401 },
    );
  }
  const botToken = process.env.TELEGRAM_BOT_TOKEN ?? "";
  const chatId = process.env.TELEGRAM_CHAT_ID ?? "";
  if (!botToken || !chatId) {
    return NextResponse.json(
      { ok: false, error: "TELEGRAM_* env missing" },
      { status: 500 },
    );
  }
  const send = (text: string) => sendTelegramMessage(botToken, chatId, text);
  const job = new URL(request.url).searchParams.get("job");
  try {
    if (job === "digest") {
      const result = await runDigestJob(
        prismaDigestDb(prisma),
        send,
        new Date(),
      );
      return NextResponse.json({ ok: true, ...result });
    }
    const result = await runAlertsJob(prismaAlertsDb(prisma), send, new Date());
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron]", error);
    return NextResponse.json(
      { ok: false, error: String(error) },
      { status: 500 },
    );
  }
}
