export type NotGradedWhy = 'offline' | 'quota' | 'judge-invalid' | 'judge-missing';

export type Grade = { result: 'pass' | 'fail' } | { result: 'not-graded'; why: NotGradedWhy };
