import type { ComponentProps } from 'react';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { HybridPanel } from '../ui/HybridPanel';
import { Screen, ScreenNav, type ScreenShared } from '../ui/Screen';
import { UsePanel } from '../ui/UsePanel';

interface Props extends ScreenShared {
  /** False when there is no finished result to build code from. */
  ready: boolean;
  emptyText: string;
  mode: string;
  modeNote: string;
  snippet: string;
  /** The hybrid-mode test under the snippet; shown with a verdict only. */
  hybrid: ComponentProps<typeof HybridPanel>;
  onBack: () => void;
  onStartOver: () => void;
  onRun: () => void;
}

/** Step 5: the mode to ship, large, and the code that uses it. */
export function UseScreen({ ready, emptyText, mode, modeNote, snippet, hybrid, onBack, onStartOver, onRun, ...shared }: Props) {
  return (
    <Screen
      id="use"
      title="Use it in your app"
      kicker="Step 5 of 5"
      lead="Copy this into your app. It already uses the mode your numbers support."
      nav={
        <ScreenNav onBack={onBack}>
          <Button onClick={onStartOver}>Start over</Button>
        </ScreenNav>
      }
      {...shared}
    >
      {ready ? (
        <>
          <UsePanel mode={mode} modeNote={modeNote} snippet={snippet} />
          <HybridPanel {...hybrid} />
        </>
      ) : <EmptyState title="No code yet" text={emptyText} action="Go to Run" onAction={onRun} />}
    </Screen>
  );
}
