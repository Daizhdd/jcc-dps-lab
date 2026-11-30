import type { ItemPoolMode, ItemTier } from '../engine/types.ts';
import s18Data from './s18Data.json' with { type: 'json' };

const ICON_MAP = s18Data.equipIconMap as Record<string, string>;

export interface TankItemEffects {
  hp?: number;
  hpPercent?: number;
  armor?: number;
  mr?: number;
  ap?: number;
  startMana?: number;
  /** 每秒自然回蓝 */
  manaPerSec?: number;
  /** 固定独立减伤（0~1，如 0.10 = 10% 减伤） */
  durability?: number;
  /** 额外物理伤害减免（反甲） */
  physDamageReduction?: number;
  /** 石像鬼板甲：每个集火敌人额外提供的双抗 */
  gargoyleResPerAttacker?: number;
  /** 坚定之心：高血量减伤 / 低血量减伤 */
  steadfastHighDurability?: number;
  steadfastLowDurability?: number;
  /** 龙牙：每 2 秒回复最大生命值比例 */
  regenMaxHpPer2s?: number;
  /** 振奋盔甲：每 1 秒回复已损失生命值比例 */
  regenMissingHpPer1s?: number;
  /** 冕卫：开局护盾比例（最大生命值）+ 8秒后法强 */
  startShieldMaxHpRatio?: number;
  crownguardPostAP?: number;
  /** 冰甲：血量首次 <= 40% 时护盾比例 + 额外双抗 + 额外回蓝 */
  lowHpShieldRatio?: number;
  lowHpBonusRes?: number;
  lowHpManaGain?: number;
  /** 适应性头盔：受击额外回蓝倍率加成 */
  hitManaBonusRatio?: number;
  /** 薄暮法袍：前 N 秒额外双抗（默认 15s，光明版 20s） */
  early15sBonusRes?: number;
  earlyResDuration?: number;

  // ---- 进阶前排装 / 奥恩神器专属机制 ----
  /** 血手：血量降至 60% 触发一次性护盾 */
  sterakThreshold?: number;
  sterakShieldRatio?: number;
  /** 泰坦（坦克侧）：受击/攻击叠层提供 AP 与满层双抗 */
  titanMaxStacks?: number;
  titanApPerStack?: number;
  titanFullRes?: number;
  /** 大亨之铠：每次受击叠加双抗与最大生命值 */
  mogulMaxStacks?: number;
  mogulResPerStack?: number;
  mogulHpPerStack?: number;
  /** 碎舰者：孤立前排开局额外最大生命 */
  hullcrusherSoloHP?: number;
  /** 禁忌雕像：护盾值按比例永久转化为最大生命值 */
  forbiddenIdolShieldToHp?: number;
  /** 光盾徽章：每 N 秒提供基于护甲+魔抗总和比例的护盾 */
  lightshieldInterval?: number;
  lightshieldResRatio?: number;
  /** 黎明圣盾：每 3 秒偷护甲并按护甲百分比回血（配黄昏圣盾缩至 1 秒） */
  dawnShieldInterval?: number;
  dawnShieldStealArmor?: number;
  dawnShieldHealArmorRatio?: number;
  /** 黄昏圣盾：每 3 秒偷魔抗（配黎明圣盾缩至 1 秒） */
  duskShieldInterval?: number;
  duskShieldStealMR?: number;
  /** 中娅悖论：40% 血量时触发无敌免疫伤害秒数 */
  zhonyaInvulnDuration?: number;
  /** 死亡之蔑：延迟流血带来的等效爆发减伤 */
  deathsDefianceMitigation?: number;
  /** 飞升护符：22 秒后最大生命翻倍 */
  ascensionTime?: number;
  ascensionHpPercent?: number;
}

