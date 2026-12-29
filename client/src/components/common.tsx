import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ActiveCard, CardPublic, GameState, Media, PlayerPublic } from '../../../shared/types.ts';
import { api, ApiError, getPassword, setPassword, type ServerInfo } from '../api.ts';
import { LangSwitch, useI18n } from '../i18n.tsx';

export function TopBar({ back, title, right }: { back?: string; title?: ReactNode; right?: ReactNode }) {
  const { t } = useI18n();
  return (
    <header className="topbar">
      {back ? <Link to={back} className="btn ghost">← {t.back}</Link> : <span className="logo">◆ {t.appName}</span>}
      <h1>{title}</h1>
      <div className="row gap">{right}<LangSwitch /></div>
    </header>
  );
}

/** Asks for the admin password when the server is protected by ADMIN_PASSWORD. */
export function AdminGate({ children }: { children: ReactNode }) {
  const { t, err } = useI18n();
  const [ok, setOk] = useState<boolean | null>(null);
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api<ServerInfo>('/api/info').then(async (info) => {
      if (!info.passwordRequired) return setOk(true);
      try {
        await api('/api/login', 'POST', { password: getPassword() });
        setOk(true);
      } catch {
        setOk(false);
      }
    });
  }, []);

  if (ok === null) return <div className="center muted">{t.loading}</div>;
  if (ok) return <>{children}</>;
  return (
    <div className="page narrow">
      <TopBar back="/" />
      <form
        className="card stack"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api('/api/login', 'POST', { password: pw });
            setPassword(pw);
            setOk(true);
          } catch (e) {
            setError(err(e instanceof ApiError ? e.code : undefined));
          }
        }}
      >
        <label>
          {t.password}
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
        </label>
        {error && <div className="error">{error}</div>}
        <button className="btn primary">{t.login}</button>
      </form>
    </div>
  );
}

export function MediaView({ media, autoPlay }: { media: Media | null; autoPlay?: boolean }) {
  if (!media) return null;
  if (media.type === 'video')
    return <video className="media" src={media.url} controls autoPlay={autoPlay} playsInline />;
  return <img className="media" src={media.url} alt="" />;
}

