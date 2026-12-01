// @vitest-environment node
// describeUpdate() (Module 6, Step 2): what the live commentator is told
// after each line. Plain code, so these tests need no key and no network.
import { describe, expect, it } from "vitest";
import { SQUARES } from "@/lib/cast/board";
import { describeUpdate } from "@/lib/cast/describe";
import {
  ENERGY_TAGS,
  type LiveState,
  type LiveUpdate,
  postgameUpdate,
  pregameUpdate,
  stateAt,
  summarizeSince,
} from "@/lib/cast/events";
import { listGames, loadGame } from "@/lib/cast/game";
import type { Game } from "@/lib/cast/types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const words = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;
/** The text after the energy tag. */
const body = (text: string) => text.replace(/^\[[^\]]*\]\s*/, "");
/** The first three words after the tag: two lines in a row must differ here. */
const opening = (text: string) => body(text).split(/\s+/).slice(0, 3).join(" ");
/** `name` as a whole name: "Bot 1" is not found inside "Bot 10". */
const hasName = (text: string, name: string) =>
  new RegExp(
    `(^|\\W)${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\w)`,
  ).test(text);
const SAYS_RESULT = /\bwins?\b|\bwon\b|\bfinal\b|\bbeats?\b/i;

/**
 * A made-up game from [red, blue] squares per turn. Red paints from the left
 * and blue from the right, so no square switches sides unless a test says so.
 */
function makeGame(scores: [number, number][], more: Partial<Game> = {}): Game {
  return {
    id: "test",
    red: "Ada",
    blue: "Bo",
    result: { winner: null, reason: null, territory: null },
    turns: scores.map(([red, blue], turn) => ({
      turn,
      red,
      blue,
      board:
        "R".repeat(red) + ".".repeat(SQUARES - red - blue) + "B".repeat(blue),
    })),
    sample: false,
    ...more,
  };
}

/**
 * 400 turns: level until turn 100, then Ada surges ahead (turns 100 to 119),
 * a quiet stretch, then Bo storms back (turns 300 to 329) and wins.
 */
function storyGame(): Game {
  let red = 5;
  let blue = 5;
  const scores: [number, number][] = [];
  for (let turn = 0; turn < 400; turn++) {
    if (turn > 0) {
      red += turn >= 100 && turn < 120 ? 3 : 1;
      blue += turn >= 300 && turn < 330 ? 3 : 1;
    }
    scores.push([red, blue]);
  }
  return makeGame(scores, {
    result: { winner: "blue", reason: "territory", territory: { red, blue } },
    stakes: {
      red: { rank: 2, points: 28, w: 9, d: 1, l: 3 },
      blue: { rank: 5, points: 19, w: 6, d: 1, l: 6 },
    },
  });
}

