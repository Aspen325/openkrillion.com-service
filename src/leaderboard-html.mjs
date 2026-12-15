const cup = `<svg viewBox="0 0 16 16" width="21" height="21" fill="currentColor" aria-hidden="true" shape-rendering="crispEdges">
  <path d="M4 1h8v1h3v4h-1v2h-3v1H9v3h2v1h2v2H3v-2h2v-1h2V9H5V8H2V6H1V2h3zm0 3H3v2h1zm8 0v2h1V4z" fill-rule="evenodd"/>
  <path fill="#fff3c2" d="M5 2h2v4H5zM4 13h7v1H4z"/>
</svg>`;

export const leaderboardHTML = `
  <button id="scores-toggle" aria-haspopup="dialog">${cup} LEADERBOARD</button>
  <aside id="scores-card" aria-labelledby="scores-heading">
    <h2 id="scores-heading">${cup} LEADERBOARD</h2>
    <p class="scores-caption">Top 5 · Self-reported</p>
    <ol id="scores-top" class="score-list"></ol>
    <p id="scores-info" class="scores-note" role="status">Loading scores…</p>
    <button type="button" class="score-primary" id="scores-add" aria-haspopup="dialog">+ POST SCORE</button>
    <button type="button" class="score-link" id="scores-more" aria-haspopup="dialog">View all scores →</button>
  </aside>
  <dialog id="scores-dialog" class="panel" aria-labelledby="scores-title">
    <button class="close" data-close aria-label="Close leaderboard">×</button>
    <h2 id="scores-title">Leaderboard</h2>
    <section id="scores-view">
      <p class="scores-caption">Daily and historical dives · Self-reported</p>
      <button type="button" class="score-primary" id="scores-new">+ POST SCORE</button>
      <p id="scores-status" role="status"></p>
      <ol id="scores-list" class="score-list"></ol>
      <nav id="scores-pages" aria-label="Leaderboard pages" hidden>
        <button class="quiet" id="scores-prev">← Prev</button>
        <span id="scores-page"></span>
        <button class="quiet" id="scores-next">Next →</button>
      </nav>
    </section>
    <form id="scores-form" hidden>
      <p class="scores-caption">Your entry will be public. A nickname is fine.</p>
      <label>Name or nickname<input id="scores-name" type="text" required maxlength="20" placeholder="Your diver name" autocomplete="off"></label>
      <label>Score<input id="scores-points" type="number" required min="0" max="700" step="1" inputmode="numeric" placeholder="0–700"></label>
      <label>Game<select id="scores-mode"><option value="daily">Daily Dive</option><option value="historical">Historical dive</option></select></label>
      <label id="scores-day-label">Daily Dive date<input id="scores-date" type="date" required></label>
      <label id="scores-archive-label" hidden>Historical edition<select id="scores-edition" required disabled></select></label>
      <p id="scores-error" role="alert"></p>
      <button class="score-primary" id="scores-submit" type="submit">POST SCORE</button>
      <button class="score-link" type="button" id="scores-back">← Leaderboard</button>
    </form>
  </dialog>`;
