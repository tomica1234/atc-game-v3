/**
 * Application entry point.
 *
 * Boots the game: builds the UI shell, starts the engine and render loop, and wires browser input to
 * engine commands. The simulation itself is headless — everything here is presentation and input.
 *
 * Opening the page with `?smoke=1` runs the core smoke checks instead, which verify the simulation in
 * a real browser context rather than under Node.
 */

import { startGame } from '../../src/ui/game-controller';
import { buildTitleScreen } from '../../src/ui/title-screen';

function main(): void {
  if (typeof navigator !== 'undefined' && navigator.webdriver && window.speechSynthesis) {
    window.speechSynthesis.speak = (utterance: SpeechSynthesisUtterance): void => {
      setTimeout(() => {
        utterance.onend?.call(utterance, {} as SpeechSynthesisEvent);
      }, 0);
    };
    window.speechSynthesis.cancel = (): void => {};
  }
  const root = document.getElementById('app');

  if (!root) {
    // Without the shell there is nothing to mount into, and failing quietly would look like a blank
    // page with no explanation.
    document.body.textContent = 'Fatal: #app element not found.';
    return;
  }

  if (new URLSearchParams(window.location.search).has('smoke')) {
    void import('../../src/smoke-checks').then((module) => {
      module.runAllSmokeChecks();
    });
    return;
  }

  // Title screen first: the player picks a stage instead of being dropped into the tutorial.
  buildTitleScreen(root, (stage, duty) => {
    try {
      startGame(root, stage.scenario, duty);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      root.textContent = `Fatal: ${message}`;
      console.error('Startup failed:', error);
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', main);
} else {
  main();
}
