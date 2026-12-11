import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { socket, emit, useConnected, useCountdown } from './socket.js';
import { CHOICES, ConnectionBanner, LeaderboardTable, Podium } from './shared.jsx';
import HostSetup from './HostSetup.jsx';
import {
  getAudioState,
  playReveal,
  setMuted,
  startLounge,
  startParty,
  startTicking,
  subscribeAudio,
  unlockAudio,
} from './audio.js';

const SESSION_KEY = 'trivia:host';

export default function Host() {
  const connected = useConnected();
  const [view, setView] = useState(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const onView = (v) => setView(v);
    const onClosed = (reason) => {
      sessionStorage.removeItem(SESSION_KEY);
      setView(null);
      setNotice(reason);
    };
    const resume = async () => {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return;
      const res = await emit('host:resume', JSON.parse(raw));
      if (res?.error) {
        sessionStorage.removeItem(SESSION_KEY);
        setView(null);
      } else setView(res.view);
    };
    socket.on('host:view', onView);
    socket.on('game:closed', onClosed);
    socket.on('connect', resume);
    if (socket.connected) resume();
    return () => {
      socket.off('host:view', onView);
      socket.off('game:closed', onClosed);
      socket.off('connect', resume);
    };
  }, []);

  useGameAudio(view);

  const closeGame = async () => {
    await emit('host:close');
    sessionStorage.removeItem(SESSION_KEY);
    setView(null);
  };

  return (
    <div className="host-screen" onPointerDown={unlockAudio}>
      <ConnectionBanner connected={connected} />
      {view && <SoundToggle />}
      {!view && (
        <HostSetup
          notice={notice}
          onCreated={(session, v) => {
            sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
            setNotice('');
            setView(v);
          }}
        />
      )}
      {view?.type === 'lobby' && <HostLobby view={view} onClose={closeGame} />}
      {view?.type === 'question' && <HostQuestion view={view} />}
      {view?.type === 'reveal' && <HostReveal view={view} />}
      {view?.type === 'ended' && <HostFinal view={view} onClose={closeGame} />}
    </div>
  );
}

/** Lounge music in the lobby, ticking during questions, a chime on reveal, party music on final results. */
function useGameAudio(view) {
  const viewRef = useRef(view);
  viewRef.current = view;
  const loungeOn = view?.type === 'lobby';
  const partyOn = view?.type === 'ended';
  const questionKey = view?.type === 'question' ? `${view.pin}:${view.index}` : null;
  const revealKey = view?.type === 'reveal' ? `${view.pin}:${view.index}` : null;

  useEffect(() => (loungeOn ? startLounge() : undefined), [loungeOn]);
  useEffect(() => (partyOn ? startParty() : undefined), [partyOn]);

  useEffect(() => {
    if (!questionKey) return undefined;
    const v = viewRef.current;
    return startTicking(Date.now() + v.remainingMs, v.timeLimit * 1000);
  }, [questionKey]);

  useEffect(() => {
    if (revealKey) playReveal();
  }, [revealKey]);
}

function SoundToggle() {
  const [state, setState] = useState(getAudioState);
  useEffect(() => subscribeAudio(setState), []);

  if (state.blocked) {
    return (
      <button className="sound-toggle blocked" onClick={unlockAudio}>
        🔇 Click to enable sound
      </button>
    );
  }
  return (
    <button
      className="sound-toggle"
      onClick={() => setMuted(!state.muted)}
      title={state.muted ? 'Unmute' : 'Mute'}
    >
      {state.muted ? '🔇' : '🔊'}
    </button>
  );
}

function useActionError() {
  const [error, setError] = useState('');
  const run = async (event, payload) => {
    setError('');
    const res = await emit(event, payload);
    if (res?.error) setError(res.error);
    return res;
  };
  return [error, run];
}

/* ---------------- Live game views ---------------- */

