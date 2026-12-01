// Module 6, Step 2: what the live commentator is told. Each time it finishes
// a line, the app sums up what happened since (lib/cast/events.ts) and sends
// your text to the commentator, who answers it out loud.
//
// The rules are in specs/module-6/spec.md, section 1. Every update:
// - starts with its energy tag, like [HUGE MOMENT, go wild], then a space,
// - is one short update in plain English: at most 60 words, no JSON,
// - names both players,
// - gives the score only when `update.showScore` is true,
// - starts differently from the line before: `update.line` picks the wording,
// - spoils nothing: it uses only `update` and `state` (turns 0 to now), and
//   only the "final" and "postgame" updates say who won.
import {
  ENERGY_TAGS,
  type LiveState,
  type LiveUpdate,
  TREND_TURNS,
} from "@/lib/cast/events";
import type { Side, Standing } from "@/lib/cast/types";

/** The most words an update may have, its tag included. */
const MAX_WORDS = 60;
/** A gap smaller than this is "level". */
const CLOSE_GAP = 3;
/** Small news: the gap moved this many squares since the last update... */
const GAP_NEWS = 5;
/** ...or one side gained this many... */
const GAIN_NEWS = 10;
/** ...or this many squares switched sides (one square often blinks back and forth). */
const FLIP_NEWS = 5;
/** A side that gained fewer squares than this in the last TREND_TURNS is quiet. */
const MOVING = 5;

/** One sentence. Optional ones are dropped if the update gets too long. */
type Part = { text: string; optional?: boolean };
type Comeback = NonNullable<LiveUpdate["comeback"]>;
type Swing = NonNullable<LiveUpdate["swing"]>;

/**
 * One short update about `update`, in plain English, starting with its
 * energy tag. Uses only `update` and `state` (what has happened so far).
 */
export function describeUpdate(update: LiveUpdate, state: LiveState): string {
  return fit(ENERGY_TAGS[update.energy], partsFor(update, state));
}

/** The sentences for each kind of update. */
function partsFor(update: LiveUpdate, state: LiveState): Part[] {
  switch (update.kind) {
    case "pregame":
      return pregame(state);
    case "start":
      return start(update, state);
    case "final":
      return final(update, state);
    case "postgame":
      return postgame(update, state);
    default:
      return play(update, state);
  }
}

// ---------------------------------------------------------------------------
// The five kinds of update
// ---------------------------------------------------------------------------

/** Before turn 0: who plays which color, their records, and the stakes. */
function pregame(state: LiveState): Part[] {
  const { red, blue } = state.stakes;
  return [
    { text: `In red, ${state.red}${red ? `: ${record(red, true)}` : ""}.` },
    { text: `In blue, ${state.blue}${blue ? `: ${record(blue, !red)}` : ""}.` },
    { text: stakes(state), optional: true },
  ];
}

/** The first update of the game: it is on, the news so far, the score. */
function start(update: LiveUpdate, state: LiveState): Part[] {
  const { big, small } = news(update, state);
  const opener = rotate(update.line, [
    `And they're off: ${state.red} in red, ${state.blue} in blue.`,
    `The game is on: ${state.red} in red against ${state.blue} in blue.`,
  ]);
  return [
    { text: opener },
    ...big.map((text) => ({ text })),
    ...(big.length ? [] : small.map((text) => ({ text, optional: true }))),
    ...scoreNow(update, state),
  ];
}

/** During the game: the best one or two facts since the last update. */
function play(update: LiveUpdate, state: LiveState): Part[] {
  const { big, small } = news(update, state);
  // Big news comes first, and all of it stays (it holds the swing's number).
  // With nothing big, a story from the game so far fills in.
  const facts = big.length
    ? [...big, ...small].slice(0, Math.max(2, big.length))
    : [...small, ...pickTwo(stories(state, update.line), update.line)].slice(
        0,
        2,
      );
  const keep = Math.max(1, big.length);
  return [
    ...facts.map((text, i) => ({ text, optional: i >= keep })),
    ...scoreNow(update, state),
  ];
}

/** The last turn: it is over, who won, any late news, and the score. */
function final(update: LiveUpdate, state: LiveState): Part[] {
  const { big } = news(update, state);
  return [
    { text: result(state, update.line) },
    ...big.map((text) => ({ text })),
    ...scoreNow(update, state, true),
  ];
}

