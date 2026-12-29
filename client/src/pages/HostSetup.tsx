import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  DEFAULT_SETTINGS,
  type BoardSettings,
  type BoardSummary,
  type CreateGameInput,
  type CreateGameResult,
  type TopicStat,
} from '../../../shared/types.ts';
import { api, ApiError } from '../api.ts';
import { AdminGate, phoneBaseUrl, TopBar, useServerInfo } from '../components/common.tsx';
import { useI18n } from '../i18n.tsx';

export function HostSetup() {
  return (
    <AdminGate>
      <Setup />
    </AdminGate>
  );
}

type Kind = 'board' | 'topics' | 'random';

function Setup() {
  const { t, err } = useI18n();
  const nav = useNavigate();
  const info = useServerInfo();
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [topics, setTopics] = useState<TopicStat[]>([]);
  const [code, setCode] = useState('');
  const [kind, setKind] = useState<Kind>('board');
  const [boardId, setBoardId] = useState<number | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [rows, setRows] = useState(5);
  const [cols, setCols] = useState(5);
  const [settings, setSettings] = useState<BoardSettings>(DEFAULT_SETTINGS);
  const [host, setHost] = useState('');
  const [error, setError] = useState('');
  const [created, setCreated] = useState<CreateGameResult | null>(null);

  useEffect(() => {
    api<BoardSummary[]>('/api/boards').then((b) => {
      setBoards(b);
      if (b[0]) selectBoard(b[0]);
    });
    api<TopicStat[]>('/api/topics').then(setTopics);
  }, []);
  useEffect(() => {
    if (info && !host) setHost(info.lan[0] ?? '');
  }, [info]);

  const selectBoard = (b: BoardSummary) => {
    setBoardId(b.id);
    setRows(b.rows);
    setCols(b.cols);
    setSettings({
      basePoints: b.basePoints,
      pointStep: b.pointStep,
      negativePoints: b.negativePoints,
      timerSeconds: b.timerSeconds,
    });
  };
  const board = boards.find((b) => b.id === boardId);
  const maxRows = kind === 'board' ? board?.rows ?? 1 : 12;
  const maxCols = kind === 'board' ? board?.cols ?? 1 : 10;

  const create = async () => {
    setError('');
    const source: CreateGameInput['source'] =
      kind === 'board' ? { kind, boardId: boardId! } : kind === 'topics' ? { kind, topics: chosen } : { kind };
    try {
      const r = await api<CreateGameResult>('/api/games', 'POST', {
        code,
        source,
        rows: kind === 'topics' ? chosen.length : rows,
        cols,
        settings,
      } satisfies CreateGameInput);
      localStorage.setItem(`admin:${r.code}`, r.adminToken);
      setCreated(r);
    } catch (e) {
      setError(err(e instanceof ApiError ? e.code : undefined));
    }
  };

  const base = phoneBaseUrl(info, host);
  const hostQuery = host ? `?host=${encodeURIComponent(host)}` : '';

  if (created) {
    const controlUrl = `${base}/control/${created.code}#${created.adminToken}`;
    return (
      <div className="page narrow">
        <TopBar back="/host" title={`${t.sessionNumber}: ${created.code}`} />
        <div className="card stack center-text">
          <h2>{t.adminControl}</h2>
          <p className="muted">{t.adminScan}</p>
          <div className="qr-box"><QRCodeSVG value={controlUrl} size={240} marginSize={2} /></div>
          <a className="btn" href={`/control/${created.code}#${created.adminToken}`} target="_blank" rel="noreferrer">
            {t.openAdminHere}
          </a>
          <button className="btn primary big" onClick={() => nav(`/screen/${created.code}${hostQuery}`)}>
            {t.continueToScreen} →
          </button>
          <p className="muted small">{t.sameWifi}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page narrow">
      <TopBar back="/" title={t.newGame} />
      <div className="card stack">
        <label>
          {t.sessionNumber}
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder={t.sessionNumberHint} />
        </label>

        <div>
          <div className="small muted">{t.boardSource}</div>
          <div className="segmented">
            {(['board', 'topics', 'random'] as Kind[]).map((k) => (
              <button key={k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>
                {k === 'board' ? t.sourceBoard : k === 'topics' ? t.sourceTopics : t.sourceRandom}
              </button>
            ))}
          </div>
        </div>

        {kind === 'board' && (
          <label>
            {t.selectBoard}
            <select value={boardId ?? ''} onChange={(e) => {
              const b = boards.find((x) => x.id === Number(e.target.value));
              if (b) selectBoard(b);
            }}>
              {boards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}{b.event ? ` — ${b.event}` : ''} ({b.rows}×{b.cols})
                </option>
              ))}
            </select>
          </label>
        )}

        {kind === 'topics' && (
          <div>
            <div className="small muted">{t.selectTopics}</div>
            <div className="topic-chips">
              {topics.map((tp) => {
                const on = chosen.includes(tp.name);
                return (
                  <button key={tp.name} className={`tchip ${on ? 'on' : ''}`}
                    onClick={() => setChosen(on ? chosen.filter((x) => x !== tp.name) : [...chosen, tp.name])}>
                    {on && <b>{chosen.indexOf(tp.name) + 1}. </b>}
                    {tp.name} <span className="muted">({tp.questionCount})</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="row gap wrap">
          {kind !== 'topics' && (
            <label className="grow">
              {t.rows}
              <input type="number" min={1} max={maxRows} value={rows}
                onChange={(e) => setRows(Math.max(1, Math.min(maxRows, Number(e.target.value))))} />
            </label>
          )}
          <label className="grow">
            {t.columns}
            <input type="number" min={1} max={maxCols} value={cols}
              onChange={(e) => setCols(Math.max(1, Math.min(maxCols, Number(e.target.value))))} />
          </label>
          <label className="grow">
            {t.basePoints}
            <input type="number" value={settings.basePoints}
              onChange={(e) => setSettings({ ...settings, basePoints: Number(e.target.value) })} />
          </label>
          <label className="grow">
            {t.pointStep}
            <input type="number" value={settings.pointStep}
              onChange={(e) => setSettings({ ...settings, pointStep: Number(e.target.value) })} />
          </label>
          <label className="grow">
            {t.timerSeconds}
            <input type="number" min={3} max={120} value={settings.timerSeconds}
              onChange={(e) => setSettings({ ...settings, timerSeconds: Number(e.target.value) })} />
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={settings.negativePoints}
            onChange={(e) => setSettings({ ...settings, negativePoints: e.target.checked })} />
          {t.negativePoints}
        </label>

        {info && info.lan.length > 0 && (
          <label>
            {t.networkAddress}
            <select value={host} onChange={(e) => setHost(e.target.value)}>
              {info.lan.map((a) => <option key={a} value={a}>{a}</option>)}
              <option value={window.location.hostname}>{window.location.hostname}</option>
            </select>
          </label>
        )}

        {error && <div className="error">{error}</div>}
        <button
          className="btn primary big"
          disabled={(kind === 'board' && !boardId) || (kind === 'topics' && !chosen.length)}
          onClick={create}
        >
          {t.startSession}
        </button>
      </div>
    </div>
  );
}
