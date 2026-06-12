import { Routes, Route, NavLink } from 'react-router-dom';
import Dashboard from './pages/Dashboard';
import Pool from './pages/Pool';
import Jobs from './pages/Jobs';
import NewJob from './pages/NewJob';
import Settings from './pages/Settings';

const navItem = ({ isActive }: { isActive: boolean }) =>
  `px-4 py-2 rounded-md text-sm font-medium transition ${
    isActive ? 'bg-vm-accent text-white' : 'text-gray-400 hover:bg-vm-panel hover:text-white'
  }`;

export default function App() {
  return (
    <div className="flex h-full">
      <aside className="w-56 border-r border-vm-border bg-vm-panel p-4">
        <div className="mb-8">
          <h1 className="text-lg font-bold tracking-tight">viewmaxxing</h1>
          <p className="text-xs text-gray-500">v0.1 · personal · $0</p>
        </div>
        <nav className="space-y-1">
          <NavLink to="/" end className={navItem}>Dashboard</NavLink>
          <NavLink to="/jobs" className={navItem}>Jobs</NavLink>
          <NavLink to="/pool" className={navItem}>Account Pool</NavLink>
          <NavLink to="/settings" className={navItem}>Settings</NavLink>
        </nav>
      </aside>
      <main className="flex-1 overflow-auto p-8">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/jobs" element={<Jobs />} />
          <Route path="/jobs/new" element={<NewJob />} />
          <Route path="/pool" element={<Pool />} />
          <Route path="/settings" element={<Settings />} />
        </Routes>
      </main>
    </div>
  );
}
