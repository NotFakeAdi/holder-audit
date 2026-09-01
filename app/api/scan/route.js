// Streaming scan endpoint.
//
// A scan takes 30-90 seconds, far longer than a request should sit silent.
// Rather than a job table and a polling loop, this streams newline-delimited
// JSON: progress events as they happen, then one final result event. No server
// state, so it behaves the same on one node or twenty.

import { runScan } from "@/lib/scan";
import { clientIp, rateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export async function POST(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Malformed request." }, { status: 400 });
  }

  const mint = (body?.mint ?? "").trim();
  if (!BASE58.test(mint)) {
    return Response.json(
      { error: "That does not look like a Solana mint address." },
      { status: 400 }
    );
  }
  if (!process.env.HELIUS_API_KEY) {
    // Deployed, ".env.local" is not the answer and sends people looking in the
    // wrong place: the file is gitignored and never reaches the host.
    return Response.json(
      {
        error: process.env.VERCEL
          ? "HELIUS_API_KEY is not set on this deployment. Add it under Settings, Environment Variables, then redeploy — existing deployments do not pick up new variables."
          : "HELIUS_API_KEY is not set. Add it to .env.local and restart.",
      },
      { status: 500 }
    );
  }

  // After validation so a malformed request costs the caller nothing, but before
  // runScan so a rejected caller never spends a Helius call.
  const retryAfter = rateLimit(clientIp(req));
  if (retryAfter !== null) {
    return Response.json(
      { error: `Too many scans from this address. Try again in ${Math.ceil(retryAfter / 60)} minutes.` },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    );
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj) => {
        try {
          controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
        } catch {
          // client went away mid-scan
        }
      };

      try {
        const result = await runScan(mint, body?.params ?? {}, (p) =>
          send({ type: "progress", ...p })
        );
        send({ type: "result", result });
      } catch (err) {
        console.error("scan failed:", err);
        send({ type: "error", error: err.message ?? "Scan failed." });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