/** After the final: a short wrap-up with one fact about how it went. */
function postgame(update: LiveUpdate, state: LiveState): Part[] {
  return [
    { text: wrapUp(state) },
    { text: howItWent(state) },
    ...scoreNow(update, state, true),
  ];
}

// ---------------------------------------------------------------------------
// The pre-game show
// ---------------------------------------------------------------------------

/** "No. 3 in the standings, 7-0-2 in victories, draws and losses, 21 points". */
function record(s: Standing, explain: boolean): string {
  const wdl = `${s.w}-${s.d}-${s.l}`;
  const points = plural(s.points, "point");
  return explain
    ? `No. ${s.rank} in the standings, ${wdl} in victories, draws and losses, ${points}`
    : `No. ${s.rank}, ${wdl}, ${points}`;
}

/** What is at stake: how far apart the two are in the standings. */
function stakes(state: LiveState): string {
  const { red, blue } = state.stakes;
  if (!red || !blue)
    return `Two bots, one board: ${state.red} against ${state.blue}.`;
  const gap = Math.abs(red.points - blue.points);
  if (gap === 0)
    return `${state.red} and ${state.blue} are level on points in the standings.`;
  const top = red.points > blue.points ? state.red : state.blue;
  return gap <= 3
    ? `Just ${plural(gap, "point")} between them, with ${top} a nose ahead.`
    : `${top} is the favorite on paper, ${plural(gap, "point")} clear.`;
}

// ---------------------------------------------------------------------------
// News: what happened since the last update
// ---------------------------------------------------------------------------

/**
 * `big`: a comeback or a lead change, and the swing with its number.
 * `small`: bombs and squares that switched sides, or what each side gained
 * and how the gap moved. Every first sentence names both players.
 */
function news(update: LiveUpdate, state: LiveState) {
  const { comeback, swing, leadChanges, line } = update;
  const leader = leadChanges.at(-1)?.side ?? null; // who leads after the changes
  const big: string[] = [];
  let about: Side | null = null; // the side the first sentence is about
  let swingSaid = false;
  if (comeback) {
    big.push(comebackNews(state, comeback, leader, line));
    if (leader === comeback.side) about = leader;
  } else if (leader) {
    const withSwing =
      leadChanges.length === 1 && swing?.side === leader ? swing.amount : null;
    big.push(leadNews(state, leader, leadChanges.length, withSwing, line));
    about = leader;
    swingSaid = withSwing !== null;
  }
  if (swing && !swingSaid)
    big.push(
      swing.side === about
        ? swingAgain(swing.amount, line)
        : swingNews(state, swing, line),
    );
  // A side keeps the lead until the other is 3 squares ahead, so the new
  // leader can be a square or two behind by now. Then say so.
  if ((comeback || leader) && Math.abs(gapNow(state)) < CLOSE_GAP)
    big.push("Right now it is neck and neck.");

  const small: string[] = [];
  const moved = gapNow(state) - update.gapThen;
  const gained = Math.max(update.gained.red, update.gained.blue);
  if (update.bombs > 0 || update.flipped >= FLIP_NEWS)
    small.push(boardNews(update, state, line));
  else if (Math.abs(moved) >= GAP_NEWS || gained >= GAIN_NEWS)
    small.push(gainNews(update, state, line));
  return { big, small };
}

function comebackNews(
  state: LiveState,
  comeback: Comeback,
  leader: Side | null,
  line: number,
): string {
  const s = state[comeback.side];
  const o = state[other(comeback.side)];
  const n = comeback.behind;
  if (leader && leader !== comeback.side)
    // It came back, then lost the lead again: say who took it last.
    return rotate(line, [
      `Wild swings! ${s} came back from ${n} down, but ${o} took the lead right back.`,
      `Back and forth: ${s} rallied from ${n} behind, then ${o} took the lead back.`,
    ]);
  return rotate(line, [
    `What a comeback! ${s} was ${n} squares behind ${o} and took the lead.`,
    `Down by ${n}, ${s} fights back and takes the lead from ${o}!`,
    `From ${n} squares behind, ${s} storms past ${o}!`,
  ]);
}

