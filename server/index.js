import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { randomInt, randomUUID } from 'crypto';
import { existsSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const PORT = Number(process.env.PORT) || 3001;
const MAX_PLAYERS = Number(process.env.MAX_PLAYERS) || 30;
const HOST_PASSWORD = process.env.HOST_PASSWORD || '';
const GAME_TTL_MS = 3 * 60 * 60 * 1000;
const ANSWER_GRACE_MS = 500;
const allowedOrigins = (process.env.CLIENT_ORIGIN || '*').split(',').map((s) => s.trim());
const corsOrigin = allowedOrigins.includes('*') ? true : allowedOrigins;

const app = express();
app.use(cors({ origin: corsOrigin }));

/** @type {Map<string, any>} pin -> game */
const games = new Map();

app.get('/health', (_req, res) => res.json({ ok: true, games: games.size }));
app.get('/api/info', (_req, res) =>
  res.json({ requiresPassword: Boolean(HOST_PASSWORD), maxPlayers: MAX_PLAYERS })
);

// Serve the built client when it exists, so one service can host both frontend and backend.
const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../client/dist');
if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
} else {
  app.get('/', (_req, res) => res.send('Trivia server is running.'));
}

const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: corsOrigin } });

const hostRoom = (pin) => `host:${pin}`;

function sanitizeQuestions(input) {
  if (!Array.isArray(input) || input.length === 0) throw new Error('Add at least one question.');
  if (input.length > 100) throw new Error('A game can have at most 100 questions.');
  return input.map((q, i) => {
    const question = String(q?.question ?? '').trim();
    const options = Array.isArray(q?.options) ? q.options.map((o) => String(o ?? '').trim()) : [];
    const answer = Number(q?.answer);
    const timeLimit = Math.min(120, Math.max(5, Math.round(Number(q?.timeLimit) || 20)));
    if (!question) throw new Error(`Question ${i + 1} has no text.`);
    if (options.length !== 4 || options.some((o) => !o)) {
      throw new Error(`Question ${i + 1} needs exactly 4 non-empty options.`);
    }
    if (!Number.isInteger(answer) || answer < 0 || answer > 3) {
      throw new Error(`Question ${i + 1} has no correct answer selected.`);
    }
    return {
      question: question.slice(0, 300),
      options: options.map((o) => o.slice(0, 120)),
      answer,
      timeLimit,
    };
  });
}

function sanitizeName(raw) {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 20);
}

function generatePin() {
  let pin;
  do pin = String(randomInt(100000, 1000000));
  while (games.has(pin));
  return pin;
}

function touch(game) {
  game.lastActivity = Date.now();
}

function leaderboard(game) {
  return [...game.players.values()]
    .sort(
      (a, b) =>
        b.score - a.score || a.correctTimeMs - b.correctTimeMs || a.joinedAt - b.joinedAt
    )
    .map((p, i) => ({
      rank: i + 1,
      id: p.id,
      name: p.name,
      score: p.score,
      correctCount: p.correctCount,
    }));
}

function playerList(game) {
  return [...game.players.values()].map((p) => ({
    id: p.id,
    name: p.name,
    connected: p.connected,
  }));
}

function remainingMs(game) {
  const q = game.questions[game.currentIndex];
  return Math.max(0, game.questionStartedAt + q.timeLimit * 1000 - Date.now());
}

function hostView(game) {
  const base = {
    pin: game.pin,
    maxPlayers: MAX_PLAYERS,
    totalQuestions: game.questions.length,
    players: playerList(game),
  };
  const q = game.questions[game.currentIndex];
  switch (game.state) {
    case 'lobby':
      return { ...base, type: 'lobby' };
    case 'question':
      return {
        ...base,
        type: 'question',
        index: game.currentIndex,
        question: q.question,
        options: q.options,
        timeLimit: q.timeLimit,
        remainingMs: remainingMs(game),
        answered: game.answers.size,
      };
    case 'reveal':
      return {
        ...base,
        type: 'reveal',
        index: game.currentIndex,
        question: q.question,
        options: q.options,
        correctAnswer: q.answer,
        counts: game.revealCounts,
        answered: game.answers.size,
        leaderboard: leaderboard(game).slice(0, 5),
        isLast: game.currentIndex === game.questions.length - 1,
      };
    default:
      return { ...base, type: 'ended', leaderboard: leaderboard(game) };
  }
}

