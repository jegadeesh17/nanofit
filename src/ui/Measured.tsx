import { NBSP } from '../run/view';
import styles from './Measured.module.css';

interface Props {
  caseCount: number;
  /** null while the grading method is not known yet. */
  exactMatch: boolean | null;
  warmupMs: number | null;
  nanoTimeoutSec: number;
  cloudModel: string;
  verdictRule: { preferOnDeviceMin: number; borderlineMin: number };
  /** "Recorded on Chrome 158 · 27 Nov 2026" for replayed recordings. */
  recordedLabel: string | null;
  /** Shown when the data is illustrative. */
  syntheticNote: string | null;
  /** True when this run's answers came from the scripted model. */
  simulated: boolean;
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}${NBSP}s`;

export function Measured({ caseCount, exactMatch, warmupMs, nanoTimeoutSec, cloudModel, verdictRule, recordedLabel, syntheticNote, simulated }: Props) {
  return (
    <div className={styles.section} id="measured">
      <dl className={styles.list}>
        <div className={styles.item}>
          <dt>Cases</dt>
          <dd>
            {caseCount} {caseCount === 1 ? 'case' : 'cases'}, each run once on Gemini Nano in the browser and once on <code>{cloudModel}</code> through
            Firebase AI Logic, one call at a time.
          </dd>
        </div>
        <div className={styles.item}>
          <dt>Warm-up</dt>
          <dd>
            Nano’s first call is slow, so it runs once, untimed, before the first case
            {warmupMs !== null && warmupMs > 0 ? <> ({seconds(warmupMs)} here)</> : null}. Warm-up is excluded from every latency. Skipping it makes Nano look much
            worse than it is.
          </dd>
        </div>
        <div className={styles.item}>
          <dt>Timeouts and invalid output</dt>
          <dd>
            A Nano call with no answer after {nanoTimeoutSec}&nbsp;s is timed out. Timed-out, errored and invalid-JSON answers count as fails, and an invalid answer is
            never sent to a grader.
          </dd>
        </div>
        <div className={styles.item}>
          <dt>Grading</dt>
          <dd>
            {exactMatch === true &&
              'Exact match: each answer is compared with the expected answer after trimming and ignoring case. No cloud call is made.'}
            {exactMatch === false &&
              'One batched cloud call grades every answer. The grader sees the input, the expected answer and the answer, never which model wrote it.'}
            {exactMatch === null &&
              'Exact match when the schema is an enum or every expected answer is one short label; otherwise one batched cloud call grades every answer.'}
          </dd>
        </div>
        <div className={styles.item}>
          <dt>Score and latency</dt>
          <dd>Passed cases divided by all {caseCount} cases, as a whole percentage. Latency is the median over the answers that came back; the count is shown with it.</dd>
        </div>
        <div className={styles.item}>
          <dt>Verdict rule</dt>
          <dd>
            Nano at {verdictRule.preferOnDeviceMin}% or more: <code>PREFER_ON_DEVICE</code>. {verdictRule.borderlineMin}–{verdictRule.preferOnDeviceMin - 1}%: borderline, try the
            fix. Below {verdictRule.borderlineMin}%: <code>PREFER_IN_CLOUD</code>.
          </dd>
        </div>
        <div className={styles.item}>
          <dt>Sample size</dt>
          <dd>
            With {caseCount} {caseCount === 1 ? 'case' : 'cases'} this is a hint, not a benchmark.
          </dd>
        </div>
        <div className={styles.item}>
          <dt>Source</dt>
          <dd>
            {recordedLabel && (
              <>
                {recordedLabel}, on one PC with a GTX&nbsp;1650. Showing a recording makes no model calls.{' '}
              </>
            )}
            {syntheticNote && <>{syntheticNote} </>}
            {simulated && !recordedLabel && !syntheticNote && 'This run used the scripted model in the preview build, not Gemini. Its numbers show how the screens behave, not how a model performs.'}
            {!recordedLabel && !syntheticNote && !simulated && 'Measured in this browser, on this device.'}
          </dd>
        </div>
      </dl>
    </div>
  );
}