function leadNews(
  state: LiveState,
  leader: Side,
  changes: number,
  swing: number | null,
  line: number,
): string {
  const l = state[leader];
  const o = state[other(leader)];
  if (changes > 1)
    return rotate(line, [
      `The lead changes hands ${changes} times, and ${l} took it last from ${o}.`,
      `Seesaw battle! ${changes} lead changes, and ${l} grabbed it last from ${o}.`,
    ]);
  if (swing !== null)
    return rotate(line, [
      `${l} takes the lead from ${o} with a ${swing}-square swing!`,
      `New leader! A ${swing}-square swing puts ${l} ahead of ${o}.`,
      `Big move: ${l} goes ahead of ${o} on a ${swing}-square swing.`,
    ]);
  return rotate(line, [
    `${l} edges ahead of ${o} and takes the lead.`,
    `Change at the top: ${l} moves in front of ${o}.`,
    `Lead change! ${l} goes in front of ${o}.`,
  ]);
}

function swingNews(state: LiveState, swing: Swing, line: number): string {
  const s = state[swing.side];
  const o = state[other(swing.side)];
  const n = swing.amount;
  return rotate(line, [
    `${s} swings the gap ${n} squares against ${o} in a few turns.`,
    `Big burst from ${s}: a ${n}-square swing on ${o} in a few turns.`,
    `A ${n}-square swing toward ${s} in a few turns, and ${o} feels it.`,
  ]);
}

/** The swing, right after a sentence about the same side. */
function swingAgain(amount: number, line: number): string {
  return rotate(line, [
    `A ${amount}-square swing in a few turns!`,
    `The gap swung ${amount} squares in a few turns.`,
  ]);
}

function boardNews(update: LiveUpdate, state: LiveState, line: number): string {
  const { bombs, flipped } = update;
  const boom = bombs === 1 ? "a bomb goes off" : `${bombs} bombs go off`;
  const flips =
    flipped === 1
      ? "1 square switches sides"
      : `${flipped} squares switch sides`;
  const what =
    bombs > 0 && flipped > 0
      ? `${boom} and ${flips}`
      : bombs > 0
        ? boom
        : flips;
  return rotate(line, [
    `${bombs > 0 ? "Boom!" : "Turf war!"} ${capitalize(what)}: ${gains(update, state)}.`,
    `On the board, ${what}. ${gains(update, state)}.`,
  ]);
}

function gainNews(update: LiveUpdate, state: LiveState, line: number): string {
  const then = gapShort(state, update.gapThen);
  const now = gapShort(state, gapNow(state));
  const sides = gains(update, state);
  if (then === now)
    return rotate(line, [
      `Both keep painting: ${sides}.`,
      `Busy board: ${sides}.`,
    ]);
  return rotate(line, [
    `${sides}: it was ${then}, now ${now}.`,
    `The gap goes from ${then} to ${now}: ${sides}.`,
  ]);
}

// ---------------------------------------------------------------------------
// Stories: with nothing big since the last update, the running stats
// ---------------------------------------------------------------------------

/** One story for each running stat that has something to say. */
function stories(state: LiveState, line: number): string[] {
  return [
    stalledStory(state, line),
    momentumStory(state, line),
    longestLeadStory(state, line),
    biggestSwingStory(state, line),
    leadChangesStory(state, line),
    paintedStory(state, line),
    turnsLeftStory(state, line),
  ].filter((story): story is string => story !== null);
}

/** Two different stories, picked by the line number so they change each line. */
function pickTwo(all: string[], line: number): string[] {
  if (all.length < 2) return all;
  const first = line % all.length;
  const second = (first + Math.floor(all.length / 2)) % all.length;
  return [all[first], all[second]];
}

function stalledStory(state: LiveState, line: number): string | null {
  if (!state.stalled) return null;
  const { side, turns } = state.stalled;
  const s = state[side];
  const o = state[other(side)];
  return state.momentum[other(side)] >= MOVING
    ? rotate(line, [
        `${s} has not added a square in ${turns} turns, while ${o} keeps painting.`,
        `Still nothing new for ${s} after ${turns} turns, and ${o} keeps adding.`,
        `${turns} turns without a new square for ${s}, while ${o} keeps growing.`,
      ])
    : rotate(line, [
        `${s} has not added a square in ${turns} turns, and ${o} is stuck too.`,
        `Still nothing new for ${s} after ${turns} turns, and ${o} is just as quiet.`,
        `${turns} turns without a new square for ${s}, and ${o} is quiet too.`,
      ]);
}

