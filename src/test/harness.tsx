import { render } from '@testing-library/react';
import App from '../App';
import { createFakeProbe } from '../device/fakeProbe';
import { scenarioInfo, type FakeDeviceKind } from '../fake/scenarios';
import { createModelClient, type ModelServices } from '../models';
import { createFakeModelServices } from '../models/fakeTransport';

export interface HarnessOptions {
  scenario?: string;
  device?: FakeDeviceKind;
  sample?: string;
  /** The screen to open, as in `?step=`. */
  step?: string;
  autorun?: boolean;
  /** Whether the services report scripted answers. Defaults to true; false behaves as a live build for the app's own checks. */
  simulated?: boolean;
  /** Run the scripted device without waiting. */
  instantDevice?: boolean;
}

/** The app on the scripted model and scripted device, the same seam the preview build uses. */
export function renderApp(opts: HarnessOptions = {}) {
  const params = new URLSearchParams({ scenario: opts.scenario ?? 'mixed' });
  if (opts.sample) params.set('sample', opts.sample);
  if (opts.step) params.set('step', opts.step);
  if (opts.autorun) params.set('autorun', '1');
  const fake = createFakeModelServices(params);
  const client = createModelClient(fake.transport, { ...fake.config, now: () => Date.now() });
  const services: ModelServices = {
    client,
    prepare: fake.prepare,
    timeouts: { nanoMs: fake.config.nanoTimeoutMs, cloudMs: fake.config.cloudTimeoutMs, hybridMs: fake.config.nanoTimeoutMs },
    simulated: opts.simulated ?? true,
    isOnline: fake.config.isOnline,
    defaultSample: fake.defaultSample,
  };
  const probe = createFakeProbe(opts.device ?? scenarioInfo(params.get('scenario')).device, opts.instantDevice === false ? undefined : { stepMs: 0, warmUpMs: 0 });
  const utils = render(<App services={services} probe={probe} params={params} />);
  return { ...utils, services, client };
}
