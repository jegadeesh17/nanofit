import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { createDeviceProbe } from './device';
import { createModelServices } from './models';
import './styles/global.css';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Missing #root element');
const root = createRoot(rootEl);

async function start() {
  const params = new URLSearchParams(window.location.search);
  try {
    const [services, probe] = await Promise.all([createModelServices(params), createDeviceProbe(params)]);
    root.render(
      <StrictMode>
        <App services={services} probe={probe} params={params} />
      </StrictMode>,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    root.render(
      <main className="fatal">
        <h1>NanoFit cannot start</h1>
        <p>{message}</p>
      </main>,
    );
  }
}

void start();