export interface TankItemDefinition {
  id: string;
  name: string;
  shortName: string;
  tier: ItemTier;
  baseItemId?: string;
  recipe: string;
  color: string;
  iconUrl?: string;
  unique: boolean;
  /** 是否属于团队功能肉装（日炎/薄暮/离子） */
  isUtility: boolean;
  /** 是否主打持续续航/技能循环（振奋/龙牙/冰甲/适应性/光盾/黎明等） */
  isSustainTank: boolean;
  summary: string;
  effects: TankItemEffects;
}

const RAW_STANDARD_TANK_ITEMS: TankItemDefinition[] = [
  {
    id: 'warmogs',
    name: '狂徒铠甲',
    shortName: '狂徒',
    tier: 'standard',
    recipe: '巨人腰带 + 巨人腰带',
    color: '#22c55e',
    unique: false,
    isUtility: false,
    isSustainTank: false,
    summary: '+600 生命值 / +12% 最大生命值，极致撑血核心',
    effects: {
      hp: 600,
      hpPercent: 0.12,
    },
  },
  {
    id: 'gargoyle',
    name: '石像鬼石板甲',
    shortName: '板甲',
    tier: 'standard',
    recipe: '锁子甲 + 负极斗篷',
    color: '#eab308',
    unique: false,
    isUtility: false,
    isSustainTank: false,
    summary: '+100 生命 / +30 双抗，每多 1 名敌人集火再 +10 双抗（单顶神装）',
    effects: {
      hp: 100,
      armor: 30,
      mr: 30,
      gargoyleResPerAttacker: 10,
    },
  },
  {
    id: 'bramble',
    name: '棘刺背心',
    shortName: '反甲',
    tier: 'standard',
    recipe: '锁子甲 + 锁子甲',
    color: '#f97316',
    unique: false,
    isUtility: false,
    isSustainTank: false,
    summary: '+65 护甲 / +7% 最大生命值 / 额外 8% 物理及暴击减伤',
    effects: {
      armor: 65,
      hpPercent: 0.07,
      physDamageReduction: 0.08,
    },
  },
  {
    id: 'dragon_claw',
    name: '巨龙之爪',
    shortName: '龙牙',
    tier: 'standard',
    recipe: '负极斗篷 + 负极斗篷',
    color: '#06b6d4',
    unique: false,
    isUtility: false,
    isSustainTank: true,
    summary: '+75 魔抗 / +9% 最大生命值，每 2 秒回复 2.5% 最大生命值',
    effects: {
      mr: 75,
      hpPercent: 0.09,
      regenMaxHpPer2s: 0.025,
    },
  },
  {
    id: 'steadfast',
    name: '坚定之心',
    shortName: '坚定',
    tier: 'standard',
    recipe: '锁子甲 + 拳套',
    color: '#f59e0b',
    unique: false,
    isUtility: false,
    isSustainTank: false,
    summary: '+250 生命 / +20 护甲，高血量享 15% 独立减伤（低血 8%）',
    effects: {
      hp: 250,
      armor: 20,
      steadfastHighDurability: 0.15,
      steadfastLowDurability: 0.08,
    },
  },
  {
    id: 'spirit_visage',
    name: '振奋盔甲',
    shortName: '振奋/救赎',
    tier: 'standard',
    recipe: '巨人腰带 + 女神之泪',
    color: '#10b981',
    unique: false,
    isUtility: false,
    isSustainTank: true,
    summary: '+300 生命 / +15 初始蓝 / 10% 独立减伤，每秒回复 2.5% 已损生命值',
    effects: {
      hp: 300,
      startMana: 15,
      durability: 0.1,
      regenMissingHpPer1s: 0.025,
    },
  },
  {
    id: 'crownguard',
    name: '冕卫',
    shortName: '冕卫',
    tier: 'standard',
    recipe: '锁子甲 + 无用大棒',
    color: '#a855f7',
    unique: false,
    isUtility: false,
    isSustainTank: true,
    summary: '+100 生命 / +20 护甲 / +20 法强，开局 30% 最大生命护盾且破盾后 +25 法强',
    effects: {
      hp: 100,
      armor: 20,
      ap: 20,
      startShieldMaxHpRatio: 0.3,
      crownguardPostAP: 25,
    },
  },
  {
    id: 'protectors_vow',
    name: '圣盾使的誓约',
    shortName: '冰甲',
    tier: 'standard',
    recipe: '锁子甲 + 女神之泪',
    color: '#38bdf8',
    unique: false,
    isUtility: false,
    isSustainTank: true,
    summary: '+30 初始蓝 / +20 双抗，40% 血量触发 25% 最大生命护盾与 +20 双抗',
    effects: {
      startMana: 30,
      armor: 20,
      mr: 20,
      lowHpShieldRatio: 0.25,
      lowHpBonusRes: 20,
      lowHpManaGain: 15,
    },
  },
  {
    id: 'adaptive_helm',
    name: '适应性头盔',
    shortName: '适应性',
    tier: 'standard',
    recipe: '负极斗篷 + 女神之泪',
    color: '#6366f1',
    unique: false,
    isUtility: false,
    isSustainTank: true,
    summary: '+15 初始蓝 / +40 双抗，前排挨打额外回蓝大幅加快开盾/回血频率',
    effects: {
      startMana: 15,
      armor: 40,
      mr: 40,
      hitManaBonusRatio: 0.45,
    },
  },
  {
    id: 'sunfire',
    name: '日炎斗篷',
    shortName: '日炎',
    tier: 'standard',
    recipe: '锁子甲 + 巨人腰带',
    color: '#ef4444',
    unique: true,
    isUtility: true,
    isSustainTank: false,
    summary: '+250 生命 / +20 护甲 / +5% 生命，持续挂重伤与灼烧（团队功能装）',
    effects: {
      hp: 250,
      armor: 20,
      hpPercent: 0.05,
    },
  },
  {
    id: 'evenshroud',
    name: '薄暮法袍',
    shortName: '薄暮',
    tier: 'standard',
    recipe: '巨人腰带 + 负极斗篷',
    color: '#94a3b8',
    unique: true,
    isUtility: true,
    isSustainTank: false,
    summary: '+150 生命 / +20 魔抗，前 15 秒额外 +25 双抗并提供 30% 范围破甲',
    effects: {
      hp: 150,
      mr: 20,
      early15sBonusRes: 25,
      earlyResDuration: 15,
    },
  },
  {
    id: 'ionic_spark',
    name: '离子火花',
    shortName: '离子',
    tier: 'standard',
    recipe: '无用大棒 + 负极斗篷',
    color: '#0ea5e9',
    unique: true,
    isUtility: true,
    isSustainTank: false,
    summary: '+150 生命 / +25 魔抗 / +15 法强，提供 30% 范围魔抗击碎（法系队必备）',
    effects: {
      hp: 150,
      mr: 25,
      ap: 15,
    },
  },
];

