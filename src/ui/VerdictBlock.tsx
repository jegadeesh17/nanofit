import type { Verdict, VerdictKind } from '../report/types';
import styles from './VerdictBlock.module.css';

export const VERDICT_TEXT: Record<VerdictKind, string> = {
  PREFER_ON_DEVICE: 'PREFER_ON_DEVICE',
  BORDERLINE: 'BORDERLINE',
  PREFER_IN_CLOUD: 'PREFER_IN_CLOUD',
  CANT_MEASURE: 'CAN’T MEASURE',
};

/** The verdict in plain words, shown before the mode name. */
export const VERDICT_PLAIN: Record<VerdictKind, string> = {
  PREFER_ON_DEVICE: 'Nano is good enough for this prompt.',
  BORDERLINE: 'Nano is close, but not reliable enough yet.',
  PREFER_IN_CLOUD: 'Nano is not good enough for this prompt.',
  CANT_MEASURE: 'The two could not be compared.',
};

interface Props {
  verdict: Verdict | null;
  /** What to say while there is no verdict. */
  pendingText: string;
}

/** The verdict: a plain sentence, then the Firebase mode in large type, then the reason and the sample-size caveat. */
export function VerdictBlock({ verdict, pendingText }: Props) {
  if (!verdict) {
    return (
      <section className={styles.verdict} aria-labelledby="verdict-heading" data-state="pending">
        <h2 id="verdict-heading" className="sr-only">
          Verdict
        </h2>
        <p className={`${styles.mode} ${styles.pending}`}>No verdict yet</p>
        <p className={styles.reason}>{pendingText}</p>
      </section>
    );
  }

  return (
    <section className={`${styles.verdict} ${styles.enter}`} aria-labelledby="verdict-heading" data-state="ready" data-verdict={verdict.kind}>
      <h2 id="verdict-heading" className={styles.plain}>
        {VERDICT_PLAIN[verdict.kind]}
      </h2>
      <p className={`${styles.mode} mono`} aria-live="polite">
        {VERDICT_TEXT[verdict.kind]}
      </p>
      <div className={styles.copy}>
        <p className={styles.reason}>{verdict.reason}</p>
        <p className={styles.caveat}>{verdict.caveat}</p>
      </div>
    </section>
  );
}
