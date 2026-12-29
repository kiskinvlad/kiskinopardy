import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LangSwitch, useI18n } from '../i18n.tsx';

export function Home() {
  const { t } = useI18n();
  const nav = useNavigate();
  const [code, setCode] = useState('');
  return (
    <div className="page home">
      <div className="home-lang"><LangSwitch /></div>
      <div className="hero">
        <div className="hero-logo">◆</div>
        <h1>{t.appName}</h1>
        <p className="muted">{t.tagline}</p>
      </div>
      <div className="home-grid">
        <Link to="/host" className="tile">
          <div className="tile-icon">▶</div>
          <h2>{t.playMode}</h2>
          <p className="muted">{t.playModeHint}</p>
        </Link>
        <Link to="/edit" className="tile">
          <div className="tile-icon">✎</div>
          <h2>{t.editMode}</h2>
          <p className="muted">{t.editModeHint}</p>
        </Link>
        <form
          className="tile"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim()) nav(`/join/${encodeURIComponent(code.trim())}`);
          }}
        >
          <div className="tile-icon">☎</div>
          <h2>{t.joinGame}</h2>
          <p className="muted">{t.joinGameHint}</p>
          <div className="row gap">
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="1234" inputMode="numeric" />
            <button className="btn primary">{t.join}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
