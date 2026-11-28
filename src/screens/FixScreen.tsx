import type { ReactNode } from 'react';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { Screen, ScreenNav, type ScreenShared } from '../ui/Screen';
import styles from './FixScreen.module.css';

interface Props extends ScreenShared {
  /** False when there is no finished result to fix. */
  ready: boolean;
  emptyText: string;
  /** No fix has been asked for yet. */
  idle: boolean;
  /** The new prompt has been kept, so the next step is the main action. */
  kept: boolean;
  /** Cases Nano got wrong, out of all cases. */
  nanoMisses: number;
  caseCount: number;
  /** Why "Suggest a fix" is unavailable; null when it is available. */
  disabledReason: string | null;
  busy: boolean;
  /** The suggested prompt, the re-run and the before-and-after score. */
  panel: ReactNode;
  /** A short note under the panel, for example that a re-run uses Nano on this device. */
  note: string | null;
  onSuggest: () => void;
  onBack: () => void;
  /** Move on to Use it. */
  onNext: () => void;
  onRun: () => void;
}

/** Step 4: ask the cloud model to rewrite the prompt from Nano's misses, re-run Nano, and compare. Skipping is fine. */
export function FixScreen({ ready, emptyText, idle, kept, nanoMisses, caseCount, disabledReason, busy, panel, note, onSuggest, onBack, onNext, onRun, ...shared }: Props) {
  const nothingToFix = nanoMisses === 0;
  return (
    <Screen
      id="fix"
      title="Fix the prompt"
      kicker="Step 4 of 5"
      lead="The cloud model rewrites your prompt from the cases Nano missed. Then Nano runs the same cases again, so you can compare."
      nav={
        <ScreenNav onBack={onBack}>
          {kept || (idle && nothingToFix && ready) ? (
            <Button variant="primary" arrow="next" onClick={onNext}>
              Next: Use it
            </Button>
          ) : (
            <Button arrow="next" onClick={onNext} disabled={!ready}>
              Skip
            </Button>
          )}
        </ScreenNav>
      }
      {...shared}
    >
      {!ready ? (
        <EmptyState title="Nothing to fix yet" text={emptyText} action="Go to Run" onAction={onRun} />
      ) : (
        <>
          {idle && (
            <section className={styles.ask} aria-labelledby="fix-ask">
              <h2 id="fix-ask" className={styles.title}>
                {nothingToFix ? 'Nano got every case right.' : `Nano got ${nanoMisses} of ${caseCount} cases wrong.`}
              </h2>
              <p className={styles.text}>
                {nothingToFix
                  ? 'There is nothing to fix. Go on to the code.'
                  : 'A better prompt can lift the score. You see the new prompt before anything runs.'}
              </p>
              {!nothingToFix && (
                <div className={styles.actions}>
                  <Button variant="primary" onClick={onSuggest} disabled={disabledReason !== null || busy} aria-describedby={disabledReason ? 'fix-hint' : undefined}>
                    Suggest a fix
                  </Button>
                  {disabledReason && (
                    <p id="fix-hint" className={styles.hint}>
                      {disabledReason}
                    </p>
                  )}
                </div>
              )}
            </section>
          )}
          {panel}
          {note && <p className={styles.note}>{note}</p>}
        </>
      )}
    </Screen>
  );
}
