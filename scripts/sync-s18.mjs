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

  const heroes = playable.map((raw) => {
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

  // 匹配核心输出装 + 12 件核心肉装官方图标
  const equipIconByName = new Map();
  for (const e of equipJson.data) {
    if (e.type === '2' && e.name && e.imagePath) {
      equipIconByName.set(e.name, e.imagePath);
    }
  }

  const equipIconMap = {
    // 输出装
    guinsoo: equipIconByName.get('鬼索的狂暴之刃') || '',
    infinity_edge: equipIconByName.get('无尽之刃') || '',
    last_whisper: equipIconByName.get('最后的轻语') || '',
    giant_slayer: equipIconByName.get('巨人杀手') || '',
    guardbreaker: equipIconByName.get('强袭者的链枷') || equipIconByName.get('破防者') || '',
    deathblade: equipIconByName.get('死亡之刃') || equipIconByName.get('锐利之刃') || '',
    red_buff: equipIconByName.get('红霸符') || '',
    shojin: equipIconByName.get('朔极之矛') || '',
    blue_buff: equipIconByName.get('蓝霸符') || '',
    jeweled_gauntlet: equipIconByName.get('珠光护手') || '',
    rabadon: equipIconByName.get('灭世者的死亡之帽') || '',
    archangel: equipIconByName.get('大天使之杖') || '',
    nashor: equipIconByName.get('纳什之牙') || '',
    statikk: equipIconByName.get('虚空之杖') || equipIconByName.get('斯塔缇克电刃') || '',
    gunblade: equipIconByName.get('海克斯科技枪刃') || '',
    hoj: equipIconByName.get('正义之手') || '',
    // 坦克肉装 / 前排功能装
    warmogs: equipIconByName.get('狂徒铠甲') || '',
    gargoyle: equipIconByName.get('石像鬼石板甲') || '',
    bramble: equipIconByName.get('棘刺背心') || '',
    dragon_claw: equipIconByName.get('巨龙之爪') || '',
    steadfast: equipIconByName.get('坚定之心') || '',
    spirit_visage: equipIconByName.get('振奋盔甲') || '',
    crownguard: equipIconByName.get('冕卫') || '',
    protectors_vow: equipIconByName.get('圣盾使的誓约') || '',
    adaptive_helm: equipIconByName.get('适应性头盔') || '',
    sunfire: equipIconByName.get('日炎斗篷') || '',
    evenshroud: equipIconByName.get('薄暮法袍') || '',
    ionic_spark: equipIconByName.get('离子火花') || '',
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
