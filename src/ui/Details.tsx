import { useId, useState, type ReactNode } from 'react';
import { Chevron } from './CaseRow';
import styles from './Details.module.css';

interface Props {
  title: string;
  /** Short note beside the title, for example a count. */
  summary?: string;
  children: ReactNode;
}

/** A closed-by-default disclosure: the detail is one click away and never competes with the screen's main point. */
export function Details({ title, summary, children }: Props) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className={styles.details}>
      <h2 className={styles.heading}>
        <button type="button" className={styles.toggle} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((o) => !o)}>
          <span className={styles.title}>{title}</span>
          {summary && <span className={styles.summary}>{summary}</span>}
          <Chevron open={open} />
        </button>
      </h2>
      <div id={panelId} className={styles.panel} hidden={!open}>
        {children}
      </div>
    </div>
  );
}
