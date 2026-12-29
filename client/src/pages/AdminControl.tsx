import { useState } from 'react';
import { useParams } from 'react-router-dom';
import type { GameState, PlayerPublic } from '../../../shared/types.ts';
import { Board, Countdown, Dot, MediaView, Winners } from '../components/common.tsx';
import { LangSwitch, useI18n } from '../i18n.tsx';
import { useCountdown, useGameSocket, type GameSocket } from '../socket.ts';

/** The admin's private remote (phone/tablet): sees answers, judges, drives the game. */
export function AdminControl() {
  const { code = '' } = useParams();
  const { t, err } = useI18n();
  const [error, setError] = useState('');

  // Token travels in the URL hash (never sent to the server in HTTP logs); remember it.
  const hash = window.location.hash.slice(1);
  if (hash) {
    localStorage.setItem(`admin:${code}`, hash);
    history.replaceState(null, '', window.location.pathname);
  }
  const token = hash || localStorage.getItem(`admin:${code}`) || '';

  const { socket, state, connected, offset } = useGameSocket((s) =>
    s.emit('admin:join', { code, token }, (r) => setError(r.ok ? '' : err(r.error))),
  );
  const left = useCountdown(state?.deadline ?? null, offset);

  if (error) return <div className="center big-msg">{error}</div>;
  if (!state || !socket.current) return <div className="center muted">{t.connecting}</div>;
  const s = socket.current;

  return (
    <div className="admin">
      <header className="admin-head">
        <b>#{state.code}</b>
        <span className="muted small">{t.adminControl}</span>
        {!connected && <span className="error small">{t.connecting}</span>}
        <LangSwitch />
      </header>
      {state.phase === 'lobby' && <AdminLobby state={state} s={s} />}
      {state.phase === 'finished' && <Winners state={state} />}
      {state.phase !== 'lobby' && state.phase !== 'finished' && <AdminGame state={state} s={s} left={left} />}
      {state.phase !== 'lobby' && <AdminPlayers state={state} s={s} />}
    </div>
  );
}

function AdminLobby({ state, s }: { state: GameState; s: GameSocket }) {
  const { t, err } = useI18n();
  const [error, setError] = useState('');
  return (
    <section className="stack">
      <h3>
        {t.players} {state.players.length}/{state.maxPlayers}
      </h3>
      <div className="small muted">{t.firstPlayer}</div>
      <label className="radio-row">
        <input type="radio" checked={!state.firstPlayerId} onChange={() => s.emit('admin:setFirst', { playerId: null })} />
        🎲 {t.random}
      </label>
      {state.players.map((p) => (
        <div key={p.id} className="radio-row">
          <label className="grow row gap">
            <input type="radio" checked={state.firstPlayerId === p.id}
              onChange={() => s.emit('admin:setFirst', { playerId: p.id })} />
            <Dot color={p.color} /> {p.name}
            {!p.connected && <span className="muted small">({t.offline})</span>}
          </label>
          <button className="btn ghost small" onClick={() => confirm(t.confirmKick) && s.emit('admin:kick', { playerId: p.id })}>
            {t.kick}
          </button>
        </div>
      ))}
      {error && <div className="error">{error}</div>}
      <button
        className="btn primary big"
        disabled={!state.players.length}
        onClick={() => s.emit('admin:start', (r) => setError(r.ok ? '' : err(r.error)))}
      >
        {t.startGame}
      </button>
    </section>
  );
}

function AdminGame({ state, s, left }: { state: GameState; s: GameSocket; left: number | null }) {
  const { t } = useI18n();
  const p = (id: string | null) => state.players.find((x) => x.id === id);
  const cur = p(state.currentPlayerId);
  const ans = p(state.answeringPlayerId);
  const a = state.active;
  const judge = (correct: boolean) => s.emit('admin:judge', { correct });

  return (
    <section className="stack">
      <div className="turn-line">
        {t.turnOf}: {cur && <><Dot color={cur.color} /> <b>{cur.name}</b></>}
      </div>

      {state.phase === 'picking' && (
        <>
          <div className="muted">{t.waitingPick}</div>
          <div className="small muted">{t.pickForPlayer}</div>
          <Board state={state} compact onPick={(c) => s.emit('admin:pick', { row: c.row, col: c.col })} />
          <button className="btn" onClick={() => s.emit('admin:skipTurn')}>{t.skipTurn}</button>
        </>
      )}

      {a && (
        <div className="admin-card">
          <div className="row between">
            <b>{a.topic}</b>
            <b className="pts">{a.points}</b>
          </div>
          <div className="q-text small-q">{a.text}</div>
          <MediaView media={a.media} />
          <div className="secret">
            <div className="small muted">{t.hiddenAnswer}</div>
            <div className="a-text small-a">{a.answer}</div>
            <MediaView media={a.answerMedia} />
          </div>
        </div>
      )}

      {a && state.phase !== 'reveal' && (
        <div className="admin-status">
          {ans ? (
            <div><Dot color={ans.color} /> <b>{ans.name}</b> — {t.answering}</div>
          ) : state.phase === 'buzzing' ? (
            <div className="pulse">{t.buzzOpen}</div>
          ) : (
            <div className="muted">{t.noAnswerer}</div>
          )}
          <Countdown seconds={left} total={state.settings.timerSeconds} />
        </div>
      )}

      {state.phase === 'question' && (
        <button className="btn primary big" onClick={() => s.emit('admin:shown')}>⏱ {t.showQuestionStart}</button>
      )}
      {(state.phase === 'question' || state.phase === 'answering' || state.phase === 'buzzAnswer') && ans && (
        <div className="judge">
          <button className="btn good big" onClick={() => judge(true)}>✓ {t.markCorrect}</button>
          <button className="btn bad big" onClick={() => judge(false)}>✗ {t.markIncorrect}</button>
        </div>
      )}
      {state.phase === 'reveal' && (
        <button className="btn primary big" onClick={() => s.emit('admin:next')}>{t.nextCard} →</button>
      )}
    </section>
  );
}

function AdminPlayers({ state, s }: { state: GameState; s: GameSocket }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  const byId = new Map(state.players.map((p) => [p.id, p]));
  const ordered = state.order.map((id) => byId.get(id)).filter(Boolean) as PlayerPublic[];
  const step = state.settings.pointStep || 100;
  return (
    <section className="stack admin-players">
      <h3>{t.score}</h3>
      {ordered.map((p) => (
        <div key={p.id} className={`admin-player ${p.connected ? '' : 'offline'}`}>
          <button className="row gap grow plain" onClick={() => setOpen(open === p.id ? null : p.id)}>
            <Dot color={p.color} />
            <span className="grow">{p.name}{p.id === state.currentPlayerId ? ' ◀' : ''}</span>
            <b>{p.score}</b>
          </button>
          {open === p.id && (
            <div className="row gap wrap">
              <span className="small muted">{t.adjustScore}</span>
              <button className="btn small" onClick={() => s.emit('admin:adjust', { playerId: p.id, delta: -step })}>−{step}</button>
              <button className="btn small" onClick={() => s.emit('admin:adjust', { playerId: p.id, delta: step })}>+{step}</button>
              <button className="btn ghost small" onClick={() => confirm(t.confirmKick) && s.emit('admin:kick', { playerId: p.id })}>
                {t.kick}
              </button>
            </div>
          )}
        </div>
      ))}
      {state.phase !== 'finished' && (
        <button className="btn danger" onClick={() => confirm(t.confirmEnd) && s.emit('admin:end')}>{t.endGame}</button>
      )}
    </section>
  );
}
