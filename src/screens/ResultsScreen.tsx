import { useState, type ReactNode } from 'react';
import type { Verdict, SideSummary } from '../report/types';
import type { CaseRowData } from '../run/view';
import { Button } from '../ui/Button';
import { CaseList, CaseSection, type HelpLink } from '../ui/CaseRow';
import { Details } from '../ui/Details';
import { EmptyState } from '../ui/EmptyState';
import { LatencyDetails } from '../ui/LatencyDetails';
import { Notices } from '../ui/Notices';
import { Screen, ScreenNav, type ScreenShared } from '../ui/Screen';
import { VerdictBlock } from '../ui/VerdictBlock';

interface Props extends ScreenShared {
  /** False when there is no finished result for the suite on screen. */
  ready: boolean;
  /** Why there is nothing to show, when `ready` is false. */
  emptyText: string;
  suiteName: string;
  /** Pieces of the line under the title: where the numbers came from, the case count. */
  meta: ReactNode[];
  notices: ReactNode;
  gauges: ReactNode;
  verdict: Verdict | null;
  wrongRows: CaseRowData[];
  wrongSummary: string | undefined;
  passedRows: CaseRowData[];
  /** Said beside the Passed toggle, for example that the cloud missed some of them. */
  passedSummary: string | undefined;
  nanoHelp: HelpLink | null;
  cloudModel: string;
  nanoSummary: SideSummary | null;
  cloudSummary: SideSummary | null;
  /** The "How this was measured" content. */
  measured: ReactNode;
  onBack: () => void;
  onNext: () => void;
  onRun: () => void;
  /** Present only in a dev build with a graded live run: saves the run as a sample recording. May throw. */
  onExportRecording?: () => void;
}

/** Step 3: the two scores and the verdict first; the failed cases next; everything else behind Details. */
export function ResultsScreen({
  ready,
  emptyText,
  suiteName,
  meta,
  notices,
  gauges,
  verdict,
  wrongRows,
  wrongSummary,
  passedRows,
  passedSummary,
  nanoHelp,
  cloudModel,
  nanoSummary,
  cloudSummary,
  measured,
  onBack,
  onNext,
  onRun,
  onExportRecording,
  ...shared
}: Props) {
  const [exportError, setExportError] = useState<string | null>(null);

  function handleExport() {
    if (!onExportRecording) return;
    try {
      onExportRecording();
      setExportError(null);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'The recording could not be saved.');
    }
  }

  return (
    <Screen
      id="results"
      title="How Nano did"
      kicker={`Step 3 of 5 · ${suiteName}`}
      lead={
        <span>
          {meta.map((m, i) => (
            <span key={i}>
              {i > 0 && <span aria-hidden="true"> · </span>}
              {m}
            </span>
          ))}
        </span>
      }
      nav={
        <ScreenNav onBack={onBack}>
          <Button variant="primary" arrow="next" onClick={onNext} disabled={!ready}>
            Next: Fix
          </Button>
        </ScreenNav>
      }
      {...shared}
    >
      {!ready ? (
        <EmptyState title="No results to show" text={emptyText} action="Go to Run" onAction={onRun} />
      ) : (
        <>
          {notices}
          {gauges}
          <VerdictBlock verdict={verdict} pendingText="" />
          <CaseSection
            id="wrong"
            title="Cases Nano got wrong"
            summary={wrongSummary}
            rows={wrongRows}
            nanoHelp={nanoHelp}
            cloudModel={cloudModel}
            empty="Nano got every case right."
          />
          <div>
            <Details title={`Passed (${passedRows.length})`} summary={passedSummary}>
              {passedRows.length === 0 ? (
                <p>Nano passed no case.</p>
              ) : (
                <CaseList rows={passedRows} nanoHelp={nanoHelp} cloudModel={cloudModel} />
              )}
            </Details>
            <Details title="Latency details">
              <LatencyDetails nano={nanoSummary} cloud={cloudSummary} cloudModel={cloudModel} />
            </Details>
            <Details title="How this was measured">{measured}</Details>
          </div>
          {onExportRecording && (
            <div>
              <Button variant="secondary" onClick={handleExport}>
                Export recording
              </Button>
              <Notices notices={exportError ? [{ id: 'export', text: exportError, role: 'alert' }] : []} />
            </div>
          )}
        </>
      )}
    </Screen>
  );
}
