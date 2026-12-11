# Trivia Live

A Kahoot-style live trivia game. A host runs the main display; players join from their phones using a 6-digit PIN.

- `client/` — React + Vite frontend (deploy to **Vercel**)
  - `/` — player screen: enter PIN → name → wait → tap ▲ ◆ ● ■ (A/B/C/D)
  - `/host` — host screen: build questions, show PIN/QR lobby, questions with timer, results, podium + full leaderboard
- `server/` — Node + Express + Socket.IO backend (deploy to **Render**). Holds all game state in memory, runs the timers and scores answers.

## Scoring

Only correct answers score. Points range from 1000 (instant) down to 500 (at the buzzer):
`points = round(1000 × (1 − elapsed / timeLimit / 2))`.
Ties on the leaderboard are broken by total time spent on correct answers (faster wins).
A question ends when the timer runs out or every connected player has answered.

Each game allows up to 30 players (`MAX_PLAYERS`).

## Run locally

```bash
cd server && npm install && npm run dev     # http://localhost:3001
cd client && npm install && npm run dev     # http://localhost:5173
```

Open `http://localhost:5173/host` on the big screen and `http://<your-LAN-IP>:5173` on phones
(the client talks to port 3001 on the same host by default).

## Question input

`/host` opens a quiz library:

- **My quizzes**: quizzes saved in this browser. Each has **Play**, **Edit**, **Duplicate**, **Export** and **Delete**.
  Use **+ New quiz**, or **Import file / paste** to save a `.json` / `.txt` file or pasted text as a new quiz.
- **Prepared quizzes**: quizzes that ship with the app, from `client/public/quizzes.json`, so they appear on any device
  after deploying. **Play** them directly, or **Copy & edit** them into My quizzes. Edit that file to add your own.

Text format for importing:

```
What is the capital of France?
A. Berlin
B. Paris *
C. Rome
D. Madrid

How many legs does a spider have?
A) 6
B) 8
C) 10
D) 12
Answer: B
Time: 15
```

or JSON (a bare array of questions also works; `answer` is the 0-based index or a letter `"A"`–`"D"`):

```json
{ "name": "My quiz", "questions": [{ "question": "2 + 2?", "options": ["3", "4", "5", "6"], "answer": 1, "timeLimit": 20 }] }
```

**Export** on a quiz downloads it in this JSON format, ready to import elsewhere or add to `quizzes.json`.

## Deploy

### Option A (recommended): everything on one Render service
The server serves the built frontend, so a single service hosts both on one URL.

1. Push this repo to GitHub.
2. In Render: **New → Blueprint**, pick the repo, and apply. It reads `render.yaml`.
   Or create it by hand with **New → Web Service**, leaving the root directory empty:
   - Build command: `npm install --prefix server && npm install --prefix client --include=dev && npm run build --prefix client`
   - Start command: `node server/index.js`
   - Health check path: `/health`
3. Optional environment variables:
   - `HOST_PASSWORD`: if set, creating a game requires this password
   - `MAX_PLAYERS`: default `30`
4. Open `https://<service>.onrender.com/host` on the big screen. Players go to `https://<service>.onrender.com`.

Every push to the main branch redeploys automatically.

### Option B: frontend on Vercel, backend on Render
1. Create the Render web service as above, and add `CLIENT_ORIGIN=https://<your-app>.vercel.app`.
   The client build in the build command is harmless, but you can drop it.
2. In Vercel: **Add New → Project**, pick the repo, and set **Root Directory** to `client` (framework: Vite).
3. Add the env var `VITE_SERVER_URL=https://<your-service>.onrender.com` and deploy.
   `client/vercel.json` makes `/host` work when the page is refreshed.

### Notes
- Render's free plan sleeps after ~15 minutes idle; the first request takes ~30–60 s to wake.
  Open the host page a minute before the game (the screen shows "Connecting to server…" until it's up),
  or use a paid instance.
- Game state is in memory: restarting/redeploying the server ends running games. Run a single instance.
- Players and host reconnect automatically after a refresh or a dropped connection.