/**
 * 光明坦克肉装（13 件官方 S18 光明防御装）
 */
const RAW_RADIANT_TANK_ITEMS: TankItemDefinition[] = [
  {
    id: 'rad_warmogs',
    name: '光明版狂徒铠甲',
    shortName: '光狂徒',
    tier: 'radiant',
    baseItemId: 'warmogs',
    recipe: '光明武器',
    color: '#f2d28b',
    unique: false,
    isUtility: false,
    isSustainTank: false,
    summary: '+1200 生命值 / +36% 最大生命值，血条厚到离谱的终极血牛装',
    effects: {
      hp: 1200,
      hpPercent: 0.36,
    },
  },
  {
    id: 'rad_gargoyle',
    name: '光明版石像鬼石板甲',
    shortName: '光板甲',
    tier: 'radiant',
    baseItemId: 'gargoyle',
    recipe: '光明武器',
    color: '#f2d28b',
    unique: false,
    isUtility: false,
    isSustainTank: false,
    summary: '+300 生命 / +50 双抗，每名集火敌人额外 +20 双抗（单顶一人成城）',
    effects: {
      hp: 300,
      armor: 50,
      mr: 50,
      gargoyleResPerAttacker: 20,
    },
  },
  {
    id: 'rad_bramble',
    name: '光明版棘刺背心',
    shortName: '光反甲',
    tier: 'radiant',
    baseItemId: 'bramble',
    recipe: '光明武器',
    color: '#f2d28b',
    unique: false,
    isUtility: false,
    isSustainTank: false,
    summary: '+110 护甲 / +14% 最大生命值 / 额外 15% 物理及暴击减伤',
    effects: {
      armor: 110,
      hpPercent: 0.14,
      physDamageReduction: 0.15,
    },
  },
  {
    id: 'rad_dragon_claw',
    name: '光明版巨龙之爪',
    shortName: '光龙牙',
    tier: 'radiant',
    baseItemId: 'dragon_claw',
    recipe: '光明武器',
    color: '#f2d28b',
    unique: false,
    isUtility: false,
    isSustainTank: true,
    summary: '+120 魔抗 / +28% 最大生命值，每 2 秒回复 5% 最大生命值！',
    effects: {
      mr: 120,
      hpPercent: 0.28,
      regenMaxHpPer2s: 0.05,
    },
  },
  {
    id: 'rad_steadfast',
    name: '光明版坚定之心',
    shortName: '光坚定',
    tier: 'radiant',
    baseItemId: 'steadfast',
    recipe: '光明武器',
    color: '#f2d28b',
    unique: false,
    isUtility: false,
    isSustainTank: false,
    summary: '+600 生命 / +40 护甲，高血量享 30% 独立减伤（低血 14%）！',
    effects: {
      hp: 600,
      armor: 40,
      steadfastHighDurability: 0.3,
      steadfastLowDurability: 0.14,
    },
  },
  {
    id: 'rad_spirit_visage',
    name: '光明版振奋盔甲',
    shortName: '光振奋',
    tier: 'radiant',
    baseItemId: 'spirit_visage',
    recipe: '光明武器',
    color: '#f2d28b',
    unique: false,
    isUtility: false,
    isSustainTank: true,
    summary: '+700 生命 / +4 回蓝 / 16% 独立减伤，每秒回复 4.5% 已损生命值',
    effects: {
      hp: 700,
      startMana: 20,
      manaPerSec: 4,
      durability: 0.16,
      regenMissingHpPer1s: 0.045,
    },
  },
  {
    id: 'rad_crownguard',
    name: '光明版冕卫',
    shortName: '光冕卫',
    tier: 'radiant',
    baseItemId: 'crownguard',
    recipe: '光明武器',
    color: '#f2d28b',
    unique: false,
    isSustainTank: true,
    isUtility: false,
    summary: '+200 生命 / +40 护甲 / +40 法强，开局 50% 最大生命巨盾，到期 +50 法强',
    effects: {
      hp: 200,
      armor: 40,
      ap: 40,
      startShieldMaxHpRatio: 0.5,
      crownguardPostAP: 50,
    },
  },
  {
    id: 'rad_protectors_vow',
    name: '光明版圣盾使的誓约',
    shortName: '光冰甲',
    tier: 'radiant',
    baseItemId: 'protectors_vow',
    recipe: '光明武器',
    color: '#f2d28b',
    unique: false,
    isUtility: false,
    isSustainTank: true,
    summary: '+40 初始蓝 / +50 双抗，40% 血量触发 50% 最大生命巨盾、+30 蓝与 +35 双抗',
    effects: {
      startMana: 40,
      armor: 50,
      mr: 50,
      lowHpShieldRatio: 0.5,
      lowHpBonusRes: 35,
      lowHpManaGain: 30,
    },
  },
  {
    id: 'rad_adaptive_helm',
    name: '光明版适应性头盔',
    shortName: '光适应性',
    tier: 'radiant',
    baseItemId: 'adaptive_helm',
    recipe: '光明武器',
    color: '#f2d28b',
    unique: false,
    isUtility: false,
    isSustainTank: true,
    summary: '+6 回蓝 / +80 护甲 / +120 魔抗，受击与全源回蓝大幅加快',
    effects: {
      startMana: 20,
      manaPerSec: 6,
      armor: 80,
      mr: 120,
      hitManaBonusRatio: 0.65,
    },
  },
  {
    id: 'rad_sunfire',
    name: '光明版日炎斗篷',
    shortName: '光日炎',
    tier: 'radiant',
    baseItemId: 'sunfire',
    recipe: '光明武器',
    color: '#f2d28b',
    unique: true,
    isUtility: true,
    isSustainTank: false,
    summary: '+300 生命 / +40 护甲 / +16% 最大生命值，全图高频 2%/s 重伤灼烧',
    effects: {
      hp: 300,
      armor: 40,
      hpPercent: 0.16,
    },
  },
  {
    id: 'rad_evenshroud',
    name: '光明版薄暮法袍',
    shortName: '光薄暮',
    tier: 'radiant',
    baseItemId: 'evenshroud',
    recipe: '光明武器',
    color: '#f2d28b',
    unique: true,
    isUtility: true,
    isSustainTank: false,
    summary: '+500 生命 / +40 魔抗，前 20 秒额外 +50 双抗并提供 3 格 30% 范围破甲',
    effects: {
      hp: 500,
      mr: 40,
      early15sBonusRes: 50,
      earlyResDuration: 20,
    },
  },
  {
    id: 'rad_ionic_spark',
    name: '光明版离子火花',
    shortName: '光离子',
    tier: 'radiant',
    baseItemId: 'ionic_spark',
    recipe: '光明武器',
    color: '#f2d28b',
    unique: true,
    isUtility: true,
    isSustainTank: false,
    summary: '+500 生命 / +70 魔抗 / +30 法强，30% 魔抗击碎 + 300% 蓝耗雷击',
    effects: {
      hp: 500,
      mr: 70,
      ap: 30,
    },
  },
  {
    id: 'rad_steraks',
    name: '光明版斯特拉克的挑战护手',
    shortName: '光血手',
    tier: 'radiant',
    baseItemId: 'steraks',
    recipe: '光明武器',
    color: '#f2d28b',
    unique: false,
    isUtility: false,
    isSustainTank: true,
    summary: '+600 生命，60% 血量获得 80% 最大生命超级护盾（极强抗爆发）',
    effects: {
      hp: 600,
      sterakThreshold: 0.6,
      sterakShieldRatio: 0.8,
    },
  },
];

