import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { ClientToServer, GameState, ServerToClient } from '../../shared/types.ts';

export type GameSocket = Socket<ServerToClient, ClientToServer>;

/**
 * Connects to the game server and re-runs `onConnect` after every (re)connect,
 * so phones that sleep or lose Wi-Fi rejoin automatically.
 */
export function useGameSocket(onConnect: (s: GameSocket) => void) {
  const [state, setState] = useState<GameState | null>(null);
  const [connected, setConnected] = useState(false);
  const [offset, setOffset] = useState(0); // serverNow - clientNow
  const ref = useRef<GameSocket | null>(null);
  const cb = useRef(onConnect);
  cb.current = onConnect;

  useEffect(() => {
    const s: GameSocket = io({ transports: ['websocket', 'polling'] });
    ref.current = s;
    s.on('connect', () => {
      setConnected(true);
      cb.current(s);
    });
    s.on('disconnect', () => setConnected(false));
    s.on('state', (st) => {
      setOffset(st.serverNow - Date.now());
      setState(st);
    });
    return () => {
      s.disconnect();
    };
  }, []);

  return { socket: ref, state, connected, offset };
}

/** Seconds remaining until a server deadline, ticking. */
export function useCountdown(deadline: number | null, offset: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!deadline) return;
    const i = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(i);
  }, [deadline]);
  if (!deadline) return null;
  return Math.max(0, (deadline - (now + offset)) / 1000);
}
