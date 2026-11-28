import type { ReactNode } from 'react';
import styles from './GaugePair.module.css';

/** The two engines side by side: on-device always left, cloud always right. */
export function GaugePair({ children }: { children: ReactNode }) {
  return (
    <div className={styles.pair} role="group" aria-label="On-device and cloud scores">
      {children}
    </div>
  );
}
