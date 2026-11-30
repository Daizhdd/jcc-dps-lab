import type {
  BuildDiagnosis,
  HeroDefinition,
  ItemPoolMode,
  MultiplierDimension,
  StarLevel,
  TimelinePoint,
} from './types.ts';
import type { TankItemDefinition } from '../data/tankItems.ts';

const TICK_DT = 0.05;

export interface TankCombatContext {
  /** 最大模拟时长（秒） */
  duration: number;
  /** 敌方对坦克倾泻的每秒原始总伤害 */
  incomingDPS: number;
  /** 敌方伤害中的物理伤害占比（0~1，如 0.5 = 50%物 + 50%魔） */
  physicalShare: number;
  /** 同时集火该坦克的敌方人数（影响石像鬼板甲叠层） */
  attackersCount: number;
  /** 羁绊注入：额外固定血量 */
  traitHP: number;
  /** 羁绊注入：额外百分比最大生命值 */
  traitHPPercent: number;
  /** 羁绊注入：额外双抗 */
  traitRes: number;
  /** 羁绊注入：额外独立减伤（如重装/护卫/斗士） */
  traitDurability: number;
}

export const DEFAULT_TANK_CONTEXT: TankCombatContext = {
  duration: 20,
  incomingDPS: 1850,
  physicalShare: 0.5,
  attackersCount: 2,
  traitHP: 200,
  traitHPPercent: 0.1,
  traitRes: 20,
  traitDurability: 0.1,
};

export interface TankSimulationResult {
  itemIds: string[];
  /** 累计承受的原始总伤害（核心有效坦度指标 EHP） */
  totalRawDamageAbsorbed: number;
  /** 存活秒数（上限为 duration） */
  survivalSeconds: number;
  /** 8秒时剩余有效血量（生命+护盾） */
  remainingAt8s: number;
  /** 总计获得的护盾 + 治疗量 */
  totalShieldAndHeal: number;
  /** 施放技能次数 */
  castCount: number;
  /** 兼容 DpsChart 的曲线点：cumulativeDamage = 累计吸收原始伤，dps = 实时剩余有效血量(血+盾) */
  timeline: TimelinePoint[];
  finalStats: {
    maxHP: number;
    effectiveArmor: number;
    effectiveMR: number;
    durabilityPercent: number;
    ap: number;
  };
}

export interface RankedTankBuild {
  rank: number;
  itemIds: [string, string, string];
  result: TankSimulationResult;
  diffFromTopPercent: number;
  diffFromPopularPercent: number;
  hasUtility: boolean;
}

export interface FeaturedTankBuild {
  slotKey: 'popular' | 'top1' | 'burst' | 'sustain' | 'utility';
  tag: string;
  subtitle: string;
  color: string;
  dashed?: boolean;
  build: RankedTankBuild;
}

function calcMitigation(res: number): number {
  return res >= 0 ? 100 / (100 + res) : 2 - 100 / (100 - res);
}

/**
 * 坦克 0.05 秒步进承伤 & 存活时间轴模拟器
 * 真实模拟：血量乘区 × 双抗减伤 × 独立减伤 × 护盾/回血 × 受击回蓝 + 光明/奥恩神器联动机制
 */
