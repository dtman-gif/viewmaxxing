import { useEffect, useState } from 'react';

type Health = {
  status: string;
  pool: { total: number; active: number; warm: number; cold: number; retired: number };
  jobs: { running: number; queued: number };
  obs: { connected: boolean; live: boolean };
};

export default function Dashboard() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const tick = async () => {
      try {
        const res = await fetch('/api/health');
        if (!res.ok) throw new Error(`status ${res.status}`);
        setHealth(await res.json());
        setError(null);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : 'unknown error');
      }
    };
    tick();
    const id = setInterval(tick, 5000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="space-y-6 max-w-4xl">
      <h2 className="text-2xl font-bold">Dashboard</h2>
      {error && (
        <div className="rounded-md border border-vm-bad/40 bg-vm-bad/10 p-3 text-sm">
          API unreachable: {error}. Start it with <code className="text-vm-accent">python -m api.main</code>
        </div>
      )}
      {health && (
        <div className="grid grid-cols-3 gap-4">
          <Card label="OBS">
            <div className={health.obs.connected ? 'text-vm-good' : 'text-vm-warn'}>
              {health.obs.connected ? 'connected' : 'disconnected'}
            </div>
            <div className="text-xs text-gray-500 mt-1">
              {health.obs.live ? 'LIVE' : 'offline'}
            </div>
          </Card>
          <Card label="Jobs">
            <div className="text-2xl font-mono">{health.jobs.running}</div>
            <div className="text-xs text-gray-500 mt-1">{health.jobs.queued} queued</div>
          </Card>
          <Card label="Account pool">
            <div className="text-2xl font-mono">{health.pool.total}</div>
            <div className="text-xs text-gray-500 mt-1">
              {health.pool.warm} warm · {health.pool.cold} cold · {health.pool.retired} retired
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

function Card({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-vm-border bg-vm-panel p-4">
      <div className="text-xs uppercase tracking-wide text-gray-500 mb-2">{label}</div>
      {children}
    </div>
  );
}