function momentumStory(state: LiveState, line: number): string {
  const { red, blue } = state.momentum;
  const lately = `in the last ${TREND_TURNS} turns`;
  const both = `${state.red} ${change(red)}, ${state.blue} ${change(blue)}`;
  if (Math.max(Math.abs(red), Math.abs(blue)) < MOVING)
    return rotate(line, [
      `Barely a square moves for ${state.red} or ${state.blue} ${lately}.`,
      `The board is frozen: ${state.red} and ${state.blue} have hardly grown ${lately}.`,
    ]);
  if (Math.abs(red - blue) < MOVING)
    return rotate(line, [
      `Dead even lately: ${both} ${lately}.`,
      `Neither side pulls away ${lately}: ${both}.`,
    ]);
  const fast: Side = red > blue ? "red" : "blue";
  const slow = other(fast);
  const f = `${state[fast]} ${change(state.momentum[fast])}`;
  const s = `${state[slow]} ${change(state.momentum[slow])}`;
  return rotate(line, [
    `Momentum to ${state[fast]}, who ${change(state.momentum[fast])} ${lately} while ${s}.`,
    `In the last ${TREND_TURNS} turns, ${f} and ${s}.`,
  ]);
}

function longestLeadStory(state: LiveState, line: number): string | null {
  if (!state.longestLead) return null;
  const { side, turns } = state.longestLead;
  const l = state[side];
  const o = state[other(side)];
  // With one lead change so far, the longest lead is the one going on now.
  const current =
    state.leader === side &&
    state.leadChanges === 1 &&
    Math.abs(gapNow(state)) >= CLOSE_GAP;
  return current
    ? rotate(line, [
        `${turns} straight turns in front for ${l}, and ${o} is still chasing.`,
        `Still out front: ${l} has led ${o} for ${turns} turns.`,
      ])
    : rotate(line, [
        `The longest lead so far belongs to ${l}: ${turns} turns ahead of ${o}.`,
        `Longest run in front so far: ${l}, ${turns} turns ahead of ${o}.`,
      ]);
}

function biggestSwingStory(state: LiveState, line: number): string | null {
  if (!state.biggestSwing) return null;
  const { side, amount, turn } = state.biggestSwing;
  const s = state[side];
  const o = state[other(side)];
  return rotate(line, [
    `Think back to turn ${turn}, when ${s} swung the gap ${amount} squares against ${o}.`,
    `The biggest swing so far is still ${s}'s ${amount}-square burst on ${o} at turn ${turn}.`,
  ]);
}

function leadChangesStory(state: LiveState, line: number): string {
  const changes = state.leadChanges;
  const leader = state.leader;
  const both = `${state.red} and ${state.blue}`;
  if (changes === 0 || !leader)
    return rotate(line, [
      `No one has taken the lead yet between ${both}.`,
      `Still no leader: ${both} stay close.`,
    ]);
  if (changes === 1)
    return rotate(line, [
      `One lead change so far, and ${gapText(state)}.`,
      `Only ${state[leader]} has led so far, never ${state[other(leader)]}.`,
    ]);
  return rotate(line, [
    `${changes} lead changes so far, and ${gapText(state)}.`,
    `The lead has changed hands ${changes} times between ${both}.`,
  ]);
}

function paintedStory(state: LiveState, line: number): string {
  return rotate(line, [
    `${state.red} and ${state.blue} have painted ${state.painted} percent of the open board.`,
    `Paint check: ${state.painted} percent of the board belongs to ${state.red} or ${state.blue}.`,
  ]);
}

function turnsLeftStory(state: LiveState, line: number): string | null {
  const left = state.lastTurn - state.turn;
  if (left <= 0) return null;
  return rotate(line, [
    `${plural(left, "turn")} to go, and ${gapText(state)}.`,
    `With ${plural(left, "turn")} left, ${gapText(state)}.`,
  ]);
}

// ---------------------------------------------------------------------------
// The result: only the final and the wrap-up use it
// ---------------------------------------------------------------------------

