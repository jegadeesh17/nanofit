import { getAI, GoogleAIBackend } from 'firebase/ai';
import type { AI } from 'firebase/ai';
import { initializeApp } from 'firebase/app';
import type { FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';

/** A required VITE_ variable is empty or missing. The UI can show `message`; `variable` names the setting. */
export class FirebaseConfigError extends Error {
  readonly variable: string;
  constructor(variable: string) {
    super(`Firebase is not configured: ${variable} is empty. Set it in the env file for this mode (see .env.example).`);
    this.name = 'FirebaseConfigError';
    this.variable = variable;
  }
}

export type FirebaseServices = { app: FirebaseApp; ai: AI };

let services: FirebaseServices | undefined;

// Callers pass `import.meta.env.VITE_X` as a static property read. Vite replaces each such read with its
// value at build time, and a computed read (`import.meta.env[name]`) would instead embed every loaded
// VITE_ variable in the bundle, including the App Check debug token.
function required(name: string, value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') throw new FirebaseConfigError(name);
  return value;
}

/**
 * The Firebase app, App Check and the AI service, created on first use and then reused.
 * Throws FirebaseConfigError when a required variable is missing; nothing runs at import time.
 */
export function getFirebase(): FirebaseServices {
  if (services) return services;

  const options = {
    apiKey: required('VITE_FIREBASE_API_KEY', import.meta.env.VITE_FIREBASE_API_KEY),
    authDomain: required('VITE_FIREBASE_AUTH_DOMAIN', import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
    projectId: required('VITE_FIREBASE_PROJECT_ID', import.meta.env.VITE_FIREBASE_PROJECT_ID),
    appId: required('VITE_FIREBASE_APP_ID', import.meta.env.VITE_FIREBASE_APP_ID),
    messagingSenderId: required('VITE_FIREBASE_MESSAGING_SENDER_ID', import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID),
    storageBucket: required('VITE_FIREBASE_STORAGE_BUCKET', import.meta.env.VITE_FIREBASE_STORAGE_BUCKET),
  };
  const siteKey = required('VITE_RECAPTCHA_SITE_KEY', import.meta.env.VITE_RECAPTCHA_SITE_KEY);

  // Development builds only: a debug token lets localhost pass App Check. Vite removes this block from production builds.
  if (import.meta.env.DEV) {
    const debugToken = import.meta.env.VITE_APPCHECK_DEBUG_TOKEN;
    if (typeof debugToken === 'string' && debugToken.trim() !== '') {
      (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string }).FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;
    }
  }

  const app = initializeApp(options);
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(siteKey), isTokenAutoRefreshEnabled: true });
  // Gemini Developer API through AI Logic, never Vertex AI.
  const ai = getAI(app, { backend: new GoogleAIBackend() });

  services = { app, ai };
  return services;
}
