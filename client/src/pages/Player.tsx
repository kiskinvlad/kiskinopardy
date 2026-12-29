import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PLAYER_COLORS, type GameState, type PlayerPublic } from '../../../shared/types.ts';
import { Board, CardOverlay, Countdown, Dot, Winners } from '../components/common.tsx';
import { LangSwitch, useI18n } from '../i18n.tsx';
import { useCountdown, useGameSocket, type GameSocket } from '../socket.ts';

export function PlayerPage() {
  const { code } = useParams();
  return code ? <Play code={code} /> : <EnterCode />;
}

function EnterCode() {
  const { t } = useI18n();
  const nav = useNavigate();
  const [code, setCode] = useState('');
  return (
    <div className="phone center">
      <div className="phone-lang"><LangSwitch /></div>
      <form className="card stack" onSubmit={(e) => { e.preventDefault(); code.trim() && nav(`/join/${code.trim()}`); }}>
        <h2>{t.joinGame}</h2>
        <label>
          {t.enterSession}
          <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoFocus className="code-input" />
        </label>
        <button className="btn primary big">{t.join}</button>
      </form>
    </div>
  );
}

const vibrate = (ms: number | number[]) => navigator.vibrate?.(ms);

function Play({ code }: { code: string }) {
  const { t, err, locale } = useI18n();
  const [me, setMe] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [kicked, setKicked] = useState(false);
  const key = `player:${code}`;

  const { socket, state, connected, offset } = useGameSocket((s) => {
    s.off('kicked').on('kicked', () => {
      localStorage.removeItem(key);
      setKicked(true);
    });
    s.emit('player:join', { code, token: localStorage.getItem(key) ?? undefined, locale }, (r) => {
      if (!r.ok) return setError(err(r.error));
      setError('');
      localStorage.setItem(key, r.token!);
      setMe(r.playerId!);
    });
  });
  const left = useCountdown(state?.deadline ?? null, offset);

  // Haptic nudges for "your turn" and "buzzer open".
  const prev = useRef<string>('');
  useEffect(() => {
    if (!state || !me) return;
    const sig = `${state.phase}:${state.currentPlayerId}`;
    if (sig === prev.current) return;
    prev.current = sig;
    if (state.phase === 'picking' && state.currentPlayerId === me) vibrate(200);
    if (state.phase === 'buzzing' && !state.excludedIds.includes(me)) vibrate([80, 60, 80]);
  }, [state, me]);

  if (kicked) return <div className="phone center big-msg">{t.kicked}</div>;
  if (error) return <div className="phone center big-msg">{error}</div>;
  const player = state?.players.find((p) => p.id === me);
  if (!state || !player || !socket.current) return <div className="phone center muted">{t.connecting}</div>;
  const s = socket.current;

  return (
    <div className="phone" style={{ ['--pc' as any]: player.color }}>
      <header className="phone-head">
        <Dot color={player.color} />
        <b className="grow ellipsis">{player.name}</b>
        <span className="phone-score">{player.score}</span>
        {!connected && <span className="error small">●</span>}
      </header>
      <main className="phone-main">
        {state.phase === 'lobby' && <PlayerLobby state={state} me={player} s={s} />}
        {state.phase === 'finished' && <Winners state={state} />}
        {state.phase !== 'lobby' && state.phase !== 'finished' && (
          <PlayerGame state={state} me={player} s={s} left={left} />
        )}
      </main>
    </div>
  );
}