export function simulateTankCombat(
  hero: HeroDefinition,
  star: StarLevel,
  items: TankItemDefinition[],
  ctx: TankCombatContext,
  recordTimeline = true
): TankSimulationResult {
  const starIdx = star - 1;
  const baseHP = hero.baseHP?.[starIdx] ?? [800, 1440, 2592][starIdx];
  const baseArmor = hero.baseArmor ?? 50;
  const baseMR = hero.baseMR ?? 50;

  let flatHP = ctx.traitHP;
  let hpPercent = ctx.traitHPPercent;
  let bonusArmor = ctx.traitRes;
  let bonusMR = ctx.traitRes;
  let bonusAP = 0;
  let startManaBonus = 0;
  let manaPerSec = 0;
  let baseDurability = ctx.traitDurability;
  let physReduction = 0;

  let gargoylePerAttacker = 0;
  let steadfastHigh = 0;
  let steadfastLow = 0;
  let regenMaxHp2s = 0;
  let regenMissing1s = 0;
  let startShieldRatio = 0;
  let crownguardPostAP = 0;
  let lowHpShieldRatio = 0;
  let lowHpBonusRes = 0;
  let lowHpManaGain = 0;
  let hitManaBonusRatio = 0;
  let earlyResAmount = 0;
  let earlyResDuration = 15;

  // 光明/奥恩神器机制
  let sterakThreshold = 0;
  let sterakShieldRatio = 0;
  let mogulMaxStacks = 0;
  let mogulResPerStack = 0;
  let mogulHpPerStack = 0;
  let forbiddenIdolRatio = 0;
  let lightshieldInterval = 0;
  let lightshieldResRatio = 0;
  let hasDawnShield = false;
  let dawnStealArmor = 0;
  let dawnHealArmorRatio = 0;
  let hasDuskShield = false;
  let duskStealMR = 0;
  let zhonyaInvulnDuration = 0;
  let ascensionTime = 0;
  let ascensionHpPercent = 0;

  for (let i = 0; i < items.length; i++) {
    const e = items[i].effects;
    if (e.hp) flatHP += e.hp;
    if (e.hullcrusherSoloHP) flatHP += e.hullcrusherSoloHP;
    if (e.hpPercent) hpPercent += e.hpPercent;
    if (e.armor) bonusArmor += e.armor;
    if (e.mr) bonusMR += e.mr;
    if (e.ap) bonusAP += e.ap;
    if (e.startMana) startManaBonus += e.startMana;
    if (e.manaPerSec) manaPerSec += e.manaPerSec;
    if (e.durability) baseDurability += e.durability;
    if (e.deathsDefianceMitigation) baseDurability += e.deathsDefianceMitigation;
    if (e.physDamageReduction) {
      physReduction = Math.min(0.45, physReduction + e.physDamageReduction);
    }
    if (e.gargoyleResPerAttacker) gargoylePerAttacker += e.gargoyleResPerAttacker;
    if (e.steadfastHighDurability) steadfastHigh += e.steadfastHighDurability;
    if (e.steadfastLowDurability) steadfastLow += e.steadfastLowDurability;
    if (e.regenMaxHpPer2s) regenMaxHp2s += e.regenMaxHpPer2s;
    if (e.regenMissingHpPer1s) regenMissing1s += e.regenMissingHpPer1s;
    if (e.startShieldMaxHpRatio) startShieldRatio += e.startShieldMaxHpRatio;
    if (e.crownguardPostAP) crownguardPostAP += e.crownguardPostAP;
    if (e.lowHpShieldRatio) lowHpShieldRatio += e.lowHpShieldRatio;
    if (e.lowHpBonusRes) lowHpBonusRes += e.lowHpBonusRes;
    if (e.lowHpManaGain) lowHpManaGain += e.lowHpManaGain;
    if (e.hitManaBonusRatio) hitManaBonusRatio += e.hitManaBonusRatio;
    if (e.early15sBonusRes) {
      earlyResAmount += e.early15sBonusRes;
      earlyResDuration = Math.max(earlyResDuration, e.earlyResDuration ?? 15);
    }

    if (e.sterakShieldRatio) {
      sterakThreshold = Math.max(sterakThreshold, e.sterakThreshold ?? 0.6);
      sterakShieldRatio += e.sterakShieldRatio;
    }
    if (e.mogulMaxStacks) {
      mogulMaxStacks += e.mogulMaxStacks;
      mogulResPerStack = Math.max(mogulResPerStack, e.mogulResPerStack ?? 1);
      mogulHpPerStack = Math.max(mogulHpPerStack, e.mogulHpPerStack ?? 10);
    }
    if (e.forbiddenIdolShieldToHp) {
      forbiddenIdolRatio = Math.min(0.8, forbiddenIdolRatio + e.forbiddenIdolShieldToHp);
    }
    if (e.lightshieldInterval && e.lightshieldResRatio) {
      lightshieldInterval = e.lightshieldInterval;
      lightshieldResRatio += e.lightshieldResRatio;
    }
    if (e.dawnShieldInterval) {
      hasDawnShield = true;
      dawnStealArmor += e.dawnShieldStealArmor ?? 3;
      dawnHealArmorRatio += e.dawnShieldHealArmorRatio ?? 1.5;
    }
    if (e.duskShieldInterval) {
      hasDuskShield = true;
      duskStealMR += e.duskShieldStealMR ?? 3;
    }
    if (e.zhonyaInvulnDuration) {
      zhonyaInvulnDuration = Math.max(zhonyaInvulnDuration, e.zhonyaInvulnDuration);
    }
    if (e.ascensionTime && e.ascensionHpPercent) {
      ascensionTime = ascensionTime > 0 ? Math.min(ascensionTime, e.ascensionTime) : e.ascensionTime;
      ascensionHpPercent += e.ascensionHpPercent;
    }
  }

  // 黎明圣盾 + 黄昏圣盾双圣盾联动：触发间隔从 3 秒缩短至 1 秒！
  const aegisInterval = hasDawnShield && hasDuskShield ? 1.0 : 3.0;

  let maxHP = Math.round((baseHP + flatHP) * (1 + hpPercent));
  const gargoyleRes = gargoylePerAttacker * Math.max(1, ctx.attackersCount);

  let hp = maxHP;
  let shield = 0;
  /** 冕卫开局护盾剩余量（遵循最早到期护盾优先承伤，第 8 秒未消耗完部分强制失效清除） */
  let startShieldRemaining = 0;
  let totalShieldAndHeal = 0;

  const grantShield = (amount: number, isStartShield = false) => {
    if (amount <= 0) return;
    if (forbiddenIdolRatio > 0) {
      const convertedHp = amount * forbiddenIdolRatio;
      const remainShield = amount - convertedHp;
      maxHP += convertedHp;
      hp += convertedHp;
      shield += remainShield;
      if (isStartShield) startShieldRemaining += remainShield;
      totalShieldAndHeal += amount;
    } else {
      shield += amount;
      if (isStartShield) startShieldRemaining += amount;
      totalShieldAndHeal += amount;
    }
  };

  if (startShieldRatio > 0) {
    grantShield(Math.round(maxHP * startShieldRatio), true);
  }

  const startShieldExpiresAt = startShieldRatio > 0 ? 8.0 : 0;
  let crownguardTriggered = false;
  let vowTriggered = false;
  let sterakTriggered = false;
  let zhonyaTriggered = false;
  let zhonyaRemaining = 0;
  let ascensionTriggered = false;

  let mogulStacks = 0;
  let nextMogulTick = 0.4;
  const mogulTickInterval = Math.max(0.18, 0.7 / Math.max(1, ctx.attackersCount));

  let stolenArmor = 0;
  let stolenMR = 0;
  let nextAegisTick = aegisInterval;
  let nextLightshieldTick = lightshieldInterval > 0 ? lightshieldInterval : 999;

  let mana = Math.min(hero.maxMana, hero.startMana + startManaBonus);
  let attackCooldown = TICK_DT;
  let manaLockRemaining = 0;
  let next2sTick = 2.0;
  let next1sTick = 1.0;

  let totalRawAbsorbed = 0;
  let survivalSeconds = ctx.duration;
  let remainingAt8s = 0;
  let castCount = 0;
  let alive = true;

  const timeline: TimelinePoint[] = [];
  if (recordTimeline) {
    timeline.push({
      time: 0,
      cumulativeDamage: 0,
      dps: Math.round(hp + shield),
      currentAS: hero.baseAS,
      currentAP: 100 + bonusAP,
    });
  }

  const totalSteps = Math.round(ctx.duration / TICK_DT);
  const physShare = Math.min(1, Math.max(0, ctx.physicalShare));
  const magicShare = 1 - physShare;

  const baseShieldSkill = hero.tankSkillShield?.[starIdx] ?? [240, 340, 620][starIdx];
  const baseHealSkill = hero.tankSkillHeal?.[starIdx] ?? 0;
  const hpSkillRatio = hero.tankSkillHpRatio ?? 0.08;

  for (let step = 1; step <= totalSteps; step++) {
    const t = step * TICK_DT;

    if (alive) {
      if (zhonyaRemaining > 1e-6) {
        attackCooldown = Math.max(0, attackCooldown - TICK_DT);
      } else {
        attackCooldown -= TICK_DT;
      }
      if (manaLockRemaining > 0) manaLockRemaining = Math.max(0, manaLockRemaining - TICK_DT);

      if (manaPerSec > 0 && manaLockRemaining <= 1e-6) {
        mana = Math.min(hero.maxMana, mana + manaPerSec * TICK_DT);
      }

      // 冕卫 8 秒护盾到期：精准扣掉未消耗完的开局护盾，同时触发到期法强加成
      if (startShieldExpiresAt > 0 && t + 1e-6 >= startShieldExpiresAt && !crownguardTriggered) {
        crownguardTriggered = true;
        if (startShieldRemaining > 0) {
          const expired = Math.min(shield, startShieldRemaining);
          shield = Math.max(0, shield - expired);
          totalShieldAndHeal = Math.max(0, totalShieldAndHeal - expired);
          startShieldRemaining = 0;
        }
        bonusAP += crownguardPostAP;
      }

      // 飞升护符 22 秒生命值翻倍
      if (ascensionTime > 0 && !ascensionTriggered && t + 1e-6 >= ascensionTime) {
        ascensionTriggered = true;
        const hpGain = Math.round(maxHP * ascensionHpPercent);
        maxHP += hpGain;
        hp += hpGain;
        totalShieldAndHeal += hpGain;
      }

      // 动态双抗
      const activeEarlyRes = t <= earlyResDuration ? earlyResAmount : 0;
      const activeVowRes = vowTriggered ? lowHpBonusRes : 0;
      const mogulRes = mogulStacks * mogulResPerStack;
      const effArmor =
        baseArmor + bonusArmor + gargoyleRes + activeEarlyRes + activeVowRes + mogulRes + stolenArmor;
      const effMR =
        baseMR + bonusMR + gargoyleRes + activeEarlyRes + activeVowRes + mogulRes + stolenMR;

      // 独立减伤乘区（坚定之心按 50% 血量切换）
      const steadfastActive = hp > maxHP * 0.5 ? steadfastHigh : steadfastLow;
      const totalDurability = Math.min(0.65, baseDurability + steadfastActive);

      // 每 1 秒振奋回复已损生命
      if (regenMissing1s > 0 && t + 1e-6 >= next1sTick) {
        const healAmt = (maxHP - hp) * regenMissing1s;
        if (healAmt > 0) {
          hp = Math.min(maxHP, hp + healAmt);
          totalShieldAndHeal += healAmt;
        }
        next1sTick += 1.0;
      }

      // 每 2 秒龙牙回复最大生命
      if (regenMaxHp2s > 0 && t + 1e-6 >= next2sTick) {
        const healAmt = maxHP * regenMaxHp2s;
        const actualHeal = Math.min(maxHP - hp, healAmt);
        hp += actualHeal;
        totalShieldAndHeal += actualHeal;
        next2sTick += 2.0;
      }

      // 光盾徽章：每 3 秒提供 70% 双抗总和护盾
      if (lightshieldInterval > 0 && t + 1e-6 >= nextLightshieldTick) {
        grantShield((effArmor + effMR) * lightshieldResRatio);
        nextLightshieldTick += lightshieldInterval;
      }

      // 黎明圣盾 & 黄昏圣盾定时偷抗与护甲回血
      if ((hasDawnShield || hasDuskShield) && t + 1e-6 >= nextAegisTick) {
        if (hasDawnShield) {
          stolenArmor += dawnStealArmor;
          const healAmt = (effArmor + dawnStealArmor) * dawnHealArmorRatio;
          const actualHeal = Math.min(maxHP - hp, healAmt);
          hp += actualHeal;
          totalShieldAndHeal += actualHeal;
        }
        if (hasDuskShield) {
          stolenMR += duskStealMR;
        }
        nextAegisTick += aegisInterval;
      }

      // 坦克满蓝施放技能（开盾 / 回血，金身期间跳过施法）
      if (zhonyaRemaining <= 1e-6) {
        if (mana >= hero.maxMana && manaLockRemaining <= 1e-6) {
          castCount += 1;
          mana = Math.min(hero.maxMana, hero.innateEffects?.castManaRefund ?? 0);
          manaLockRemaining = Math.max(0.8, hero.manaLock);
          const apMult = (100 + bonusAP) / 100;

          if (hero.innateEffects?.hpPerCast) {
            const hpBoost = hero.innateEffects.hpPerCast;
            maxHP += hpBoost;
            hp += hpBoost;
            totalShieldAndHeal += hpBoost;
          }

          if (baseShieldSkill > 0) {
            grantShield(baseShieldSkill * apMult + maxHP * hpSkillRatio);
          }
          if (baseHealSkill > 0) {
            const gainedHeal = baseHealSkill * apMult + maxHP * hpSkillRatio;
            const actualHeal = Math.min(maxHP - hp, gainedHeal);
            hp += actualHeal;
            totalShieldAndHeal += actualHeal;
          }
        } else if (attackCooldown <= 1e-6) {
          attackCooldown = Math.max(-TICK_DT, attackCooldown) + 1 / hero.baseAS;
          if (manaLockRemaining <= 1e-6) {
            mana = Math.min(hero.maxMana, mana + 10);
          }
        }
      }

      // 本帧承受伤害计算（模拟敌方主C羊刀/大天使升温：每秒火力递增 3.5%）
      const rampMultiplier = 1 + 0.035 * t;
      const rawStepDamage = ctx.incomingDPS * rampMultiplier * TICK_DT;

      if (zhonyaRemaining > 0) {
        // 中娅金身无敌：免疫本帧伤害并拖延敌方转火节奏
        zhonyaRemaining = Math.max(0, zhonyaRemaining - TICK_DT);
        totalRawAbsorbed += rawStepDamage * 0.45;
      } else {
        // 大亨之铠受击叠层
        if (mogulMaxStacks > 0 && mogulStacks < mogulMaxStacks && t + 1e-6 >= nextMogulTick) {
          mogulStacks += 1;
          maxHP += mogulHpPerStack;
          hp += mogulHpPerStack;
          totalShieldAndHeal += mogulHpPerStack;
          nextMogulTick += mogulTickInterval;
        }

        const physPost =
          rawStepDamage * physShare * calcMitigation(effArmor) * (1 - physReduction);
        const magicPost = rawStepDamage * magicShare * calcMitigation(effMR);
        const postMitDamage = (physPost + magicPost) * (1 - totalDurability);

        // 挨打回蓝
        if (manaLockRemaining <= 1e-6) {
          const hitMana =
            (rawStepDamage * 0.012 + postMitDamage * 0.015) * (1 + hitManaBonusRatio);
          mana = Math.min(hero.maxMana, mana + hitMana);
        }

        // 先扣护盾再扣血（优先扣除最早到期的冕卫开局护盾；破盾瞬间即刻触发法强加成）
        let remDmg = postMitDamage;
        if (shield > 0) {
          const absorbed = Math.min(shield, remDmg);
          shield -= absorbed;
          if (startShieldRemaining > 0) {
            startShieldRemaining = Math.max(0, startShieldRemaining - absorbed);
            if (startShieldRemaining <= 1e-6 && !crownguardTriggered) {
              startShieldRemaining = 0;
              crownguardTriggered = true;
              bonusAP += crownguardPostAP;
            }
          }
          remDmg -= absorbed;
        }

        if (remDmg >= hp) {
          const surviveRatio =
            postMitDamage > 0
              ? Math.min(1, (hp + (postMitDamage - remDmg)) / postMitDamage)
              : 0;
          totalRawAbsorbed += rawStepDamage * surviveRatio;
          hp = 0;
          shield = 0;
          startShieldRemaining = 0;
          alive = false;
          survivalSeconds = +(t - TICK_DT * (1 - surviveRatio)).toFixed(2);
        } else {
          hp -= remDmg;
          totalRawAbsorbed += rawStepDamage;

          // 血手 60% 血量保命护盾
          if (!sterakTriggered && sterakShieldRatio > 0 && hp <= maxHP * sterakThreshold) {
            sterakTriggered = true;
            grantShield(maxHP * sterakShieldRatio);
          }

          // 冰甲 40% 血量保命护盾 + 双抗 + 回蓝
          if (!vowTriggered && lowHpShieldRatio > 0 && hp <= maxHP * 0.4) {
            vowTriggered = true;
            grantShield(maxHP * lowHpShieldRatio);
            if (lowHpManaGain > 0) {
              mana = Math.min(hero.maxMana, mana + lowHpManaGain);
            }
          }

          // 中娅悖论 40% 血量触发 3 秒金身
          if (!zhonyaTriggered && zhonyaInvulnDuration > 0 && hp <= maxHP * 0.4) {
            zhonyaTriggered = true;
            zhonyaRemaining = zhonyaInvulnDuration;
          }
        }
      }
    }

    if (step === 160) {
      remainingAt8s = Math.round(hp + shield);
    }

    if (recordTimeline && step % 10 === 0) {
      timeline.push({
        time: +t.toFixed(1),
        cumulativeDamage: Math.round(totalRawAbsorbed),
        dps: Math.round(hp + shield),
        currentAS: hero.baseAS,
        currentAP: Math.round(100 + bonusAP),
      });
    }
  }

  // 如果全程没倒下，把剩余有效血量折算进“理论总承伤 EHP”
  const mogulRes = mogulStacks * mogulResPerStack;
  const endArmor =
    baseArmor + bonusArmor + gargoyleRes + (vowTriggered ? lowHpBonusRes : 0) + mogulRes + stolenArmor;
  const endMR =
    baseMR + bonusMR + gargoyleRes + (vowTriggered ? lowHpBonusRes : 0) + mogulRes + stolenMR;
  const endDur = Math.min(
    0.65,
    baseDurability + (hp > maxHP * 0.5 ? steadfastHigh : steadfastLow)
  );
  const avgMit =
    (physShare * calcMitigation(endArmor) * (1 - physReduction) +
      magicShare * calcMitigation(endMR)) *
    (1 - endDur);
  const leftoverEHP = alive && avgMit > 0 ? (hp + shield) / avgMit : 0;

  return {
    itemIds: items.map((i) => i.id),
    totalRawDamageAbsorbed: Math.round(totalRawAbsorbed + leftoverEHP),
    survivalSeconds,
    remainingAt8s,
    totalShieldAndHeal: Math.round(totalShieldAndHeal),
    castCount,
    timeline,
    finalStats: {
      maxHP: Math.round(maxHP),
      effectiveArmor: Math.round(endArmor),
      effectiveMR: Math.round(endMR),
      durabilityPercent: +(endDur * 100).toFixed(1),
      ap: Math.round(100 + bonusAP),
    },
  };
}

