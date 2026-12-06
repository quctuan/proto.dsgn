/**
 * Built-in React + Tailwind v4 starter screen used for live local preview testing
 * and creating new React+Tailwind screens inside proto.dsgn.
 */

export const STARTER_GLOBAL_CSS = `@import "tailwindcss";

@theme {
  --font-sans: 'Inter', system-ui, -apple-system, sans-serif;
  --color-brand: #2563eb;
  --color-brand-hover: #1d4ed8;
  --color-surface: #ffffff;
  --color-canvas: #f8fafc;
  --color-ink: #0f172a;
  --color-muted: #475569;
  --radius-card: 16px;
}
`;

export const STARTER_APP_TSX = `import React from 'react';

const METRICS = [
  { id: 'm1', label: 'Active users', value: '12,480', delta: '+14.2%' },
  { id: 'm2', label: 'Conversion', value: '4.86%', delta: '+0.9%' },
  { id: 'm3', label: 'Avg. latency', value: '38ms', delta: '-6ms' },
];

export default function App() {
  return (
    <main className="min-h-dvh bg-canvas text-ink p-8">
      <div className="max-w-4xl mx-auto flex flex-col gap-6">
        <header className="flex items-center justify-between gap-4 bg-surface p-6 rounded-2xl border border-slate-200">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold uppercase text-brand">Workspace Overview</span>
            <h1 className="text-2xl font-bold text-ink">Product Analytics</h1>
            <p className="text-sm text-muted">
              Click any layer, Cmd+Click to deep-select, double-click text to edit, or drag cards to reorder.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-ink">
              Export CSV
            </button>
            <button className="px-4 py-2 rounded-lg bg-brand text-white text-sm font-semibold">
              Create report
            </button>
          </div>
        </header>

        <section className="grid grid-cols-3 gap-4">
          <article className="flex flex-col gap-2 bg-surface p-5 rounded-xl border border-slate-200">
            <span className="text-xs font-medium text-muted">Weekly revenue</span>
            <strong className="text-3xl font-bold text-ink">$48,920</strong>
            <span className="text-xs font-semibold text-emerald-700">+18.4% vs last week</span>
          </article>
          <article className="flex flex-col gap-2 bg-surface p-5 rounded-xl border border-slate-200">
            <span className="text-xs font-medium text-muted">Trial signups</span>
            <strong className="text-3xl font-bold text-ink">1,284</strong>
            <span className="text-xs font-semibold text-emerald-700">+9.1% vs last week</span>
          </article>
          <article className="flex flex-col gap-2 bg-surface p-5 rounded-xl border border-slate-200">
            <span className="text-xs font-medium text-muted">Retention (D30)</span>
            <strong className="text-3xl font-bold text-ink">68.5%</strong>
            <span className="text-xs font-semibold text-brand">Steady</span>
          </article>
        </section>

        <section className="flex flex-col gap-3 bg-surface p-6 rounded-2xl border border-slate-200">
          <h2 className="text-lg font-semibold text-ink">Dynamic Loop Sample (.map)</h2>
          <ul className="grid grid-cols-3 gap-3">
            {METRICS.map((item) => (
              <li key={item.id} className="flex flex-col gap-1 p-4 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-xs text-muted">{item.label}</span>
                <strong className="text-xl font-bold text-ink">{item.value}</strong>
                <span className="text-xs font-medium text-emerald-700">{item.delta}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
`;

export const STARTER_MAIN_TSX = `import React from 'react';
import { createRoot } from 'react-dom/client';
import './globals.css';
import App from './App';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(<App />);
}
`;
