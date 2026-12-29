import type { Day } from '../content/airports/rjoo';
import { duration, type Tower } from './operations';

export interface ScoreBreakdown {
  onTimeCount: number;
  basePoints: number;
  chainAndWaitBonus: number;
  procedureBonus: number;
  medicalBonus: number;
  wakeDeduction: number;
  totalPoints: number;
  maxChain: number;
  averageGroundWaitSeconds: number;
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
}

export interface ControllerRank {
  level: number;
  title: string;
  titleEn: string;
  minStars: number;
  nextStars: number | null;
}

export interface CareerState {
  handledFlights: number;
  completedShifts: number;
  bestChain: number;
  perfectAirports: string[];
  unlocked: Record<string, number>;
}

const CAREER_KEY = 'skyport.career';
const KNOWN_AIRPORTS = ['itm', 'kix', 'fuk'] as const;

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  {
    id: 'first_clear',
    title: '初フライト完遂',
    description: '初めてシフトを星1以上で完了する',
  },
  {
    id: 'perfect_shift',
    title: 'パーフェクト・シフト',
    description: '復行0・遅延0・後方乱気流減点0で星3を獲得する',
  },
  {
    id: 'rain_master',
    title: '悪天の守護者',
    description: '雨天シナリオを復行0・遅延0で完了する',
  },
  {
    id: 'emergency_rescue',
    title: '緊急着陸救出',
    description: '燃料非常事態または急病人発生便を含むシフトを無事故で完了する',
  },
  {
    id: 'heavy_handler',
    title: 'ヘビー級マイスター',
    description: '1シフトで大型機（787 / 777）を3機以上無遅延で管制する',
  },
  {
    id: 'combo_10',
    title: '10連続定刻チェーン',
    description: '1シフト内で10便連続の定刻運航を達成する',
  },
  {
    id: 'multi_airport',
    title: '広域管制官',
    description: '2つ以上の空港で星3シフトを達成する',
  },
  {
    id: 'endless_20',
    title: 'サバイバル20便',
    description: 'エンドレスモードで20便以上を管制完了する',
  },
];

const RANKS: readonly { title: string; titleEn: string; minStars: number }[] = [
  { title: '訓練生', titleEn: 'TRAINEE CONTROLLER', minStars: 0 },
  { title: 'タワー管制官', titleEn: 'TOWER CONTROLLER', minStars: 6 },
  { title: '主任管制官', titleEn: 'SENIOR CONTROLLER', minStars: 15 },
  { title: '進入管制スーパーバイザー', titleEn: 'APPROACH SUPERVISOR', minStars: 27 },
  { title: '首席管制官', titleEn: 'CHIEF CONTROLLER', minStars: 40 },
];

export function loadCareer(): CareerState {
  try {
    const raw = JSON.parse(
      localStorage.getItem(CAREER_KEY) ?? 'null',
    ) as Partial<CareerState> | null;
    return {
      handledFlights:
        raw && Number.isSafeInteger(raw.handledFlights) && raw.handledFlights! >= 0
          ? raw.handledFlights!
          : 0,
      completedShifts:
        raw && Number.isSafeInteger(raw.completedShifts) && raw.completedShifts! >= 0
          ? raw.completedShifts!
          : 0,
      bestChain:
        raw && Number.isSafeInteger(raw.bestChain) && raw.bestChain! >= 0 ? raw.bestChain! : 0,
      perfectAirports: Array.isArray(raw?.perfectAirports)
        ? raw.perfectAirports.filter((x): x is string => typeof x === 'string')
        : [],
      unlocked: raw?.unlocked && typeof raw.unlocked === 'object' ? { ...raw.unlocked } : {},
    };
  } catch {
    return {
      handledFlights: 0,
      completedShifts: 0,
      bestChain: 0,
      perfectAirports: [],
      unlocked: {},
    };
  }
}