/** Describes one update and checks the rules that every update keeps. */
function check(
  update: LiveUpdate,
  state: LiveState,
  label = `${update.kind} line ${update.line}`,
): string {
  const text = describeUpdate(update, state);
  const tag = ENERGY_TAGS[update.energy];
  expect(text.startsWith(`${tag} `), `${label}: starts with ${tag}`).toBe(true);
  expect(words(text), `${label}: at most 60 words`).toBeLessThanOrEqual(60);
  expect(body(text), `${label}: no other brackets, no JSON`).not.toMatch(
    /[[\]{}]/,
  );
  expect(hasName(text, state.red), `${label}: names ${state.red}`).toBe(true);
  expect(hasName(text, state.blue), `${label}: names ${state.blue}`).toBe(true);
  if (update.showScore) {
    expect(text, `${label}: red's score`).toContain(String(state.score.red));
    expect(text, `${label}: blue's score`).toContain(String(state.score.blue));
  }
  if (update.swing)
    expect(text, `${label}: the swing's number`).toContain(
      String(update.swing.amount),
    );
  if (update.kind !== "final" && update.kind !== "postgame")
    expect(text, `${label}: says no result`).not.toMatch(SAYS_RESULT);
  return text;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("describeUpdate", () => {
  it("the pre-game show gives both players with their rank, record and points, and no score", () => {
    const game = storyGame();
    const text = check(pregameUpdate(game), stateAt(game, 0));
    expect(text.startsWith(ENERGY_TAGS.EXCITED)).toBe(true);
    for (const fact of ["No. 2", "9-1-3", "28 points"])
      expect(text).toContain(fact);
    for (const fact of ["No. 5", "6-1-6", "19 points"])
      expect(text).toContain(fact);
  });

  it("the pre-game show still names both players when their records are unknown", () => {
    const game = { ...storyGame(), stakes: { red: null, blue: null } };
    const text = check(pregameUpdate(game), stateAt(game, 0));
    expect(text).not.toMatch(/No\. \d/);
  });

  it("the start says the game is on, with the score", () => {
    const game = storyGame();
    const update = summarizeSince(game, 0, 0, 2);
    expect(update).toMatchObject({ kind: "start", showScore: true });
    expect(body(check(update, stateAt(game, 0)))).toMatch(
      /they're off|game is on/,
    );
  });

  it("a lead change with a fast swing says who leads now and gives the swing's number", () => {
    const game = storyGame();
    const update = summarizeSince(game, 99, 125, 4);
    expect(update.leadChanges.map((c) => c.side)).toEqual(["red"]);
    expect(update.swing).toMatchObject({ side: "red" });
    const text = check(update, stateAt(game, 125));
    expect(body(text)).toMatch(/lead|ahead|in front/);
  });

  it("a comeback says how far behind the new leader was", () => {
    const game = storyGame();
    const update = summarizeSince(game, 290, 340, 6);
    expect(update.comeback).toMatchObject({ side: "blue" });
    const text = check(update, stateAt(game, 340));
    expect(text).toContain(`${update.comeback!.behind}`);
  });

  it("a comeback that is lost again in the same stretch says who leads now", () => {
    // Ada leads by 20, Bo comes back to lead, then Ada takes it back.
    let red = 5;
    let blue = 5;
    const scores: [number, number][] = [];
    for (let t = 0; t < 120; t++) {
      if (t > 10 && t <= 30)
        red += 2; // Ada pulls 20 ahead
      else if (t > 73 && t <= 85)
        red += 3; // Ada takes it back
      else if (t > 0) red += 1;
      if (t > 60 && t <= 73)
        blue += 3; // Bo comes back and leads
      else if (t > 0) blue += 1;
      scores.push([red, blue]);
    }
    const game = makeGame(scores);
    const update = summarizeSince(game, 60, 85, 5);
    expect(update.comeback).toMatchObject({ side: "blue" });
    expect(update.leadChanges.at(-1)?.side).toBe("red");
    const text = check(update, stateAt(game, 85));
    expect(text).toContain(`${update.comeback!.behind}`);
    expect(body(text)).toMatch(/Ada (leads again|took the lead back)/);
  });

  it("calls bombs that went off and squares that switched sides", () => {
    const game = storyGame();
    const edit = (i: number, change: (board: string[]) => void) => {
      const board = game.turns[i].board.split("");
      change(board);
      game.turns[i].board = board.join("");
    };
    edit(150, (b) => {
      b[600] = "*";
      b[601] = "*";
      b[602] = "*";
    });
    edit(160, (b) => {
      b[602] = "*"; // two of the three bombs went off
      b[0] = "B"; // and a red square turned blue
    });
    const update = summarizeSince(game, 150, 160, 4);
    expect(update).toMatchObject({ bombs: 2, flipped: 1 });
    const text = check(update, stateAt(game, 160));
    expect(body(text)).toMatch(/2 bombs go off/);
    expect(body(text)).toMatch(/1 square switches sides/);
  });

  it("one square blinking back and forth is not news", () => {
    const game = makeGame(Array.from({ length: 200 }, () => [100, 100]));
    game.turns.forEach((t, i) => {
      t.board =
        t.board.slice(0, 500) + (i % 2 ? "R" : "B") + t.board.slice(501);
    });
    const update = summarizeSince(game, 100, 155, 4);
    expect(update.flipped).toBe(1);
    expect(body(check(update, stateAt(game, 155)))).not.toMatch(
      /switch(es)? sides/,
    );
  });

  it("says neck and neck when the new leader is a square or two behind again", () => {
    // Ada gets 3 ahead at turn 13 and takes the lead; then Bo closes to 2
    // ahead, which is not enough to take the lead back.
    const scores: [number, number][] = [];
    let red = 5;
    let blue = 5;
    for (let t = 0; t < 40; t++) {
      if (t > 0) {
        red += t > 10 && t <= 13 ? 2 : 1;
        blue += t > 13 && t <= 18 ? 2 : 1;
      }
      scores.push([red, blue]);
    }
    const game = makeGame(scores);
    const update = summarizeSince(game, 5, 18, 4);
    expect(update.leadChanges.map((c) => c.side)).toEqual(["red"]);
    const state = stateAt(game, 18);
    expect(state.score.blue - state.score.red).toBe(2);
    expect(body(check(update, state))).toMatch(/neck and neck/);
  });

  it("in a quiet stretch it tells a story from the game so far, like a side that stalled", () => {
    // Ada keeps painting; Bo stops growing at turn 30.
    const game = makeGame(
      Array.from({ length: 300 }, (_, t) => [5 + t, 5 + Math.min(t, 30)]),
    );
    const state = stateAt(game, 200);
    expect(state.stalled).toMatchObject({ side: "blue" });
    const texts = Array.from({ length: 8 }, (_, k) =>
      check(summarizeSince(game, 200, 200, 4 + k), state),
    );
    const stalled = new RegExp(
      `${state.stalled!.turns} turns|new square|added a square`,
    );
    expect(texts.some((text) => stalled.test(text))).toBe(true);
  });

  it("gives the total score only on the lines that should give it", () => {
    const game = makeGame(Array.from({ length: 200 }, () => [777, 333]));
    const state = stateAt(game, 150);
    for (let line = 2; line <= 13; line++) {
      const update = summarizeSince(game, 100, 150, line);
      const text = check(update, state);
      if (!update.showScore) {
        expect(text, `line ${line}`).not.toContain("777");
        expect(text, `line ${line}`).not.toContain("333");
      }
    }
  });

  it("the final says the game is over and who won, or that it is a draw", () => {
    const scores = Array.from({ length: 120 }, (_, t): [number, number] => [
      5 + t,
      5 + Math.floor(t / 2),
    ]);
    const cases = [
      ["red", /Ada (wins|beats)/],
      ["draw", /draw/],
      [null, /over/],
    ] as const;
    for (const [winner, says] of cases) {
      const game = makeGame(scores, {
        result: { winner, reason: "territory", territory: null },
      });
      const update = summarizeSince(game, 100, 119, 7);
      expect(update.kind).toBe("final");
      expect(body(check(update, stateAt(game, 119)))).toMatch(says);
    }
  });

  it("the wrap-up gives the result and one fact about how the game went", () => {
    const game = storyGame();
    const last = game.turns.length - 1;
    const text = check(postgameUpdate(game, 12), stateAt(game, last));
    expect(body(text)).toMatch(/Bo won/);
    expect(body(text)).toMatch(
      /lead changed hands|biggest swing|led for|percent/,
    );
  });

  it("two lines in a row never start the same way, whatever happened", () => {
    const game = storyGame();
    const stretches = [
      [0, 0],
      [0, 99],
      [99, 125],
      [130, 200],
      [200, 260],
      [290, 340],
      [350, 350],
      [390, 399],
    ];
    for (const [from, to] of stretches)
      for (let line = 2; line < 30; line++) {
        const a = describeUpdate(
          summarizeSince(game, from, to, line),
          stateAt(game, to),
        );
        const b = describeUpdate(
          summarizeSince(game, from, to, line + 1),
          stateAt(game, to),
        );
        expect(
          opening(a),
          `turns ${from}-${to}, lines ${line} and ${line + 1}`,
        ).not.toBe(opening(b));
      }
  });

  it("spoils nothing: the same game so far gives the same updates, whatever comes later", () => {
    const game = storyGame();
    const twist = storyGame();
    for (const t of twist.turns.slice(201))
      Object.assign(t, { red: 5, blue: 900 });
    twist.result = {
      winner: "blue",
      reason: "territory",
      territory: { red: 5, blue: 900 },
    };
    const updates = (g: Game) => [
      describeUpdate(pregameUpdate(g), stateAt(g, 0)),
      ...[
        [0, 25],
        [25, 99],
        [99, 125],
        [125, 200],
      ].map(([from, to], k) =>
        describeUpdate(summarizeSince(g, from, to, k + 2), stateAt(g, to)),
      ),
    ];
    expect(updates(twist)).toEqual(updates(game));
  });

  it("all 45 class games, played the way the app does: every line keeps the rules, and no two lines in a row start the same way", async () => {
    for (const { id } of listGames()) {
      const game = await loadGame(id);
      const last = game.turns.length - 1;
      // A line every 37, 50 or 71 turns: slow, normal and fast talkers.
      for (const every of [37, 50, 71]) {
        const lines: [LiveUpdate, LiveState][] = [
          [pregameUpdate(game), stateAt(game, 0)],
        ];
        let from = 0;
        for (let to = Math.min(25, last); ; to = Math.min(last, to + every)) {
          lines.push([
            summarizeSince(game, from, to, lines.length + 1),
            stateAt(game, to),
          ]);
          from = to;
          if (to === last) break;
        }
        lines.push([
          postgameUpdate(game, lines.length + 1),
          stateAt(game, last),
        ]);

        let before = "";
        for (const [update, state] of lines) {
          const label = `${id} (a line every ${every} turns), ${update.kind} line ${update.line}`;
          const text = check(update, state, label);
          expect(opening(text), `${label}: a new opening`).not.toBe(before);
          before = opening(text);
          const winner = state.result?.winner;
          if (
            update.kind === "final" &&
            (winner === "red" || winner === "blue")
          ) {
            expect(
              hasName(body(text), state[winner]),
              `${label}: the winner`,
            ).toBe(true);
            expect(body(text), `${label}: it is over`).toMatch(
              /\bwins\b|\bbeats\b/,
            );
          }
        }
      }
    }
  }, 60_000);
});
