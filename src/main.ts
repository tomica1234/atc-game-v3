import { legacyKix } from './content/airports/kansai';
import { boot } from './tower/start';
if (legacyKix) {
  document.querySelector('base')?.remove();
  history.replaceState(
    { airport: 'KIX' },
    '',
    import.meta.env.BASE_URL + location.search + location.hash,
  );
}
const root = document.getElementById('app')!;
if (new URLSearchParams(location.search).has('smoke')) {
  void import('./smoke-checks').then((m) => m.runAllSmokeChecks());
} else boot(root);