function playerView(game, player) {
  const base = {
    pin: game.pin,
    name: player.name,
    totalQuestions: game.questions.length,
    playerCount: game.players.size,
  };
  const q = game.questions[game.currentIndex];
  switch (game.state) {
    case 'lobby':
      return { ...base, type: 'lobby' };
    case 'question':
      return {
        ...base,
        type: 'question',
        index: game.currentIndex,
        timeLimit: q.timeLimit,
        remainingMs: remainingMs(game),
        choice: game.answers.get(player.id)?.choice ?? null,
      };
    case 'reveal': {
      const a = game.answers.get(player.id);
      const board = leaderboard(game);
      return {
        ...base,
        type: 'result',
        index: game.currentIndex,
        answered: Boolean(a),
        choice: a?.choice ?? null,
        correct: a?.correct ?? false,
        points: a?.points ?? 0,
        score: player.score,
        streak: player.streak,
        rank: board.findIndex((e) => e.id === player.id) + 1,
        correctAnswer: q.answer,
        correctText: q.options[q.answer],
      };
    }
    default: {
      const board = leaderboard(game);
      return {
        ...base,
        type: 'ended',
        score: player.score,
        rank: board.findIndex((e) => e.id === player.id) + 1,
        top: board.slice(0, 3),
      };
    }
  }
}

function sendHost(game) {
  io.to(hostRoom(game.pin)).emit('host:view', hostView(game));
}

function sendPlayer(game, player) {
  if (player.socketId) io.to(player.socketId).emit('player:view', playerView(game, player));
}

function broadcast(game) {
  sendHost(game);
  for (const p of game.players.values()) sendPlayer(game, p);
}

function startQuestion(game, index) {
  const q = game.questions[index];
  game.state = 'question';
  game.currentIndex = index;
  game.answers = new Map();
  game.revealCounts = null;
  game.questionStartedAt = Date.now();
  clearTimeout(game.timer);
  game.timer = setTimeout(() => revealQuestion(game), q.timeLimit * 1000 + ANSWER_GRACE_MS);
  touch(game);
  broadcast(game);
}

function revealQuestion(game) {
  if (game.state !== 'question') return;
  clearTimeout(game.timer);
  game.state = 'reveal';
  const counts = [0, 0, 0, 0];
  for (const p of game.players.values()) {
    const a = game.answers.get(p.id);
    if (a) counts[a.choice]++;
    if (a?.correct) {
      p.score += a.points;
      p.correctCount++;
      p.correctTimeMs += a.elapsed;
      p.streak++;
    } else {
      p.streak = 0;
    }
  }
  game.revealCounts = counts;
  touch(game);
  broadcast(game);
}

function endGame(game) {
  clearTimeout(game.timer);
  game.state = 'ended';
  touch(game);
  broadcast(game);
}

function closeGame(game, reason) {
  clearTimeout(game.timer);
  for (const p of game.players.values()) {
    if (p.socketId) io.to(p.socketId).emit('game:closed', reason);
  }
  io.to(hostRoom(game.pin)).emit('game:closed', reason);
  games.delete(game.pin);
}

function allConnectedAnswered(game) {
  const connected = [...game.players.values()].filter((p) => p.connected);
  return connected.length > 0 && connected.every((p) => game.answers.has(p.id));
}

function getHostGame(socket) {
  const game = games.get(socket.data.hostPin);
  return game && game.hostToken === socket.data.hostToken ? game : null;
}

function getPlayerCtx(socket) {
  const game = games.get(socket.data.playerPin);
  const player = game?.players.get(socket.data.playerId);
  return player ? { game, player } : null;
}

