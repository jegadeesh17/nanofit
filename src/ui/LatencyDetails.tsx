import type { SideSummary } from '../report/types';
import { formatSeconds } from '../run/view';
import styles from './LatencyDetails.module.css';

interface Props {
  nano: SideSummary | null;
  cloud: SideSummary | null;
  cloudModel: string;
}

function Side({ name, model, summary }: { name: string; model: string; summary: SideSummary | null }) {
  return (
    <div className={styles.side}>
      <dt>
        {name} <span className={`${styles.model} mono`}>{model}</span>
      </dt>
      <dd>
        {summary && summary.latencyCount > 0 ? (
          <>
            Median <span className="num">{formatSeconds(summary.medianLatencyMs)}</span> per answer, over{' '}
            <span className="num">
              {summary.latencyCount} of {summary.total}
            </span>{' '}
            answers that came back.
          </>
        ) : (
          'No answers to time.'
        )}
      </dd>
    </div>
  );
}

/** How fast each side answered. Nano's warm-up is left out of every figure. */
export function LatencyDetails({ nano, cloud, cloudModel }: Props) {
  return (
    <dl className={styles.list}>
      <Side name="On-device" model="Gemini Nano" summary={nano} />
      <Side name="Cloud" model={cloudModel} summary={cloud} />
    </dl>
  );
}
