// @vitest-environment node
// The commentator's persona and voice (Module 6, Step 3). The student writes
// the persona; these checks make sure it is filled in and reaches Google.
import { describe, expect, it } from "vitest";
import { COMMENTATOR_PERSONA, VOICE } from "@/lib/cast/persona";
import { liveConfig, VOICES } from "@/lib/live/config";
import { personaName } from "@/lib/live/report";

const words = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

describe("persona and voice", () => {
  it("the persona is written: 'You are' and a name, at least 3 sentences, no TODO", () => {
    expect(COMMENTATOR_PERSONA).not.toMatch(/TODO/i);
    expect(COMMENTATOR_PERSONA.startsWith("You are ")).toBe(true);
    expect(
      personaName(COMMENTATOR_PERSONA),
      "Langfuse shows this name",
    ).not.toBe("Unnamed");
    const sentences = COMMENTATOR_PERSONA.split(/[.!?]+(?:\s|$)/).filter(
      (sentence) => words(sentence) >= 3,
    );
    expect(sentences.length).toBeGreaterThanOrEqual(3);
  });

  it("VOICE is one of Gemini's voices, and the live settings use it after the persona", () => {
    expect(VOICES as readonly string[]).toContain(VOICE);
    const config = liveConfig(COMMENTATOR_PERSONA, VOICE);
    expect(JSON.stringify(config.speechConfig)).toContain(
      `"voiceName":"${VOICE}"`,
    );
    expect(
      String(config.systemInstruction).startsWith(COMMENTATOR_PERSONA),
    ).toBe(true);
  });
});
