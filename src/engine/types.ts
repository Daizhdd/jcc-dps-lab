export type DamageType = 'physical' | 'magic' | 'true';

export type HeroArchetype = 'ad_as' | 'ap_caster' | 'hybrid_burst' | 'tank';

export type StarLevel = 1 | 2 | 3;

export type ItemTier = 'standard' | 'radiant' | 'artifact';

export type ItemPoolMode = 'standard' | 'radiant' | 'artifact' | 'all';

export interface SkillBuff {
  /** 技能附带的持续攻速加成（如 0.45 = +45% 攻速） */
  bonusAS?: number;
  /** 技能附带的每次普攻额外魔法伤害（吃法强倍率） */
  onHitMagicDamage?: [number, number, number];
  /** Buff 持续秒数 */
  duration: number;
}

export interface HeroInnateEffects {
  /** 形态自带额外独立增伤（如月蚀易损、日蚀增伤） */
  bonusDmgAmp?: number;
  /** 形态自带魔抗削减（如魔女拉克丝） */
  innateMRShred?: number;
  /** 形态自带护甲削减 */
  innateArmorSunder?: number;
  /** 形态自带施法返还/击杀期望回蓝（如地狱火拉克丝） */
  castManaRefund?: number;
  /** 形态自带续航/吸血等效（如花仙子拉克丝） */
  innateOmnivamp?: number;
  /** 每次施法永久提升最大生命值（如永恒之森拉克丝） */
  hpPerCast?: number;
}

export interface HeroVariant {
  id: string;
  label: string;
  fullName: string;
  traits: string[];
  avatarUrl?: string;
  skillDesc: string;
  effectSummary: string;
  skillBaseDamage?: [number, number, number];
  skillBuff?: SkillBuff;
  innateEffects?: HeroInnateEffects;
}

export interface HeroDefinition {
  id: string;
  chessId?: string;
  name: string;
  title: string;
  traits?: string[];
  role?: string;
  isTank?: boolean;
  avatarUrl?: string;
  cost: 1 | 2 | 3 | 4 | 5;
  archetype: HeroArchetype;
  archetypeLabel: string;
  /** 推荐参考的“全网热门常规出装”ID，用于对比 PK */
  popularBuildIds: [string, string, string];
  /** 1/2/3 星基础攻击力 */
  baseAD: [number, number, number];
  /** 1/2/3 星基础生命值（坦克承伤核心） */
  baseHP?: [number, number, number];
  /** 基础护甲 */
  baseArmor?: number;
  /** 基础魔抗 */
  baseMR?: number;
  /** 基础攻速 */
  baseAS: number;
  /** 初始法力值 */
  startMana: number;
  /** 最大法力值 */
  maxMana: number;
  /** 技能名称 */
  skillName: string;
  /** 技能简述 */
  skillDesc: string;
  /** 技能伤害类型 */
  skillDamageType: DamageType;
  /** 1/2/3 星技能固定基础值（吃法强倍率） */
  skillBaseDamage: [number, number, number];
  /** 1/2/3 星技能攻击力倍率（如 2.8 = 280% AD） */
  skillADRatio: [number, number, number];
  /** 坦克技能护盾基础值（吃 AP） */
  tankSkillShield?: [number, number, number];
  /** 坦克技能治疗基础值（吃 AP） */
  tankSkillHeal?: [number, number, number];
  /** 坦克技能护盾/治疗的最大生命值加成比例 */
  tankSkillHpRatio?: number;
  /** 技能是否默认打多目标，以及默认命中人数 */
  defaultSkillTargets: number;
  /** 技能施法动作前摇（秒，期间不平A） */
  castTime: number;
  /** 技能锁蓝时长（秒，期间不回蓝，>= castTime） */
  manaLock: number;
  /** 可选：技能附带自身增益（如攻速/附伤类英雄） */
  skillBuff?: SkillBuff;
  /** 可选：英雄/形态自带的内置战斗特效 */
  innateEffects?: HeroInnateEffects;
  /** 可选：多形态英雄（如 S18 大元素使拉克丝）的可切换形态列表 */
  variants?: HeroVariant[];
}

