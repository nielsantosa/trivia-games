import { io } from 'socket.io-client';
import { useEffect, useRef, useState } from 'react';

export const SERVER_URL =
  import.meta.env.VITE_SERVER_URL ||
  (import.meta.env.DEV
    ? `${window.location.protocol}//${window.location.hostname}:3001`
    : window.location.origin);

export const socket = io(SERVER_URL, { transports: ['websocket', 'polling'] });

export function emit(event, payload = {}) {
  return new Promise((resolve) => {
    socket.timeout(15000).emit(event, payload, (err, res) => {
      resolve(err ? { error: 'The server did not respond. It may be waking up, try again.' } : res);
    });
  });
}

export function useConnected() {
  const [connected, setConnected] = useState(socket.connected);
  useEffect(() => {
    const on = () => setConnected(true);
    const off = () => setConnected(false);
    socket.on('connect', on);
    socket.on('disconnect', off);
    return () => {
      socket.off('connect', on);
      socket.off('disconnect', off);
    };
  }, []);
  return connected;
}

/** Seconds left in the current question, tracked locally from the server's remainingMs. */
export function useCountdown(view) {
  const [endsAt, setEndsAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const keyRef = useRef(null);

  useEffect(() => {
    if (view?.type !== 'question') {
      keyRef.current = null;
      return;
    }
    const key = `${view.pin}:${view.index}`;
    if (keyRef.current !== key) {
      keyRef.current = key;
      setEndsAt(Date.now() + view.remainingMs);
    }
  }, [view]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, []);

  return Math.max(0, Math.ceil((endsAt - now) / 1000));
}