function comboKey(ids: string[]): string {
  return [...ids].sort().join('|');
}

function resolveTankQuotas(
  poolMode: ItemPoolMode,
  unlimitedSpecial: boolean,
  lockedItems: TankItemDefinition[]
): { maxRadiant: number; maxArtifact: number } {
  let lockedRad = 0;
  let lockedArt = 0;
  for (const it of lockedItems) {
    if (it.tier === 'radiant') lockedRad++;
    else if (it.tier === 'artifact') lockedArt++;
  }

  if (unlimitedSpecial) {
    return {
      maxRadiant: poolMode === 'radiant' || poolMode === 'all' ? 3 : lockedRad,
      maxArtifact: poolMode === 'artifact' || poolMode === 'all' ? 3 : lockedArt,
    };
  }

  const baseRad = poolMode === 'radiant' || poolMode === 'all' ? 1 : 0;
  const baseArt = poolMode === 'artifact' || poolMode === 'all' ? 1 : 0;
  return {
    maxRadiant: Math.max(baseRad, lockedRad),
    maxArtifact: Math.max(baseArt, lockedArt),
  };
}

function isValidTankCombo(
  combo: TankItemDefinition[],
  allowDuplicateNonUnique: boolean,
  maxRadiant = 3,
  maxArtifact = 3
): boolean {
  let radCount = 0;
  let artCount = 0;
  const len = combo.length;

  for (let i = 0; i < len; i++) {
    const item = combo[i];
    if (item.tier === 'radiant') {
      radCount++;
      if (radCount > maxRadiant) return false;
    } else if (item.tier === 'artifact') {
      artCount++;
      if (artCount > maxArtifact) return false;
    }

    const famI = item.unique ? (item.baseItemId ?? item.id) : '';
    for (let j = i + 1; j < len; j++) {
      const other = combo[j];
      if (item.id === other.id && (item.unique || !allowDuplicateNonUnique)) {
        return false;
      }
      if (item.unique && other.unique && famI === (other.baseItemId ?? other.id)) {
        return false;
      }
    }
  }
  return true;
}

