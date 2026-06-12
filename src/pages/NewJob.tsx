import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

const MAX_MULTIPLIER = 1.3;

export default function NewJob() {
  const navigate = useNavigate();
  const [streamUrl, setStreamUrl] = useState('');
  const [baseline, setBaseline] = useState(5);
  const [multiplier, setMultiplier] = useState(1.3);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const target = Math.round(baseline * multiplier);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target_stream: streamUrl,
          real_viewer_baseline: baseline,
          target_multiplier: multiplier,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `status ${res.status}`);
      }
      navigate('/jobs');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'unknown error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <h2 className="text-2xl font-bold">New job</h2>
      <form onSubmit={submit} className="space-y-5">
        <Field label="Target stream" hint="Twitch URL or channel name (e.g. https://www.twitch.tv/diggy or 'diggy')">
          <input
            type="text"
            value={streamUrl}
            onChange={(e) => setStreamUrl(e.target.value)}
            required
            placeholder="https://www.twitch.tv/..."
            className="w-full bg-vm-bg border border-vm-border rounded-md px-3 py-2 text-sm focus:border-vm-accent outline-none"
          />
        </Field>

        <Field label="Real viewer baseline" hint="Honest avg viewer count for this stream (Twitch Insights → Avg Viewers)">
          <input
            type="number"
            min={1}
            max={500}
            value={baseline}
            onChange={(e) => setBaseline(parseInt(e.target.value || '1', 10))}
            className="w-32 bg-vm-bg border border-vm-border rounded-md px-3 py-2 text-sm focus:border-vm-accent outline-none"
          />
        </Field>

        <Field
          label={`Multiplier: ${multiplier.toFixed(2)}× → target ${target} viewers`}
          hint={`V1 hard cap is ${MAX_MULTIPLIER}× (amendment #11). Higher multipliers trigger Twitch's discovery-then-bounce penalty without active chatters.`}
        >
          <input
            type="range"
            min={1.0}
            max={MAX_MULTIPLIER}
            step={0.05}
            value={multiplier}
            onChange={(e) => setMultiplier(parseFloat(e.target.value))}
            className="w-full"
          />
          <div className="flex justify-between text-xs text-gray-500 mt-1">
            <span>1.00× (no inflation)</span>
            <span>{MAX_MULTIPLIER}× (cap)</span>
          </div>
        </Field>

        {error && (
          <div className="rounded-md border border-vm-bad/40 bg-vm-bad/10 p-3 text-sm">
            {error}
          </div>
        )}

        <div className="flex gap-3">
          <button
            type="submit"
            disabled={submitting || !streamUrl}
            className="px-4 py-2 rounded-md bg-vm-accent text-white text-sm font-medium hover:opacity-90 disabled:opacity-40"
          >
            {submitting ? 'Queueing...' : 'Queue job'}
          </button>
          <button
            type="button"
            onClick={() => navigate('/jobs')}
            className="px-4 py-2 rounded-md border border-vm-border text-sm text-gray-400 hover:text-white"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

function Field({
  label, hint, children,
}: {
  label: string; hint?: string; children: React.ReactNode;
}) {
  return (
    <div>
      <label className="block text-sm font-medium mb-1">{label}</label>
      {hint && <p className="text-xs text-gray-500 mb-2">{hint}</p>}
      {children}
    </div>
  );
}
