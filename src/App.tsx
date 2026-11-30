import { useState } from 'react';

type Mode = 'Browse' | 'Connect' | 'Compare' | 'Author' | 'Play' | 'Collaborate';

const MODES: Mode[] = ['Browse', 'Connect', 'Compare', 'Author', 'Play', 'Collaborate'];

export default function App() {
  const [mode, setMode] = useState<Mode>('Browse');

  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', margin: '0 auto', maxWidth: 960, padding: 24 }}>
      <header>
        <h1>Raven Workbench</h1>
        <p>Design workbench for an original Icewind Dale-like game.</p>
      </header>

      <nav style={{ display: 'flex', gap: 8, marginBottom: 24 }}>
        {MODES.map((m) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            style={{
              padding: '6px 12px',
              cursor: 'pointer',
              fontWeight: mode === m ? 'bold' : 'normal',
            }}
          >
            {m}
          </button>
        ))}
      </nav>

      <main>
        <h2>{mode} mode</h2>
        <p>Raven Workbench — {mode} mode coming soon.</p>
        <p>
          Reference data (BG2/IWD2 extraction) loads locally at runtime.
          This repo holds the tool only — no game data is committed here.
        </p>
      </main>
    </div>
  );
}