export function isTankBuildAllowedByOptions(
  combo: TankItemDefinition[],
  allTankItems: TankItemDefinition[],
  options: {
    lockedItemIds: string[];
    requireUtility: boolean;
    allowDuplicateNonUnique: boolean;
    poolMode?: ItemPoolMode;
    unlimitedSpecial?: boolean;
  }
): boolean {
  if (combo.length !== 3) return false;
  const itemMap = new Map(allTankItems.map((i) => [i.id, i]));
  const lockedItems = options.lockedItemIds
    .slice(0, 3)
    .map((id) => itemMap.get(id))
    .filter((i): i is TankItemDefinition => Boolean(i));

  const remaining = [...combo];
  for (const req of lockedItems) {
    const idx = remaining.findIndex((x) => x.id === req.id);
    if (idx < 0) return false;
    remaining.splice(idx, 1);
  }

  if (options.requireUtility && !combo.some((i) => i.isUtility)) return false;

  const poolMode: ItemPoolMode = options.poolMode ?? 'standard';
  const { maxRadiant, maxArtifact } = resolveTankQuotas(
    poolMode,
    Boolean(options.unlimitedSpecial),
    lockedItems
  );
  return isValidTankCombo(combo, options.allowDuplicateNonUnique, maxRadiant, maxArtifact);
}

