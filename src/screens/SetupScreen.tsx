import { Button } from '../ui/Button';
import { FitMapLink } from '../ui/FitMap';
import { SampleList, type SuiteOption } from '../ui/SampleList';
import { Screen, ScreenNav, type ScreenShared } from '../ui/Screen';
import styles from './SetupScreen.module.css';

const PREVIEW_CASES = 3;
const truncate = (text: string, max: number) => (text.length > max ? `${text.slice(0, max).trimEnd()}…` : text);

export type { SuiteOption };

interface Props extends ScreenShared {
  options: SuiteOption[];
  selected: string;
  onSelect: (value: string) => void;
  /** Starts a blank suite. A button, not a list row: arrow keys move through radios and must never open the editor. */
  onNewSuite: () => void;
  /** The address of the fit map, so the link can open in a new tab. */
  fitMapHref: string;
  /** Open the fit map in the app. */
  onFitMap: () => void;
  suiteName: string;
  /** For example "8 cases · recorded sample". */
  meta: string;
  prompt: string;
  /** The suite's cases; the first few are shown so the visitor sees what will run. */
  cases: { input: string; expected: string }[];
  /** Said when the chosen sample is synthetic. */
  syntheticNote: string | null;
  onEdit: () => void;
  /** Why the suite cannot run; null when it can. */
  blockedReason: string | null;
  onBack: () => void;
  onNext: () => void;
}

/** Step 1: choose a sample or write your own, and see what will run. */
export function SetupScreen({ options, selected, onSelect, onNewSuite, fitMapHref, onFitMap, suiteName, meta, prompt, cases, syntheticNote, onEdit, blockedReason, onBack, onNext, ...shared }: Props) {
  return (
    <Screen
      id="setup"
      title="Choose what to test"
      kicker="Step 1 of 5"
      lead="Start from a recorded sample, or write your own prompt and test cases."
      nav={
        <ScreenNav onBack={onBack}>
          <Button variant="primary" arrow="next" onClick={onNext} disabled={blockedReason !== null} aria-describedby={blockedReason ? 'setup-blocked' : undefined}>
            Next: Run
          </Button>
        </ScreenNav>
      }
      {...shared}
    >
      <div className={styles.grid}>
        <div className={styles.choose}>
          <FitMapLink href={fitMapHref} onOpen={onFitMap}>
            Compare all samples
          </FitMapLink>
          <SampleList legend="Start from a sample" options={options} selected={selected} onSelect={onSelect} />
          <div className={styles.newSuite}>
            <Button onClick={onNewSuite}>New suite…</Button>
          </div>
          <p className={styles.help}>A suite is your prompt plus 1 to 10 test cases, each with the answer you expect. Samples are read-only: editing one makes a copy.</p>
        </div>

        <section className={styles.summary} aria-labelledby="setup-suite-name">
          <h2 id="setup-suite-name" className={styles.name}>
            {suiteName}
          </h2>
          <p className={styles.meta}>{meta}</p>
          {syntheticNote && <p className={styles.synthetic}>{syntheticNote}</p>}
          <div>
            <p className={styles.promptLabel}>Prompt</p>
            <pre className={styles.prompt}>{prompt}</pre>
          </div>
          {cases.length > 0 && (
            <div>
              <p className={styles.promptLabel}>Cases</p>
              <ol className={styles.cases}>
                {cases.slice(0, PREVIEW_CASES).map((c, i) => (
                  <li key={i} className={styles.case}>
                    <span className={styles.input}>{truncate(c.input, 90)}</span>
                    <span className={`${styles.expected} mono`}>{truncate(c.expected, 32)}</span>
                  </li>
                ))}
              </ol>
              {cases.length > PREVIEW_CASES && <p className={styles.more}>and {cases.length - PREVIEW_CASES} more</p>}
            </div>
          )}
          <div>
            <Button onClick={onEdit}>Edit suite</Button>
          </div>
          {blockedReason && (
            <p id="setup-blocked" className={styles.blocked}>
              Next is disabled: {blockedReason}
            </p>
          )}
        </section>
      </div>
    </Screen>
  );
}