/**
 * 奥恩神器库（前排/坦克向 13 件）
 */
const RAW_ARTIFACT_TANK_ITEMS: TankItemDefinition[] = [
  {
    id: 'art_moguls_mail',
    name: '大亨之铠',
    shortName: '大亨之铠',
    tier: 'artifact',
    recipe: '奥恩神器',
    color: '#e07b42',
    unique: false,
    isUtility: false,
    isSustainTank: true,
    summary: '+350 生命，承伤叠层最高 +35 双抗与 +350 生命（共 700 血+35双抗且爆金币）',
    effects: {
      hp: 350,
      mogulMaxStacks: 35,
      mogulResPerStack: 1,
      mogulHpPerStack: 10,
    },
  },
  {
    id: 'art_hullcrusher',
    name: '碎舰者',
    shortName: '碎舰者',
    tier: 'artifact',
    recipe: '奥恩神器',
    color: '#e07b42',
    unique: false,
    isUtility: false,
    isSustainTank: false,
    summary: '+60 双抗，单顶孤立前排开局额外 +400 最大生命与 +10% 双攻',
    effects: {
      armor: 60,
      mr: 60,
      ap: 10,
      hullcrusherSoloHP: 400,
    },
  },
  {
    id: 'art_forbidden_idol',
    name: '禁忌雕像',
    shortName: '禁忌雕像',
    tier: 'artifact',
    recipe: '奥恩神器',
    color: '#e07b42',
    unique: false,
    isUtility: false,
    isSustainTank: true,
    summary: '+500 生命 / +25 双抗，所有护盾的 50% 永久转化为最大生命值（护盾坦核爆！）',
    effects: {
      hp: 500,
      armor: 25,
      mr: 25,
      forbiddenIdolShieldToHp: 0.5,
    },
  },
  {
    id: 'art_lightshield',
    name: '光盾徽章',
    shortName: '光盾徽章',
    tier: 'artifact',
    recipe: '奥恩神器',
    color: '#e07b42',
    unique: false,
    isUtility: true,
    isSustainTank: true,
    summary: '+55 双抗，每 3 秒获得相当于 70%（护甲+魔抗）的高额护盾，双抗越高越肉！',
    effects: {
      armor: 55,
      mr: 55,
      lightshieldInterval: 3.0,
      lightshieldResRatio: 0.7,
    },
  },
  {
    id: 'art_unending_despair',
    name: '顽强不屈',
    shortName: '顽强不屈',
    tier: 'artifact',
    recipe: '奥恩神器',
    color: '#e07b42',
    unique: false,
    isUtility: false,
    isSustainTank: false,
    summary: '+500 生命 / +20 双抗 / +15% 最大生命值，免控并将目标拉至近战',
    effects: {
      hp: 500,
      hpPercent: 0.15,
      armor: 20,
      mr: 20,
    },
  },
  {
    id: 'art_dawn_shield',
    name: '黎明圣盾',
    shortName: '黎明圣盾',
    tier: 'artifact',
    recipe: '奥恩神器',
    color: '#e07b42',
    unique: false,
    isUtility: false,
    isSustainTank: true,
    summary: '+400 生命 / +50 护甲，每 3 秒偷 3 护甲并按护甲回血（配黄昏圣盾缩至 1 秒！）',
    effects: {
      hp: 400,
      armor: 50,
      dawnShieldInterval: 3.0,
      dawnShieldStealArmor: 3,
      dawnShieldHealArmorRatio: 1.5,
    },
  },
  {
    id: 'art_dusk_shield',
    name: '黄昏圣盾',
    shortName: '黄昏圣盾',
    tier: 'artifact',
    recipe: '奥恩神器',
    color: '#e07b42',
    unique: false,
    isUtility: false,
    isSustainTank: true,
    summary: '+400 生命 / +70 魔抗，每 3 秒偷 3 魔抗并造成反伤（配黎明圣盾缩至 1 秒！）',
    effects: {
      hp: 400,
      mr: 70,
      duskShieldInterval: 3.0,
      duskShieldStealMR: 3,
    },
  },
  {
    id: 'art_zhonyas',
    name: '中娅悖论',
    shortName: '中娅',
    tier: 'artifact',
    recipe: '奥恩神器',
    color: '#e07b42',
    unique: true,
    isUtility: false,
    isSustainTank: true,
    summary: '+25 双抗 / +25 法强，40% 血量进入 3 秒无敌金身免疫一切火力！',
    effects: {
      armor: 25,
      mr: 25,
      ap: 25,
      zhonyaInvulnDuration: 3.0,
    },
  },
  {
    id: 'art_deaths_defiance',
    name: '死亡之蔑',
    shortName: '死舞',
    tier: 'artifact',
    recipe: '奥恩神器',
    color: '#e07b42',
    unique: true,
    isUtility: false,
    isSustainTank: true,
    summary: '+40 护甲，50% 承伤延迟 4 秒作为非致命流血，极大缓解爆发防暴毙',
    effects: {
      armor: 40,
      deathsDefianceMitigation: 0.18,
    },
  },
  {
    id: 'art_ascension',
    name: '飞升护符',
    shortName: '飞升护符',
    tier: 'artifact',
    recipe: '奥恩神器',
    color: '#e07b42',
    unique: false,
    isUtility: false,
    isSustainTank: true,
    summary: '+450 生命 / +20 法强，存活至 22 秒后最大生命直接 +100% 翻倍！',
    effects: {
      hp: 450,
      ap: 20,
      ascensionTime: 22,
      ascensionHpPercent: 1.0,
    },
  },
  {
    id: 'art_trinity',
    name: '三相之力',
    shortName: '三相',
    tier: 'artifact',
    recipe: '奥恩神器',
    color: '#e07b42',
    unique: false,
    isUtility: false,
    isSustainTank: false,
    summary: '+300 生命 / +30 双抗 / +30 法强，攻守兼备的六边形前排神器',
    effects: {
      hp: 300,
      armor: 30,
      mr: 30,
      ap: 30,
    },
  },
  {
    id: 'art_void_gauntlet',
    name: '虚空护手',
    shortName: '虚空护手',
    tier: 'artifact',
    recipe: '奥恩神器',
    color: '#e07b42',
    unique: true,
    isUtility: true,
    isSustainTank: false,
    summary: '+300 生命 / +12% 生命，每秒储存血量并于阵亡时对 4 格内敌人释放高额范围魔伤',
    effects: {
      hp: 300,
      hpPercent: 0.12,
    },
  },
  {
    id: 'art_horizon_focus',
    name: '视界专注',
    shortName: '视界专注',
    tier: 'artifact',
    recipe: '奥恩神器',
    color: '#e07b42',
    unique: false,
    isUtility: true,
    isSustainTank: false,
    summary: '+250 生命 / +20 双抗 / +2 回蓝，眩晕敌人触发 30% 最大生命雷击（控制坦神装）',
    effects: {
      hp: 250,
      armor: 20,
      mr: 20,
      manaPerSec: 2,
      startMana: 15,
    },
  },
];

