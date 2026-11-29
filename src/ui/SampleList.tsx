import { useId } from 'react';
import styles from './SampleList.module.css';

export interface SuiteOption {
  value: string;
  label: string;
  /** Set for samples: what the prompt does. */
  taskType?: string;
  /** Set for samples: the recorded verdict, as the label the verdict panel uses. */
  verdict?: string;
}

interface Props {
  legend: string;
  options: SuiteOption[];
  selected: string;
  onSelect: (value: string) => void;
}

/**
 * The suite chooser: one native radio per row, so the arrow keys, the label click target and the screen-reader
 * group name all come from the browser. A sample row shows its name, its task type and its recorded verdict.
 */
export function SampleList({ legend, options, selected, onSelect }: Props) {
  const group = useId();
  return (
    <fieldset className={styles.list}>
      <legend className={styles.legend}>{legend}</legend>
      {options.map((o, i) => {
        const nameId = `${group}-name-${i}`;
        const metaId = `${group}-meta-${i}`;
        const hasMeta = o.taskType !== undefined || o.verdict !== undefined;
        return (
          <label key={o.value} className={styles.row} data-selected={o.value === selected}>
            <input
              type="radio"
              className={styles.radio}
              name={group}
              value={o.value}
              checked={o.value === selected}
              onChange={() => onSelect(o.value)}
              aria-labelledby={nameId}
              aria-describedby={hasMeta ? metaId : undefined}
            />
            <span className={styles.text}>
              <span id={nameId} className={styles.name}>
                {o.label}
              </span>
              {hasMeta && (
                <span id={metaId} className={styles.meta}>
                  {o.taskType !== undefined && <span className={styles.taskType}>{o.taskType}</span>}{' '}
                  {o.verdict !== undefined && (
                    <span className={`${styles.verdict} mono`}>
                      <span className="sr-only">Recorded verdict:</span> {o.verdict}
                    </span>
                  )}
                </span>
              )}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
