export function calculateStandings(matches, profiles, registrations = []) {
  const players = new Map();

  function ensurePlayer(id) {
    if (!players.has(id)) {
      players.set(id, {
        playerId: id,
        displayName: profiles.get(id) || "Player",
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        points: 0
      });
    }
    return players.get(id);
  }

  for (const registration of registrations) {
    ensurePlayer(registration.player_id);
  }

  for (const match of matches) {
    if (match.result !== "white_win" && match.result !== "black_win" && match.result !== "draw") {
      throw new Error(`Unknown match result: ${match.result}`);
    }
    const white = ensurePlayer(match.white_player);
    const black = ensurePlayer(match.black_player);
    white.played += 1;
    black.played += 1;

    if (match.result === "draw") {
      white.draws += 1;
      black.draws += 1;
      white.points += 1;
      black.points += 1;
    } else {
      const winner = match.result === "white_win" ? white : black;
      const loser = match.result === "white_win" ? black : white;
      winner.wins += 1;
      loser.losses += 1;
      winner.points += 3;
    }
  }

  return [...players.values()].sort((a, b) =>
    b.points - a.points ||
    b.wins - a.wins ||
    a.displayName.localeCompare(b.displayName) ||
    a.playerId.localeCompare(b.playerId)
  );
}