export interface ItemEffects {
  /** 攻击力百分比加成，如 0.35 = +35% AD */
  adPercent?: number;
  /** 法术强度加成，如 30 = +30 AP */
  ap?: number;
  /** 初始攻速百分比加成，如 0.25 = +25% AS */
  asPercent?: number;
  /** 暴击率加成，如 0.35 = +35% */
  critChance?: number;
  /** 额外暴击伤害加成，如 0.10 = +10% 爆伤 */
  critDamage?: number;
  /** 伤害增幅，如 0.15 = +15% 增伤 */
  dmgAmp?: number;
  /** 初始法力值 */
  startMana?: number;
  /** 全能吸血（标记续航价值） */
  omnivamp?: number;
  /** 固定生命值（仅用于展示/生存标记） */
  hp?: number;

  // ---- 动态特殊机制 ----
  /** 允许技能暴击（无尽 / 法爆） */
  canSpellCrit?: boolean;
  /** 羊刀：每次普攻叠加攻速（如 0.05 = +5%） */
  guinsooASPerAttack?: number;
  /** 青龙刀：每次普攻额外回蓝（如 5） */
  shojinManaOnAttack?: number;
  /** 蓝霸符：最大法力减少（如 10） */
  blueBuffMaxManaReduce?: number;
  /** 蓝霸符：施法后立即返还法力（如 10） */
  blueBuffManaRefund?: number;
  /** 大天使：每 5 秒叠加法强（如 30） */
  archangelAPPer5s?: number;
  /** 纳什之牙：施放技能后 5 秒内获得攻速（如 0.40） */
  nashorASOnCast?: number;
  /** 巨杀：目标血量 >= 阈值时获得额外增伤 */
  giantSlayerHpThreshold?: number;
  giantSlayerBonusAmp?: number;
  /** 破防者：实战平均覆盖率折算的触发增伤（如 0.25） */
  guardbreakerBonusAmp?: number;
  /** 破防者触发覆盖率（0~1） */
  guardbreakerUptime?: number;
  /** 轻语：物理伤害施加 30% 护甲击碎 */
  armorSunder?: number;
  /** 电刀/法穿：魔法伤害施加 30% 魔抗击碎 */
  mrShred?: number;
  /** 红霸符/鬼书：每秒灼烧目标最大生命值比例（如 0.01 = 1%/s） */
  burnPercentPerSec?: number;
  /** 灼烧触发方式 */
  burnTrigger?: 'any' | 'skill';

  // ---- S18 进阶成装 / 光明武器 / 奥恩神器专属机制 ----
  /** 每秒叠加攻速（如水银 0.03、光明水银 0.06、光明羊刀 0.16） */
  asPerSec?: number;
  /** 每秒额外自然法力回复（如光明蓝霸符、魔蕴等） */
  manaPerSec?: number;
  /** 每次普攻叠加攻击力%（如海妖 0.04、泰坦 0.02） */
  adPercentPerAttack?: number;
  /** 每次普攻叠加法强（如泰坦 2、光明泰坦 4） */
  apPerAttack?: number;
  /** 普攻叠层上限（海妖 15、泰坦 25） */
  maxAttackStacks?: number;
  /** 叠满层数后额外攻速%（海妖 +0.15、光明海妖 +0.30） */
  fullStackBonusAS?: number;
  /** 叠满层数后额外增伤%（泰坦 +0.10、光明泰坦 +0.20） */
  fullStackBonusAmp?: number;
  /** 烁刃：每第 3 次攻击额外叠加 AD% 与 AP */
  every3rdAttackADPercent?: number;
  every3rdAttackAP?: number;
  /** 光明蓝霸符：从所有来源额外获得物理与法术加成倍率（如 0.20） */
  allStatsAmpRatio?: number;
  /** 魔蕴：首次施放技能后在指定秒数内持续回复总法力值 */
  manazaneManaTotal?: number;
  manazaneDuration?: number;
  /** 黎明核心：初始最大法力缩减 + 后续每次施法按比例缩减最大法力（最低10） */
  dawncoreFlatReduce?: number;
  dawncoreCastReduceRatio?: number;
  /** 枯萎珠宝：每次魔法伤害削减目标固定魔抗，目标魔抗归0时返还法力 */
  blightingMRShredPerHit?: number;
  blightingZeroMRMana?: number;
  /** 巫妖之祸：每次施法后下一次普攻附带固定魔法伤害 */
  spellbladeDamage?: number;
  /** 智慧末刃：每次普攻附带额外魔法伤害 */
  onHitMagicDamage?: number;
  /** 奥恩斯塔缇克电刃：每第 3 次普攻对多目标造成基础+AP倍率魔法伤害 */
  every3rdAttackMagicBase?: number;
  every3rdAttackMagicAPRatio?: number;
  every3rdAttackTargets?: number;
  /** 巨型九头蛇 / 恶火小斧：普攻附带自身最大生命值与AD比例的物理伤害 */
  onHitMaxHpPhysRatio?: number;
  onHitADPhysRatio?: number;
  /** 金币收集者：低血量斩杀阈值（如 0.12 = 低于12%直接处决） */
  executeThreshold?: number;
  /** 密银黎明：强制锁定攻击速度（如 1.0） */
  lockAS?: number;
  /** 飞升护符：战斗达到指定秒数后获得高额增伤 */
  ascensionTime?: number;
  ascensionBonusAmp?: number;
}

