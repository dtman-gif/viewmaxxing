import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

type Job = {
  id: string;
  target_stream: string;
  real_viewer_baseline: number;
  target_multiplier: number;
  status: string;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
};

export default function Jobs() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const tick = () =>
      fetch('/api/jobs')
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`status ${r.status}`))))
        .then(setJobs)
        .catch((e) => setError(e.message));
    tick();
    const id = setInterval(tick, 5000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold">Jobs</h2>
        <Link
          to="/jobs/new"
          className="px-4 py-2 rounded-md bg-vm-accent text-white text-sm font-medium hover:opacity-90"
        >
          + New job
        </Link>
      </div>

      {error && (
        <div className="rounded-md border border-vm-bad/40 bg-vm-bad/10 p-3 text-sm">
          API unreachable: {error}
        </div>
      )}

      {jobs.length === 0 && !error && (
        <p className="text-sm text-gray-400">
          No jobs yet. Click <Link to="/jobs/new" className="text-vm-accent">+ New job</Link> to create one,
          or jobs will auto-trigger when OBS goes live (Phase 5).
        </p>
      )}

      {jobs.length > 0 && (
        <table className="w-full text-sm">
          <thead className="text-xs uppercase text-gray-500 border-b border-vm-border">
            <tr>
              <th className="text-left py-2">Stream</th>
              <th className="text-right">Baseline</th>
              <th className="text-right">Multiplier</th>
              <th className="text-right">Target</th>
              <th className="text-right">Status</th>
              <th className="text-right">Created</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j.id} className="border-b border-vm-border/40">
                <td className="py-2 font-mono text-xs">{j.target_stream}</td>
                <td className="text-right font-mono">{j.real_viewer_baseline}</td>
                <td className="text-right font-mono">{j.target_multiplier.toFixed(2)}×</td>
                <td className="text-right font-mono">
                  {Math.round(j.real_viewer_baseline * j.target_multiplier)}
                </td>
                <td className="text-right">
                  <StatusBadge status={j.status} />
                </td>
                <td className="text-right text-xs text-gray-400">
                  {j.created_at?.slice(0, 16).replace('T', ' ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const color = {
    queued: 'text-vm-warn',
    running: 'text-vm-good',
    completed: 'text-gray-400',
    aborted: 'text-vm-bad',
  }[status] ?? 'text-gray-400';
  return <span className={`text-xs ${color}`}>{status}</span>;
}
