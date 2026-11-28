import styles from './Notices.module.css';

export interface Notice {
  id: string;
  text: string;
  /** Optional recovery action. */
  action?: { label: string; run: () => void };
  /** 'alert' interrupts; 'status' is announced politely. */
  role?: 'alert' | 'status';
}

/** Messages that name what happened and how to recover, placed right under the header. */
export function Notices({ notices }: { notices: Notice[] }) {
  if (notices.length === 0) return null;
  return (
    <div className={styles.stack}>
      {notices.map((n) => (
        <div key={n.id} className={styles.notice} role={n.role ?? 'status'} data-notice={n.id}>
          <p>{n.text}</p>
          {n.action && (
            <button type="button" className={styles.action} onClick={n.action.run}>
              {n.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