function saveCareer(state: CareerState): void {
  try {
    localStorage.setItem(CAREER_KEY, JSON.stringify(state));
  } catch {
    /* Storage may be unavailable. */
  }
}

export function totalCareerStars(): number {
  let sum = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (!KNOWN_AIRPORTS.some((code) => key.startsWith(`skyport.${code}.record.`))) continue;
      const parsed = JSON.parse(localStorage.getItem(key) ?? 'null') as { stars?: number } | null;
      if (parsed && Number.isInteger(parsed.stars) && parsed.stars! > 0 && parsed.stars! <= 3) {
        sum += parsed.stars!;
      }
    }
  } catch {
    return sum;
  }
  return sum;
}

export function currentRank(stars = totalCareerStars()): ControllerRank {
  let idx = 0;
  for (let i = 0; i < RANKS.length; i++) {
    if (stars >= RANKS[i]!.minStars) idx = i;
  }
  const entry = RANKS[idx]!;
  const next = RANKS[idx + 1] ?? null;
  return {
    level: idx + 1,
    title: entry.title,
    titleEn: entry.titleEn,
    minStars: entry.minStars,
    nextStars: next ? next.minStars : null,
  };
}

export function computeScoreBreakdown(game: Tower): ScoreBreakdown {
  const completedPlanes = game.planes.filter((p) => p.phase === 'done');
  const onTimePlanes = game.planes.filter((p) => (p.award ?? 0) > 0 && !p.delay);
  const onTimeCount = onTimePlanes.length;
  const basePoints = onTimeCount * 100;
  const wakeDeduction = game.wakePenalties * 25;
  const medicalBonus = game.medicalBonus;
  const procedureBonus = game.deliveryBonus + game.handoffBonus;
  const rawAwardSum = game.planes.reduce((acc, p) => acc + (p.award ?? 0), 0);
  const chainAndWaitBonus = Math.max(0, rawAwardSum - basePoints - medicalBonus);
  const avgWait = completedPlanes.length
    ? Math.round(completedPlanes.reduce((acc, p) => acc + p.groundWait, 0) / completedPlanes.length)
    : 0;
  return {
    onTimeCount,
    basePoints,
    chainAndWaitBonus,
    procedureBonus,
    medicalBonus,
    wakeDeduction,
    totalPoints: game.points,
    maxChain: game.maxChain,
    averageGroundWaitSeconds: avgWait,
  };
}

export function recordShiftCareer(
  game: Tower,
  day: Day,
  airportCode: string,
  isEndless = false,
): AchievementDef[] {
  const state = loadCareer();
  const newlyUnlocked: AchievementDef[] = [];
  const unlock = (id: string): void => {
    if (state.unlocked[id]) return;
    const def = ACHIEVEMENTS.find((item) => item.id === id);
    if (!def) return;
    state.unlocked[id] = state.completedShifts + 1;
    newlyUnlocked.push(def);
  };

  state.handledFlights += game.completed;
  state.bestChain = Math.max(state.bestChain, game.maxChain);

  if (!game.accident && (game.stars > 0 || (isEndless && game.completed > 0))) {
    state.completedShifts += 1;
    if (game.stars > 0) unlock('first_clear');
    if (game.stars === 3 && game.wakePenalties === 0 && game.misses === 0 && game.delays === 0) {
      unlock('perfect_shift');
      const code = airportCode.toLowerCase();
      if (!state.perfectAirports.includes(code)) state.perfectAirports.push(code);
      if (state.perfectAirports.length >= 2) unlock('multi_airport');
    }
    if (day.rain && game.misses === 0 && game.delays === 0 && game.stars > 0) {
      unlock('rain_master');
    }
    if (
      game.planes.some((p) => p.emergency && p.phase === 'done') &&
      !game.accident &&
      (game.stars > 0 || isEndless)
    ) {
      unlock('emergency_rescue');
    }
    const onTimeHeavies = game.planes.filter(
      (p) => p.heavy && p.phase === 'done' && !p.delay,
    ).length;
    if (onTimeHeavies >= 3) unlock('heavy_handler');
  }
  if (game.maxChain >= 10) unlock('combo_10');
  if (isEndless && game.completed >= 20) unlock('endless_20');

  saveCareer(state);
  return newlyUnlocked;
}

