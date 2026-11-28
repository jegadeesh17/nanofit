import { HERO_LEAD, HERO_TITLE, HowItWorks } from '../ui/Hero';
import { Button } from '../ui/Button';
import { Screen, type ScreenShared } from '../ui/Screen';
import styles from './WelcomeScreen.module.css';

interface Props extends ScreenShared {
  /** Open a finished recorded run on the results screen. */
  onExample: () => void;
  /** Start on the set-up screen with the visitor's own prompt. */
  onOwn: () => void;
}

/** The first screen: what NanoFit is, how it works, and two ways in. */
export function WelcomeScreen({ onExample, onOwn, ...shared }: Props) {
  return (
    <Screen id="welcome" title={HERO_TITLE} lead={HERO_LEAD} variant="welcome" {...shared}>
      <HowItWorks />
      <div className={styles.choices}>
        <div className={styles.choice}>
          <Button variant="primary" size="lg" arrow="next" onClick={onExample}>
            See an example result
          </Button>
          <p className={styles.help}>A finished run, recorded on a real PC. No setup, no waiting.</p>
        </div>
        <div className={styles.choice}>
          <Button variant="secondary" size="lg" onClick={onOwn}>
            Test my own prompt
          </Button>
          <p className={styles.help}>Bring your prompt and a few cases with known answers.</p>
        </div>
      </div>
    </Screen>
  );
}
