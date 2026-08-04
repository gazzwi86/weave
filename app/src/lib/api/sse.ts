/**
 * Server-sent events with keep-alive pings — the architecture doc mandates pings
 * because proxy idle timeouts are 60–240s. One helper so ingest progress and
 * interview turns stream the same way.
 */
import { isAiConfigError } from "@/lib/ai/complete";

export interface SseSender {
  send: (event: string, data: unknown) => void;
  close: () => void;
}

export function sseResponse(run: (sse: SseSender) => Promise<void>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      let open = true;
      const write = (chunk: string): void => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          open = false; // client went away mid-write; the finally below cleans up
        }
      };
      const ping = setInterval(() => {
        write(": ping\n\n");
      }, 15000);
      const sse: SseSender = {
        send: (event, data) => {
          write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        },
        close: () => {
          if (!open) return;
          open = false;
          clearInterval(ping);
          controller.close();
        },
      };
      run(sse)
        .catch((error: unknown) => {
          // The §7 degraded state (no key, budget spent, wrong tier, empty
          // reply) is recoverable by changing a workspace setting — every SSE
          // route reports it the same way, ask and interviews alike, so this
          // is the one place that decides, not each route's own catch block.
          sse.send("error", {
            message: error instanceof Error ? error.message : String(error),
            ...(isAiConfigError(error) ? { recoverable: true } : {}),
          });
        })
        .finally(() => {
          sse.close();
        });
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
