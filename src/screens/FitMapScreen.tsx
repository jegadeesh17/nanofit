import type { FitMapGroup } from '../samples/fitMap';
import { FitMap } from '../ui/FitMap';
import { Screen, ScreenNav, type ScreenShared } from '../ui/Screen';

interface Props extends ScreenShared {
  groups: FitMapGroup[];
  /** Open a sample's recorded result on the Results step. */
  onOpen: (id: string) => void;
  onBack: () => void;
}

/**
 * Where Gemini Nano is good enough, across the ten bundled samples. A read-only view, not one of the five steps:
 * it has no step bar and no Next, only Back.
 */
export function FitMapScreen({ groups, onOpen, onBack, ...shared }: Props) {
  return (
    <Screen
      id="fitmap"
      title="Where Gemini Nano is good enough"
      lead="Covers 10 tasks with 4 to 8 cases each, recorded on one PC. A hint, not a benchmark."
      nav={<ScreenNav onBack={onBack} />}
      {...shared}
    >
      <FitMap groups={groups} onOpen={onOpen} />
    </Screen>
  );
}