export function Board({
  state,
  onPick,
  compact,
}: {
  state: GameState;
  onPick?: (c: CardPublic) => void;
  compact?: boolean;
}) {
  return (
    <div
      className={`board ${compact ? 'compact' : ''}`}
      style={{ gridTemplateColumns: `minmax(${compact ? 70 : 140}px, 1.3fr) repeat(${state.cols}, 1fr)` }}
    >
      {state.cards.map((row, r) => (
        <div className="board-row" key={r} style={{ display: 'contents' }}>
          <div className="topic-cell">{state.topics[r]}</div>
          {row.map((c) => {
            const off = c.done || c.empty;
            const active = state.active && state.active.row === c.row && state.active.col === c.col;
            return (
              <button
                key={c.col}
                className={`cell ${off ? 'off' : ''} ${active ? 'active' : ''}`}
                disabled={off || !onPick}
                onClick={() => onPick?.(c)}
              >
                {off ? '' : c.points}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** The opened card, zoomed over the board. */
export function CardOverlay({
  card,
  showAnswer,
  children,
}: {
  card: ActiveCard;
  showAnswer: boolean;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="overlay">
      <div className="big-card zoom-in">
        <div className="big-card-head">
          <span>{card.topic}</span>
          <span className="pts">{card.points}</span>
        </div>
        <div className="big-card-body">
          {!showAnswer ? (
            <>
              <div className="q-text">{card.text}</div>
              <MediaView media={card.media} autoPlay />
            </>
          ) : (
            <div className="reveal flip-in">
              <div className="muted small">{t.correctAnswer}</div>
              <div className="a-text">{card.answer}</div>
              <MediaView media={card.answerMedia} autoPlay />
            </div>
          )}
        </div>
        {children && <div className="big-card-foot">{children}</div>}
      </div>
    </div>
  );
}

export function Countdown({ seconds, total }: { seconds: number | null; total: number }) {
  if (seconds === null) return null;
  const pct = Math.max(0, Math.min(1, seconds / total));
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <div className={`countdown ${seconds <= 3 ? 'urgent' : ''}`}>
      <svg viewBox="0 0 64 64">
        <circle cx="32" cy="32" r={r} className="track" />
        <circle cx="32" cy="32" r={r} className="bar" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} />
      </svg>
      <span>{Math.ceil(seconds)}</span>
    </div>
  );
}

export function Dot({ color }: { color: string }) {
  return <span className="dot" style={{ background: color }} />;
}

export function PlayerChip({ p, highlight, dim }: { p: PlayerPublic; highlight?: boolean; dim?: boolean }) {
  const { t } = useI18n();
  return (
    <div
      className={`chip ${highlight ? 'hl' : ''} ${dim ? 'dim' : ''} ${p.connected ? '' : 'offline'}`}
      style={{ ['--pc' as any]: p.color }}
      title={p.connected ? '' : t.offline}
    >
      <Dot color={p.color} />
      <span className="chip-name">{p.name}</span>
      <span className="chip-score">{p.score}</span>
    </div>
  );
}

export function Scoreboard({ state }: { state: GameState }) {
  const byId = new Map(state.players.map((p) => [p.id, p]));
  const ordered = state.order.map((id) => byId.get(id)!).filter(Boolean);
  return (
    <div className="scoreboard">
      {ordered.map((p) => (
        <PlayerChip
          key={p.id}
          p={p}
          highlight={p.id === state.currentPlayerId || p.id === state.answeringPlayerId}
          dim={state.excludedIds.includes(p.id)}
        />
      ))}
    </div>
  );
}

export function Winners({ state }: { state: GameState }) {
  const { t } = useI18n();
  const sorted = [...state.players].sort((a, b) => b.score - a.score);
  const top = sorted[0]?.score;
  const winners = sorted.filter((p) => p.score === top);
  return (
    <div className="winners">
      <Confetti />
      <div className="muted">{t.gameOver}</div>
      <h1 className="congrats">{t.congratulations}</h1>
      <div className="muted">{winners.length > 1 ? t.winners : t.winner}</div>
      {winners.map((w) => (
        <div key={w.id} className="winner-name" style={{ color: w.color }}>
          {w.name}
        </div>
      ))}
      {winners.length > 0 && (
        <div className="winner-points">
          {top} {t.points}
        </div>
      )}
      <div className="final-list">
        <div className="muted small">{t.finalScores}</div>
        {sorted.map((p, i) => (
          <div key={p.id} className="final-row">
            <span>{i + 1}.</span>
            <Dot color={p.color} />
            <span className="grow">{p.name}</span>
            <b>{p.score}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

function Confetti() {
  const colors = ['#facc15', '#22c55e', '#3b82f6', '#ec4899', '#f97316', '#a855f7'];
  const [pieces] = useState(() =>
    Array.from({ length: 80 }, (_, i) => ({
      left: `${Math.random() * 100}%`,
      background: colors[i % colors.length],
      animationDelay: `${Math.random() * 3}s`,
      animationDuration: `${3 + Math.random() * 3}s`,
    })),
  );
  return (
    <div className="confetti" aria-hidden>
      {pieces.map((style, i) => (
        <i key={i} style={style} />
      ))}
    </div>
  );
}

export function useServerInfo() {
  const [info, setInfo] = useState<ServerInfo | null>(null);
  useEffect(() => {
    api<ServerInfo>('/api/info').then(setInfo).catch(() => {});
  }, []);
  return info;
}

/** URL phones should open: LAN IP instead of localhost, same port as this page. */
export function phoneBaseUrl(info: ServerInfo | null, preferredHost?: string) {
  const { protocol, hostname, port } = window.location;
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  const host = preferredHost || (isLocal ? info?.lan[0] : hostname) || hostname;
  return `${protocol}//${host}${port ? `:${port}` : ''}`;
}