export function renderScoreBreakdownHtml(
  breakdown: ScoreBreakdown,
  newAchievements: readonly AchievementDef[],
): string {
  const rank = currentRank();
  const rows: [string, string, string?][] = [
    ['定刻運航 基本点 (' + breakdown.onTimeCount + '便)', '+' + breakdown.basePoints + ' pt'],
    [
      '連続定刻・地上効率ボーナス (最大' + breakdown.maxChain + '連続)',
      '+' + breakdown.chainAndWaitBonus + ' pt',
    ],
  ];
  if (breakdown.procedureBonus > 0) {
    rows.push([
      '管制連携ボーナス（承認・DEP移管）',
      '+' + breakdown.procedureBonus + ' pt',
      'bonus',
    ]);
  }
  if (breakdown.medicalBonus > 0) {
    rows.push(['緊急優先着陸ボーナス', '+' + breakdown.medicalBonus + ' pt', 'bonus']);
  }
  if (breakdown.wakeDeduction > 0) {
    rows.push(['後方乱気流 間隔不足減点', '-' + breakdown.wakeDeduction + ' pt', 'penalty']);
  }
  rows.push(['平均地上待機時間', duration(breakdown.averageGroundWaitSeconds)]);

  const badgesHtml = newAchievements.length
    ? `<div class="unlocked-badges">${newAchievements
        .map(
          (a) => `<span class="badge-chip">★ 実績解除: <b>${a.title}</b> — ${a.description}</span>`,
        )
        .join('')}</div>`
    : '';

  return `<div class="score-breakdown" aria-label="スコア内訳">
    <div class="rank-line"><span>管制官ランク: <b>${rank.title}</b> <small>${rank.titleEn}</small></span>${
      rank.nextStars !== null
        ? `<small>次ランクまで ★${Math.max(0, rank.nextStars - totalCareerStars())}</small>`
        : '<small>最高ランク</small>'
    }</div>
    ${rows
      .map(
        ([label, val, cls]) =>
          `<div class="sb-row ${cls ?? ''}"><span>${label}</span><b>${val}</b></div>`,
      )
      .join('')}
  </div>${badgesHtml}`;
}

export function renderCareerModalHtml(): string {
  const state = loadCareer();
  const stars = totalCareerStars();
  const rank = currentRank(stars);
  return `<h2>管制官キャリア・実績</h2>
  <div class="career-card">
    <div class="career-rank"><small>RANK ${rank.level} / 5 ・ ${rank.titleEn}</small><b>${rank.title}</b></div>
    <div class="career-stats">
      <div><span>累計獲得スター</span><b>★ ${stars}</b></div>
      <div><span>累計管制便数</span><b>${state.handledFlights} 便</b></div>
      <div><span>最大連続定刻</span><b>${state.bestChain} 便</b></div>
    </div>
    ${
      rank.nextStars !== null
        ? `<p class="career-next">次のランクまであと <b>★ ${Math.max(0, rank.nextStars - stars)}</b></p>`
        : `<p class="career-next">すべての空港を統括する最高ランクに到達しています。</p>`
    }
  </div>
  <h3>実績バッジ (${Object.keys(state.unlocked).length} / ${ACHIEVEMENTS.length})</h3>
  <div class="achievement-grid">
    ${ACHIEVEMENTS.map((a) => {
      const done = Boolean(state.unlocked[a.id]);
      return `<div class="ach-item ${done ? 'done' : 'locked'}">
        <b>${done ? '★ ' : '○ '}${a.title}</b>
        <small>${a.description}</small>
      </div>`;
    }).join('')}
  </div>`;
}
