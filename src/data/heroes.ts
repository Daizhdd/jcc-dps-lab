import type { CombatContext, HeroDefinition } from '../engine/types.ts';
import s18Data from './s18Data.json' with { type: 'json' };

export const SEASON_META = {
  season: s18Data.season,
  version: s18Data.version,
  updatedAt: s18Data.updatedAt,
  totalHeroes: s18Data.totalHeroes,
};

/**
 * 2026.S18 官方全量英雄库（1~5费全部 74 位英雄 + 官方真实游戏头像）
 */
export const ALL_HEROES: HeroDefinition[] = s18Data.heroes as unknown as HeroDefinition[];

// 保持兼容导出
export const SAMPLE_HEROES = ALL_HEROES;

export const DEFAULT_COMBAT_CONTEXT: CombatContext = {
  duration: 15,
  targetArmor: 90,
  targetMR: 90,
  targetHP: 2400,
  skillTargets: 1,
  traitADPercent: 0.2,
  traitAP: 20,
  traitASPercent: 0.15,
  traitDmgAmp: 0,
  traitCritChance: 0,
  hasJeweledLotus: false,
  allySunder: false,
  allyShred: false,
};
