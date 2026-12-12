/**
 * Title and stage-selection screen.
 *
 * Shown before the game boots so the player picks a scenario instead of being dropped straight into
 * the tutorial. Selecting a stage calls back with the chosen definition; main.ts then constructs the
 * game controller with it. The screen is plain DOM like the rest of the UI — no canvas, no framework.
 */

import {
  createDefaultProgressStorage,
  loadProgress,
  type StageProgress,
} from '../core/progress/progress-store';
import { STAGE_CATALOGUE, type StageEntry } from '../core/scenario/catalogue';
import type { ControlSection } from '../core/domain/aircraft-types';

/** Callback fired when the player picks a stage. */
export type StageSelectedCallback = (stage: StageEntry, duty: ControlSection) => void;

const TITLE_STYLES = `
  .atc-title {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: safe center;
    overflow-y:auto;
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

  .atc-stage .stage-best {
    margin-top: 4px;
    font-size: 12px;
    color: #7ec97e;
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

  .atc-duty-picker {
    position: absolute;
    inset: 0;
    background: rgba(10, 14, 20, 0.96);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: safe center;
    overflow-y:auto;
    gap: 10px;
    z-index: 10;
  }

  .duty-heading {
    font-size: 18px;
    color: var(--text);
    margin-bottom: 8px;
  }

  .atc-duty {
    width: 320px;
    padding: 10px 14px;
    background: #1a222d;
    border: 1px solid #2a3542;
    color: var(--text);
    cursor: pointer;
    text-align: left;
  }

  .atc-duty:hover {
    border-color: #4a90d9;
  }

  .duty-label {
    font-size: 14px;
    font-weight: bold;
  }

  .duty-hint {
    font-size: 11px;
    color: var(--text-dim);
    margin-top: 2px;
  }

  .atc-duty-cancel {
    margin-top: 8px;
    padding: 6px 16px;
    background: transparent;
    border: 1px solid #2a3542;
    color: var(--text-dim);
    cursor: pointer;
  }

  .atc-title .hint {
    color: #64748b;
    font-size: 12px;
  }
`;

/** Build the title screen into `root` and wire stage selection. */
/** Control sections offered as player duties, with their Japanese labels. */
const DUTY_CHOICES: readonly { id: ControlSection; label: string; hint: string }[] = [
  { id: 'DELIVERY', label: 'DEL（出発許可）', hint: 'プッシュバックとタクシーの許可を出す' },
  { id: 'GROUND', label: 'GND（地上）', hint: '誘導路の交通を管理する' },
  { id: 'TOWER', label: 'TWR（タワー）', hint: '滑走路の離着陸を管理する' },
  { id: 'DEPARTURE', label: 'DEP（離陸）', hint: '離陸後の初期進入を管理する' },
  { id: 'APPROACH', label: 'APP（进入）', hint: '降下と進入を管理する' },
];

/**
 * Show a duty picker over the title screen. The player chooses which control section
 * they will work for this shift; the choice is passed to onSelect. For now every
 * section is playable — the rest of the airport is handled automatically — but the
 * duty determines which radio traffic the player is responsible for reading first.
 */
function showDutyPicker(
  screen: HTMLElement,
  stage: StageEntry,
  onSelect: StageSelectedCallback,
): void {
  const overlay = document.createElement('div');
  overlay.className = 'atc-duty-picker';

  const heading = document.createElement('div');
  heading.className = 'duty-heading';
  heading.textContent = `${stage.nameJa} — 担当部署を選択`;
  overlay.append(heading);

  for (const choice of DUTY_CHOICES) {
    const button = document.createElement('button');
    button.className = 'atc-duty';
    button.type = 'button';

    const label = document.createElement('div');
    label.className = 'duty-label';
    label.textContent = choice.label;

    const hint = document.createElement('div');
    hint.className = 'duty-hint';
    hint.textContent = choice.hint;

    button.append(label, hint);
    button.addEventListener('click', () => {
      screen.remove();
      onSelect(stage, choice.id);
    });

    overlay.append(button);
  }

  const cancel = document.createElement('button');
  cancel.className = 'atc-duty-cancel';
  cancel.type = 'button';
  cancel.textContent = '戻る';
  cancel.addEventListener('click', () => {
    overlay.remove();
  });
  overlay.append(cancel);

  screen.append(overlay);
}

/** Read saved progress once per page load; the title screen is built once. */
function progressFor(stageId: string): StageProgress | undefined {
  const storage = createDefaultProgressStorage();
  return loadProgress(storage)[stageId];
}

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

    // Show the player's best result for this stage when one exists.
    const progress = progressFor(stage.id);
    if (progress !== undefined) {
      const best = document.createElement('div');
      best.className = 'stage-best';
      best.textContent = `自己ベスト: ${progress.bestGrade}（${Math.round(progress.bestScore)} 点）${progress.completed ? ' ✔クリア' : ''}`;
      button.append(best);
    }

    button.append(name, meta);
    button.addEventListener('click', () => {
      showDutyPicker(screen, stage, onSelect);
    });

    list.append(button);
  }

  const rush = document.createElement('button');
  rush.className = 'atc-rush';
  rush.style.cssText =
    'background:linear-gradient(110deg,#124459,#145760);color:white;font:inherit;border:1px solid #5adccb;border-radius:10px;padding:16px;text-align:left;cursor:pointer';
  rush.innerHTML =
    '<small style="color:#84ffe2">TIME ATTACK　 /　全3面</small><br><strong style="font-size:21px">滑走路ラッシュ　▶</strong><br>到着機の合間に出発便を通そう。1プレイ約1分';
  rush.onclick = () => {
    void import('./rush-screen').then(({ startRush }) => {
      screen.remove();
      startRush(root, 0);
    });
  };
  list.prepend(rush);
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