function attachPlayer(socket, game, player) {
  player.socketId = socket.id;
  player.connected = true;
  socket.data.playerPin = game.pin;
  socket.data.playerId = player.id;
}

const reply = (ack, payload) => typeof ack === 'function' && ack(payload);

io.on('connection', (socket) => {
  // ---------- Host ----------
  socket.on('host:create', (payload, ack) => {
    try {
      if (HOST_PASSWORD && payload?.password !== HOST_PASSWORD) {
        return reply(ack, { error: 'Incorrect host password.' });
      }
      const questions = sanitizeQuestions(payload?.questions);
      const pin = generatePin();
      const game = {
        pin,
        hostToken: randomUUID(),
        questions,
        state: 'lobby',
        players: new Map(),
        currentIndex: -1,
        answers: new Map(),
        revealCounts: null,
        questionStartedAt: 0,
        timer: null,
        lastActivity: Date.now(),
      };
      games.set(pin, game);
      socket.data.hostPin = pin;
      socket.data.hostToken = game.hostToken;
      socket.join(hostRoom(pin));
      reply(ack, { pin, hostToken: game.hostToken, view: hostView(game) });
    } catch (err) {
      reply(ack, { error: err.message });
    }
  });

  socket.on('host:resume', (payload, ack) => {
    const game = games.get(String(payload?.pin ?? ''));
    if (!game || game.hostToken !== payload?.hostToken) {
      return reply(ack, { error: 'Game not found.' });
    }
    socket.data.hostPin = game.pin;
    socket.data.hostToken = game.hostToken;
    socket.join(hostRoom(game.pin));
    touch(game);
    reply(ack, { view: hostView(game) });
  });

  socket.on('host:start', (_payload, ack) => {
    const game = getHostGame(socket);
    if (!game) return reply(ack, { error: 'Game not found.' });
    if (game.state !== 'lobby') return reply(ack, { error: 'Game already started.' });
    if (game.players.size === 0) return reply(ack, { error: 'Wait for at least one player.' });
    startQuestion(game, 0);
    reply(ack, { ok: true });
  });

  socket.on('host:reveal', (_payload, ack) => {
    const game = getHostGame(socket);
    if (!game) return reply(ack, { error: 'Game not found.' });
    revealQuestion(game);
    reply(ack, { ok: true });
  });

  socket.on('host:next', (_payload, ack) => {
    const game = getHostGame(socket);
    if (!game) return reply(ack, { error: 'Game not found.' });
    if (game.state !== 'reveal') return reply(ack, { error: 'Not ready for the next question.' });
    if (game.currentIndex + 1 < game.questions.length) startQuestion(game, game.currentIndex + 1);
    else endGame(game);
    reply(ack, { ok: true });
  });

  socket.on('host:end', (_payload, ack) => {
    const game = getHostGame(socket);
    if (!game) return reply(ack, { error: 'Game not found.' });
    endGame(game);
    reply(ack, { ok: true });
  });

  socket.on('host:close', (_payload, ack) => {
    const game = getHostGame(socket);
    if (game) closeGame(game, 'The host closed the game.');
    socket.data.hostPin = null;
    socket.data.hostToken = null;
    reply(ack, { ok: true });
  });

  socket.on('host:kick', (payload, ack) => {
    const game = getHostGame(socket);
    if (!game) return reply(ack, { error: 'Game not found.' });
    const player = game.players.get(payload?.playerId);
    if (!player) return reply(ack, { error: 'Player not found.' });
    game.players.delete(player.id);
    game.answers.delete(player.id);
    if (player.socketId) {
      io.to(player.socketId).emit('game:closed', 'You were removed from the game by the host.');
      const s = io.sockets.sockets.get(player.socketId);
      if (s) s.data.playerPin = null;
    }
    if (game.state === 'question' && allConnectedAnswered(game)) revealQuestion(game);
    else broadcast(game);
    reply(ack, { ok: true });
  });

  // ---------- Player ----------
  socket.on('player:join', (payload, ack) => {
    const pin = String(payload?.pin ?? '').trim();
    const name = sanitizeName(payload?.name);
    const game = games.get(pin);
    if (!game) return reply(ack, { error: 'No game found with that code.' });
    if (game.state === 'ended') return reply(ack, { error: 'This game has already finished.' });
    if (!name) return reply(ack, { error: 'Please enter a name.' });
    if (game.players.size >= MAX_PLAYERS) {
      return reply(ack, { error: `This game is full (${MAX_PLAYERS} players max).` });
    }
    const taken = [...game.players.values()].some(
      (p) => p.name.toLowerCase() === name.toLowerCase()
    );
    if (taken) return reply(ack, { error: 'That name is already taken. Pick another.' });

    const player = {
      id: randomUUID(),
      name,
      score: 0,
      correctCount: 0,
      correctTimeMs: 0,
      streak: 0,
      joinedAt: Date.now(),
      socketId: null,
      connected: false,
    };
    game.players.set(player.id, player);
    attachPlayer(socket, game, player);
    touch(game);
    reply(ack, { playerId: player.id, view: playerView(game, player) });
    broadcast(game);
  });

  socket.on('player:resume', (payload, ack) => {
    const game = games.get(String(payload?.pin ?? ''));
    const player = game?.players.get(payload?.playerId);
    if (!player) return reply(ack, { error: 'Session expired.' });
    attachPlayer(socket, game, player);
    touch(game);
    reply(ack, { view: playerView(game, player) });
    sendHost(game);
  });

  socket.on('player:answer', (payload, ack) => {
    const ctx = getPlayerCtx(socket);
    if (!ctx) return reply(ack, { error: 'You are not in a game.' });
    const { game, player } = ctx;
    if (game.state !== 'question') return reply(ack, { error: 'Answers are closed.' });
    if (game.answers.has(player.id)) return reply(ack, { error: 'You already answered.' });
    const choice = Number(payload?.choice);
    if (!Number.isInteger(choice) || choice < 0 || choice > 3) {
      return reply(ack, { error: 'Invalid choice.' });
    }
    const q = game.questions[game.currentIndex];
    const limit = q.timeLimit * 1000;
    const elapsed = Date.now() - game.questionStartedAt;
    if (elapsed > limit + ANSWER_GRACE_MS) return reply(ack, { error: "Time's up!" });

    const correct = choice === q.answer;
    // Correct answers earn 500–1000 points: the faster, the more points.
    const points = correct ? Math.round(1000 * (1 - Math.min(elapsed, limit) / limit / 2)) : 0;
    game.answers.set(player.id, { choice, elapsed, correct, points });
    touch(game);
    reply(ack, { ok: true });

    if (allConnectedAnswered(game)) {
      revealQuestion(game);
    } else {
      sendPlayer(game, player);
      sendHost(game);
    }
  });

  socket.on('player:leave', (_payload, ack) => {
    const ctx = getPlayerCtx(socket);
    if (ctx) {
      ctx.game.players.delete(ctx.player.id);
      ctx.game.answers.delete(ctx.player.id);
      broadcast(ctx.game);
    }
    socket.data.playerPin = null;
    reply(ack, { ok: true });
  });

  socket.on('disconnect', () => {
    const ctx = getPlayerCtx(socket);
    if (!ctx || ctx.player.socketId !== socket.id) return;
    const { game, player } = ctx;
    player.connected = false;
    player.socketId = null;
    if (game.state === 'question' && allConnectedAnswered(game)) revealQuestion(game);
    else sendHost(game);
  });
});

setInterval(() => {
  const now = Date.now();
  for (const game of games.values()) {
    if (now - game.lastActivity > GAME_TTL_MS) closeGame(game, 'The game expired.');
  }
}, 10 * 60 * 1000).unref();

httpServer.listen(PORT, () => {
  console.log(`Trivia server listening on :${PORT} (max ${MAX_PLAYERS} players per game)`);
});
