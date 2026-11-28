import type { CSSProperties } from 'react';
import type { CaseRowData } from '../run/view';
import { Mark } from './Mark';
import styles from './CaseTicker.module.css';

/** One line per case while a run is going: its number and where each side has got to. Long runs flow into two columns. */
export function CaseTicker({ rows }: { rows: CaseRowData[] }) {
  const perColumn = rows.length > 4 ? Math.ceil(rows.length / 2) : Math.max(rows.length, 1);
  return (
    <ol className={styles.list} aria-label="Cases" style={{ '--per-column': perColumn } as CSSProperties}>
      {rows.map((r) => (
        <li key={r.index} className={styles.row} data-case={r.index + 1}>
          <span className={`${styles.number} num`}>
            <span className="sr-only">Case </span>
            {r.index + 1}
          </span>
          <span className={styles.side}>
            <span className={styles.sideName}>On-device</span>
            <Mark kind={r.nano.mark} compact />
          </span>
          <span className={styles.side}>
            <span className={styles.sideName}>Cloud</span>
            <Mark kind={r.cloud.mark} compact />
          </span>
        </li>
      ))}
    </ol>
  );
}
