import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { BoardSummary } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { AdminGate, TopBar } from '../components/common.tsx';
import { useI18n } from '../i18n.tsx';

export function BoardList() {
  return (
    <AdminGate>
      <List />
    </AdminGate>
  );
}

function List() {
  const { t } = useI18n();
  const nav = useNavigate();
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const load = () => api<BoardSummary[]>('/api/boards').then(setBoards);
  useEffect(() => {
    load();
  }, []);

  return (
    <div className="page">
      <TopBar back="/" title={t.boards} right={<Link className="btn primary" to="/edit/new">+ {t.newBoard}</Link>} />
      {!boards ? (
        <div className="muted">{t.loading}</div>
      ) : boards.length === 0 ? (
        <div className="muted">{t.noBoards}</div>
      ) : (
        <div className="board-list">
          {boards.map((b) => (
            <div key={b.id} className="card board-item">
              <div className="grow">
                <h3>{b.name}</h3>
                <div className="muted small">
                  {b.event && <>{b.event} · </>}
                  {b.rows}×{b.cols} · {b.questionCount} {t.questions}
                </div>
              </div>
              <div className="row gap">
                <Link className="btn" to={`/edit/${b.id}`}>{t.edit}</Link>
                <button
                  className="btn"
                  onClick={async () => {
                    const c = await api<BoardSummary>(`/api/boards/${b.id}/duplicate`, 'POST');
                    nav(`/edit/${c.id}`);
                  }}
                >
                  {t.duplicate}
                </button>
                <button
                  className="btn danger"
                  onClick={async () => {
                    if (!confirm(t.confirmDelete)) return;
                    await api(`/api/boards/${b.id}`, 'DELETE');
                    load();
                  }}
                >
                  {t.delete}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
