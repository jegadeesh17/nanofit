import { useEffect, useRef, useState } from 'react';
import { Button } from './Button';
import styles from './UsePanel.module.css';

interface Props {
  /** The inference mode the code uses, for example PREFER_IN_CLOUD. */
  mode: string;
  /** Plain words on why this mode. */
  modeNote: string;
  snippet: string;
}

type CopyState = 'idle' | 'copied' | 'failed';

/** The recommended mode in large type, and the code that uses it with a Copy button. */
export function UsePanel({ mode, modeNote, snippet }: Props) {
  const [state, setState] = useState<CopyState>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => setState('idle'), [snippet]);

  async function copy() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(snippet);
      setState('copied');
    } catch {
      setState('failed');
    }
    timer.current = setTimeout(() => setState('idle'), 2500);
  }

  return (
    <div className={styles.use}>
      <section className={styles.mode} aria-labelledby="mode-label">
        <h2 id="mode-label" className={styles.label}>
          Recommended mode
        </h2>
        <p className={`${styles.name} mono`} data-mode={mode}>
          {mode}
        </p>
        <p className={styles.note}>{modeNote}</p>
      </section>

      <section className={styles.code} aria-labelledby="code-label">
        <div className={styles.head}>
          <h2 id="code-label" className={styles.label}>
            Paste-ready code
          </h2>
          <div className={styles.copy}>
            <p role="status" className={styles.confirm}>
              {state === 'copied' && 'Copied'}
              {state === 'failed' && 'Copy failed. Select the code and copy it by hand.'}
            </p>
            <Button variant="primary" onClick={copy}>
              Copy code
            </Button>
          </div>
        </div>
        <pre className={styles.pre} tabIndex={0} aria-label="Code snippet">
          <code>{snippet}</code>
        </pre>
      </section>
    </div>
  );
}
