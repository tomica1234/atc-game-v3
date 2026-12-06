/**
 * Title and stage-selection screen.
 *
 * Shown before the game boots so the player picks a scenario instead of being dropped straight into
 * the tutorial. Selecting a stage calls back with the chosen definition; main.ts then constructs the
 * game controller with it. The screen is plain DOM like the rest of the UI — no canvas, no framework.
 */

import { STAGE_CATALOGUE, type StageEntry } from '../core/scenario/catalogue';

/** Callback fired when the player picks a stage. */
export type StageSelectedCallback = (stage: StageEntry) => void;

const TITLE_STYLES = `
  .atc-title {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 28px;
    background: #0a0e14;
    color: #e2e8f0;
    font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
    z-index: 50;
  }

  .atc-title h1 {
    margin: 0;
    font-size: 34px;
    letter-spacing: 2px;
  }

  .atc-title .subtitle {
    color: #94a3b8;
    font-size: 14px;
    margin-top: -18px;
  }

  .atc-stage-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: min(560px, 90vw);
  }

  .atc-stage {
    text-align: left;
    background: #131a24;
    border: 1px solid #2f3b4a;
    border-radius: 8px;
    padding: 14px 18px;
    cursor: pointer;
    color: inherit;
    font: inherit;
    transition: border-color 120ms ease, background 120ms ease;
  }

  .atc-stage:hover {
    border-color: #fbbf24;
    background: #1a2330;
  }

  .atc-stage .stage-name {
    font-size: 16px;
    font-weight: 600;
  }

  .atc-stage .stage-meta {
    color: #94a3b8;
    font-size: 12px;
    margin-top: 4px;
  }

  .atc-stage .stage-difficulty {
    display: inline-block;
    margin-left: 8px;
    padding: 1px 8px;
    border-radius: 10px;
    font-size: 11px;
    background: #2f3b4a;
    color: #cbd5e1;
  }

  .atc-title .hint {
    color: #64748b;
    font-size: 12px;
  }
`;

/** Build the title screen into `root` and wire stage selection. */
export function buildTitleScreen(root: HTMLElement, onSelect: StageSelectedCallback): void {
  const style = document.createElement('style');
  style.id = 'atc-title-styles';
  style.textContent = TITLE_STYLES;
  document.head.append(style);

  const screen = document.createElement('div');
  screen.className = 'atc-title';

  const title = document.createElement('h1');
  title.textContent = '航空管制官';
  screen.append(title);

  const subtitle = document.createElement('div');
  subtitle.className = 'subtitle';
  subtitle.textContent = 'Air Traffic Controller — ステージ選択';
  screen.append(subtitle);

  const list = document.createElement('div');
  list.className = 'atc-stage-list';

  for (const stage of STAGE_CATALOGUE) {
    const button = document.createElement('button');
    button.className = 'atc-stage';
    button.type = 'button';

    const name = document.createElement('div');
    name.className = 'stage-name';
    name.textContent = stage.nameJa;

    const difficulty = document.createElement('span');
    difficulty.className = 'stage-difficulty';
    difficulty.textContent = stage.difficulty;
    name.append(difficulty);

    const meta = document.createElement('div');
    meta.className = 'stage-meta';
    meta.textContent = stage.description;

    button.append(name, meta);
    button.addEventListener('click', () => {
      screen.remove();
      onSelect(stage);
    });

    list.append(button);
  }

  screen.append(list);

  const hint = document.createElement('div');
  hint.className = 'hint';
  hint.textContent = 'ステージを選ぶと管制業務が始まります。速度は画面上部で変更できます。';
  screen.append(hint);

  root.append(screen);
}

/** Remove the title screen once a stage is chosen. */
export function removeTitleScreen(root: HTMLElement): void {
  root.querySelector('.atc-title')?.remove();
}
