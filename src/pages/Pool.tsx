import { useEffect, useState } from 'react';

type AgeBucket = { bucket: string; count: number };
type PoolStats = {
  total: number;
  by_status: Record<string, number>;
  by_age_bucket: AgeBucket[];
  by_batch: { batch_id: string; count: number; created_at: string; retired_at: string | null }[];
};

export default function Pool() {
  const [stats, setStats] = useState<PoolStats | null>(null);

  useEffect(() => {
    fetch('/api/pool/stats')
      .then((r) => r.json())
      .then(setStats)
      .catch(() => setStats(null));
  }, []);

  return (
    <div className="space-y-6 max-w-4xl">
      <h2 className="text-2xl font-bold">Account pool</h2>
      {!stats && <p className="text-sm text-gray-400">Loading...</p>}
      {stats && (
        <>
          <section>
            <h3 className="text-sm uppercase tracking-wide text-gray-500 mb-2">By status</h3>
            <div className="grid grid-cols-4 gap-3">
              {Object.entries(stats.by_status).map(([k, v]) => (
                <div key={k} className="rounded-md border border-vm-border bg-vm-panel p-3">
                  <div className="text-xs text-gray-400">{k}</div>
                  <div className="text-xl font-mono">{v}</div>
                </div>
              ))}
            </div>
          </section>
          <section>
            <h3 className="text-sm uppercase tracking-wide text-gray-500 mb-2">By age bucket</h3>
            <div className="grid grid-cols-4 gap-3">
              {stats.by_age_bucket.map((b) => (
                <div key={b.bucket} className="rounded-md border border-vm-border bg-vm-panel p-3">
                  <div className="text-xs text-gray-400">{b.bucket}</div>
                  <div className="text-xl font-mono">{b.count}</div>
                </div>
              ))}
            </div>
          </section>
          <section>
            <h3 className="text-sm uppercase tracking-wide text-gray-500 mb-2">By batch</h3>
            <table className="w-full text-sm">
              <thead className="text-xs uppercase text-gray-500 border-b border-vm-border">
                <tr>
                  <th className="text-left py-2">Batch</th>
                  <th className="text-right">Count</th>
                  <th className="text-right">Created</th>
                  <th className="text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {stats.by_batch.map((b) => (
                  <tr key={b.batch_id} className="border-b border-vm-border/40">
                    <td className="py-2 font-mono text-xs">{b.batch_id.slice(0, 8)}</td>
                    <td className="text-right font-mono">{b.count}</td>
                    <td className="text-right text-xs text-gray-400">{b.created_at.slice(0, 10)}</td>
                    <td className="text-right text-xs">
                      {b.retired_at ? (
                        <span className="text-vm-bad">retired</span>
                      ) : (
                        <span className="text-vm-good">active</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}
