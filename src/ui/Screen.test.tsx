import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Screen } from './Screen';

const shared = { direction: 'forward', focusOnEnter: false } as const;
const live = () => document.documentElement.style.getPropertyValue('--nav-live-h');

let height = 40;
let created = 0;

beforeEach(() => {
  created = 0;
  height = 40;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor() {
        created += 1;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => height);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.style.removeProperty('--nav-live-h');
});

describe('Screen sticky row measurement', () => {
  it('publishes the row height and removes it when the screen unmounts', () => {
    const { unmount } = render(<Screen id="a" title="A" {...shared} nav={<button>Next</button>}>x</Screen>);
    expect(live()).toBe('40px');
    unmount();
    expect(live()).toBe('');
  });

  it('does not rebuild the observer when it re-renders with a new nav element', () => {
    const { rerender } = render(<Screen id="a" title="A" {...shared} nav={<button>Next</button>}>x</Screen>);
    expect(created).toBe(1);
    rerender(<Screen id="a" title="A" {...shared} nav={<button>Next</button>}>y</Screen>);
    rerender(<Screen id="a" title="A" {...shared} nav={<button>Next</button>}>z</Screen>);
    expect(created).toBe(1);
  });

  it('an unmounting screen leaves the value its successor set', () => {
    const outgoing = render(<Screen id="a" title="A" {...shared} nav={<button>Next</button>}>x</Screen>);
    height = 64;
    const incoming = render(<Screen id="b" title="B" {...shared} nav={<button>Next</button>}>y</Screen>);
    expect(live()).toBe('64px');
    outgoing.unmount();
    expect(live()).toBe('64px');
    incoming.unmount();
    expect(live()).toBe('');
  });
});
