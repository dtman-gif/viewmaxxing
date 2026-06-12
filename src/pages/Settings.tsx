export default function Settings() {
  return (
    <div className="space-y-4 max-w-4xl">
      <h2 className="text-2xl font-bold">Settings</h2>
      <p className="text-sm text-gray-400">
        Settings UI lands in Phase 6. For now, configure via <code className="text-vm-accent">.env</code>.
      </p>
      <ul className="text-sm text-gray-400 list-disc pl-6 space-y-1">
        <li>OBS WebSocket: <code>OBS_WS_HOST</code>, <code>OBS_WS_PORT</code>, <code>OBS_WS_PASSWORD</code></li>
        <li>Email provider: <code>EMAIL_DOMAIN</code>, <code>EMAIL_PROVIDER</code></li>
        <li>Multiplier cap: <code>MAX_VIEWER_MULTIPLIER</code> (default 1.3)</li>
        <li>Gardener daily target: <code>GARDENER_DAILY_TARGET</code></li>
      </ul>
    </div>
  );
}
