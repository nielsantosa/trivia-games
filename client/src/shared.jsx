export const CHOICES = [
  { letter: 'A', color: 'red', shape: '▲' },
  { letter: 'B', color: 'blue', shape: '◆' },
  { letter: 'C', color: 'yellow', shape: '●' },
  { letter: 'D', color: 'green', shape: '■' },
];

export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function ConnectionBanner({ connected }) {
  if (connected) return null;
  return <div className="banner">Connecting to server… (a sleeping server can take up to a minute to wake)</div>;
}

export function Podium({ entries }) {
  const order = [entries[1], entries[0], entries[2]];
  const places = [2, 1, 3];
  return (
    <div className="podium">
      {order.map((e, i) => (
        <div key={places[i]} className={`podium-col place-${places[i]}`}>
          {e ? (
            <>
              <div className="podium-name">{e.name}</div>
              <div className="podium-score">{e.score.toLocaleString()} pts</div>
            </>
          ) : (
            <div className="podium-name muted">—</div>
          )}
          <div className="podium-block">{places[i]}</div>
        </div>
      ))}
    </div>
  );
}

export function LeaderboardTable({ entries, highlightId }) {
  return (
    <ol className="leaderboard">
      {entries.map((e) => (
        <li key={e.id} className={e.id === highlightId ? 'me' : ''}>
          <span className="lb-rank">{e.rank}</span>
          <span className="lb-name">{e.name}</span>
          {e.correctCount !== undefined && <span className="lb-correct">{e.correctCount} ✓</span>}
          <span className="lb-score">{e.score.toLocaleString()}</span>
        </li>
      ))}
    </ol>
  );
}