function PlayerLobby({ state, me, s }: { state: GameState; me: PlayerPublic; s: GameSocket }) {
  const { t, err } = useI18n();
  const [name, setName] = useState(me.name);
  const [error, setError] = useState('');
  const taken = new Set(state.players.filter((p) => p.id !== me.id).map((p) => p.color));
  const update = (p: { name?: string; color?: string }) =>
    s.emit('player:update', p, (r) => setError(r.ok ? '' : err(r.error)));

  return (
    <div className="stack">
      <div className="phone-lang"><LangSwitch /></div>
      <label>
        {t.yourName}
        <form className="row gap" onSubmit={(e) => { e.preventDefault(); update({ name }); }}>
          <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} onBlur={() => name !== me.name && update({ name })} />
          <button className="btn">✓</button>
        </form>
      </label>
      <div>
        <div className="small muted">{t.yourColor}</div>
        <div className="color-grid">
          {PLAYER_COLORS.map((c) => (
            <button
              key={c}
              className={`color-btn ${me.color === c ? 'sel' : ''}`}
              style={{ background: c }}
              disabled={taken.has(c)}
              onClick={() => update({ color: c })}
              aria-label={c}
            />
          ))}
        </div>
      </div>
      {error && <div className="error">{error}</div>}
      <div className="muted center-text pulse">{t.waitingStart}</div>
      <div className="lobby-mini">
        {state.players.map((p) => (
          <span key={p.id} className="mini-chip"><Dot color={p.color} /> {p.name}</span>
        ))}
      </div>
    </div>
  );
}

function PlayerGame({ state, me, s, left }: { state: GameState; me: PlayerPublic; s: GameSocket; left: number | null }) {
  const { t } = useI18n();
  const p = (id: string | null) => state.players.find((x) => x.id === id);
  const cur = p(state.currentPlayerId);
  const ans = p(state.answeringPlayerId);
  const myTurn = state.currentPlayerId === me.id;
  const excluded = state.excludedIds.includes(me.id);
  const total = state.settings.timerSeconds;

  switch (state.phase) {
    case 'picking':
      return myTurn ? (
        <div className="stack">
          <div className="your-turn pop">{t.yourTurn}</div>
          <Board state={state} compact onPick={(c) => s.emit('player:pick', { row: c.row, col: c.col })} />
        </div>
      ) : (
        <div className="stack">
          <div className="wait-line">
            {cur && <><Dot color={cur.color} /> <b>{cur.name}</b> {t.waitTurn}…</>}
          </div>
          <Board state={state} compact />
        </div>
      );

    case 'question':
    case 'answering':
      if (state.answeringPlayerId === me.id && state.active)
        return (
          <CardOverlay card={state.active} showAnswer={false}>
            <div className="status-bar">
              <div className="answer-now">{t.answerOutLoud}</div>
              <Countdown seconds={left} total={total} />
            </div>
          </CardOverlay>
        );
      return (
        <div className="center-col">
          <div className="muted">{state.active?.topic} · {state.active?.points}</div>
          {ans && <div className="wait-line"><Dot color={ans.color} /> <b>{ans.name}</b> {t.answering}</div>}
          <Countdown seconds={left} total={total} />
        </div>
      );

    case 'buzzing':
      if (excluded)
        return (
          <div className="center-col">
            <div className="muted">{t.alreadyAnswered}</div>
            <Countdown seconds={left} total={total} />
          </div>
        );
      return (
        <div className="center-col">
          <button className="buzzer" onPointerDown={() => { vibrate(50); s.emit('player:buzz'); }}>
            {t.buzz}
          </button>
          <Countdown seconds={left} total={total} />
        </div>
      );

    case 'buzzAnswer':
      if (state.answeringPlayerId === me.id && state.active)
        return (
          <CardOverlay card={state.active} showAnswer={false}>
            <div className="answer-now pop">{t.youBuzzed}</div>
          </CardOverlay>
        );
      return (
        <div className="center-col">
          {ans && <div className="wait-line big"><Dot color={ans.color} /> <b>{ans.name}</b> {t.someoneBuzzed}</div>}
        </div>
      );

    case 'reveal': {
      const last = state.lastResult;
      const winner = p(last?.playerId ?? null);
      return (
        <div className="center-col stack">
          {last?.correct && winner ? (
            <div className={`result good pop`}>
              ✓ {winner.id === me.id ? t.you : winner.name} +{last.delta}
            </div>
          ) : (
            <div className="result neutral">{t.nobodyBuzzed}</div>
          )}
          <div className="muted small">{t.correctAnswer}</div>
          <div className="a-text">{state.active?.answer}</div>
        </div>
      );
    }
    default:
      return null;
  }
}
