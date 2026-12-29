import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Home } from './pages/Home.tsx';
import { BoardList } from './pages/BoardList.tsx';
import { BoardEditor } from './pages/BoardEditor.tsx';
import { HostSetup } from './pages/HostSetup.tsx';
import { Screen } from './pages/Screen.tsx';
import { AdminControl } from './pages/AdminControl.tsx';
import { PlayerPage } from './pages/Player.tsx';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/edit" element={<BoardList />} />
        <Route path="/edit/:id" element={<BoardEditor />} />
        <Route path="/host" element={<HostSetup />} />
        <Route path="/screen/:code" element={<Screen />} />
        <Route path="/control/:code" element={<AdminControl />} />
        <Route path="/join" element={<PlayerPage />} />
        <Route path="/join/:code" element={<PlayerPage />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  );
}
