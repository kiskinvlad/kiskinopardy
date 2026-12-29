import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import type { GameState } from '../../../shared/types.ts';
import {
  Board,
  CardOverlay,
  Countdown,
  Dot,
  phoneBaseUrl,
  Scoreboard,
  useServerInfo,
  Winners,
} from '../components/common.tsx';
import { useI18n } from '../i18n.tsx';
import { useCountdown, useGameSocket } from '../socket.ts';

/** The big shared screen (TV / projector). Never shows the answer before reveal. */
export function Screen() {
  const { code = '' } = useParams();
  const [params] = useSearchParams();
  const { t, err } = useI18n();
  const info = useServerInfo();
  const [error, setError] = useState('');
  const { state, connected, offset } = useGameSocket((s) =>
    s.emit('screen:join', { code }, (r) => setError(r.ok ? '' : err(r.error))),
  );
  const left = useCountdown(state?.deadline ?? null, offset);

  if (error) return <div className="center big-msg">{error}</div>;
  if (!state) return <div className="center muted">{t.connecting}</div>;

  const joinUrl = `${phoneBaseUrl(info, params.get('host') ?? undefined)}/join/${state.code}`;
  const name = (id: string | null) => state.players.find((p) => p.id === id);

  return (
    <div className="screen">
      {!connected && <div className="conn-banner">{t.connecting}</div>}
      {state.phase === 'lobby' && <Lobby state={state} joinUrl={joinUrl} />}
      {state.phase === 'finished' && <Winners state={state} />}
      {state.phase !== 'lobby' && state.phase !== 'finished' && (
        <>
          <div className="screen-status">
            <TurnLine state={state} />
            <div className="session-tag">#{state.code}</div>
          </div>
          <Board state={state} />
          <Scoreboard state={state} />
          {state.active && (
            <CardOverlay card={state.active} showAnswer={state.phase === 'reveal'}>
              <StatusBar state={state} left={left} name={name} />
            </CardOverlay>
          )}
        </>
      )}
    </div>
  );
}

function TurnLine({ state }: { state: GameState }) {
  const { t } = useI18n();
  const cur = state.players.find((p) => p.id === state.currentPlayerId);
  if (!cur) return <div />;
  return (
    <div className="turn-line">
      {t.turnOf}: <Dot color={cur.color} /> <b style={{ color: cur.color }}>{cur.name}</b>
      {state.phase === 'picking' && <span className="muted"> — {t.picks}</span>}
    </div>
  );
}

function StatusBar({
  state,
  left,
  name,
}: {
  state: GameState;
  left: number | null;
  name: (id: string | null) => GameState['players'][number] | undefined;
}) {
  const { t } = useI18n();
  const ans = name(state.answeringPlayerId);
  const last = state.lastResult;
  const lastP = name(last?.playerId ?? null);
  const total = state.settings.timerSeconds;

  if (state.phase === 'reveal') {
    if (last?.correct && lastP)
      return (
        <div className="result good pop">
          ✓ {t.correct} <b style={{ color: lastP.color }}>{lastP.name}</b> +{last.delta}
        </div>
      );
    return <div className="result neutral pop">{t.nobodyBuzzed}</div>;
  }

  return (
    <div className="status-bar">
      {last && !last.correct && lastP && (
        <div className="result bad shake">
          ✗ {lastP.name} {last.delta ? last.delta : ''}
        </div>
      )}
      {(state.phase === 'question' || state.phase === 'answering' || state.phase === 'buzzAnswer') && ans && (
        <div className="answering-now">
          <Dot color={ans.color} /> <b style={{ color: ans.color }}>{ans.name}</b> — {t.answering}
        </div>
      )}
      {state.phase === 'buzzing' && <div className="buzz-now pulse">{t.buzzNow}</div>}
      <Countdown seconds={left} total={total} />
    </div>
  );
}

function Lobby({ state, joinUrl }: { state: GameState; joinUrl: string }) {
  const { t } = useI18n();
  return (
    <div className="lobby">
      <div className="lobby-qr">
        <h2>{t.scanToJoin}</h2>
        <div className="qr-box"><QRCodeSVG value={joinUrl} size={320} marginSize={2} /></div>
        <div className="muted">
          {t.orOpen} <b>{joinUrl.replace(/\/join\/.*/, '/join')}</b> {t.andEnter}
        </div>
        <div className="session-big">{state.code}</div>
      </div>
      <div className="lobby-players">
        <h2>
          {t.players} {state.players.length}/{state.maxPlayers}
        </h2>
        {state.players.length === 0 && <div className="muted pulse">{t.waitingPlayers}</div>}
        <div className="lobby-list">
          {state.players.map((p) => (
            <div key={p.id} className={`lobby-player pop ${p.connected ? '' : 'offline'}`} style={{ borderColor: p.color }}>
              <Dot color={p.color} /> {p.name}
              {state.firstPlayerId === p.id && <span className="badge">1</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
