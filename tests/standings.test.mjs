import test from "node:test";
import assert from "node:assert/strict";
import { calculateStandings } from "../standings.mjs";

test("awards three points for a win and zero for a loss", () => {
  const standings = calculateStandings(
    [{ white_player: "a", black_player: "b", result: "white_win" }],
    new Map([["a", "Asha"], ["b", "Baraka"]])
  );

  assert.deepEqual(
    standings.map(({ displayName, points, wins, losses }) => ({ displayName, points, wins, losses })),
    [
      { displayName: "Asha", points: 3, wins: 1, losses: 0 },
      { displayName: "Baraka", points: 0, wins: 0, losses: 1 }
    ]
  );
});

test("awards one point to each player for a draw", () => {
  const standings = calculateStandings(
    [{ white_player: "a", black_player: "b", result: "draw" }],
    new Map([["a", "Asha"], ["b", "Baraka"]])
  );

  assert.deepEqual(standings.map(({ points, draws }) => [points, draws]), [[1, 1], [1, 1]]);
});

test("includes registered players without a result and breaks ties predictably", () => {
  const standings = calculateStandings(
    [{ white_player: "a", black_player: "b", result: "draw" }],
    new Map([["a", "Asha"], ["b", "Baraka"], ["c", "Chao"]]),
    [{ player_id: "c" }]
  );

  assert.deepEqual(
    standings.map(({ displayName, points, played }) => [displayName, points, played]),
    [["Asha", 1, 1], ["Baraka", 1, 1], ["Chao", 0, 0]]
  );
});

test("rejects unknown results instead of silently assigning points", () => {
  assert.throws(
    () => calculateStandings(
      [{ white_player: "a", black_player: "b", result: "unfinished" }],
      new Map()
    ),
    /Unknown match result/
  );
});
