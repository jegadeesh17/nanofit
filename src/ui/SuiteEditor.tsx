import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { CONFIG } from '../config';
import { describeIssue } from '../suite/validate';
import type { Case, Suite, SuiteIssue } from '../suite/types';
import styles from './SuiteEditor.module.css';

export interface SampleChoice {
  id: string;
  name: string;
  synthetic: boolean;
}

/** Example text shown in empty fields, so the format of a prompt, a schema and a case is clear before anything is typed. */
export const EXAMPLES = {
  prompt: 'Classify the customer support ticket as billing, bug or other. Reply with the label only.',
  schema: '{\n  "type": "string",\n  "enum": ["billing", "bug", "other"]\n}',
  input: 'I was charged twice for my plan this month.',
  expected: 'billing',
} as const;

interface Props {
  suite: Suite;
  /** Bundled samples the visitor can start from. */
  samples: SampleChoice[];
  onLoadSample: (id: string) => void;
  /** Explains where the open suite came from, for example that it is a copy of a sample. */
  notice: { text: string; action?: { label: string; run: () => void } } | null;
  issues: SuiteIssue[];
  maxTokenEstimate: number;
  onChange: (patch: Partial<Omit<Suite, 'id'>>) => void;
  onAddCase: () => void;
  onRemoveCase: (id: string) => void;
  onUpdateCase: (id: string, patch: Partial<Omit<Case, 'id'>>) => void;
  onRun: () => void;
  onClose: () => void;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function SuiteEditor({ suite, samples, onLoadSample, notice, issues, maxTokenEstimate, onChange, onAddCase, onRemoveCase, onUpdateCase, onRun, onClose }: Props) {
  const titleId = useId();
  const drawer = useRef<HTMLDivElement>(null);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const touch = (key: string) => setTouched((t) => (t[key] ? t : { ...t, [key]: true }));

  // Move focus into the drawer, hold it there, close on Escape, and keep the page behind from scrolling.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    drawer.current?.querySelector<HTMLElement>('textarea, input')?.focus();
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  function onKeyDown(e: ReactKeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab' || !drawer.current) return;
    const items = [...drawer.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  const has = (code: SuiteIssue['code']) => issues.some((i) => i.code === code);
  const schemaIssue = issues.find((i): i is Extract<SuiteIssue, { code: 'schema-invalid' }> => i.code === 'schema-invalid');
  const caseIssues = (index: number) => issues.filter((i) => 'caseIndex' in i && i.caseIndex === index);
  const full = suite.cases.length >= CONFIG.maxCases;

  return (
    <div className={styles.scrim} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={drawer} className={styles.drawer} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}>
        <div className={styles.head}>
          <h2 id={titleId} className={styles.title}>
            Edit suite
          </h2>
          <button type="button" className={styles.close} onClick={onClose}>
            Close
          </button>
        </div>

        <div className={styles.body}>
          {notice && (
            <div className={styles.notice} role="note">
              <p>{notice.text}</p>
              {notice.action && (
                <button type="button" className={styles.secondary} onClick={notice.action.run}>
                  {notice.action.label}
                </button>
              )}
            </div>
          )}

          <fieldset className={styles.starter}>
            <legend>Start from a sample</legend>
            <p id="starter-hint" className={styles.hint}>
              {suite.cases.length === 0 && suite.prompt.trim() === ''
                ? 'Not sure where to begin? Load a sample, then change the prompt and cases to yours.'
                : 'Load a sample to see how a finished suite looks. It replaces what is in the editor.'}
            </p>
            <div className={styles.starterRow} role="group" aria-describedby="starter-hint">
              {samples.map((s) => (
                <button key={s.id} type="button" className={styles.secondary} onClick={() => onLoadSample(s.id)}>
                  {s.name}
                  {s.synthetic && <span className={styles.tag}> · synthetic</span>}
                </button>
              ))}
            </div>
          </fieldset>

          <div className={styles.field}>
            <label htmlFor="suite-name">Suite name</label>
            <input id="suite-name" type="text" value={suite.name} onChange={(e) => onChange({ name: e.target.value })} />
          </div>

          <div className={styles.field}>
            <label htmlFor="suite-prompt">Prompt</label>
            <p id="suite-prompt-hint" className={styles.hint}>
              The instruction you send to the model. It is placed before every case input, with a blank line between. Up to about 4,000 characters.
            </p>
            <textarea
              id="suite-prompt"
              rows={6}
              placeholder={EXAMPLES.prompt}
              value={suite.prompt}
              aria-describedby="suite-prompt-hint suite-prompt-error"
              aria-invalid={has('prompt-required') && touched.prompt ? true : undefined}
              onChange={(e) => onChange({ prompt: e.target.value })}
              onBlur={() => touch('prompt')}
            />
            <p id="suite-prompt-error" className={styles.error}>
              {has('prompt-required') && touched.prompt ? 'The prompt is required.' : ''}
            </p>
          </div>

          <div className={styles.field}>
            <label htmlFor="suite-schema">JSON schema (optional)</label>
            <p id="suite-schema-hint" className={styles.hint}>
              Makes both models answer in a fixed shape. Leave it empty for free text.
            </p>
            <textarea
              id="suite-schema"
              className={styles.mono}
              rows={5}
              spellCheck={false}
              placeholder={EXAMPLES.schema}
              value={suite.schemaText}
              aria-describedby="suite-schema-hint suite-schema-error"
              aria-invalid={schemaIssue ? true : undefined}
              onChange={(e) => onChange({ schemaText: e.target.value })}
              onBlur={() => touch('schema')}
            />
            <p id="suite-schema-error" className={styles.error}>
              {schemaIssue && touched.schema ? `The schema is invalid: ${schemaIssue.detail}` : ''}
            </p>
          </div>

          <div className={styles.casesHead}>
            <h3 className={styles.subtitle}>Cases</h3>
            <p className={styles.count} aria-live="polite">
              <span className="num">
                {suite.cases.length} of {CONFIG.maxCases}
              </span>{' '}
              cases · largest case about{' '}
              <span className="num">{maxTokenEstimate.toLocaleString('en-US')}</span> of{' '}
              <span className="num">{CONFIG.tokenLimit.toLocaleString('en-US')}</span> tokens
            </p>
          </div>

          {suite.cases.length === 0 ? (
            <div className={styles.empty}>
              <p>No cases yet. A case is one real input, such as a support ticket, with the answer you expect for it. You can add up to 10.</p>
            </div>
          ) : (
            <ol className={styles.cases}>
              {suite.cases.map((c, i) => {
                const incomplete = caseIssues(i).some((x) => x.code === 'case-incomplete');
                return (
                  <li key={c.id} className={styles.case}>
                    <fieldset>
                      <legend>Case {i + 1}</legend>
                      <div className={styles.field}>
                        <label htmlFor={`case-input-${c.id}`}>Input for case {i + 1}</label>
                        <textarea
                          id={`case-input-${c.id}`}
                          rows={3}
                          placeholder={EXAMPLES.input}
                          value={c.input}
                          aria-invalid={incomplete && touched[`i-${c.id}`] && c.input.trim() === '' ? true : undefined}
                          onChange={(e) => onUpdateCase(c.id, { input: e.target.value })}
                          onBlur={() => touch(`i-${c.id}`)}
                        />
                      </div>
                      <div className={styles.field}>
                        <label htmlFor={`case-expected-${c.id}`}>Expected answer for case {i + 1}</label>
                        <p id={`case-expected-hint-${c.id}`} className={styles.hint}>
                          The answer you would accept for this input. A single short word, like billing, is compared exactly; anything longer is judged by a
                          cloud model for the same meaning.
                        </p>
                        <input
                          id={`case-expected-${c.id}`}
                          type="text"
                          placeholder={EXAMPLES.expected}
                          aria-describedby={`case-expected-hint-${c.id}`}
                          value={c.expected}
                          aria-invalid={incomplete && touched[`e-${c.id}`] && c.expected.trim() === '' ? true : undefined}
                          onChange={(e) => onUpdateCase(c.id, { expected: e.target.value })}
                          onBlur={() => touch(`e-${c.id}`)}
                        />
                      </div>
                      <button type="button" className={styles.remove} onClick={() => onRemoveCase(c.id)} aria-label={`Remove case ${i + 1}`}>
                        Remove case
                      </button>
                    </fieldset>
                  </li>
                );
              })}
            </ol>
          )}

          <div className={styles.addRow}>
            <button type="button" className={styles.secondary} onClick={onAddCase} disabled={full}>
              Add case
            </button>
            {full && <p className={styles.hint}>The maximum is {CONFIG.maxCases} cases.</p>}
          </div>
        </div>

        <div className={styles.foot}>
          {issues.length > 0 ? (
            <div className={styles.blocked} role="status">
              <p className={styles.blockedTitle}>Run is disabled</p>
              <ul>
                {issues.map((issue, i) => (
                  <li key={i}>{describeIssue(issue)}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className={styles.ready} role="status">
              Ready to run: {suite.cases.length} {suite.cases.length === 1 ? 'case' : 'cases'}, both models.
            </p>
          )}
          <div className={styles.footActions}>
            <button type="button" className={styles.secondary} onClick={onClose}>
              Done
            </button>
            <button type="button" className={styles.primary} onClick={onRun} disabled={issues.length > 0}>
              Run live
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
