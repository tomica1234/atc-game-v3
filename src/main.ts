import { boot } from './tower/start';
const root = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
if (params.has('model')) {
  void import('./tower/model-viewer').then((m) => m.modelViewer(root, params.get('model')));
} else if (params.has('smoke')) {
  void import('./smoke-checks').then((m) => m.runAllSmokeChecks());
} else boot(root);
