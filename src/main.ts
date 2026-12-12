import { boot } from './tower/desk';
const root = document.getElementById('app')!;
if (new URLSearchParams(location.search).has('smoke')) {
  void import('./smoke-checks').then((m) => m.runAllSmokeChecks());
} else boot(root);