function attachTankIcons(list: TankItemDefinition[]): TankItemDefinition[] {
  return list.map((item) => ({
    ...item,
    iconUrl: ICON_MAP[item.id] || undefined,
  }));
}

export const STANDARD_TANK_ITEMS: TankItemDefinition[] = attachTankIcons(RAW_STANDARD_TANK_ITEMS);
export const RADIANT_TANK_ITEMS: TankItemDefinition[] = attachTankIcons(RAW_RADIANT_TANK_ITEMS);
export const ARTIFACT_TANK_ITEMS: TankItemDefinition[] = attachTankIcons(RAW_ARTIFACT_TANK_ITEMS);

/** 向后兼容：TANK_ITEMS 指向标准 12 件普通肉装 */
export const TANK_ITEMS: TankItemDefinition[] = STANDARD_TANK_ITEMS;

/** 全量肉装池（普通 + 光明 + 奥恩神器） */
export const ALL_TANK_ITEMS: TankItemDefinition[] = [
  ...STANDARD_TANK_ITEMS,
  ...RADIANT_TANK_ITEMS,
  ...ARTIFACT_TANK_ITEMS,
];

export const TANK_ITEM_MAP: Record<string, TankItemDefinition> = Object.fromEntries(
  ALL_TANK_ITEMS.map((item) => [item.id, item])
);

export function getTankItemPool(mode: ItemPoolMode): TankItemDefinition[] {
  if (mode === 'radiant') return [...STANDARD_TANK_ITEMS, ...RADIANT_TANK_ITEMS];
  if (mode === 'artifact') return [...STANDARD_TANK_ITEMS, ...ARTIFACT_TANK_ITEMS];
  if (mode === 'all') return ALL_TANK_ITEMS;
  return STANDARD_TANK_ITEMS;
}