export function rankAllTankBuilds(
  hero: HeroDefinition,
  star: StarLevel,
  allTankItems: TankItemDefinition[],
  ctx: TankCombatContext,
  options: {
    lockedItemIds: string[];
    requireUtility: boolean;
    allowDuplicateNonUnique: boolean;
    poolMode?: ItemPoolMode;
    unlimitedSpecial?: boolean;
    topN?: number;
  }
): {
  topBuilds: RankedTankBuild[];
  popularBuild: RankedTankBuild;
  featuredBuilds: FeaturedTankBuild[];
  totalEvaluated: number;
  elapsedMs: number;
} {
  const t0 = performance.now();
  const itemMap = new Map(allTankItems.map((i) => [i.id, i]));
  const poolMode: ItemPoolMode = options.poolMode ?? 'standard';
  const unlimitedSpecial = Boolean(options.unlimitedSpecial);

  const defaultPopularIds: [string, string, string] =
    hero.popularBuildIds.every((id) => itemMap.has(id))
      ? hero.popularBuildIds
      : ['warmogs', 'gargoyle', 'dragon_claw'];

  const popularItems = defaultPopularIds
    .map((id) => itemMap.get(id))
    .filter((i): i is TankItemDefinition => Boolean(i));
  const popularSim = simulateTankCombat(hero, star, popularItems, ctx, true);

  const lockedItems = options.lockedItemIds
    .slice(0, 3)
    .map((id) => itemMap.get(id))
    .filter((i): i is TankItemDefinition => Boolean(i));

  const { maxRadiant, maxArtifact } = resolveTankQuotas(
    poolMode,
    unlimitedSpecial,
    lockedItems
  );

  let lockedRad = 0;
  let lockedArt = 0;
  for (const it of lockedItems) {
    if (it.tier === 'radiant') lockedRad++;
    else if (it.tier === 'artifact') lockedArt++;
  }
  const canAddRadiant = lockedRad < maxRadiant;
  const canAddArtifact = lockedArt < maxArtifact;

  const fillableItems = allTankItems.filter((it) => {
    if (it.tier === 'radiant') return canAddRadiant;
    if (it.tier === 'artifact') return canAddArtifact;
    return true;
  });

  const slotsLeft = 3 - lockedItems.length;
  const candidateCombos: [TankItemDefinition, TankItemDefinition, TankItemDefinition][] = [];

  if (slotsLeft === 0) {
    candidateCombos.push([lockedItems[0], lockedItems[1], lockedItems[2]]);
  } else if (slotsLeft === 1) {
    for (let i = 0; i < fillableItems.length; i++) {
      const c: [TankItemDefinition, TankItemDefinition, TankItemDefinition] = [
        lockedItems[0],
        lockedItems[1],
        fillableItems[i],
      ];
      if (isValidTankCombo(c, options.allowDuplicateNonUnique, maxRadiant, maxArtifact)) {
        candidateCombos.push(c);
      }
    }
  } else if (slotsLeft === 2) {
    for (let i = 0; i < fillableItems.length; i++) {
      const a = fillableItems[i];
      const radA = lockedRad + (a.tier === 'radiant' ? 1 : 0);
      const artA = lockedArt + (a.tier === 'artifact' ? 1 : 0);
      if (radA > maxRadiant || artA > maxArtifact) continue;

      for (let j = i; j < fillableItems.length; j++) {
        const b = fillableItems[j];
        if (radA + (b.tier === 'radiant' ? 1 : 0) > maxRadiant) continue;
        if (artA + (b.tier === 'artifact' ? 1 : 0) > maxArtifact) continue;

        const c: [TankItemDefinition, TankItemDefinition, TankItemDefinition] = [
          lockedItems[0],
          a,
          b,
        ];
        if (isValidTankCombo(c, options.allowDuplicateNonUnique, maxRadiant, maxArtifact)) {
          candidateCombos.push(c);
        }
      }
    }
  } else {
    for (let i = 0; i < fillableItems.length; i++) {
      const a = fillableItems[i];
      const radA = a.tier === 'radiant' ? 1 : 0;
      const artA = a.tier === 'artifact' ? 1 : 0;

      for (let j = i; j < fillableItems.length; j++) {
        const b = fillableItems[j];
        const radAB = radA + (b.tier === 'radiant' ? 1 : 0);
        const artAB = artA + (b.tier === 'artifact' ? 1 : 0);
        if (radAB > maxRadiant || artAB > maxArtifact) continue;

        for (let k = j; k < fillableItems.length; k++) {
          const c = fillableItems[k];
          if (radAB + (c.tier === 'radiant' ? 1 : 0) > maxRadiant) continue;
          if (artAB + (c.tier === 'artifact' ? 1 : 0) > maxArtifact) continue;

          const combo: [TankItemDefinition, TankItemDefinition, TankItemDefinition] = [a, b, c];
          if (isValidTankCombo(combo, options.allowDuplicateNonUnique, maxRadiant, maxArtifact)) {
            candidateCombos.push(combo);
          }
        }
      }
    }
  }

  const filtered = options.requireUtility
    ? candidateCombos.filter((c) => c.some((i) => i.isUtility))
    : candidateCombos;

  const scored = filtered.map((combo) => ({
    combo,
    result: simulateTankCombat(hero, star, combo, ctx, false),
  }));

  scored.sort(
    (a, b) =>
      b.result.totalRawDamageAbsorbed - a.result.totalRawDamageAbsorbed ||
      b.result.survivalSeconds - a.result.survivalSeconds
  );

  const topEhp = Math.max(
    1,
    scored[0]?.result.totalRawDamageAbsorbed ?? popularSim.totalRawDamageAbsorbed
  );
  const popEhp = Math.max(1, popularSim.totalRawDamageAbsorbed);

  const toRanked = (
    combo: [TankItemDefinition, TankItemDefinition, TankItemDefinition],
    rank: number
  ): RankedTankBuild => {
    const fullResult = simulateTankCombat(hero, star, combo, ctx, true);
    return {
      rank,
      itemIds: [combo[0].id, combo[1].id, combo[2].id],
      result: fullResult,
      diffFromTopPercent:
        rank === 1
          ? 0
          : +(((fullResult.totalRawDamageAbsorbed - topEhp) / topEhp) * 100).toFixed(1),
      diffFromPopularPercent: +(
        ((fullResult.totalRawDamageAbsorbed - popEhp) / popEhp) *
        100
      ).toFixed(1),
      hasUtility: combo.some((i) => i.isUtility),
    };
  };

  const topBuilds = scored
    .slice(0, options.topN ?? 15)
    .map((e, idx) => toRanked(e.combo, idx + 1));

  const popKey = comboKey(defaultPopularIds);
  const popIdx = scored.findIndex((e) => comboKey(e.combo.map((i) => i.id)) === popKey);
  const popularBuild: RankedTankBuild = {
    rank: popIdx >= 0 ? popIdx + 1 : -1,
    itemIds: defaultPopularIds,
    result: popularSim,
    diffFromTopPercent: +(
      ((popularSim.totalRawDamageAbsorbed - topEhp) / topEhp) *
      100
    ).toFixed(1),
    diffFromPopularPercent: 0,
    hasUtility: popularItems.some((i) => i.isUtility),
  };

  // 精选 5 套坦克代表肉装
  const featuredBuilds: FeaturedTankBuild[] = [];
  const used = new Set<string>();
  const tryPush = (
    slotKey: FeaturedTankBuild['slotKey'],
    tag: string,
    subtitle: string,
    color: string,
    build: RankedTankBuild,
    dashed = false
  ) => {
    const k = comboKey(build.itemIds);
    if (used.has(k)) return false;
    used.add(k);
    featuredBuilds.push({ slotKey, tag, subtitle, color, dashed, build });
    return true;
  };

  // 1. 常规热门肉装
  tryPush('popular', '常规热门肉', '狂徒板甲主流作业', '#38bdf8', popularBuild, true);

  // 2. 理论最硬神装 TOP 1
  const topTankSub =
    poolMode === 'radiant'
      ? '含光明肉装承伤天花板'
      : poolMode === 'artifact'
        ? '含奥恩神器承伤天花板'
        : poolMode === 'all'
          ? '全装混搭承伤天花板'
          : '总有效承伤天花板';

  if (scored.length > 0) {
    const firstBuild = topBuilds[0] ?? toRanked(scored[0].combo, 1);
    if (!tryPush('top1', '理论最硬', topTankSub, '#f5c86b', firstBuild) && scored.length > 1) {
      const secondBuild = topBuilds[1] ?? toRanked(scored[1].combo, 2);
      tryPush('top1', '最强紧咬', '仅次热门的极限肉装', '#f5c86b', secondBuild);
    }
  }

  // 3. 抗前期爆发最稳（8秒留血最多）
  const by8s = [...scored]
    .map((entry, idx) => ({ entry, rank: idx + 1 }))
    .sort((a, b) => b.entry.result.remainingAt8s - a.entry.result.remainingAt8s);
  const burstPick = by8s.find((x) => !used.has(comboKey(x.entry.combo.map((i) => i.id))));
  if (burstPick) {
    tryPush(
      'burst',
      '抗爆发最稳',
      '前8秒留血量最高',
      '#fb7185',
      toRanked(burstPick.entry.combo, burstPick.rank)
    );
  }

  // 4. 护盾/回血技能续航流
  const bySustain = [...scored]
    .map((entry, idx) => ({ entry, rank: idx + 1 }))
    .filter((x) => x.entry.combo.some((i) => i.isSustainTank))
    .sort((a, b) => b.entry.result.totalShieldAndHeal - a.entry.result.totalShieldAndHeal);
  const sustainPick = bySustain.find((x) => !used.has(comboKey(x.entry.combo.map((i) => i.id))));
  if (sustainPick) {
    tryPush(
      'sustain',
      '盾奶续航流',
      '护盾+回血量拉满',
      '#34d399',
      toRanked(sustainPick.entry.combo, sustainPick.rank)
    );
  }

  // 5. 光明/神器模式下优先展示「纯普通最硬」做增量锚点，否则展示「功能辅助肉」
  let pushedSlot5 = false;
  if (poolMode !== 'standard' && lockedRad === 0 && lockedArt === 0) {
    const stdIdx = scored.findIndex(
      (e) =>
        e.combo.every((i) => i.tier === 'standard') &&
        !used.has(comboKey(e.combo.map((i) => i.id)))
    );
    if (stdIdx >= 0) {
      pushedSlot5 = tryPush(
        'utility',
        '纯普通最硬',
        '无光明/神器时的上限对照',
        '#c084fc',
        toRanked(scored[stdIdx].combo, stdIdx + 1)
      );
    }
  }

  if (!pushedSlot5) {
    const utilIdx = scored.findIndex(
      (e) => e.combo.some((i) => i.isUtility) && !used.has(comboKey(e.combo.map((i) => i.id)))
    );
    if (utilIdx >= 0) {
      tryPush(
        'utility',
        '功能辅助肉',
        '兼顾重伤/破甲/减抗',
        '#c084fc',
        toRanked(scored[utilIdx].combo, utilIdx + 1)
      );
    }
  }

  // 兜底补齐 5 套
  const fallbackColors = ['#f5c86b', '#fb7185', '#34d399', '#c084fc', '#fb923c'];
  for (let i = 0; i < scored.length && featuredBuilds.length < 5; i++) {
    const k = comboKey(scored[i].combo.map((it) => it.id));
    if (!used.has(k)) {
      tryPush(
        'utility',
        `备选 #${i + 1}`,
        `综合承伤排第 ${i + 1} 名`,
        fallbackColors[featuredBuilds.length % fallbackColors.length],
        toRanked(scored[i].combo, i + 1)
      );
    }
  }

  return {
    topBuilds,
    popularBuild,
    featuredBuilds,
    totalEvaluated: filtered.length,
    elapsedMs: +(performance.now() - t0).toFixed(1),
  };
}

