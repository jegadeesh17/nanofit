import type { FakeHybridScript, FakeScript, FakeStep } from '../fake/scenarios';
import { createFakeTransport } from './fakeTransport';
import { runTransportContract, type SimulatedFailure, type Simulation } from './transport.contract';
import type { TransportErrorKind } from './types';

/** The fake has no native errors: each simulated failure is spelled as the error kind it is scripted to throw. */
const FAKE_FAILURE_KIND: Record<SimulatedFailure, TransportErrorKind> = {
  quota: 'quota',
  network: 'offline',
  device_not_ready: 'unavailable',
  safety_block: 'blocked',
  auth: 'config',
  unknown: 'other',
};

const LINGER_MS = 4_500;

function stepFor(simulation: Simulation): FakeStep {
  switch (simulation.behavior) {
    case 'succeed':
      return { text: simulation.text, delayMs: 50 };
    case 'pending':
      return { text: 'unused', delayMs: 3_600_000 };
    case 'fail':
      return { error: FAKE_FAILURE_KIND[simulation.failure], delayMs: 50 };
    case 'hang':
      return { hang: true, lingerMs: simulation.lingerMs };
  }
}

runTransportContract(
  'fakeTransport',
  (simulation) => {
    const script: FakeScript = () => stepFor(simulation);
    const hybrid: FakeHybridScript = () => {
      const step = stepFor(simulation);
      if (!('text' in step)) return step;
      const source = simulation.behavior === 'succeed' && simulation.hybridSource !== undefined ? simulation.hybridSource : 'in_cloud';
      return { ...step, source };
    };
    return createFakeTransport(script, hybrid);
  },
  { hang: { lingerMs: LINGER_MS } },
);
