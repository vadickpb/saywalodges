import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { isCronAuthorized } from "@/lib/cron-auth";
import { deliverOwnerDigests } from "@/lib/dal/owner-digest";
import { errorName, log, newRequestId } from "@/lib/log";

const ROUTE = "/api/cron/owner-digest";

async function handle(request: Request) {
  const requestId = newRequestId();
  const headers = { "Cache-Control": "no-store", "x-request-id": requestId };
  const startedAt = Date.now();
  if (!isCronAuthorized(request.headers.get("authorization"), env.CRON_SECRET)) {
    log("warn", "cron.owner_digest.unauthorized", { requestId, route: ROUTE, method: request.method, status: 401 });
    return new NextResponse(null, { status: 401, headers });
  }
  try {
    const summary = await deliverOwnerDigests();
    log("info", "cron.owner_digest.completed", { requestId, route: ROUTE, status: 200, count: summary.sent, durationMs: Date.now() - startedAt });
    return NextResponse.json({ summary }, { headers });
  } catch (error) {
    log("error", "cron.owner_digest.failed", { requestId, route: ROUTE, status: 500, errorName: errorName(error), durationMs: Date.now() - startedAt });
    return NextResponse.json({ error: "internal" }, { status: 500, headers });
  }
}

export const maxDuration = 60;
export const GET = handle;
export const POST = handle;
