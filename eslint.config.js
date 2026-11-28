import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'coverage', '.screenshots', 'research', 'node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}', '*.ts', 'scripts/**/*.mjs'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    // The model transport seam: the UI never reaches the models, device adapters or storage directly.
    files: ['src/ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': 'off',
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/models/*', '**/device/*', '**/storage/*', '**/fake/*', 'firebase/*'],
              allowTypeImports: true,
              message: 'UI components receive props; they do not call models, devices or storage. Type imports are fine.',
            },
          ],
        },
      ],
    },
  },
  {
    // Only the fake adapters and their entry points may import the scripted scenarios.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/fake/**', 'src/models/fakeTransport.ts', 'src/device/fakeProbe.ts', 'src/**/*.test.{ts,tsx}', 'src/test/**', 'src/ui/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['**/fake/*', 'firebase/*'], message: 'Only the fake adapters import scripted scenarios; only the live adapters import firebase.' }] },
      ],
    },
  },
);
