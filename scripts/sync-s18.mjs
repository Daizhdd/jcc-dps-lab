import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function cleanSkillDesc(raw) {
  if (!raw) return '暂无技能说明';
  return raw
    .replace(/<[^>]+>/g, '')
    .replace(/%i:scaleAD%/g, '[AD]')
    .replace(/%i:scaleAP%/g, '[AP]')
    .replace(/%i:scaleHealth%/g, '[生命]')
    .replace(/%i:scaleArmor%/g, '[护甲]')
    .replace(/%i:scaleMR%/g, '[魔抗]')
    .replace(/%i:scaleAS%/g, '[攻速]')
    .replace(/%i:scaleDA%/g, '[增伤]')
    .replace(/%i:scaleCrit%/g, '[暴击]')
    .replace(/%i:scaleMana%/g, '[法力]')
    .replace(/%i:[a-zA-Z0-9_]+%/g, '')
    .replace(/\\r|\\n/g, ' ')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseStarTriple(str, fallbackVal, mult2 = 1.5, mult3 = 2.25) {
  if (str && str.includes('/')) {
    const parts = str.split('/').map((n) => Math.round(Number(n)));
    if (parts.length === 3 && parts.every((n) => Number.isFinite(n) && n > 0)) {
      return parts;
    }
  }
  const base = Math.max(30, Math.round(Number(fallbackVal) || 50));
  return [base, Math.round(base * mult2), Math.round(base * mult3)];
}

/**
 * 基于官方 S18 角色定位、费用、蓝条长度与技能缩放标签，构建贴合实战的技能数值基准
 * （用户也可在详情页随时微调单个英雄的精确数值）
 */
function inferSkillProfile(raw, baseAD, baseHP) {
  const role = raw.chessRole || '';
  const desc = raw.skillIntroduce || '';
  const cost = Number(raw.price) || 1;
  const maxMana = Math.max(20, Number(raw.magic) || 60);
  const isTank = role.includes('坦克');

  const hasScaleAD = desc.includes('scaleAD');
  const hasScaleAP = desc.includes('scaleAP');
  const isPhysical =
    desc.includes('物理伤害') ||
    (role.includes('物理') && !desc.includes('魔法伤害'));
  const isTrue = desc.includes('真实伤害') && !desc.includes('物理伤害') && !desc.includes('魔法伤害');

  const skillDamageType = isTrue ? 'true' : isPhysical ? 'physical' : 'magic';

  let archetype = 'ap_caster';
  if (isTank) {
    archetype = 'tank';
  } else if (role.includes('物理') && !hasScaleAP) {
    archetype = 'ad_as';
  } else if (role.includes('物理') && hasScaleAP) {
    archetype = role.includes('射手') || role.includes('战士') ? 'ad_as' : 'hybrid_burst';
  } else if (role.includes('魔法') && hasScaleAD) {
    archetype = 'hybrid_burst';
  } else if (role.includes('射手')) {
    archetype = 'hybrid_burst';
  }

  // 估算 AOE 默认命中人数
  const isAOE =
    /所有敌人|范围内的敌人|周围|弹射|名敌人|条直线|相距最近的|扇形|区域|溅射/.test(desc);
  const defaultSkillTargets = isAOE ? 2 : 1;

  // 费用与蓝条系数（蓝条越长、费用越高，单次施法爆发越高）
  const costScale = [0, 1.0, 1.18, 1.42, 1.85, 2.5][cost] || 1.2;
  const manaFactor = Math.max(0.55, Math.min(1.65, maxMana / 65));
  const aoeAdjust = defaultSkillTargets > 1 ? 0.68 : 1.0;

  let skillBaseDamage = [0, 0, 0];
  let skillADRatio = [0, 0, 0];

  if (skillDamageType === 'physical') {
    const ad1 = +(Math.max(1.5, 2.35 * manaFactor * aoeAdjust * (0.85 + cost * 0.08))).toFixed(2);
    const ad2 = +(ad1 * 1.08).toFixed(2);
    const ad3 = +(ad1 * (cost >= 4 ? 1.85 : 1.35)).toFixed(2);
    skillADRatio = [ad1, ad2, ad3];
    if (hasScaleAP) {
      const ap1 = Math.round(30 * costScale * aoeAdjust);
      skillBaseDamage = [ap1, Math.round(ap1 * 1.5), Math.round(ap1 * (cost >= 4 ? 3.5 : 2.3))];
    }
  } else {
    const ap1 = Math.round(185 * costScale * manaFactor * aoeAdjust);
    const ap2 = Math.round(ap1 * 1.5);
    const ap3 = Math.round(ap1 * (cost >= 5 ? 5.0 : cost === 4 ? 3.4 : 2.35));
    skillBaseDamage = [ap1, ap2, ap3];
    if (hasScaleAD) {
      skillADRatio = [0.9, 1.0, cost >= 4 ? 1.8 : 1.3];
    }
  }

  // 坦克技能护盾 / 治疗量建模（贴合各费用坦克实际数值，同时吃 AP 和最大生命值加成）
  let tankSkillShield = [0, 0, 0];
  let tankSkillHeal = [0, 0, 0];
  let tankSkillHpRatio = 0;
  if (isTank) {
    const hasShield = /护盾/.test(desc);
    const hasHeal = /治疗|回复/.test(desc);
    const baseSustain1 = Math.round(240 * costScale * Math.max(0.7, Math.min(1.4, maxMana / 80)));
    const triple = [
      baseSustain1,
      Math.round(baseSustain1 * 1.35),
      Math.round(baseSustain1 * (cost >= 4 ? 3.2 : 1.9)),
    ];
    if (hasShield && hasHeal) {
      tankSkillShield = triple.map((v) => Math.round(v * 0.6));
      tankSkillHeal = triple.map((v) => Math.round(v * 0.55));
    } else if (hasHeal) {
      tankSkillHeal = triple;
    } else {
      // 默认护盾/减伤折算为等效护盾值
      tankSkillShield = triple;
    }
    tankSkillHpRatio = desc.includes('scaleHealth') ? 0.14 : 0.06;
  }

  // 检查是否带攻速增益或附伤描述
  let skillBuff;
  if (!isTank && /攻击速度|攻速/.test(desc)) {
    skillBuff = { bonusAS: 0.35, duration: 4.5 };
  } else if (archetype === 'hybrid_burst' && /每次攻击|普攻附带|额外造成/.test(desc)) {
    const oh1 = Math.round(45 * costScale);
    skillBuff = {
      onHitMagicDamage: [oh1, Math.round(oh1 * 1.5), Math.round(oh1 * (cost >= 4 ? 3.2 : 2.2))],
      duration: 5.0,
    };
  }

  // 常规热门出装（坦克走常规三大肉装，输出走常规输出装）
  let popularBuildIds;
  if (isTank) {
    popularBuildIds = ['warmogs', 'gargoyle', 'dragon_claw'];
  } else if (archetype === 'ad_as') {
    popularBuildIds =
      maxMana <= 60
        ? ['guinsoo', 'infinity_edge', 'last_whisper']
        : ['shojin', 'infinity_edge', 'last_whisper'];
  } else if (archetype === 'hybrid_burst') {
    popularBuildIds = ['guinsoo', 'nashor', 'gunblade'];
  } else {
    popularBuildIds =
      maxMana <= 50
        ? ['blue_buff', 'jeweled_gauntlet', 'rabadon']
        : ['shojin', 'jeweled_gauntlet', 'nashor'];
  }

  const castTime = isTank ? 0.75 : 0.6;
  const manaLock = +(castTime + 0.2).toFixed(2);

  return {
    archetype,
    isTank,
    skillDamageType,
    skillBaseDamage,
    skillADRatio,
    tankSkillShield,
    tankSkillHeal,
    tankSkillHpRatio,
    defaultSkillTargets,
    castTime,
    manaLock,
    skillBuff,
    popularBuildIds,
    baseAD,
    baseHP,
  };
}

async function main() {
  console.log('正在拉取腾讯官方 S18 英雄与装备数据...');
  const [chessRes, equipRes] = await Promise.all([
    fetch('https://game.gtimg.cn/images/lol/act/img/tft/js/chess.js'),
    fetch('https://game.gtimg.cn/images/lol/act/img/tft/js/equip.js'),
  ]);

  if (!chessRes.ok || !equipRes.ok) {
    throw new Error(`拉取失败: chess=${chessRes.status}, equip=${equipRes.status}`);
  }

  const chessJson = await chessRes.json();
  const equipJson = await equipRes.json();

  const playable = chessJson.data
    .filter((c) => Number(c.price) >= 1 && Number(c.price) <= 5)
    .sort((a, b) => Number(b.price) - Number(a.price) || a.displayName.localeCompare(b.displayName, 'zh-CN'));

  // 处理同名不同形态（例如 S18 魔战士双形态 _AD / _AP）
  const nameCounts = new Map();
  for (const c of playable) {
    nameCounts.set(c.displayName, (nameCounts.get(c.displayName) || 0) + 1);
  }

  const rawHeroes = playable.map((raw) => {
    const cost = Number(raw.price);
    const baseAD = parseStarTriple(raw.attackData, raw.attack, 1.5, 2.25);
    const baseHP = parseStarTriple(raw.lifeData, raw.life, 1.8, 3.24);
    const baseArmor = Math.max(15, Math.round(Number(raw.armor) || 40));
    const baseMR = Math.max(15, Math.round(Number(raw.spellBlock) || 40));
    const baseAS = Math.max(0.45, +(Number(raw.attackSpeed) || 0.7).toFixed(2));
    const startMana = Math.max(0, Math.round(Number(raw.startMagic) || 0));
    const maxMana = Math.max(20, Math.round(Number(raw.magic) || 60));

    let displayName = raw.displayName;
    if ((nameCounts.get(raw.displayName) || 0) > 1) {
      if (raw.hero_EN_name?.endsWith('_AD') || raw.chessRole?.includes('物理')) {
        displayName = `${raw.displayName}·物`;
      } else if (raw.hero_EN_name?.endsWith('_AP') || raw.chessRole?.includes('魔法')) {
        displayName = `${raw.displayName}·法`;
      }
    }

    const traits = [raw.races, raw.jobs]
      .filter(Boolean)
      .join(',')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const profile = inferSkillProfile(raw, baseAD, baseHP);

    return {
      id: `s18_${raw.chessId}`,
      chessId: String(raw.chessId),
      name: displayName,
      title: traits.join(' · ') || raw.chessRole || 'S18 英雄',
      traits,
      role: raw.chessRole || '综合',
      isTank: profile.isTank,
      cost,
      avatarUrl: raw.originalImage,
      archetype: profile.archetype,
      archetypeLabel: raw.chessRole || '综合',
      popularBuildIds: profile.popularBuildIds,
      baseAD,
      baseHP,
      baseArmor,
      baseMR,
      baseAS,
      startMana,
      maxMana,
      skillName: raw.skillName || '主动技能',
      skillDesc: cleanSkillDesc(raw.skillIntroduce),
      skillDamageType: profile.skillDamageType,
      skillBaseDamage: profile.skillBaseDamage,
      skillADRatio: profile.skillADRatio,
      tankSkillShield: profile.tankSkillShield,
      tankSkillHeal: profile.tankSkillHeal,
      tankSkillHpRatio: profile.tankSkillHpRatio,
      defaultSkillTargets: profile.defaultSkillTargets,
      castTime: profile.castTime,
      manaLock: profile.manaLock,
      ...(profile.skillBuff ? { skillBuff: profile.skillBuff } : {}),
    };
  });

  /**
   * 收口多形态英雄（如 S18 5 费大元素使拉克丝的 9 个羁绊变体）：
   * 首页图鉴只保留 1 张本体卡片，所有元素变体挂载到 variants 中并在详情页切换 + 真算数值差异！
   */
  const inferVariantProfile = (variantLabel, baseHero, variantHero) => {
    const baseDmg = baseHero.skillBaseDamage;
    const scaleDmg = (mult) => baseDmg.map((v) => Math.round(v * mult));

    if (variantLabel.includes('魔女')) {
      return {
        effectSummary: '激光命中永久削减 30% 双抗（自带穿透，可省法穿棒格子！）',
        innateEffects: { innateMRShred: 0.3, innateArmorSunder: 0.3 },
      };
    }
    if (variantLabel.includes('月蚀')) {
      return {
        effectSummary: '激光命中施加易损，全期附带 +18% 独立伤害增幅',
        innateEffects: { bonusDmgAmp: 0.18 },
      };
    }
    if (variantLabel.includes('灵魂莲华')) {
      return {
        effectSummary: '对首个命中目标爆发强化，技能基础伤害 +22%',
        skillBaseDamage: scaleDmg(1.22),
      };
    }
    if (variantLabel.includes('日蚀')) {
      return {
        effectSummary: '自带额外技能伤害与三星放大（+10% 技能基伤 / +15% 增伤）',
        skillBaseDamage: scaleDmg(1.1),
        innateEffects: { bonusDmgAmp: 0.15 },
      };
    }
    if (variantLabel.includes('地狱火')) {
      return {
        effectSummary: '参与击杀回蓝，按实战期望折算每次施法返还 +15 法力（高频连发）',
        innateEffects: { castManaRefund: 15 },
      };
    }
    if (variantLabel.includes('野兽')) {
      return {
        effectSummary: '施放技能后获得 5 秒 +45% 攻速，普攻回蓝循环大幅提速',
        skillBuff: { bonusAS: 0.45, duration: 5.0 },
      };
    }
    if (variantLabel.includes('花仙子')) {
      return {
        effectSummary: '按技能伤害高额治疗血量最低友军（自带 25% 续航奶前排）',
        innateEffects: { innateOmnivamp: 0.25 },
      };
    }
    if (variantLabel.includes('永恒之森')) {
      return {
        effectSummary: '每次施法为全队永久增加最大生命值（团队坦度增益）',
        innateEffects: { hpPerCast: 120 },
      };
    }
    if (variantLabel.includes('黑荆棘')) {
      return {
        effectSummary: '激光命中附带群体眩晕控制（偏向强控功能型，伤害面板同默认）',
      };
    }
    return {
      effectSummary: variantHero.skillDesc.slice(0, 48),
    };
  };

  const baseByName = new Map(rawHeroes.map((h) => [h.name, h]));
  const variantGroups = new Map();
  const foldedVariantIds = new Set();

  for (const h of rawHeroes) {
    const m = h.name.match(/^(.+?)\s*\((.+?)\)$/);
    if (m) {
      const baseName = m[1].trim();
      const variantLabel = m[2].trim();
      const baseHero = baseByName.get(baseName);
      if (baseHero) {
        foldedVariantIds.add(h.id);
        if (!variantGroups.has(baseHero.id)) variantGroups.set(baseHero.id, []);
        const vp = inferVariantProfile(variantLabel, baseHero, h);
        variantGroups.get(baseHero.id).push({
          id: h.id,
          label: variantLabel,
          fullName: h.name,
          traits: h.traits,
          avatarUrl: h.avatarUrl,
          skillDesc: h.skillDesc,
          effectSummary: vp.effectSummary,
          ...(vp.skillBaseDamage ? { skillBaseDamage: vp.skillBaseDamage } : {}),
          ...(vp.skillBuff ? { skillBuff: vp.skillBuff } : {}),
          ...(vp.innateEffects ? { innateEffects: vp.innateEffects } : {}),
        });
      }
    }
  }

  const heroes = rawHeroes
    .filter((h) => !foldedVariantIds.has(h.id))
    .map((h) => {
      const subVariants = variantGroups.get(h.id);
      if (!subVariants || subVariants.length === 0) return h;
      const defaultVariant = {
        id: `${h.id}_base`,
        label: '默认',
        fullName: h.name,
        traits: h.traits,
        avatarUrl: h.avatarUrl,
        skillDesc: h.skillDesc,
        effectSummary: '大元素使基础形态：施放激光并为同羁绊友军提供法力',
      };
      return {
        ...h,
        variants: [defaultVariant, ...subVariants],
      };
    });

  // 匹配核心普通成装 + 光明装(type=3) + 奥恩神器(type=6/7) 官方高清图标
  const equipIconByTypeAndName = new Map();
  const equipIconByName = new Map();
  for (const e of equipJson.data) {
    if (!e.name || !e.imagePath) continue;
    const t = String(e.type ?? '');
    if (['2', '3', '6', '7'].includes(t)) {
      equipIconByTypeAndName.set(`${t}:${e.name}`, e.imagePath);
      if (!equipIconByName.has(e.name)) {
        equipIconByName.set(e.name, e.imagePath);
      }
    }
  }

  const pickIcon = (type, ...names) => {
    for (const name of names) {
      const hit = equipIconByTypeAndName.get(`${type}:${name}`);
      if (hit) return hit;
    }
    for (const name of names) {
      const hit = equipIconByName.get(name);
      if (hit) return hit;
    }
    return '';
  };

  const equipIconMap = {
    // ---- 普通输出装 ----
    guinsoo: pickIcon('2', '鬼索的狂暴之刃'),
    infinity_edge: pickIcon('2', '无尽之刃'),
    last_whisper: pickIcon('2', '最后的轻语'),
    giant_slayer: pickIcon('2', '巨人杀手'),
    guardbreaker: pickIcon('2', '强袭者的链枷', '破防者'),
    deathblade: pickIcon('2', '死亡之刃', '锐利之刃'),
    red_buff: pickIcon('2', '红霸符'),
    shojin: pickIcon('2', '朔极之矛'),
    blue_buff: pickIcon('2', '蓝霸符'),
    jeweled_gauntlet: pickIcon('2', '珠光护手'),
    rabadon: pickIcon('2', '灭世者的死亡之帽'),
    archangel: pickIcon('2', '大天使之杖'),
    nashor: pickIcon('2', '纳什之牙'),
    statikk: pickIcon('2', '虚空之杖', '斯塔缇克电刃'),
    gunblade: pickIcon('2', '海克斯科技枪刃'),
    hoj: pickIcon('2', '正义之手'),
    kraken_fury: pickIcon('2', '海妖之怒'),
    bloodthirster: pickIcon('2', '饮血剑'),
    titans_resolve: pickIcon('2', '泰坦的坚决'),
    morellonomicon: pickIcon('2', '莫雷洛秘典'),
    quicksilver: pickIcon('2', '水银'),
    steraks: pickIcon('2', '斯特拉克的挑战护手'),
    edge_of_night: pickIcon('2', '夜之锋刃'),

    // ---- 普通坦克肉装 ----
    warmogs: pickIcon('2', '狂徒铠甲'),
    gargoyle: pickIcon('2', '石像鬼石板甲'),
    bramble: pickIcon('2', '棘刺背心'),
    dragon_claw: pickIcon('2', '巨龙之爪'),
    steadfast: pickIcon('2', '坚定之心'),
    spirit_visage: pickIcon('2', '振奋盔甲'),
    crownguard: pickIcon('2', '冕卫'),
    protectors_vow: pickIcon('2', '圣盾使的誓约'),
    adaptive_helm: pickIcon('2', '适应性头盔'),
    sunfire: pickIcon('2', '日炎斗篷'),
    evenshroud: pickIcon('2', '薄暮法袍'),
    ionic_spark: pickIcon('2', '离子火花'),

    // ---- 光明输出装 (Type 3) ----
    rad_guinsoo: pickIcon('3', '光明版鬼索的狂暴之刃'),
    rad_infinity_edge: pickIcon('3', '光明版无尽之刃'),
    rad_last_whisper: pickIcon('3', '光明版最后的轻语'),
    rad_giant_slayer: pickIcon('3', '光明版巨人杀手'),
    rad_guardbreaker: pickIcon('3', '光明版强袭者的链枷'),
    rad_deathblade: pickIcon('3', '光明版死亡之刃'),
    rad_red_buff: pickIcon('3', '光明版红霸符'),
    rad_shojin: pickIcon('3', '光明版朔极之矛'),
    rad_blue_buff: pickIcon('3', '光明版蓝霸符'),
    rad_jeweled_gauntlet: pickIcon('3', '光明版珠光护手'),
    rad_rabadon: pickIcon('3', '光明版灭世者的死亡之帽'),
    rad_archangel: pickIcon('3', '光明版大天使之杖'),
    rad_nashor: pickIcon('3', '光明版纳什之牙'),
    rad_statikk: pickIcon('3', '光明版虚空之杖'),
    rad_gunblade: pickIcon('3', '光明版海克斯科技枪刃'),
    rad_hoj: pickIcon('3', '光明版正义之手'),
    rad_kraken_fury: pickIcon('3', '光明版海妖之怒'),
    rad_bloodthirster: pickIcon('3', '光明版饮血剑'),
    rad_titans_resolve: pickIcon('3', '光明版泰坦的坚决'),
    rad_morellonomicon: pickIcon('3', '光明版莫雷洛秘典'),
    rad_quicksilver: pickIcon('3', '光明版水银'),

    // ---- 光明坦克肉装 (Type 3) ----
    rad_warmogs: pickIcon('3', '光明版狂徒铠甲'),
    rad_gargoyle: pickIcon('3', '光明版石像鬼石板甲'),
    rad_bramble: pickIcon('3', '光明版棘刺背心'),
    rad_dragon_claw: pickIcon('3', '光明版巨龙之爪'),
    rad_steadfast: pickIcon('3', '光明版坚定之心'),
    rad_spirit_visage: pickIcon('3', '光明版振奋盔甲'),
    rad_crownguard: pickIcon('3', '光明版冕卫'),
    rad_protectors_vow: pickIcon('3', '光明版圣盾使的誓约'),
    rad_adaptive_helm: pickIcon('3', '光明版适应性头盔'),
    rad_sunfire: pickIcon('3', '光明版日炎斗篷'),
    rad_evenshroud: pickIcon('3', '光明版薄暮法袍'),
    rad_ionic_spark: pickIcon('3', '光明版离子火花'),
    rad_steraks: pickIcon('3', '光明版斯特拉克的挑战护手'),

    // ---- 奥恩神器 (Type 6 & 7) ----
    art_manazane: pickIcon('6', '魔蕴'),
    art_dawncore: pickIcon('6', '黎明核心'),
    art_blighting_jewel: pickIcon('6', '枯萎珠宝'),
    art_fishbones: pickIcon('6', '鱼骨头'),
    art_rfc: pickIcon('6', '疾射火炮'),
    art_mittens: pickIcon('6', '连指手套'),
    art_flickerblade: pickIcon('6', '烁刃'),
    art_collector: pickIcon('6', '金币收集者'),
    art_trinity: pickIcon('6', '三相之力'),
    art_lich_bane: pickIcon('6', '巫妖之祸'),
    art_ludens: pickIcon('6', '卢登的激荡'),
    art_statikk_shiv: pickIcon('6', '斯塔缇克电刃'),
    art_wits_end: pickIcon('6', '智慧末刃'),
    art_titanic_hydra: pickIcon('6', '巨型九头蛇'),
    art_fireaxe: pickIcon('6', '恶火小斧'),
    art_silvermere: pickIcon('6', '密银黎明'),
    art_gamblers_blade: pickIcon('7', '投机者之刃'),
    art_seekers: pickIcon('6', '探索者的护臂'),
    art_ascension: pickIcon('6', '飞升护符'),
    art_deaths_defiance: pickIcon('6', '死亡之蔑'),
    art_zhonyas: pickIcon('6', '中娅悖论'),
    art_moguls_mail: pickIcon('6', '大亨之铠'),
    art_hullcrusher: pickIcon('6', '碎舰者'),
    art_forbidden_idol: pickIcon('6', '禁忌雕像'),
    art_lightshield: pickIcon('6', '光盾徽章'),
    art_unending_despair: pickIcon('6', '顽强不屈'),
    art_dawn_shield: pickIcon('6', '黎明圣盾'),
    art_dusk_shield: pickIcon('6', '黄昏圣盾'),
    art_void_gauntlet: pickIcon('6', '虚空护手'),
    art_horizon_focus: pickIcon('6', '视界专注'),
  };

  const outMeta = {
    season: chessJson.season || '2026.S18',
    version: chessJson.version || '16.22',
    updatedAt: chessJson.time || new Date().toISOString(),
    totalHeroes: heroes.length,
    equipIconMap,
    heroes,
  };

  const outPath = path.join(ROOT, 'src', 'data', 's18Data.json');
  await fs.writeFile(outPath, JSON.stringify(outMeta, null, 2), 'utf8');
  console.log(`同步完成！版本 ${outMeta.season} (${outMeta.version})，共写入 ${heroes.length} 位英雄至 ${outPath}`);
  console.log('装备图标命中数:', Object.values(equipIconMap).filter(Boolean).length, '/', Object.keys(equipIconMap).length);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
