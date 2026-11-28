import type { DeviceStatus } from '../device/types';
import { NanoChip } from './NanoChip';
import styles from './TopBar.module.css';

interface Props {
  /** The wordmark goes back to the welcome screen. */
  onHome: () => void;
  deviceStatus: DeviceStatus | null;
  warming: boolean;
  onDownload: () => void;
  unavailableReason: string;
}

function Wordmark({ onHome }: { onHome: () => void }) {
  return (
    <button type="button" className={styles.wordmark} onClick={onHome} aria-label="NanoFit, back to the start">
      <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <path d="M16 5a11 11 0 1 1-7.8 3.2" className={styles.markTrack} />
        <path d="M16 5a11 11 0 0 1 9.5 5.5" className={styles.markFill} />
      </svg>
      <span>NanoFit</span>
    </button>
  );
}

export function TopBar({ onHome, deviceStatus, warming, onDownload, unavailableReason }: Props) {
  return (
    <header className={styles.bar}>
      <Wordmark onHome={onHome} />
      <NanoChip status={deviceStatus} warming={warming} onDownload={onDownload} unavailableReason={unavailableReason} />
    </header>
  );
}