function HostLobby({ view, onClose }) {
  const [error, run] = useActionError();
  const joinUrl = `${window.location.origin}/?pin=${view.pin}`;
  return (
    <div className="lobby">
      <div className="lobby-top">
        <div className="pin-box">
          <div className="pin-label">Join at <strong>{window.location.host}</strong> with Game PIN:</div>
          <div className="pin">{view.pin}</div>
        </div>
        <div className="qr-box">
          <QRCodeSVG value={joinUrl} size={140} />
        </div>
      </div>

      <div className="lobby-bar">
        <span className="player-count">👤 {view.players.length} / {view.maxPlayers}</span>
        <span className="muted">{view.totalQuestions} questions</span>
        <div className="spacer" />
        <button className="btn btn-light" onClick={onClose}>Cancel game</button>
        <button className="btn btn-green btn-lg" disabled={!view.players.length} onClick={() => run('host:start')}>
          Start
        </button>
      </div>
      {error && <p className="error center">{error}</p>}

      <div className="player-cloud">
        {view.players.length === 0 && <p className="waiting">Waiting for players…</p>}
        {view.players.map((p) => (
          <button
            key={p.id}
            className={`player-chip ${p.connected ? '' : 'offline'}`}
            title="Click to remove"
            onClick={() => confirm(`Remove ${p.name}?`) && run('host:kick', { playerId: p.id })}
          >
            {p.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function HostQuestion({ view }) {
  const secondsLeft = useCountdown(view);
  const [error, run] = useActionError();
  const pct = view.timeLimit ? (secondsLeft / view.timeLimit) * 100 : 0;

  return (
    <div className="stage">
      <div className="stage-top">
        <span className="q-counter">{view.index + 1} of {view.totalQuestions}</span>
        <button className="btn btn-light" onClick={() => run('host:reveal')}>Skip</button>
      </div>
      <h1 className="stage-question">{view.question}</h1>
      <div className="stage-middle">
        <div className={`timer-circle ${secondsLeft <= 5 ? 'urgent' : ''}`}>{secondsLeft}</div>
        <div className="answers-count">
          <div className="answers-num">{view.answered}</div>
          <div>Answer{view.answered === 1 ? '' : 's'}</div>
          <div className="muted small">of {view.players.length}</div>
        </div>
      </div>
      <div className="time-bar"><div style={{ width: `${pct}%` }} /></div>
      {error && <p className="error center">{error}</p>}
      <div className="stage-options">
        {view.options.map((o, i) => (
          <div key={i} className={`stage-option bg-${CHOICES[i].color}`}>
            <span className="opt-shape">{CHOICES[i].shape}</span>
            <span>{o}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function HostReveal({ view }) {
  const [error, run] = useActionError();
  const max = Math.max(1, ...view.counts);
  return (
    <div className="stage">
      <div className="stage-top">
        <span className="q-counter">{view.index + 1} of {view.totalQuestions}</span>
        <button className="btn btn-green btn-lg" onClick={() => run('host:next')}>
          {view.isLast ? 'Final results →' : 'Next →'}
        </button>
      </div>
      <h1 className="stage-question">{view.question}</h1>
      {error && <p className="error center">{error}</p>}
      <div className="reveal-body">
        <div className="bars">
          {view.counts.map((n, i) => (
            <div key={i} className={`bar-col ${i === view.correctAnswer ? '' : 'dim'}`}>
              <div className="bar-num">{n}</div>
              <div className={`bar bg-${CHOICES[i].color}`} style={{ height: `${(n / max) * 100}%` }} />
              <div className={`bar-label bg-${CHOICES[i].color}`}>
                {CHOICES[i].shape} {i === view.correctAnswer && '✔'}
              </div>
            </div>
          ))}
        </div>
        <div className="card mini-board">
          <h3>Scoreboard</h3>
          <LeaderboardTable entries={view.leaderboard} />
        </div>
      </div>
      <div className="stage-options">
        {view.options.map((o, i) => (
          <div key={i} className={`stage-option bg-${CHOICES[i].color} ${i === view.correctAnswer ? 'correct' : 'dim'}`}>
            <span className="opt-shape">{CHOICES[i].shape}</span>
            <span>{o}</span>
            {i === view.correctAnswer && <span className="tick">✔</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function HostFinal({ view, onClose }) {
  return (
    <div className="final">
      <h1 className="logo">🏆 Final Results 🏆</h1>
      <Podium entries={view.leaderboard.slice(0, 3)} />
      <div className="card full-board">
        <h2>Full leaderboard</h2>
        {view.leaderboard.length ? <LeaderboardTable entries={view.leaderboard} /> : <p>No players.</p>}
      </div>
      <button className="btn btn-green btn-lg" onClick={onClose}>New game</button>
    </div>
  );
}