/** It is over, and who won (from the official result). */
function result(state: LiveState, line: number): string {
  const winner = state.result?.winner;
  if (winner === "red" || winner === "blue") {
    const w = state[winner];
    const l = state[other(winner)];
    const margin = winner === "red" ? gapNow(state) : -gapNow(state);
    const by = margin > 0 ? ` by ${plural(margin, "square")}` : "";
    return rotate(line, [
      `It's over! ${w} wins${by} against ${l}.`,
      `That's the game! ${w} beats ${l}${by}.`,
    ]);
  }
  if (winner === "draw")
    return `It's over, and it's a draw: ${state.red} and ${state.blue} cannot be split.`;
  return `That's the last turn: the game is over for ${state.red} and ${state.blue}.`;
}

function wrapUp(state: LiveState): string {
  const winner = state.result?.winner;
  if (winner === "red" || winner === "blue")
    return `Time to wrap up: ${state[winner]} won this one against ${state[other(winner)]}.`;
  if (winner === "draw")
    return `Time to wrap up: ${state.red} and ${state.blue} finished in a draw.`;
  return `Time to wrap up: ${state.red} against ${state.blue} is done.`;
}

/** One fact about how the game went, for the wrap-up. */
function howItWent(state: LiveState): string {
  const { leadChanges, biggestSwing, longestLead } = state;
  if (leadChanges >= 3) return `The lead changed hands ${leadChanges} times.`;
  if (biggestSwing)
    return `The biggest swing was ${state[biggestSwing.side]}'s ${biggestSwing.amount} squares at turn ${biggestSwing.turn}.`;
  if (longestLead)
    return `${state[longestLead.side]} led for ${longestLead.turns} turns, the longest run of the game.`;
  return `In the end, ${state.painted} percent of the board was painted.`;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** The score now, only on the lines that should give it. */
function scoreNow(update: LiveUpdate, state: LiveState, last = false): Part[] {
  if (!update.showScore) return [];
  const { red, blue } = state.score;
  const text = last
    ? `Final count: ${red} for ${state.red}, ${blue} for ${state.blue}.`
    : rotate(update.line, [
        `That's ${red} for ${state.red} and ${blue} for ${state.blue}.`,
        `The count: ${state.red} on ${red}, ${state.blue} on ${blue}.`,
        `${state.red} sits on ${red} squares, ${state.blue} on ${blue}.`,
      ]);
  return [{ text }];
}

/**
 * One of `options`, picked by the line number. Two lines in a row never get
 * the same option, so they never start the same way.
 */
function rotate(line: number, options: string[]): string {
  return options[Math.abs(line) % options.length];
}

/** The tag, then the sentences. Optional ones go (last first) until it fits. */
function fit(tag: string, parts: Part[]): string {
  const kept = [...parts];
  const text = () => [tag, ...kept.map((part) => part.text)].join(" ");
  for (let i = kept.length - 1; i >= 0 && wordCount(text()) > MAX_WORDS; i--)
    if (kept[i].optional) kept.splice(i, 1);
  return text();
}

/** "Ada leads Bo by 12", or "Ada and Bo are neck and neck". */
function gapText(state: LiveState): string {
  const gap = gapNow(state);
  if (Math.abs(gap) < CLOSE_GAP)
    return `${state.red} and ${state.blue} are neck and neck`;
  const ahead: Side = gap > 0 ? "red" : "blue";
  return `${state[ahead]} leads ${state[other(ahead)]} by ${Math.abs(gap)}`;
}

/** "Ada by 12", or "level". */
function gapShort(state: LiveState, gap: number): string {
  if (Math.abs(gap) < CLOSE_GAP) return "level";
  return `${state[gap > 0 ? "red" : "blue"]} by ${Math.abs(gap)}`;
}

/** "Ada adds 12, Bo loses 3". */
const gains = (update: LiveUpdate, state: LiveState) =>
  `${state.red} ${change(update.gained.red)}, ${state.blue} ${change(update.gained.blue)}`;

/** Red's lead in squares (negative: blue leads). */
const gapNow = (state: LiveState) => state.score.red - state.score.blue;
const other = (side: Side): Side => (side === "red" ? "blue" : "red");
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** "adds 12", "loses 3" or "adds nothing". */
const change = (n: number) =>
  n > 0 ? `adds ${n}` : n < 0 ? `loses ${-n}` : "adds nothing";
const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);
const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;
