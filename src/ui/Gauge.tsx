import { useEffect, useState, type CSSProperties } from 'react';
import type { SideSummary } from '../report/types';
import { coverageOf, tallyOf, type MarkKind } from '../run/view';
import { BandMark, bandOf, GLYPH, PartialMark, ShapeIcon } from './Mark';
import styles from './Gauge.module.css';

const SIZE = 168;
const C = SIZE / 2;
const R = 68;
const MARKER_R = 51;
const MARKER = 10;

type Tone = 'pass' | 'fail' | 'ink' | 'running' | 'none';

function toneOf(kind: MarkKind): Tone {
  if (kind === 'pass') return 'pass';
  if (kind === 'answered') return 'ink';
  if (kind === 'running') return 'running';
  if (kind === 'queued' || kind === 'unavailable' || kind === 'quota' || kind === 'offline') return 'none';
  return 'fail';
}

const rad = (deg: number) => (deg * Math.PI) / 180;
const point = (r: number, deg: number) => ({ x: C + r * Math.cos(rad(deg)), y: C + r * Math.sin(rad(deg)) });

function arcPath(startDeg: number, endDeg: number): string {
  const a = point(R, startDeg);
  const b = point(R, endDeg);
  const large = endDeg - startDeg > 180 ? 1 : 0;
  return `M${a.x.toFixed(2)} ${a.y.toFixed(2)}A${R} ${R} 0 ${large} 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
}

export interface GaugeProps {
  side: 'nano' | 'cloud';
  /** Engine identity by label, for example "ON-DEVICE". */
  title: string;
  engine: string;
  /** One mark per case, in case order. */
  marks: MarkKind[];
  caseCount: number;
  summary: SideSummary | null;
  /** Shown in the centre instead of the score, for example while warming up. */
  centerNote?: { primary: string; secondary?: string };
  sweeping?: boolean;
  /** Score before a fix, shown under the gauge when a re-run changed it. */
  before?: number | null;
  /** True while this gauge has no score yet. */
  pending?: boolean;
  /** Why there is no score at all, for example "Not available". */
  emptyReason?: string;
  /** Set when this side was not run again, for example "Cloud answers unchanged" during a Nano-only re-run. Dims the gauge and shows the text under it. */
  unchangedNote?: string;
}

export function Gauge({ side, title, engine, marks, caseCount, summary, centerNote, sweeping, before, pending, emptyReason, unchangedNote }: GaugeProps) {
  // For the first moments after the gauge appears its segments fill one after another; after that, results land at once.
  const [intro, setIntro] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setIntro(false), 2000);
    return () => clearTimeout(t);
  }, []);

  const n = Math.max(caseCount, 1);
  const step = 360 / n;
  const gap = n === 1 ? 0 : 6;

  const settled = marks.filter((m) => m !== 'queued' && m !== 'running').length;
  // A model that ran only some cases, or none, gets no score band (AC-66): the numeral stays passed / N.
  const coverage = summary !== null && !pending ? coverageOf(marks, caseCount) : null;
  const ranNothing = coverage?.kind === 'none';
  const partial = coverage?.kind === 'partial' ? coverage : null;
  const hasScore = summary !== null && !pending && !ranNothing;
  const note = coverage?.kind === 'none' ? coverage.word : emptyReason;
  const band = hasScore && !partial ? bandOf(summary.score) : null;

  const sr = hasScore
    ? partial
      ? `${title} ${engine}: score ${summary.score} percent, partial, ran ${partial.ran} of ${partial.total} cases, ${summary.passed} of ${summary.total} cases passed.`
      : `${title} ${engine}: score ${summary.score} percent, ${band}, ${summary.passed} of ${summary.total} cases passed.`
    : note
      ? `${title} ${engine}: ${note}.`
      : `${title} ${engine}: ${settled} of ${caseCount} cases finished.`;

  return (
    <figure className={styles.gauge} data-side={side} data-unchanged={unchangedNote ? 'true' : undefined} aria-label={`${title} gauge`}>
      <figcaption className={styles.label}>
        <span className={styles.title}>{title}</span>
        <span className={styles.engine}>{engine}</span>
      </figcaption>

      <div className={styles.ring} style={{ width: SIZE, height: SIZE }} data-intro={intro}>
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" focusable="false">
          {Array.from({ length: n }, (_, i) => {
            const start = -90 + i * step + gap / 2;
            const end = -90 + (i + 1) * step - gap / 2 - (n === 1 ? 0.01 : 0);
            const kind: MarkKind = marks[i] ?? 'queued';
            const tone = toneOf(kind);
            const d = arcPath(start, end);
            return (
              <g key={i}>
                <path className={styles.track} d={d} />
                <path
                  className={`${styles.fill} ${styles[`tone-${tone}`]}`}
                  d={d}
                  pathLength={1}
                  style={{ '--seg': i } as CSSProperties}
                  data-filled={tone === 'none' ? 'false' : 'true'}
                />
              </g>
            );
          })}
          {marks.slice(0, n).map((kind, i) => {
            // Runs that never happened keep an empty track; their label sits under the ring.
            if (['queued', 'running', 'answered', 'unavailable', 'quota', 'offline'].includes(kind)) return null;
            const mid = -90 + (i + 0.5) * step;
            const p = point(MARKER_R, mid);
            return <ShapeIcon key={i} {...GLYPH[kind]} size={MARKER} x={p.x - MARKER / 2} y={p.y - MARKER / 2} />;
          })}
          {sweeping && <circle className={styles.sweep} cx={C} cy={C} r={R + 12} />}
        </svg>

        <div className={styles.center}>
          {centerNote ? (
            <>
              <span className={styles.note}>{centerNote.primary}</span>
              {centerNote.secondary && <span className={styles.noteSub}>{centerNote.secondary}</span>}
            </>
          ) : hasScore ? (
            <span className={`${styles.score} num`}>
              {summary.score}
              <span className={styles.unit}>%</span>
            </span>
          ) : (
            <>
              <span className={`${styles.score} ${styles.scoreEmpty} num`}>–</span>
              <span className={styles.noteSub}>{note ?? (settled > 0 ? `${settled} of ${caseCount}` : 'No result yet')}</span>
            </>
          )}
        </div>
      </div>

      <div className={styles.facts}>
        <p className="sr-only">{sr}</p>
        {band && (
          <p>
            <BandMark band={band} />
          </p>
        )}
        {partial && (
          <>
            <p>
              <PartialMark />
            </p>
            <p className={styles.line}>
              ran <span className="num">{partial.ran}</span> of <span className="num">{partial.total}</span>
            </p>
          </>
        )}
        {hasScore && (
          <p className={styles.line}>
            <span className="num">{summary.passed}</span> of <span className="num">{summary.total}</span> passed
            {before != null && before !== summary.score ? (
              <span className={styles.before}>
                {' '}
                · was <span className="num">{before}%</span>
              </span>
            ) : null}
          </p>
        )}
        {!hasScore && settled > 0 && !note && (
          <p className={styles.line}>
            {tallyOf(marks, !pending).map((part, i) => (
              <span key={part.word}>
                {i > 0 && ' · '}
                <span className="num">{part.n}</span> {part.word}
              </span>
            ))}
          </p>
        )}
      </div>

      {unchangedNote && <p className={styles.unchanged}>{unchangedNote}</p>}
    </figure>
  );
}
