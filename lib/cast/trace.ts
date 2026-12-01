// Module 6, Step 4: send each commentator line to Langfuse, so you can see
// what the commentator costs. The app calls traceLine() on the server after
// every line, with its tokens, cost and timing in `line`, and sends (flushes)
// to Langfuse after it.
//
// The rules are in specs/module-6/spec.md, section 3. In Langfuse words:
// - a trace is one broadcast (one game watched, pre-game to wrap-up),
// - a generation is one model call in it: here, one commentator line,
// - a session groups traces: each broadcast has its own session id.
import { propagateAttributes, startObservation } from "@langfuse/tracing";
import { isLangfuseConfigured, traceParent } from "@/lib/ai/langfuse";
import type { TracedLine } from "@/lib/live/report";

/**
 * Sends one commentator line to Langfuse as a "commentary-line" generation,
 * in the trace of its broadcast. Without the Langfuse keys it sends nothing.
 * It does not flush: recordUsage() does that after the reply.
 */
export async function traceLine(line: TracedLine): Promise<void> {
  if (!isLangfuseConfigured()) return;

  // The same id gives the same trace, so every line of a broadcast lands in
  // one trace, even though each line comes in its own request.
  const parentSpanContext = await traceParent(line.broadcastId);

  propagateAttributes(
    { sessionId: line.broadcastId, traceName: "broadcast" },
    () => {
      const generation = startObservation(
        "commentary-line",
        {
          model: line.model,
          input: line.update, // what the commentator was told
          output: line.transcript, // what it said
          // The first audio: Langfuse shows the time from the start to it
          // as the latency.
          ...(line.firstAudioAt !== null && {
            completionStartTime: new Date(line.firstAudioAt),
          }),
          usageDetails: line.tokens,
          // Langfuse does not know this model's price, so we send the cost.
          costDetails: line.cost,
          metadata: {
            gameId: line.gameId,
            line: line.line,
            energy: line.energy,
            persona: line.persona,
            voice: line.voice,
            latencyMs: line.latencyMs,
            audioSeconds: line.audioSeconds,
          },
        },
        {
          asType: "generation",
          startTime: new Date(line.sentAt),
          parentSpanContext,
        },
      );
      generation.end(new Date(line.endedAt));
    },
  );
}