export interface ItemDefinition {
  id: string;
  name: string;
  shortName: string;
  /** 装备品阶：普通成装 / 光明装 / 奥恩神器 */
  tier: ItemTier;
  /** 若为光明装，指向对应的基础普通装备 ID */
  baseItemId?: string;
  /** 合成散件说明 */
  recipe: string;
  /** 颜色标识（用于兜底徽章与边框点缀） */
  color: string;
  /** 官方真实游戏装备图标 URL */
  iconUrl?: string;
  /** 是否唯一装备（不可重复佩戴） */
  unique: boolean;
  /** 是否属于续航/容错装 */
  isSustain: boolean;
  /** 一句话机制摘要 */
  summary: string;
  effects: ItemEffects;
}

export interface CombatContext {
  /** 战斗模拟总时长（秒），如 10 / 15 / 20 / 25 */
  duration: number;
  /** 目标护甲 */
  targetArmor: number;
  /** 目标魔抗 */
  targetMR: number;
  /** 目标最大生命值（用于判定巨杀 & 计算灼烧） */
  targetHP: number;
  /** 技能命中人数（AOE 系数，单体默认 1） */
  skillTargets: number;
  /** 外部羁绊/海克斯注入：额外攻击力% */
  traitADPercent: number;
  /** 外部羁绊/海克斯注入：额外法强 */
  traitAP: number;
  /** 外部羁绊/海克斯注入：额外攻速% */
  traitASPercent: number;
  /** 外部羁绊/海克斯注入：额外增伤% */
  traitDmgAmp: number;
  /** 外部羁绊/海克斯注入：额外暴击率% */
  traitCritChance: number;
  /** 是否拥有“珠光莲花”海克斯（技能自带暴击） */
  hasJeweledLotus: boolean;
  /** 队友是否已提供 30% 破甲（如薄暮法袍/辅助轻语） */
  allySunder: boolean;
  /** 队友是否已提供 30% 减魔抗（如离子火花） */
  allyShred: boolean;
}

export interface TimelinePoint {
  time: number;
  cumulativeDamage: number;
  dps: number;
  currentAS: number;
  currentAP: number;
}

export interface SimulationResult {
  itemIds: string[];
  totalDamage: number;
  averageDPS: number;
  /** 8 秒爆发总伤（用于看启动速度） */
  burst8sDamage: number;
  attackCount: number;
  castCount: number;
  breakdown: {
    attackDamage: number;
    skillDamage: number;
    onHitDamage: number;
    burnDamage: number;
  };
  /** 结算时最终属性快照 */
  finalStats: {
    effectiveAD: number;
    effectiveAP: number;
    peakAS: number;
    effectiveCritChance: number;
    effectiveCritDamage: number;
    totalDmgAmp: number;
    effectiveArmor: number;
    effectiveMR: number;
    omnivamp: number;
  };
  timeline: TimelinePoint[];
}

export interface RankedBuild {
  rank: number;
  itemIds: [string, string, string];
  result: SimulationResult;
  /** 相比第一名的差距百分比（第一名为 0，第二名如 -3.4） */
  diffFromTopPercent: number;
  /** 相比默认热门出装的提升百分比 */
  diffFromPopularPercent: number;
  hasSustain: boolean;
}

export interface MultiplierDimension {
  key: string;
  label: string;
  valueDisplay: string;
  /** 归一化饱和度（0~100，用于展示乘区是否过度堆积/稀释） */
  saturation: number;
  status: 'low' | 'balanced' | 'saturated';
  tip: string;
}

export interface BuildDiagnosis {
  dimensions: MultiplierDimension[];
  headline: string;
  advice: string[];
}
