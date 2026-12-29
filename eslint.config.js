import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'coverage/**',
      'scripts/audit-aircraft-preview.mjs',
      'scripts/generate-radio-catalog.mjs',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // The simulation engine must stay free of ambient/DOM/global dependencies.
      'no-restricted-globals': [
        'error',
        { name: 'Math.random', message: 'Use SeededRandom from src/core/rng for determinism.' },
        {
          name: 'Date',
          message: 'Wall-clock time is forbidden in simulation code; use SimulationClock.',
        },
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/explicit-function-return-type': [
        'error',
        { allowExpressions: true, allowTypedFunctionExpressions: true },
      ],
      eqeqeq: ['error', 'always'],
      'prefer-const': 'error',
      'no-fallthrough': 'error',
    },
  },
  {
    // Tests and tooling config may use globals and looser rules.
    files: ['test/**/*.ts', '*.config.ts'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/explicit-function-return-type': 'off',
    },
  },
  {
    // Plain-JS config files are not part of the TS program, so they must not be
    // type-aware linted.
    files: ['eslint.config.js'],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    // This tool runs in Node and makes the offline bake in Chromium.
    files: [
      'scripts/reproject-aircraft-liveries.mjs',
      'scripts/create-e170-jair-livery.mjs',
      'scripts/create-lcc-liveries.mjs',
      'scripts/repair-b788-window-textures.mjs',
    ],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      ...tseslint.configs.disableTypeChecked.languageOptions,
      globals: {
        AbortSignal: 'readonly',
        Blob: 'readonly',
        Buffer: 'readonly',
        ImageData: 'readonly',
        Image: 'readonly',
        TextDecoder: 'readonly',
        atob: 'readonly',
        console: 'readonly',
        createImageBitmap: 'readonly',
        document: 'readonly',
        fetch: 'readonly',
        process: 'readonly',
      },
    },
    rules: {
      ...tseslint.configs.disableTypeChecked.rules,
      '@typescript-eslint/explicit-function-return-type': 'off',
    },
  },
  {
    // The units module is the one sanctioned place to flip a signed quantity.
    // Everywhere else, negating a branded value stays an error so that sign
    // conversions are deliberate and visible.
    files: ['src/core/units/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unsafe-unary-minus': 'off',
    },
  },
  {
    // Core must not reach for browser APIs.
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'Math.random', message: 'Use SeededRandom from src/core/rng for determinism.' },
        {
          name: 'Date',
          message: 'Wall-clock time is forbidden in simulation code; use SimulationClock.',
        },
        { name: 'performance', message: 'Wall-clock time is forbidden in simulation code.' },
        { name: 'requestAnimationFrame', message: 'The loop driver lives outside src/core.' },
        { name: 'window', message: 'src/core must run headless (Node and browser).' },
      ],
    },
  },
  prettier,
);
