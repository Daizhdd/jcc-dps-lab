import s18Data from './s18Data.json' with { type: 'json' };

const ICON_MAP = s18Data.equipIconMap as Record<string, string>;

export interface TankItemEffects {
  hp?: number;
  hpPercent?: number;
  armor?: number;
  mr?: number;
  ap?: number;
  startMana?: number;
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
  /** 冰甲：血量首次 <= 40% 时护盾比例 + 额外双抗 */
  lowHpShieldRatio?: number;
  lowHpBonusRes?: number;
  /** 适应性头盔：受击额外回蓝倍率加成 */
  hitManaBonusRatio?: number;
  /** 薄暮法袍：前 15 秒额外双抗 */
  early15sBonusRes?: number;
}

export interface TankItemDefinition {
  id: string;
  name: string;
  shortName: string;
  recipe: string;
  color: string;
  iconUrl?: string;
  unique: boolean;
  /** 是否属于团队功能肉装（日炎/薄暮/离子） */
  isUtility: boolean;
  /** 是否主打持续续航/技能循环（振奋/龙牙/冰甲/适应性） */
  isSustainTank: boolean;
  summary: string;
  effects: TankItemEffects;
}

const RAW_TANK_ITEMS: TankItemDefinition[] = [
  {
    id: 'warmogs',
    name: '狂徒铠甲',
    shortName: '狂徒',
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
    },
  },
  {
    id: 'adaptive_helm',
    name: '适应性头盔',
    shortName: '适应性',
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
    recipe: '锁子甲 + 巨人腰带',
    color: '#ef4444',
    unique: true,
    isUtility: true,
    isSustainTank: false,
    summary: '+250 生命 / +20 护甲，持续挂重伤与灼烧（团队功能装）',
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
    },
  },
  {
    id: 'ionic_spark',
    name: '离子火花',
    shortName: '离子',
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

export const TANK_ITEMS: TankItemDefinition[] = RAW_TANK_ITEMS.map((item) => ({
  ...item,
  iconUrl: ICON_MAP[item.id] || undefined,
}));

export const TANK_ITEM_MAP: Record<string, TankItemDefinition> = Object.fromEntries(
  TANK_ITEMS.map((item) => [item.id, item])
);
