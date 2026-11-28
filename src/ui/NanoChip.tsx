import type { DeviceStatus } from '../device/types';
import type { ReactNode } from 'react';
import { ShapeIcon } from './Mark';
import styles from './NanoChip.module.css';

interface Props {
  /** Null until the first status read. */
  status: DeviceStatus | null;
  /** True while the untimed warm-up call runs. */
  warming: boolean;
  onDownload: () => void;
  /** Plain-words reason shown when Nano is not available. */
  unavailableReason: string;
}

/** The Nano status: ready, needs download, downloading, warming up or not available. Always a shape and words. */
export function NanoChip({ status, warming, onDownload, unavailableReason }: Props) {
  let body: ReactNode;
  let tone = 'none';

  if (status === null) {
    body = (
      <>
        <ShapeIcon shape="circle" fill="none" dashed />
        <span>Checking Nano…</span>
      </>
    );
  } else if (warming) {
    tone = 'warming';
    body = (
      <>
        <ShapeIcon shape="circle" fill="none" half />
        <span>
          Warming up <span className={styles.soft}>· not timed</span>
        </span>
      </>
    );
  } else if (status.kind === 'ready') {
    tone = 'ready';
    body = (
      <>
        <ShapeIcon shape="circle" fill="pass" />
        <span>Ready</span>
      </>
    );
  } else if (status.kind === 'needs-download') {
    tone = 'download';
    body = (
      <>
        <ShapeIcon shape="circle" fill="none" dashed />
        <span>Needs download</span>
        <button type="button" className={styles.download} onClick={onDownload}>
          Download model
        </button>
      </>
    );
  } else if (status.kind === 'downloading') {
    const pct = Math.round(status.progress * 100);
    tone = 'downloading';
    body = (
      <>
        <ShapeIcon shape="circle" fill="none" half />
        <span>
          Downloading <span className="num">{pct}%</span>
        </span>
        <progress className={styles.progress} max={100} value={pct} aria-label="Model download progress" />
      </>
    );
  } else {
    tone = 'unavailable';
    body = (
      <>
        <ShapeIcon shape="triangle" fill="none" />
        <span>Not available</span>
      </>
    );
  }

  return (
    <div className={styles.wrap} data-nano={tone}>
      <div className={styles.chip} role="status" aria-label="Gemini Nano status">
        <span className={styles.name}>Gemini Nano</span>
        <span className={styles.state}>{body}</span>
      </div>
      {status?.kind === 'unavailable' && (
        <p className={styles.reason}>
          {unavailableReason}{' '}
          <a href={status.helpUrl} target="_blank" rel="noreferrer">
            How to enable Nano
          </a>
        </p>
      )}
    </div>
  );
}
