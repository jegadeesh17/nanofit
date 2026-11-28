import '@testing-library/jest-dom/vitest';
import { beforeEach } from 'vitest';

// Screens are kept in the address, so each test starts from a clean one.
beforeEach(() => window.history.replaceState(null, '', '/'));
