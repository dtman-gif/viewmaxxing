import { readFile } from 'node:fs/promises';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..');
const contracts = [
  {
    label: 'Pages relay',
    file: path.join(repoRoot, 'functions/api/vidnest/[[path]].ts'),
    required: [
      'const forwardProviderHeaders = !isProviderProxy;',
      'if (forwardProviderHeaders)',
      "cache: 'no-store'",
      'headers: JSON.stringify(providerHeaders)',
      "readEdgeJson<Record<string, any>>('provider-health-gate', 'provider-network')",
      "const incidentGateActive = incidentGate?.status === 'down'",
      "code: 'provider_playback_paused'",
    ],
  },
  {
    label: 'Vite relay',
    file: path.join(repoRoot, 'vite.config.ts'),
    required: [
      'const forwardProviderHeaders = !isProviderProxy;',
      'if (forwardProviderHeaders)',
      "cache: 'no-store'",
      'headers: JSON.stringify(providerHeaders)',
    ],
  },
];

const failures = [];
for (const contract of contracts) {
  const source = await readFile(contract.file, 'utf8');
  for (const required of contract.required) {
    if (!source.includes(required)) failures.push(`${contract.label}: missing ${required}`);
  }
}

if (failures.length > 0) {
  console.error('Provider relay contract failed:');
  failures.forEach(failure => console.error(`- ${failure}`));
  process.exitCode = 1;
} else {
  console.log('Provider relay contract passed: Pages and Vite relays keep proxy-header and no-store behavior aligned.');
}
