import { useEffect, useRef } from 'react';
import type { SideSummary } from '../report/types';
import type { FixState } from '../run/reducer';
import { BandMark, bandOf } from './Mark';
import { Button } from './Button';
import type { CaseChange } from '../run/view';
import { Details } from './Details';
import styles from './FixPanel.module.css';

interface Props {
  fix: FixState;
  originalPrompt: string;
  /** Nano summary after the re-run was graded. */
  after: SideSummary | null;
  /** How each case's Nano grade moved from the original run to the re-run; null until the re-run is graded. */
  changes?: CaseChange[] | null;
  /** Cases finished so far in the re-run, for the progress line. */
  rerunDone: number;
  caseCount: number;
  /** The name of the sample the kept prompt was saved a copy of, or null when it went into the user's own suite. */
  savedCopyOf: string | null;
  /** Set when Keep was declined, so the panel says the new prompt was not saved. */
  notSaved: boolean;
  /** Why "Re-run on Nano" cannot start, for example when Nano is not available on this device; null when it can. */
  rerunDisabledReason?: string | null;
  onRerun: () => void;
  onKeep: () => void;
  onDiscard: () => void;
  onRetry: () => void;
}

export function FixPanel({ fix, originalPrompt, after, changes = null, rerunDone, caseCount, savedCopyOf, notSaved, rerunDisabledReason = null, onRerun, onKeep, onDiscard, onRetry }: Props) {
  const decision = useRef<HTMLDivElement>(null);
  const graded = fix.status === 'done';
  useEffect(() => {
    // The re-run ends with new content above where the reader was scrolled to; bring the decision into view.
    if (graded) decision.current?.scrollIntoView?.({ block: 'center' });
  }, [graded]);

  if (fix.status === 'idle') return null;

  const failed = fix.status === 'quota' || fix.status === 'offline' || fix.status === 'error';
  const showPrompts = fix.prompt !== null && !failed;
  const busy = fix.status === 'warming' || fix.status === 'rerunning' || fix.status === 'grading';

  const settled = fix.status === 'done' || fix.status === 'kept';

  const changedCases = (changes ?? []).filter((c) => c.before !== c.after);
  const unchangedCount = (changes ?? []).length - changedCases.length;

  // A re-run that scored lower makes Discard the main action; an equal score only says so.
  const before = fix.status === 'done' ? fix.nanoBefore?.score : undefined;
  const lower = before !== undefined && after !== null && after.score < before;
  const same = before !== undefined && after !== null && after.score === before;

  // Keep and Discard sit straight under the scores, above the per-case list, so the decision is in view when the re-run ends.
  const outcome = (
    <>
      {fix.status === 'done' && (
        <div ref={decision} className={styles.decision}>
          {lower && <p className={styles.status}>The new prompt scored lower. Keep your original prompt.</p>}
          {same && <p className={styles.status}>No change in score.</p>}
          <div className={styles.actions}>
            <Button variant={lower ? 'secondary' : 'primary'} onClick={onKeep}>
              Keep new prompt
            </Button>
            <Button variant={lower ? 'primary' : 'secondary'} onClick={onDiscard}>
              Discard
            </Button>
          </div>
        </div>
      )}

      {fix.status === 'done' && notSaved && (
        <p role="status" className={styles.status}>
          Not saved. Your saved suite and the sample are unchanged. Copy the suggested prompt below, or choose Keep new prompt again to replace your saved suite.
        </p>
      )}

      {fix.status === 'kept' && (
        <p role="status" className={styles.status}>
          {savedCopyOf === null ? 'Kept. The suite prompt is now the suggested prompt.' : `Kept. Saved as your copy of “${savedCopyOf}”. The sample stays unchanged.`}
        </p>
      )}
    </>
  );

  const compare =
    settled && fix.nanoBefore && after ? (
      <div className={styles.compare}>
        <p className={styles.compareTitle}>On-device score, same cases</p>
        <div className={styles.beforeAfter}>
          <div>
            <p className={styles.when}>Before</p>
            <p className={`${styles.big} num`}>{fix.nanoBefore.score}%</p>
            <BandMark band={bandOf(fix.nanoBefore.score)} />
          </div>
          <span className={styles.arrow} aria-hidden="true">
            →
          </span>
          <div>
            <p className={styles.when}>After</p>
            <p className={`${styles.big} num`}>{after.score}%</p>
            <BandMark band={bandOf(after.score)} />
          </div>
        </div>
        {outcome}
        {changes && changes.length > 0 && (
          <div className={styles.perCase}>
            <h3 id="per-case-heading" className={styles.perCaseTitle}>
              Per case
            </h3>
            {changedCases.length > 0 && (
              <ul className={styles.changes} aria-labelledby="per-case-heading">
                {changedCases.map((c) => (
                  <li key={c.index} className={styles.changed} data-changed="true">
                    Case <span className="num">{c.index}</span>: {c.before}
                    <span aria-hidden="true"> → </span>
                    <span className="sr-only"> to </span>
                    {c.after}
                  </li>
                ))}
              </ul>
            )}
            {unchangedCount === 0 ? null : (
              <p className={styles.unchangedCases}>
                {changedCases.length === 0 ? (
                  'No case changed.'
                ) : (
                  <>
                    <span className="num">{unchangedCount}</span> {unchangedCount === 1 ? 'case' : 'cases'} unchanged
                  </>
                )}
              </p>
            )}
          </div>
        )}
        <p className={styles.note}>The verdict now uses the new Nano score and the original cloud score.</p>
      </div>
    ) : null;

  return (
    <section className={styles.panel} aria-labelledby="fix-heading" data-fix={fix.status}>
      <h2 id="fix-heading" className={styles.title}>
        Suggested fix
      </h2>

      {fix.status === 'requesting' && (
        <div>
          <p role="status" className={styles.status}>
            Asking the cloud model to rewrite the prompt from the failed cases…
          </p>
          <div className={styles.skeleton} aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        </div>
      )}

      {failed && (
        <div className={styles.error} role="alert">
          <p>{fix.message}</p>
          {fix.status !== 'offline' && <Button onClick={onRetry}>Try again</Button>}
        </div>
      )}

      {showPrompts && (
        <>
          {compare ?? outcome}

          <div>
            <h3 className={styles.promptTitle}>Suggested prompt</h3>
            <pre className={styles.prompt}>{fix.prompt}</pre>
          </div>

          {fix.status === 'proposed' && (
            <div className={styles.actions}>
              <Button variant="primary" onClick={onRerun} disabled={rerunDisabledReason !== null} aria-describedby={rerunDisabledReason ? 'rerun-hint' : undefined}>
                Re-run on Nano
              </Button>
              <Button onClick={onDiscard}>Discard</Button>
              {rerunDisabledReason ? (
                <p id="rerun-hint" className={styles.note}>
                  {rerunDisabledReason}
                </p>
              ) : (
                <p className={styles.note}>Runs Nano only, on the same cases. No cloud answers are regenerated.</p>
              )}
            </div>
          )}

          {busy && (
            <div className={styles.progress}>
              <p role="status" className={styles.status}>
                {fix.status === 'warming' && 'Warming up Nano · not timed'}
                {fix.status === 'rerunning' && (
                  <>
                    Re-running on Nano: <span className="num">{Math.min(rerunDone + 1, caseCount)}</span> of <span className="num">{caseCount}</span>
                  </>
                )}
                {fix.status === 'grading' && 'Grading the Nano answers'}
              </p>
              <p className={styles.unchanged} data-unchanged="true">
                Cloud answers unchanged: the re-run calls Nano only.
              </p>
            </div>
          )}

          <Details title="Original prompt">
            <pre className={styles.prompt}>{originalPrompt}</pre>
          </Details>
        </>
      )}
    </section>
  );
}
