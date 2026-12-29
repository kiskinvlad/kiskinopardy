import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  DEFAULT_SETTINGS,
  type BoardDetail,
  type BoardInput,
  type Media,
  type Question,
} from '../../../shared/types.ts';
import { api, ApiError, upload } from '../api.ts';
import { AdminGate, MediaView, TopBar } from '../components/common.tsx';
import { useI18n } from '../i18n.tsx';

export function BoardEditor() {
  return (
    <AdminGate>
      <Editor />
    </AdminGate>
  );
}

interface Draft extends BoardInput {}

const emptyDraft = (): Draft => ({
  name: '',
  event: '',
  cols: 5,
  ...DEFAULT_SETTINGS,
  topics: [{ name: '' }, { name: '' }, { name: '' }, { name: '' }, { name: '' }],
});

function Editor() {
  const { t, err } = useI18n();
  const { id } = useParams();
  const nav = useNavigate();
  const isNew = id === 'new';
  const [board, setBoard] = useState<BoardDetail | null>(null);
  const [draft, setDraft] = useState<Draft | null>(isNew ? emptyDraft() : null);
  const [dirty, setDirty] = useState(isNew);
  const [msg, setMsg] = useState('');
  const [editing, setEditing] = useState<{ topicId: number; col: number } | null>(null);

  const applyBoard = (b: BoardDetail) => {
    setBoard(b);
    setDraft({
      name: b.name,
      event: b.event,
      cols: b.cols,
      basePoints: b.basePoints,
      pointStep: b.pointStep,
      negativePoints: b.negativePoints,
      timerSeconds: b.timerSeconds,
      topics: b.topics.map((tp) => ({ id: tp.id, name: tp.name })),
    });
    setDirty(false);
  };

  useEffect(() => {
    if (!isNew) api<BoardDetail>(`/api/boards/${id}`).then(applyBoard);
  }, [id]);

  if (!draft) return <div className="center muted">{t.loading}</div>;

  const set = (patch: Partial<Draft>) => {
    setDraft({ ...draft, ...patch });
    setDirty(true);
  };
  const setTopic = (i: number, name: string) =>
    set({ topics: draft.topics.map((tp, j) => (j === i ? { ...tp, name } : tp)) });
  const moveTopic = (i: number, d: number) => {
    const arr = [...draft.topics];
    const j = i + d;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    set({ topics: arr });
  };

  const save = async (): Promise<BoardDetail | null> => {
    try {
      const b = isNew
        ? await api<BoardDetail>('/api/boards', 'POST', draft)
        : await api<BoardDetail>(`/api/boards/${id}`, 'PUT', draft);
      applyBoard(b);
      setMsg(t.saved);
      setTimeout(() => setMsg(''), 1500);
      if (isNew) nav(`/edit/${b.id}`, { replace: true });
      return b;
    } catch (e) {
      setMsg(err(e instanceof ApiError ? e.code : undefined));
      return null;
    }
  };

  const openCell = async (row: number, col: number) => {
    let b = board;
    if (dirty || !b) b = await save();
    if (!b) return;
    const topic = b.topics[row];
    if (topic) setEditing({ topicId: topic.id, col });
  };

  const points = (col: number) => draft.basePoints + col * draft.pointStep;
  const q = (topicId: number | undefined, col: number) =>
    board?.questions.find((x) => x.topicId === topicId && x.col === col);

  return (
    <div className="page wide">
      <TopBar
        back="/edit"
        title={draft.name || t.newBoard}
        right={
          <>
            {msg && <span className="muted">{msg}</span>}
            {dirty && !msg && <span className="muted small">{t.unsaved}</span>}
            <button className="btn primary" onClick={save}>{t.save}</button>
          </>
        }
      />

      <div className="card settings-grid">
        <label>
          {t.boardName}
          <input value={draft.name} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label>
          {t.eventName}
          <input value={draft.event} onChange={(e) => set({ event: e.target.value })} />
        </label>
        <label>
          {t.pointColumns}
          <input type="number" min={1} max={10} value={draft.cols}
            onChange={(e) => set({ cols: Math.max(1, Math.min(10, Number(e.target.value))) })} />
        </label>
        <label>
          {t.basePoints}
          <input type="number" min={1} step={50} value={draft.basePoints}
            onChange={(e) => set({ basePoints: Number(e.target.value) })} />
        </label>
        <label>
          {t.pointStep}
          <input type="number" min={0} step={50} value={draft.pointStep}
            onChange={(e) => set({ pointStep: Number(e.target.value) })} />
        </label>
        <label>
          {t.timerSeconds}
          <input type="number" min={3} max={120} value={draft.timerSeconds}
            onChange={(e) => set({ timerSeconds: Number(e.target.value) })} />
        </label>
        <label className="check">
          <input type="checkbox" checked={draft.negativePoints}
            onChange={(e) => set({ negativePoints: e.target.checked })} />
          {t.negativePoints}
        </label>
      </div>

      <div className="editor-grid" style={{ gridTemplateColumns: `260px repeat(${draft.cols}, minmax(110px, 1fr))` }}>
        <div className="eg-head">{t.topicsRows}</div>
        {Array.from({ length: draft.cols }, (_, c) => (
          <div key={c} className="eg-head center-text">{points(c)}</div>
        ))}
        {draft.topics.map((tp, r) => (
          <div key={tp.id ?? `n${r}`} style={{ display: 'contents' }}>
            <div className="eg-topic">
              <input value={tp.name} placeholder={`${t.topicName} ${r + 1}`} onChange={(e) => setTopic(r, e.target.value)} />
              <div className="row">
                <button className="icon-btn" onClick={() => moveTopic(r, -1)} title="↑">↑</button>
                <button className="icon-btn" onClick={() => moveTopic(r, 1)} title="↓">↓</button>
                <button className="icon-btn danger" title={t.removeTopic}
                  onClick={() => set({ topics: draft.topics.filter((_, j) => j !== r) })}>✕</button>
              </div>
            </div>
            {Array.from({ length: draft.cols }, (_, c) => {
              const question = q(tp.id, c);
              return (
                <button key={c} className={`eg-cell ${question?.text ? 'filled' : ''}`} onClick={() => openCell(r, c)}>
                  {question?.text ? (
                    <>
                      <span className="eg-q">{question.text}</span>
                      <span className="eg-a">→ {question.answer}</span>
                      {(question.media || question.answerMedia) && <span className="eg-media">🖼</span>}
                    </>
                  ) : (
                    <span className="muted small">+ {t.emptyCard}</span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {draft.topics.length < 12 && (
        <button className="btn" onClick={() => set({ topics: [...draft.topics, { name: '' }] })}>+ {t.addTopic}</button>
      )}

      {editing && board && (
        <QuestionModal
          key={`${editing.topicId}-${editing.col}`}
          topic={board.topics.find((x) => x.id === editing.topicId)?.name ?? ''}
          points={points(editing.col)}
          existing={q(editing.topicId, editing.col)}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            applyBoard(await api<BoardDetail>(`/api/boards/${board.id}`));
          }}
          topicId={editing.topicId}
          col={editing.col}
        />
      )}
    </div>
  );
}

function QuestionModal(props: {
  topicId: number;
  col: number;
  topic: string;
  points: number;
  existing?: Question;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, err } = useI18n();
  const [text, setText] = useState(props.existing?.text ?? '');
  const [answer, setAnswer] = useState(props.existing?.answer ?? '');
  const [media, setMedia] = useState<Media | null>(props.existing?.media ?? null);
  const [answerMedia, setAnswerMedia] = useState<Media | null>(props.existing?.answerMedia ?? null);
  const [error, setError] = useState('');

  const save = async () => {
    try {
      await api('/api/questions', 'PUT', { topicId: props.topicId, col: props.col, text, answer, media, answerMedia });
      props.onSaved();
    } catch (e) {
      setError(err(e instanceof ApiError ? e.code : undefined));
    }
  };
  const clear = async () => {
    await api(`/api/questions?topicId=${props.topicId}&col=${props.col}`, 'DELETE');
    props.onSaved();
  };

  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="modal stack">
        <div className="row between">
          <h3>{props.topic} · {props.points}</h3>
          <button className="icon-btn" onClick={props.onClose}>✕</button>
        </div>
        <label>
          {t.question}
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        </label>
        <MediaPicker label={t.questionMedia} value={media} onChange={setMedia} onError={setError} />
        <label>
          {t.answer}
          <textarea rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)} />
        </label>
        <MediaPicker label={t.answerMedia} value={answerMedia} onChange={setAnswerMedia} onError={setError} />
        {error && <div className="error">{error}</div>}
        <div className="row between">
          <button className="btn danger" onClick={clear}>{t.clearCard}</button>
          <div className="row gap">
            <button className="btn" onClick={props.onClose}>{t.cancel}</button>
            <button className="btn primary" onClick={save}>{t.save}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function MediaPicker({
  label,
  value,
  onChange,
  onError,
}: {
  label: string;
  value: Media | null;
  onChange: (m: Media | null) => void;
  onError: (e: string) => void;
}) {
  const { t, err } = useI18n();
  const [busy, setBusy] = useState(false);
  return (
    <div className="media-picker">
      <div className="small muted">{label}</div>
      {value && (
        <div className="media-preview">
          <MediaView media={value} />
        </div>
      )}
      <div className="row gap">
        <label className="btn">
          {busy ? t.uploading : t.upload}
          <input
            type="file"
            accept="image/*,video/mp4,video/webm,video/quicktime"
            hidden
            disabled={busy}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              setBusy(true);
              try {
                onChange(await upload(f));
              } catch (x) {
                onError(err(x instanceof ApiError ? x.code : undefined));
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
        {value && <button className="btn ghost" onClick={() => onChange(null)}>{t.removeMedia}</button>}
      </div>
    </div>
  );
}
