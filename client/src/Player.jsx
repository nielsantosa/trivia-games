import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { socket, emit, useConnected, useCountdown } from './socket.js';
import { CHOICES, ConnectionBanner, ordinal } from './shared.jsx';

const SESSION_KEY = 'trivia:player';

const loadSession = () => {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY));
  } catch {
    return null;
  }
};
const saveSession = (s) => localStorage.setItem(SESSION_KEY, JSON.stringify(s));
const clearSession = () => localStorage.removeItem(SESSION_KEY);

export default function Player() {
  const [params] = useSearchParams();
  const connected = useConnected();
  const [view, setView] = useState(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const onView = (v) => setView(v);
    const onClosed = (reason) => {
      clearSession();
      setView(null);
      setNotice(reason || 'The game has ended.');
    };
    const resume = async () => {
      const session = loadSession();
      if (!session) return;
      const res = await emit('player:resume', session);
      if (res?.error) {
        clearSession();
        setView(null);
      } else {
        setView(res.view);
      }
    };
    socket.on('player:view', onView);
    socket.on('game:closed', onClosed);
    socket.on('connect', resume);
    if (socket.connected) resume();
    return () => {
      socket.off('player:view', onView);
      socket.off('game:closed', onClosed);
      socket.off('connect', resume);
    };
  }, []);

  const leave = async () => {
    await emit('player:leave');
    clearSession();
    setView(null);
  };

  return (
    <div className="player-screen">
      <ConnectionBanner connected={connected} />
      {!view && (
        <JoinForm
          initialPin={params.get('pin') || ''}
          notice={notice}
          onJoined={(pin, playerId, v) => {
            saveSession({ pin, playerId });
            setNotice('');
            setView(v);
          }}
        />
      )}
      {view && <PlayerHeader view={view} />}
      {view?.type === 'lobby' && <Lobby view={view} onLeave={leave} />}
      {view?.type === 'question' && <AnswerPad view={view} />}
      {view?.type === 'result' && <Result view={view} />}
      {view?.type === 'ended' && <Final view={view} onDone={() => { clearSession(); setView(null); }} />}
    </div>
  );
}

function PlayerHeader({ view }) {
  return (
    <header className="player-header">
      <span className="player-name">{view.name}</span>
      {view.index !== undefined && (
        <span>
          Question {view.index + 1}/{view.totalQuestions}
        </span>
      )}
      <span>PIN {view.pin}</span>
    </header>
  );
}

function JoinForm({ initialPin, notice, onJoined }) {
  const [pin, setPin] = useState(initialPin);
  const [name, setName] = useState(localStorage.getItem('trivia:name') || '');
  const [step, setStep] = useState(initialPin ? 'name' : 'pin');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (step === 'pin') {
      if (!/^\d{6}$/.test(pin.trim())) return setError('Game PIN is 6 digits.');
      return setStep('name');
    }
    setBusy(true);
    const res = await emit('player:join', { pin: pin.trim(), name });
    setBusy(false);
    if (res?.error) {
      setError(res.error);
      if (/code|finished/i.test(res.error)) setStep('pin');
      return;
    }
    localStorage.setItem('trivia:name', name.trim());
    onJoined(pin.trim(), res.playerId, res.view);
  };

  return (
    <div className="center-stage">
      <h1 className="logo">Trivia Live!</h1>
      <form className="card join-card" onSubmit={submit}>
        {notice && <p className="notice">{notice}</p>}
        {step === 'pin' ? (
          <input
            className="big-input"
            inputMode="numeric"
            placeholder="Game PIN"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            autoFocus
          />
        ) : (
          <input
            className="big-input"
            placeholder="Your name"
            maxLength={20}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
        )}
        {error && <p className="error">{error}</p>}
        <button className="btn btn-dark btn-block" disabled={busy}>
          {step === 'pin' ? 'Enter' : busy ? 'Joining…' : 'OK, go!'}
        </button>
        {step === 'name' && (
          <button type="button" className="link-btn" onClick={() => setStep('pin')}>
            Change PIN ({pin})
          </button>
        )}
      </form>
      <a className="host-link" href="/host">Hosting a game? Open the host screen →</a>
    </div>
  );
}

function Lobby({ view, onLeave }) {
  return (
    <div className="center-stage">
      <h2>You're in!</h2>
      <p className="lead">See your name on the big screen?</p>
      <div className="spinner" />
      <p>Waiting for the host to start… ({view.playerCount} joined)</p>
      <button className="link-btn" onClick={onLeave}>Leave game</button>
    </div>
  );
}

function AnswerPad({ view }) {
  const secondsLeft = useCountdown(view);
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setPending(null);
    setError('');
  }, [view.index]);

  const choose = async (i) => {
    if (pending !== null || view.choice !== null) return;
    setPending(i);
    navigator.vibrate?.(30);
    const res = await emit('player:answer', { choice: i });
    if (res?.error) {
      setError(res.error);
      setPending(null);
    }
  };

  const locked = view.choice ?? pending;
  if (locked !== null) {
    const c = CHOICES[locked];
    return (
      <div className="center-stage">
        <div className={`locked-tile bg-${c.color}`}>{c.shape}</div>
        <h2>Answer locked in!</h2>
        <div className="spinner" />
        <p>Waiting for others…</p>
      </div>
    );
  }

  return (
    <div className="answer-pad-wrap">
      <div className="pad-timer">{secondsLeft}s</div>
      {error && <p className="error center">{error}</p>}
      <div className="answer-pad">
        {CHOICES.map((c, i) => (
          <button
            key={c.letter}
            className={`pad-btn bg-${c.color}`}
            onClick={() => choose(i)}
            disabled={secondsLeft === 0}
          >
            <span className="pad-shape">{c.shape}</span>
            <span className="pad-letter">{c.letter}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Result({ view }) {
  const status = !view.answered ? 'timeout' : view.correct ? 'correct' : 'wrong';
  const c = CHOICES[view.correctAnswer];
  return (
    <div className={`result-screen result-${status}`}>
      <h1>{status === 'correct' ? 'Correct!' : status === 'wrong' ? 'Incorrect' : "Time's up!"}</h1>
      <div className="result-icon">{status === 'correct' ? '✔' : '✖'}</div>
      {status === 'correct' ? (
        <div className="points-pill">+ {view.points.toLocaleString()}</div>
      ) : (
        <p className="lead">
          The answer was {c.shape} {c.letter}: {view.correctText}
        </p>
      )}
      {view.streak > 1 && <p>🔥 Answer streak: {view.streak}</p>}
      <p className="lead">
        You're in <strong>{ordinal(view.rank)}</strong> place with {view.score.toLocaleString()} pts
      </p>
    </div>
  );
}

function Final({ view, onDone }) {
  const medal = ['🥇', '🥈', '🥉'][view.rank - 1];
  return (
    <div className="center-stage">
      <h2>Game over!</h2>
      <div className="final-rank">{medal || ordinal(view.rank)}</div>
      <p className="lead">
        You finished <strong>{ordinal(view.rank)}</strong> of {view.playerCount} with{' '}
        <strong>{view.score.toLocaleString()}</strong> pts
      </p>
      <div className="card top3">
        <h3>Top 3</h3>
        {view.top.map((e) => (
          <div key={e.id} className="top3-row">
            <span>{['🥇', '🥈', '🥉'][e.rank - 1]} {e.name}</span>
            <span>{e.score.toLocaleString()}</span>
          </div>
        ))}
      </div>
      <button className="btn btn-dark" onClick={onDone}>Join another game</button>
    </div>
  );
}
