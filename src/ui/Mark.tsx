import { MARK_LABEL, type MarkKind } from '../run/view';
import styles from './Mark.module.css';

export type Shape = 'circle' | 'square' | 'triangle';
export type Fill = 'pass' | 'borderline' | 'fail' | 'none' | 'ink';

interface Glyph {
  shape: Shape;
  fill: Fill;
  dashed?: boolean;
  half?: boolean;
}

/** One shape per kind, so no status relies on colour alone. Circle = pass, square = borderline, triangle = fail. */
export const GLYPH: Record<MarkKind, Glyph> = {
  queued: { shape: 'circle', fill: 'none', dashed: true },
  running: { shape: 'circle', fill: 'none', half: true },
  answered: { shape: 'circle', fill: 'ink' },
  pass: { shape: 'circle', fill: 'pass' },
  fail: { shape: 'triangle', fill: 'fail' },
  'not-graded': { shape: 'triangle', fill: 'none', dashed: true },
  timeout: { shape: 'triangle', fill: 'fail' },
  invalid: { shape: 'triangle', fill: 'fail' },
  error: { shape: 'triangle', fill: 'fail' },
  unavailable: { shape: 'triangle', fill: 'none' },
  quota: { shape: 'triangle', fill: 'none' },
  offline: { shape: 'triangle', fill: 'none' },
};

export function ShapeIcon({ shape, fill, dashed, half, size = 14, x, y }: Glyph & { size?: number; x?: number; y?: number }) {
  const cls = [styles.shape, styles[`fill-${fill}`], dashed ? styles.dashed : ''].filter(Boolean).join(' ');
  return (
    <svg className={cls} x={x} y={y} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {shape === 'circle' && <circle cx="8" cy="8" r="6" />}
      {shape === 'square' && <rect x="2.5" y="2.5" width="11" height="11" />}
      {shape === 'triangle' && <path d="M8 2 15 14H1Z" strokeLinejoin="round" />}
      {half && <path d="M8 2a6 6 0 0 1 0 12Z" className={styles.halfFill} />}
    </svg>
  );
}

interface MarkProps {
  kind: MarkKind;
  /** Replaces the default label, for example "Timed out after 20 s". */
  label?: string;
  compact?: boolean;
}

/** A status shape plus its text label. */
export function Mark({ kind, label, compact }: MarkProps) {
  const g = GLYPH[kind];
  return (
    <span className={`${styles.mark} ${compact ? styles.compact : ''}`} data-mark={kind}>
      <ShapeIcon {...g} />
      <span>{label ?? MARK_LABEL[kind]}</span>
    </span>
  );
}

export type Band = 'pass' | 'borderline' | 'fail';

export const BAND_LABEL: Record<Band, string> = { pass: 'Pass', borderline: 'Borderline', fail: 'Fail' };

/** Score band for a whole-number percentage, using the same thresholds as the verdict. */
export function bandOf(score: number): Band {
  if (score >= 90) return 'pass';
  if (score >= 60) return 'borderline';
  return 'fail';
}

export function BandMark({ band }: { band: Band }) {
  const shape: Shape = band === 'pass' ? 'circle' : band === 'borderline' ? 'square' : 'triangle';
  return (
    <span className={styles.mark} data-band={band}>
      <ShapeIcon shape={shape} fill={band} />
      <span>{BAND_LABEL[band]}</span>
    </span>
  );
}
