import type { ReactNode } from 'react';
import styles from './Hero.module.css';

export const HERO_TITLE = 'Is Gemini Nano good enough for your prompt?';
export const HERO_LEAD = 'NanoFit runs your test cases on-device and in the cloud, grades both, and tells you which Firebase inference mode to ship.';

/** A sheet of test cases with a plus: the cases you bring. */
function CasesArt() {
  return (
    <svg className={styles.art} viewBox="0 0 160 112" aria-hidden="true" focusable="false">
      <rect className={styles.paper} x="30" y="8" width="100" height="96" rx="8" />
      {[28, 52, 76].map((y, i) => (
        <g key={y}>
          <circle className={styles.dot} cx="48" cy={y} r="5" />
          <line className={styles.line} x1="62" y1={y} x2={i === 2 ? 96 : 112} y2={y} />
        </g>
      ))}
      <circle className={styles.plusDisc} cx="118" cy="88" r="16" />
      <path className={styles.plus} d="M118 81v14M111 88h14" />
    </svg>
  );
}

/** Two segmented rings side by side, on-device left and cloud right, each part filled. */
function RingsArt() {
  const ring = (cx: number, filled: string) => (
    <g transform={`translate(${cx} 56) rotate(-90)`}>
      <circle className={styles.track} r="30" pathLength="60" strokeDasharray="8 2" />
      <circle className={styles.fill} r="30" pathLength="60" strokeDasharray={filled} />
    </g>
  );
  return (
    <svg className={styles.art} viewBox="0 0 160 112" aria-hidden="true" focusable="false">
      {ring(42, '8 2 8 2 8 2 8 2 0 60')}
      {ring(118, '8 2 8 2 8 2 8 2 8 2 0 60')}
      <line className={styles.divider} x1="80" y1="24" x2="80" y2="88" />
    </svg>
  );
}

/** The verdict panel: a mode name on an ink surface. */
function VerdictArt() {
  return (
    <svg className={styles.art} viewBox="0 0 160 112" aria-hidden="true" focusable="false">
      <rect className={styles.panel} x="16" y="16" width="128" height="80" rx="14" />
      <line className={styles.mode} x1="34" y1="44" x2="112" y2="44" />
      <line className={styles.reason} x1="34" y1="64" x2="124" y2="64" />
      <line className={styles.reason} x1="34" y1="78" x2="98" y2="78" />
    </svg>
  );
}

const STEPS: { name: string; note: string; art: ReactNode }[] = [
  { name: 'Add cases', note: 'Your prompt, plus a few inputs with known right answers.', art: <CasesArt /> },
  { name: 'Run both', note: 'Gemini Nano on this device and cloud Gemini answer the same cases.', art: <RingsArt /> },
  { name: 'Get the verdict', note: 'Which Firebase mode to ship, with the numbers behind it.', art: <VerdictArt /> },
];

/** The three steps of NanoFit, each with a small drawing. */
export function HowItWorks() {
  return (
    <ol className={styles.steps} aria-label="How it works">
      {STEPS.map((s, i) => (
        <li key={s.name} className={styles.step} style={{ animationDelay: `calc(var(--stagger) * ${i + 4})` }}>
          {s.art}
          <h2 className={styles.name}>
            <span className={`${styles.number} num`} aria-hidden="true">
              {i + 1}
            </span>
            {s.name}
          </h2>
          <p className={styles.note}>{s.note}</p>
        </li>
      ))}
    </ol>
  );
}
