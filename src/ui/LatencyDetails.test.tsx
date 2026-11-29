import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { SideSummary } from '../report/types';
import { LatencyDetails } from './LatencyDetails';

const summary = (over: Partial<SideSummary>): SideSummary => ({
  score: 0,
  passed: 0,
  total: 10,
  ran: 10,
  medianLatencyMs: 1200,
  latencyCount: 10,
  ...over,
});

const row = (name: string) => screen.getByText(name).closest('div') as HTMLElement;

describe('latency details', () => {
  it('AC-19: a side with timed answers gives its median and how many answers it covers', () => {
    render(<LatencyDetails nano={summary({ medianLatencyMs: 1500, latencyCount: 7 })} cloud={summary({})} cloudModel="gemini-2.5-flash" />);
    const nano = row('On-device');
    expect(nano).toHaveTextContent('Median 1.5 s per answer, over 7 of 10 answers that came back.');
    expect(nano).not.toHaveTextContent('No answers to time.');
  });

  it('sets only the two numbers in the figure font, not the word between them', () => {
    render(<LatencyDetails nano={summary({ latencyCount: 7 })} cloud={summary({})} cloudModel="gemini-2.5-flash" />);
    const nums = Array.from(row('On-device').querySelectorAll('.num')).map((el) => el.textContent);
    expect(nums).toHaveLength(3);
    expect(nums[0]).toMatch(/^1\.2\ss$/);
    expect(nums.slice(1)).toEqual(['7', '10']);
  });

  it('a side whose answers all timed out or failed says there is nothing to time, not "over 0 of N"', () => {
    render(<LatencyDetails nano={summary({})} cloud={summary({ medianLatencyMs: null, latencyCount: 0 })} cloudModel="gemini-2.5-flash" />);
    const cloud = row('Cloud');
    expect(cloud).toHaveTextContent('No answers to time.');
    expect(cloud).not.toHaveTextContent('Median');
    expect(cloud).not.toHaveTextContent('over 0 of');
    expect(row('On-device')).toHaveTextContent('Median');
  });

  it('a side with no summary says there is nothing to time', () => {
    render(<LatencyDetails nano={null} cloud={null} cloudModel="gemini-2.5-flash" />);
    expect(screen.getAllByText('No answers to time.')).toHaveLength(2);
  });
});
