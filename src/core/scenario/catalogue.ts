/**
 * The catalogue of shipped scenarios, in the order the stage-select screen shows them.
 *
 * Kept as data rather than discovered from the filesystem so the bundle stays static-hosting
 * friendly: every definition is imported explicitly and Vite inlines it.
 */

import tutorialRaw from './definitions/tutorial-01.json';
import morningRushRaw from './definitions/morning-rush-01.json';
import itamiIntroRaw from './definitions/itami-intro-01.json';
import itamiDepartureRushRaw from './definitions/itami-departure-rush-01.json';
import itamiArrivalRushRaw from './definitions/itami-arrival-rush-01.json';
import itamiIntegratedRaw from './definitions/itami-integrated-01.json';
import itamiNightOpsRaw from './definitions/itami-night-ops-01.json';
import itamiCrosswindRaw from './definitions/itami-crosswind-01.json';
import itamiEmergencyArrivalRaw from './definitions/itami-emergency-arrival-01.json';
import { parseScenario, type ScenarioDefinition } from './scenario-schema';

/** One entry per selectable stage. */
export interface StageEntry {
  readonly id: string;
  readonly nameJa: string;
  readonly description: string;
  readonly difficulty: string;
  readonly scenario: ScenarioDefinition;
}

/** Every shipped stage, ordered for presentation. */
export const STAGE_CATALOGUE: readonly StageEntry[] = [
  {
    id: 'tutorial-01',
    nameJa: 'チュートリアル：はじめての管制',
    description: '出発1機と到着1機。プッシュバックから駐機まで一連の流れを学ぶ。',
    difficulty: 'TUTORIAL',
    scenario: parseScenario(tutorialRaw),
  },
  {
    id: 'morning-rush-01',
    nameJa: '午前離陸ラッシュ',
    description: '20分間に4機の離陸。列をさばき、滑走路の競合を避ける。',
    difficulty: 'MEDIUM',
    scenario: parseScenario(morningRushRaw),
  },
  {
    id: 'itami-intro-01',
    nameJa: '伊丹空港：はじめてのシフト',
    description: '大阪国際空港（伊丹）。並行滑走路32L/32Rを使い分け、出発3機・到着2機をさばく。',
    difficulty: 'EASY',
    scenario: parseScenario(itamiIntroRaw),
  },
  {
    id: 'itami-departure-rush-01',
    nameJa: '伊丹空港：午前離陸ラッシュ',
    description:
      '大阪国際空港（伊丹）。20分間に8機の離陸と3機の到着。滑走路の割当とタクシー経路で渋滞をさばく。',
    difficulty: 'MEDIUM',
    scenario: parseScenario(itamiDepartureRushRaw),
  },
  {
    id: 'itami-arrival-rush-01',
    nameJa: '伊丹空港：夕方到着ラッシュ',
    description:
      '大阪国際空港（伊丹）。30分間に7機の到着と4機の離陸。着陸間隔と滑走路の共有が勝負。',
    difficulty: 'HARD',
    scenario: parseScenario(itamiArrivalRushRaw),
  },
  {
    id: 'itami-integrated-01',
    nameJa: '伊丹空港：通し運用シフト',
    description:
      '大阪国際空港（伊丹）。到着・離陸・地上の渋滞が同時に起きる通し運用。全セクターが混雑する最終試験。',
    difficulty: 'EXPERT',
    scenario: parseScenario(itamiIntegratedRaw),
  },
  {
    id: 'itami-night-ops-01',
    nameJa: '伊丹空港：夜間運用',
    description:
      '大阪国際空港（伊丹）。視程5kmのもやの中、到着4機・出発4機を夜間シフトでさばく。間隔確保が重要。',
    difficulty: 'MEDIUM',
    scenario: parseScenario(itamiNightOpsRaw),
  },
  {
    id: 'itami-crosswind-01',
    nameJa: '伊丹空港：クロスウィンド訓練',
    description:
      '大阪国際空港（伊丹）。横風25ktの条件下で到着5機・出発5機。ウェイクタービュレンス間隔と滑走路選択が勝負。',
    difficulty: 'HARD',
    scenario: parseScenario(itamiCrosswindRaw),
  },
  {
    id: 'itami-emergency-arrival-01',
    nameJa: '伊丹空港：緊急着陸対応',
    description:
      '燃料非常事態を宣言した到着機が優先着陸を要求。通常便をさばきながら滑走路を確保し、緊急機を安全に着陸させる。',
    difficulty: 'HARD',
    scenario: parseScenario(itamiEmergencyArrivalRaw),
  },
];

/** Look up a stage by id. */
export function findStage(id: string): StageEntry | undefined {
  return STAGE_CATALOGUE.find((stage) => stage.id === id);
}
