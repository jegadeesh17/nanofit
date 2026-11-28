import { STAGES, stageIndex, type StageId } from '../run/stage';
import styles from './StageBar.module.css';

interface Props {
  current: StageId;
  /** Position of the furthest step the visitor can open. Steps after it are disabled. */
  reachable: number;
  onGo: (id: StageId) => void;
}

function Check() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path d="m2.5 6.3 2.4 2.4 4.6-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The five steps as one ordered list. Finished steps and steps already visited are buttons that move there;
 * steps not reached yet are disabled. The current step carries aria-current.
 */
export function StageBar({ current, reachable, onGo }: Props) {
  const at = stageIndex(current);

  return (
    <nav className={styles.bar} aria-label="Steps">
      <ol className={styles.list}>
        {STAGES.map((s, i) => {
          const state = i < at ? 'done' : i === at ? 'current' : i <= reachable ? 'open' : 'locked';
          return (
            <li key={s.id} className={styles.item} data-state={state}>
              {i > 0 && <span className={styles.link} data-filled={i <= at} aria-hidden="true" />}
              <button
                type="button"
                className={styles.stage}
                aria-current={state === 'current' ? 'step' : undefined}
                disabled={state === 'locked'}
                onClick={() => onGo(s.id)}
              >
                <span className={`${styles.badge} num`} aria-hidden="true">
                  {state === 'done' ? <Check /> : i + 1}
                </span>
                <span className={styles.label}>{s.label}</span>
                {state === 'done' && <span className="sr-only">, done</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
