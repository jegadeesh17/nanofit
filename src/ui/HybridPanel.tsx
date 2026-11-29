import { useId } from 'react';
import type { SourceTag } from '../run/hybrid';
import { Button } from './Button';
import { GLYPH, ShapeIcon, type Shape, type Fill } from './Mark';
import styles from './HybridPanel.module.css';

export interface HybridRow {
  input: string;
  /** The model's text, or null when there was none. */
  answer: string | null;
  /** Where the SDK says the answer ran; null when there is no answer to place. */
  tag: SourceTag | null;
  /** The usual cell word for a case without an answer, or with an answer that did not pass validation. */
  word: string | null;
}

interface Props {
  /** The `InferenceMode` the test uses, for example PREFER_ON_DEVICE. */
  modeLabel: string;
  /** Why the test cannot start, or null when it can. */
  disabledReason: string | null;
  running: boolean;
  rows: HybridRow[];
  /** "1 of 8 answered on-device, 7 in the cloud", once every case has finished. */
  summary: string | null;
  /** Shown when the cloud answered with a quota error. */
  quotaMessage: string | null;
  onStart: () => void;
}

const truncate = (s: string, max: number) => (s.length > max ? `${s.slice(0, max).trimEnd()}…` : s);

/**
 * Source tags are drawn in ink only, so none of them reads as a score band. Diamonds are answers with a known place:
 * solid for the device, hollow for the cloud, dashed for a cloud answer where the device was preferred. A dashed
 * square is an answer whose place is not known. The word always sits beside the shape.
 */
const TAG_GLYPH: Record<SourceTag, { shape: Shape; fill: Fill; dashed?: boolean }> = {
  'On-device': { shape: 'diamond', fill: 'ink' },
  Cloud: { shape: 'diamond', fill: 'none' },
  'Cloud fallback': { shape: 'diamond', fill: 'none', dashed: true },
  'Source unknown': { shape: 'square', fill: 'none', dashed: true },
};

/** Waiting and running keep their usual shapes; every other word is a case that has no answer to place, a hollow triangle. */
function wordGlyph(word: string) {
  if (word === 'Queued') return GLYPH.queued;
  if (word === 'Running') return GLYPH.running;
  return GLYPH.unavailable;
}

function Place({ tag, word }: { tag: SourceTag | null; word: string | null }) {
  if (!tag && !word) return <span className={styles.place}>Not run yet</span>;
  return (
    <span className={styles.place}>
      {tag && (
        <span className={styles.tag} data-tag={tag}>
          <ShapeIcon {...TAG_GLYPH[tag]} />
          <span>{tag}</span>
        </span>
      )}
      {word && (
        <span className={styles.tag} data-word={word}>
          {!tag && <ShapeIcon {...wordGlyph(word)} />}
          <span>{word}</span>
        </span>
      )}
    </span>
  );
}

/**
 * Tries the recommended inference mode once per case and shows where each answer ran. It grades nothing: the rows
 * carry a place (a source tag or a cell word), never a result.
 */
export function HybridPanel({ modeLabel, disabledReason, running, rows, summary, quotaMessage, onStart }: Props) {
  const id = useId();
  const headingId = `${id}-heading`;
  const reasonId = `${id}-reason`;

  return (
    <section className={styles.panel} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.title}>
        Check where answers run
      </h2>
      <p className={styles.note}>This test checks where answers run, not whether they are right. Nothing is graded, and your results stay as they are.</p>

      <div className={styles.start}>
        <Button
          variant="primary"
          onClick={onStart}
          disabled={running || disabledReason !== null}
          aria-describedby={disabledReason ? reasonId : undefined}
          aria-busy={running || undefined}
        >
          Try it in hybrid mode
        </Button>
        <p className={styles.mode}>
          <span className={styles.modeLabel}>Mode used</span> <span className={`${styles.modeName} mono`}>{modeLabel}</span>
        </p>
        {disabledReason && (
          <p id={reasonId} className={styles.reason}>
            {disabledReason}
          </p>
        )}
      </div>

      {quotaMessage && (
        <p className={styles.quota} role="alert">
          {quotaMessage}
        </p>
      )}

      {/* Always in the page, so a screen reader hears the summary when it arrives. */}
      <p className={styles.summary} role="status">
        {summary}
      </p>

      {rows.length > 0 && (
        <ol className={styles.list}>
          {rows.map((row, i) => (
            <li key={i} className={styles.row}>
              <span className={`${styles.number} num`}>Case {i + 1}</span>
              <span className={styles.input}>{truncate(row.input, 160)}</span>
              <Place tag={row.tag} word={row.word} />
              {row.answer !== null && (
                <pre className={styles.answer} role="group" aria-label={`Answer, case ${i + 1}`} tabIndex={0}>
                  {row.answer}
                </pre>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
