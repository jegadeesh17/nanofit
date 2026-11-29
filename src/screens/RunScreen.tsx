import type { ReactNode } from 'react';
import type { CaseRowData } from '../run/view';
import { Button } from '../ui/Button';
import { CaseTicker } from '../ui/CaseTicker';
import { Screen, ScreenNav, type ScreenShared } from '../ui/Screen';
import styles from './RunScreen.module.css';

interface Props extends ScreenShared {
  suiteName: string;
  caseCount: number;
  /** The two gauges, filling as answers arrive. */
  gauges: ReactNode;
  rows: CaseRowData[];
  /** What is happening now, read aloud as it changes. */
  status: string;
  notices: ReactNode;
  running: boolean;
  /** A live run has finished for the suite on screen. */
  done: boolean;
  /** True until the first Nano status arrives; a run started earlier would count Nano as unavailable. */
  checkingDevice: boolean;
  /** Why a run cannot start; null when it can. */
  blockedReason: string | null;
  onStart: () => void;
  onBack: () => void;
  onNext: () => void;
}

/** Step 2: the live run. Both gauges fill, Nano warms up first (untimed), and the next step opens when it is done. */
export function RunScreen({ suiteName, caseCount, gauges, rows, status, notices, running, done, checkingDevice, blockedReason, onStart, onBack, onNext, ...shared }: Props) {
  const cases = `${caseCount} ${caseCount === 1 ? 'case' : 'cases'}`;
  return (
    <Screen
      id="run"
      title="Run the test"
      kicker="Step 2 of 5"
      lead={
        <>
          {suiteName}, {cases}. Each case goes to Gemini Nano on this device and then to cloud Gemini. Nano warms up first, and that is not timed.
        </>
      }
      nav={
        <ScreenNav onBack={onBack}>
          {done ? (
            <Button onClick={onStart} disabled={blockedReason !== null} aria-describedby={blockedReason ? 'run-blocked' : undefined}>
              Run again
            </Button>
          ) : (
            <Button variant="primary" onClick={onStart} disabled={running || checkingDevice || blockedReason !== null} aria-describedby={blockedReason ? 'run-blocked' : undefined}>
              {running ? 'Running…' : 'Run live'}
            </Button>
          )}
          <Button variant={done ? 'primary' : 'secondary'} arrow="next" onClick={onNext} disabled={!done}>
            Next: Results
          </Button>
        </ScreenNav>
      }
      {...shared}
    >
      {notices}
      <p className={styles.status} role="status">
        {status}
      </p>
      {gauges}
      <CaseTicker rows={rows} />
      {blockedReason && (
        <p id="run-blocked" className={styles.blocked}>
          Run is disabled: {blockedReason}
        </p>
      )}
    </Screen>
  );
}
