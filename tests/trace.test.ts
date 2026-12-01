// @vitest-environment node
// traceLine() (Module 6, Step 4): each commentator line goes to Langfuse.
// Langfuse is faked here, so these tests need no keys and no network.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { traceParent } from "@/lib/ai/langfuse";
import { liveCost, liveTokens, type LiveUsageCounts } from "@/lib/ai/pricing";
import { traceLine } from "@/lib/cast/trace";
import type { TracedLine } from "@/lib/live/report";

type Recorded = {
  name: string;
  attributes: Record<string, unknown>;
  options: {
    asType?: string;
    startTime?: Date;
    parentSpanContext?: { traceId: string };
  };
  /** The trace attributes (sessionId, traceName) set around it. */
  trace: Record<string, unknown>;
  endTime?: Date;
};

// The fake Langfuse SDK: it records each observation, with the trace
// attributes that propagateAttributes() set around it, and sends nothing.
const fake = vi.hoisted(() => ({
  observations: [] as Recorded[],
  attributes: {} as Record<string, unknown>,
}));
vi.mock("@langfuse/tracing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@langfuse/tracing")>()),
  propagateAttributes: (params: Record<string, unknown>, fn: () => unknown) => {
    const before = fake.attributes;
    fake.attributes = { ...before, ...params };
    try {
      return fn();
    } finally {
      fake.attributes = before;
    }
  },
  startObservation: (
    name: string,
    attributes: Record<string, unknown>,
    options: Recorded["options"],
  ) => {
    const recorded: Recorded = {
      name,
      attributes,
      options,
      trace: { ...fake.attributes },
    };
    fake.observations.push(recorded);
    return {
      end: (time?: Date) => {
        recorded.endTime = time;
      },
    };
  },
}));

/** What the Live API sends after a line: 900 tokens in, 240 + 10 out. */
const usage: LiveUsageCounts = {
  promptTokenCount: 900,
  responseTokenCount: 240,
  thoughtsTokenCount: 10,
  promptTokensDetails: [
    { modality: "TEXT", tokenCount: 600 },
    { modality: "AUDIO", tokenCount: 300 },
  ],
  responseTokensDetails: [{ modality: "AUDIO", tokenCount: 240 }],
};

/** One line, the way recordUsage() hands it to traceLine(). */
function tracedLine(
  broadcastId: string,
  line: number,
  more: Partial<TracedLine> = {},
): TracedLine {
  return {
    broadcastId,
    gameId: "r01-s01",
    line,
    kind: line === 1 ? "pregame" : "play",
    energy: line === 1 ? "EXCITED" : "CALM",
    update: `[CALM, low and tense] Bot 4 and Bot 1, line ${line}.`,
    transcript: "Bot four keeps the lead, chat.",
    usage,
    sentAt: "2026-12-01T22:22:00.000Z",
    firstAudioAt: "2026-12-01T22:22:00.800Z",
    endedAt: "2026-12-01T22:22:07.500Z",
    latencyMs: 800,
    audioSeconds: 6.2,
    model: "gemini-3.8-live",
    voice: "Puck",
    persona: "Squared",
    tokens: liveTokens(usage),
    cost: liveCost(usage),
    ...more,
  };
}

const keys = () => {
  vi.stubEnv("LANGFUSE_PUBLIC_KEY", "pk-lf-test");
  vi.stubEnv("LANGFUSE_SECRET_KEY", "sk-lf-test");
};

beforeEach(() => {
  fake.observations = [];
  fake.attributes = {};
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("traceLine", () => {
  it("sends nothing without both Langfuse keys", async () => {
    vi.stubEnv("LANGFUSE_PUBLIC_KEY", "");
    vi.stubEnv("LANGFUSE_SECRET_KEY", "");
    await traceLine(tracedLine("b-1", 1));
    vi.stubEnv("LANGFUSE_PUBLIC_KEY", "pk-lf-test");
    await traceLine(tracedLine("b-1", 2));
    expect(fake.observations).toHaveLength(0);
  });

  it("sends each line as a commentary-line generation with the model, what was said, the tokens, the cost and the metadata", async () => {
    keys();
    const line = tracedLine("b-1", 2);
    await traceLine(line);
    expect(fake.observations).toHaveLength(1);
    const [generation] = fake.observations;
    expect(generation.name).toBe("commentary-line");
    expect(generation.options.asType).toBe("generation");
    expect(generation.attributes).toMatchObject({
      model: "gemini-3.8-live",
      input: line.update,
      output: line.transcript,
      usageDetails: { input: 900, output: 250, total: 1150 },
      costDetails: line.cost,
      metadata: {
        gameId: "r01-s01",
        line: 2,
        energy: "CALM",
        persona: "Squared",
        voice: "Puck",
        latencyMs: 800,
        audioSeconds: 6.2,
      },
    });
    expect(line.cost.total, "a real cost in dollars").toBeGreaterThan(0);
  });

  it("starts when the update was sent, marks the first audio (the latency) and ends when the line ended", async () => {
    keys();
    await traceLine(tracedLine("b-1", 3));
    const [generation] = fake.observations;
    const start = generation.options.startTime!;
    const firstAudio = generation.attributes.completionStartTime as Date;
    expect(start).toEqual(new Date("2026-12-01T22:22:00.000Z"));
    expect(firstAudio.getTime() - start.getTime(), "latency").toBe(800);
    expect(generation.endTime).toEqual(new Date("2026-12-01T22:22:07.500Z"));
  });

  it("leaves out the first-audio time when no audio came", async () => {
    keys();
    await traceLine(
      tracedLine("b-1", 4, { firstAudioAt: null, latencyMs: null }),
    );
    const [generation] = fake.observations;
    expect(generation.attributes).not.toHaveProperty("completionStartTime");
    expect(generation.endTime).toEqual(new Date("2026-12-01T22:22:07.500Z"));
  });

  it("puts every line of a broadcast in one trace named broadcast, with the broadcast id as its session id", async () => {
    keys();
    await traceLine(tracedLine("b-1", 1));
    await traceLine(tracedLine("b-1", 2));
    await traceLine(tracedLine("b-2", 1));
    const [first, second, other] = fake.observations;
    const traceOf = (g: Recorded) => g.options.parentSpanContext?.traceId;
    expect(traceOf(first)).toBe((await traceParent("b-1")).traceId);
    expect(traceOf(second), "same broadcast, same trace").toBe(traceOf(first));
    expect(traceOf(other), "a new broadcast, a new trace").not.toBe(
      traceOf(first),
    );
    expect(first.trace).toEqual({ sessionId: "b-1", traceName: "broadcast" });
    expect(other.trace).toEqual({ sessionId: "b-2", traceName: "broadcast" });
  });
});