export function diagnoseTankBuild(
  hero: HeroDefinition,
  star: StarLevel,
  items: TankItemDefinition[],
  allTankItems: TankItemDefinition[],
  ctx: TankCombatContext,
  poolMode: ItemPoolMode = 'standard',
  unlimitedSpecial = false
): BuildDiagnosis {
  const sim = simulateTankCombat(hero, star, items, ctx, false);
  const st = sim.finalStats;
  const baseHP = hero.baseHP?.[star - 1] ?? [800, 1440, 2592][star - 1];
  const hpRatio = st.maxHP / baseHP;
  const hpSat = Math.min(100, Math.round(((hpRatio - 1) / 1.35) * 100));
  const armorSat = Math.min(100, Math.round((st.effectiveArmor / 210) * 100));
  const mrSat = Math.min(100, Math.round((st.effectiveMR / 210) * 100));
  const durSat = Math.min(100, Math.round((st.durabilityPercent / 35) * 100));
  const sustainSat = Math.min(
    100,
    Math.round((sim.totalShieldAndHeal / Math.max(1, st.maxHP * 1.4)) * 100)
  );

  const statusOf = (s: number): 'low' | 'balanced' | 'saturated' =>
    s >= 78 ? 'saturated' : s <= 30 ? 'low' : 'balanced';

  const dimensions: MultiplierDimension[] = [
    {
      key: 'hp',
      label: '生命值乘区',
      valueDisplay: `${st.maxHP.toLocaleString()} HP`,
      saturation: hpSat,
      status: statusOf(hpSat),
      tip:
        hpSat >= 78
          ? '血量已很厚，继续补狂徒边际稀释明显，优先补双抗或减伤乘区'
          : hpSat <= 30
            ? '血条偏薄，补狂徒/振奋可成倍放大双抗与护盾收益'
            : '血量乘区厚度健康',
    },
    {
      key: 'armor',
      label: '物理护甲乘区',
      valueDisplay: `${st.effectiveArmor} 护甲（减免 ${Math.round((1 - 100 / (100 + st.effectiveArmor)) * 100)}%）`,
      saturation: armorSat,
      status: statusOf(armorSat),
      tip:
        armorSat <= 30
          ? '护甲偏低，面对物理主 C 容易瞬间融化，建议补板甲/反甲'
          : armorSat >= 78
            ? '护甲乘区已高，再堆纯护甲稀释明显'
            : '物理承伤防线稳固',
    },
    {
      key: 'mr',
      label: '魔法抗性乘区',
      valueDisplay: `${st.effectiveMR} 魔抗（减免 ${Math.round((1 - 100 / (100 + st.effectiveMR)) * 100)}%）`,
      saturation: mrSat,
      status: statusOf(mrSat),
      tip:
        mrSat <= 30
          ? '魔抗偏低，容易被法系核融化，补龙牙/板甲/适应性收益极高'
          : mrSat >= 78
            ? '魔抗已十分充裕'
            : '法术防线稳固',
    },
    {
      key: 'durability',
      label: '独立减伤乘区',
      valueDisplay: `${st.durabilityPercent}% 伤害减免`,
      saturation: durSat,
      status: statusOf(durSat),
      tip:
        durSat <= 30
          ? '缺少独立减伤乘区，坚定之心/振奋盔甲与双抗相乘收益惊人！'
          : '独立减伤乘区已发挥高额乘法收益',
    },
    {
      key: 'sustain',
      label: '护盾与回血续航',
      valueDisplay: `总计 +${sim.totalShieldAndHeal.toLocaleString()} 盾奶`,
      saturation: sustainSat,
      status: statusOf(sustainSat),
      tip:
        sustainSat <= 30
          ? '缺少持续回血与护盾，残局容易被磨死，振奋/龙牙/冕卫/光盾徽章可显著延长存活'
          : `实战共施放 ${sim.castCount} 次技能，续航循环极强`,
    },
  ];

  const { maxRadiant, maxArtifact } = resolveTankQuotas(poolMode, unlimitedSpecial, items);

  let bestSwap: { removeName: string; addName: string; gainPercent: number } | null = null;
  for (let slot = 0; slot < items.length; slot++) {
    for (const cand of allTankItems) {
      if (cand.id === items[slot].id) continue;
      const nextCombo = [...items];
      nextCombo[slot] = cand;
      if (!isValidTankCombo(nextCombo, true, maxRadiant, maxArtifact)) continue;
      const candSim = simulateTankCombat(hero, star, nextCombo, ctx, false);
      const gain =
        ((candSim.totalRawDamageAbsorbed - sim.totalRawDamageAbsorbed) /
          Math.max(1, sim.totalRawDamageAbsorbed)) *
        100;
      if (gain > 1.5 && (!bestSwap || gain > bestSwap.gainPercent)) {
        bestSwap = {
          removeName: items[slot].shortName,
          addName: cand.shortName,
          gainPercent: +gain.toFixed(1),
        };
      }
    }
  }

  const advice: string[] = [];
  if (bestSwap) {
    advice.push(
      `肉装调优：把「${bestSwap.removeName}」换成「${bestSwap.addName}」，理论总承伤 EHP 可提升 +${bestSwap.gainPercent}%！`
    );
  } else {
    advice.push('当前三件肉装的血量/双抗/减伤乘区已高度均衡，接近当前场景承伤天花板！');
  }

  if (
    ctx.attackersCount >= 3 &&
    !items.some((i) => i.id === 'gargoyle' || i.id === 'rad_gargoyle')
  ) {
    advice.push(
      `当前设为 ${ctx.attackersCount} 人集火（单顶前排），补「石像鬼石板甲」可白嫖 +${ctx.attackersCount * 10} 双抗，收益爆炸！`
    );
  }

  return {
    dimensions,
    headline: bestSwap ? `发现 +${bestSwap.gainPercent}% 承伤提效空间` : '五大坦度乘区配比均衡',
    advice,
  };
}
