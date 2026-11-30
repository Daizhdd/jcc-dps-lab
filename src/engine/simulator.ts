import type {
  CombatContext,
  DamageType,
  HeroDefinition,
  ItemDefinition,
  SimulationResult,
  StarLevel,
  TimelinePoint,
} from './types.ts';

const TICK_DT = 0.05; // 50ms 步进，兼顾精度与毫秒级遍历性能
const MAX_AS = 5.0;
const BASE_CRIT_CHANCE = 0.25;
const BASE_CRIT_DAMAGE = 1.4;
const BASE_MANA_PER_ATTACK = 10;

function calcMitigation(resistance: number): number {
  if (resistance >= 0) {
    return 100 / (100 + resistance);
  }
  return 2 - 100 / (100 - resistance);
}

interface AttackStackTracker {
  stacks: number;
  maxStacks: number;
  adPerStack: number;
  apPerStack: number;
  fullAS: number;
  fullAmp: number;
}

/**
 * 0.05 秒步进离散事件时间轴模拟器
 * 纯 TypeScript 零外部依赖，可直接复用于 H5、微信小程序或 Node 后端
 */
export function simulateCombat(
  hero: HeroDefinition,
  star: StarLevel,
  items: ItemDefinition[],
  ctx: CombatContext,
  recordTimeline = true
): SimulationResult {
  const starIdx = star - 1;
  const baseAD = hero.baseAD[starIdx];
  const baseAS = hero.baseAS;
  const baseHP = hero.baseHP?.[starIdx] ?? [700, 1260, 2268][starIdx];

  // 1. 汇总静态属性与装备特效（含英雄/形态自带机制）
  const innate = hero.innateEffects;
  let bonusADPercent = ctx.traitADPercent;
  let bonusAP = ctx.traitAP;
  let bonusASPercent = ctx.traitASPercent;
  let bonusCritChance = ctx.traitCritChance;
  let bonusCritDamage = 0;
  let baseDmgAmp = ctx.traitDmgAmp + (innate?.bonusDmgAmp ?? 0);
  let bonusStartMana = 0;
  let bonusHP = 0;
  let omnivamp = innate?.innateOmnivamp ?? 0;

  let canSpellCrit = ctx.hasJeweledLotus;
  let guinsooPerAttack = 0;
  let asPerSec = 0;
  let manaPerSec = 0;
  let shojinMana = 0;
  let blueMaxManaReduce = 0;
  let blueManaRefund = 0;
  const innateCastManaRefund = innate?.castManaRefund ?? 0;
  let archangelPer5s = 0;
  let nashorAS = 0;
  let armorSunder = Math.max(ctx.allySunder ? 0.3 : 0, innate?.innateArmorSunder ?? 0);
  let mrShred = Math.max(ctx.allyShred ? 0.3 : 0, innate?.innateMRShred ?? 0);
  const innateArmorSunder = (innate?.innateArmorSunder ?? 0) > 0;
  const innateMRShred = (innate?.innateMRShred ?? 0) > 0;
  let burnRate = 0;
  let burnOnAttack = false;
  let burnOnSkill = false;

  // 进阶成装 / 光明装 / 奥恩神器机制聚合
  let allStatsAmpRatio = 0;
  let every3rdADPercent = 0;
  let every3rdAP = 0;
  let manazaneTotal = 0;
  let manazaneDuration = 0;
  let dawncoreFlatReduce = 0;
  let dawncoreCastReduceRatio = 0;
  let blightingMRShredPerHit = 0;
  let blightingZeroMRMana = 0;
  let spellbladeDamage = 0;
  let onHitMagicDamage = 0;
  let shivBase = 0;
  let shivAPRatio = 0;
  let shivTargets = 0;
  let onHitMaxHpPhysRatio = 0;
  let onHitADPhysRatio = 0;
  let executeThreshold = 0;
  let lockAS = 0;
  let ascensionTime = 0;
  let ascensionBonusAmp = 0;

  const stackTrackers: AttackStackTracker[] = [];

  for (let i = 0; i < items.length; i++) {
    const e = items[i].effects;
    if (e.adPercent) bonusADPercent += e.adPercent;
    if (e.ap) bonusAP += e.ap;
    if (e.asPercent) bonusASPercent += e.asPercent;
    if (e.critChance) bonusCritChance += e.critChance;
    if (e.critDamage) bonusCritDamage += e.critDamage;
    if (e.dmgAmp) baseDmgAmp += e.dmgAmp;
    if (e.startMana) bonusStartMana += e.startMana;
    if (e.hp) bonusHP += e.hp;
    if (e.omnivamp) omnivamp += e.omnivamp;
    if (e.canSpellCrit) canSpellCrit = true;

    if (e.guinsooASPerAttack) guinsooPerAttack += e.guinsooASPerAttack;
    if (e.asPerSec) asPerSec += e.asPerSec;
    if (e.manaPerSec) manaPerSec += e.manaPerSec;
    if (e.shojinManaOnAttack) shojinMana += e.shojinManaOnAttack;
    if (e.blueBuffMaxManaReduce) {
      blueMaxManaReduce = Math.max(blueMaxManaReduce, e.blueBuffMaxManaReduce);
    }
    if (e.blueBuffManaRefund) {
      blueManaRefund = Math.max(blueManaRefund, e.blueBuffManaRefund);
    }
    if (e.archangelAPPer5s) archangelPer5s += e.archangelAPPer5s;
    if (e.nashorASOnCast) nashorAS += e.nashorASOnCast;

    // 条件增伤：巨杀
    if (e.giantSlayerHpThreshold && e.giantSlayerBonusAmp) {
      if (ctx.targetHP >= e.giantSlayerHpThreshold) {
        baseDmgAmp += e.giantSlayerBonusAmp;
      }
    }
    // 条件增伤：破防者（按覆盖率折算期望）
    if (e.guardbreakerBonusAmp) {
      const uptime = e.guardbreakerUptime ?? 0.65;
      baseDmgAmp += e.guardbreakerBonusAmp * uptime;
    }

    if (e.armorSunder) armorSunder = Math.max(armorSunder, e.armorSunder);
    if (e.mrShred) mrShred = Math.max(mrShred, e.mrShred);

    if (e.burnPercentPerSec) {
      burnRate = Math.max(burnRate, e.burnPercentPerSec);
      if (e.burnTrigger === 'any') {
        burnOnAttack = true;
        burnOnSkill = true;
      } else {
        burnOnSkill = true;
      }
    }

    // 叠层普攻类（海妖/泰坦）
    if ((e.adPercentPerAttack || e.apPerAttack) && e.maxAttackStacks) {
      stackTrackers.push({
        stacks: 0,
        maxStacks: e.maxAttackStacks,
        adPerStack: e.adPercentPerAttack ?? 0,
        apPerStack: e.apPerAttack ?? 0,
        fullAS: e.fullStackBonusAS ?? 0,
        fullAmp: e.fullStackBonusAmp ?? 0,
      });
    }

    if (e.allStatsAmpRatio) allStatsAmpRatio += e.allStatsAmpRatio;
    if (e.every3rdAttackADPercent) every3rdADPercent += e.every3rdAttackADPercent;
    if (e.every3rdAttackAP) every3rdAP += e.every3rdAttackAP;
    if (e.manazaneManaTotal && e.manazaneDuration) {
      manazaneTotal = Math.max(manazaneTotal, e.manazaneManaTotal);
      manazaneDuration = Math.max(manazaneDuration, e.manazaneDuration);
    }
    if (e.dawncoreFlatReduce) dawncoreFlatReduce += e.dawncoreFlatReduce;
    if (e.dawncoreCastReduceRatio) {
      dawncoreCastReduceRatio = Math.min(0.4, dawncoreCastReduceRatio + e.dawncoreCastReduceRatio);
    }
    if (e.blightingMRShredPerHit) blightingMRShredPerHit += e.blightingMRShredPerHit;
    if (e.blightingZeroMRMana) blightingZeroMRMana += e.blightingZeroMRMana;
    if (e.spellbladeDamage) spellbladeDamage += e.spellbladeDamage;
    if (e.onHitMagicDamage) onHitMagicDamage += e.onHitMagicDamage;
    if (e.every3rdAttackMagicBase || e.every3rdAttackMagicAPRatio) {
      shivBase += e.every3rdAttackMagicBase ?? 0;
      shivAPRatio += e.every3rdAttackMagicAPRatio ?? 0;
      shivTargets = Math.max(shivTargets, e.every3rdAttackTargets ?? 4);
    }
    if (e.onHitMaxHpPhysRatio) onHitMaxHpPhysRatio += e.onHitMaxHpPhysRatio;
    if (e.onHitADPhysRatio) onHitADPhysRatio += e.onHitADPhysRatio;
    if (e.executeThreshold) executeThreshold = Math.max(executeThreshold, e.executeThreshold);
    if (e.lockAS && e.lockAS > 0) lockAS = e.lockAS;
    if (e.ascensionTime && e.ascensionBonusAmp) {
      ascensionTime = ascensionTime > 0 ? Math.min(ascensionTime, e.ascensionTime) : e.ascensionTime;
      ascensionBonusAmp += e.ascensionBonusAmp;
    }
  }

  // 2. 暴击率溢出转暴击伤害（金铲铲标准规则：超出 100% 部分按 50% 转爆伤）
  const rawCritChance = BASE_CRIT_CHANCE + bonusCritChance;
  const effCritChance = Math.min(1, Math.max(0, rawCritChance));
  const overflowCrit = Math.max(0, rawCritChance - 1);
  const effCritDamage = BASE_CRIT_DAMAGE + bonusCritDamage + overflowCrit * 0.5;

  const aaCritMult = 1 + effCritChance * (effCritDamage - 1);
  const skillCritMult = canSpellCrit ? aaCritMult : 1;
  const executeMult = executeThreshold > 0 ? 1 / (1 - executeThreshold) : 1;
  const heroMaxHP = baseHP + bonusHP;
  const allStatsMult = 1 + allStatsAmpRatio;

  let effectiveMaxMana = Math.max(10, hero.maxMana - blueMaxManaReduce - dawncoreFlatReduce);

  // 3. 离散时间轴状态变量
  let mana = Math.min(effectiveMaxMana, hero.startMana + bonusStartMana);
  let guinsooStacks = 0;
  let flickerADPercent = 0;
  let flickerAP = 0;
  let nashorRemaining = 0;
  let skillBuffRemaining = 0;
  let castRemaining = 0;
  let manaLockRemaining = 0;
  // 初始化为 TICK_DT，使第 1 帧 (t=0.05s) 恰好首次平 A，之后按亚帧余量结转消除高攻速阶梯
  let attackCooldown = TICK_DT;
  let sunderActive = ctx.allySunder;
  let shredActive = ctx.allyShred;
  let burnRemaining = 0;
  let nextArchangelTick = 5.0;
  let archangelBonusAP = 0;
  let manazaneRemaining = 0;
  const manazaneRate = manazaneDuration > 0 ? manazaneTotal / manazaneDuration : 0;
  let blightingFlatMRShred = 0;
  let blightingCooldown = 0;
  let spellbladeReady = false;

  let attackDamage = 0;
  let skillDamage = 0;
  let onHitDamage = 0;
  let burnDamage = 0;
  let attackCount = 0;
  let castCount = 0;
  let burst8sDamage = 0;
  let prevSampleDamage = 0;
  const initAS = lockAS > 0 ? lockAS : Math.min(MAX_AS, Math.max(0.2, baseAS * (1 + bonusASPercent)));
  let peakAS = initAS;

  const timeline: TimelinePoint[] = [];
  if (recordTimeline) {
    timeline.push({
      time: 0,
      cumulativeDamage: 0,
      dps: 0,
      currentAS: +initAS.toFixed(2),
      currentAP: Math.round(100 + bonusAP * allStatsMult),
    });
  }

  const totalSteps = Math.round(ctx.duration / TICK_DT);
  const targets = Math.max(1, ctx.skillTargets);
  const hasStackTrackers = stackTrackers.length > 0;
  const shivHitCount = shivTargets > 0 ? Math.min(shivTargets, targets) : 0;

  let finalADSnapshot = baseAD * (1 + bonusADPercent * allStatsMult);
  let finalAPSnapshot = 100 + bonusAP * allStatsMult;
  let finalDmgAmpSnapshot = baseDmgAmp;

  const triggerBlighting = (hitTargets: number) => {
    if (blightingMRShredPerHit <= 0 || blightingCooldown > 1e-6) return;
    blightingCooldown = 1.0;
    const basePostPercentMR = ctx.targetMR * (shredActive ? 1 - mrShred : 1);
    const currentMR = Math.max(0, basePostPercentMR - blightingFlatMRShred);
    if (currentMR <= 0.01) {
      if (blightingZeroMRMana > 0 && manaLockRemaining <= 1e-6) {
        mana = Math.min(effectiveMaxMana, mana + blightingZeroMRMana * hitTargets);
      }
    } else {
      blightingFlatMRShred += blightingMRShredPerHit;
    }
  };

  const applyMitigation = (raw: number, type: DamageType): number => {
    const amplified = raw * executeMult;
    if (type === 'true') return amplified;
    if (type === 'physical') {
      const armor = ctx.targetArmor * (sunderActive ? 1 - armorSunder : 1);
      return amplified * calcMitigation(armor);
    }
    const mr = Math.max(0, ctx.targetMR * (shredActive ? 1 - mrShred : 1) - blightingFlatMRShred);
    return amplified * calcMitigation(mr);
  };

  for (let step = 1; step <= totalSteps; step++) {
    const t = step * TICK_DT;

    // 计时器衰减（非施法期间允许 attackCooldown 保留负的亚帧余量，避免高攻速按 0.05s 量化阶梯）
    if (nashorRemaining > 0) nashorRemaining = Math.max(0, nashorRemaining - TICK_DT);
    if (skillBuffRemaining > 0) skillBuffRemaining = Math.max(0, skillBuffRemaining - TICK_DT);
    if (manaLockRemaining > 0) manaLockRemaining = Math.max(0, manaLockRemaining - TICK_DT);
    if (blightingCooldown > 0) blightingCooldown = Math.max(0, blightingCooldown - TICK_DT);

    if (castRemaining > 0) {
      castRemaining = Math.max(0, castRemaining - TICK_DT);
      attackCooldown = Math.max(0, attackCooldown - TICK_DT);
    } else {
      attackCooldown -= TICK_DT;
    }

    // 自然回蓝 & 魔蕴爆发回蓝
    if (manaPerSec > 0 && manaLockRemaining <= 1e-6) {
      mana = Math.min(effectiveMaxMana, mana + manaPerSec * TICK_DT);
    }
    if (manazaneRemaining > 0 && castRemaining <= 1e-6) {
      const tickDur = Math.min(TICK_DT, manazaneRemaining);
      mana = Math.min(effectiveMaxMana, mana + manazaneRate * tickDur);
      manazaneRemaining = Math.max(0, manazaneRemaining - TICK_DT);
    }

    // 大天使每 5 秒触发一次
    if (archangelPer5s > 0 && t + 1e-6 >= nextArchangelTick) {
      archangelBonusAP += archangelPer5s;
      nextArchangelTick += 5.0;
    }

    // 灼烧真伤（每帧按比例结算）
    if (burnRemaining > 0 && burnRate > 0) {
      burnDamage += ctx.targetHP * burnRate * TICK_DT * executeMult;
      burnRemaining = Math.max(0, burnRemaining - TICK_DT);
    }

    // 动态叠层汇总（海妖 / 泰坦 / 烁刃 / 飞升护符）
    let stackADPercent = flickerADPercent;
    let stackAP = flickerAP;
    let stackAS = 0;
    let stackAmp = 0;
    if (hasStackTrackers) {
      for (let i = 0; i < stackTrackers.length; i++) {
        const tr = stackTrackers[i];
        stackADPercent += tr.stacks * tr.adPerStack;
        stackAP += tr.stacks * tr.apPerStack;
        if (tr.stacks >= tr.maxStacks) {
          stackAS += tr.fullAS;
          stackAmp += tr.fullAmp;
        }
      }
    }

    const activeDmgAmp =
      baseDmgAmp + stackAmp + (ascensionTime > 0 && t + 1e-6 >= ascensionTime ? ascensionBonusAmp : 0);
    const dmgAmpMult = 1 + activeDmgAmp;

    const totalBonusADPercent = (bonusADPercent + stackADPercent) * allStatsMult;
    const effectiveAD = baseAD * (1 + totalBonusADPercent);

    const currentAP = 100 + (bonusAP + archangelBonusAP + stackAP) * allStatsMult;
    const apMult = currentAP / 100;

    finalADSnapshot = effectiveAD;
    finalAPSnapshot = currentAP;
    finalDmgAmpSnapshot = activeDmgAmp;

    // 实时动态攻速
    let currentAS: number;
    if (lockAS > 0) {
      currentAS = lockAS;
    } else {
      let dynamicASPercent =
        bonusASPercent + guinsooStacks * guinsooPerAttack + asPerSec * t + stackAS;
      if (nashorRemaining > 0) dynamicASPercent += nashorAS;
      if (skillBuffRemaining > 0 && hero.skillBuff?.bonusAS) {
        dynamicASPercent += hero.skillBuff.bonusAS;
      }
      currentAS = Math.min(MAX_AS, Math.max(0.2, baseAS * (1 + dynamicASPercent)));
    }
    if (currentAS > peakAS) peakAS = currentAS;

    // 检查是否满蓝且不在施法前摇中 -> 施放技能
    if (castRemaining <= 1e-6 && mana >= effectiveMaxMana) {
      castCount += 1;
      mana = Math.min(effectiveMaxMana, blueManaRefund + innateCastManaRefund);
      castRemaining = hero.castTime;
      manaLockRemaining = Math.max(hero.castTime, hero.manaLock);
      // 施法期间重置攻击冷却下限（不保留施法前的负余量）
      attackCooldown = Math.max(0, attackCooldown, hero.castTime);

      // 魔蕴：首次施法触发 5 秒 100 蓝
      if (castCount === 1 && manazaneTotal > 0 && manazaneDuration > 0) {
        manazaneRemaining = manazaneDuration;
      }
      // 黎明核心：每次施法后最大法力再缩减 10%（最低 10）
      if (dawncoreCastReduceRatio > 0) {
        effectiveMaxMana = Math.max(10, Math.round(effectiveMaxMana * (1 - dawncoreCastReduceRatio)));
      }
      if (spellbladeDamage > 0) {
        spellbladeReady = true;
      }
      if (nashorAS > 0) {
        nashorRemaining = 5.0;
      }
      if (hero.skillBuff) {
        skillBuffRemaining = hero.skillBuff.duration;
      }

      // 技能伤害计算
      const rawSkillBase = hero.skillBaseDamage[starIdx] * apMult;
      const rawSkillAD = hero.skillADRatio[starIdx] * effectiveAD;
      const singleTargetRaw = (rawSkillBase + rawSkillAD) * skillCritMult * dmgAmpMult;

      if ((hero.skillDamageType === 'physical' || innateArmorSunder) && armorSunder > 0) {
        sunderActive = true;
      }
      if ((hero.skillDamageType === 'magic' || innateMRShred) && mrShred > 0) {
        shredActive = true;
      }
      if (burnOnSkill && burnRate > 0) burnRemaining = 10.0;

      const dealt = applyMitigation(singleTargetRaw, hero.skillDamageType) * targets;
      skillDamage += dealt;

      if (hero.skillDamageType === 'magic') {
        triggerBlighting(targets);
      }
    } else if (castRemaining <= 1e-6 && attackCooldown <= 1e-6) {
      // 执行一次普攻（将亚帧余量结转进下一次间隔：+= 1 / currentAS，彻底消除 4.00~4.99 攻速阶梯）
      attackCount += 1;
      attackCooldown = Math.max(-TICK_DT, attackCooldown) + 1 / currentAS;

      if (armorSunder > 0) sunderActive = true;
      if (burnOnAttack && burnRate > 0) burnRemaining = 5.0;

      const rawAA = effectiveAD * aaCritMult * dmgAmpMult;
      attackDamage += applyMitigation(rawAA, 'physical');

      // 英雄技能自带附伤
      if (skillBuffRemaining > 0 && hero.skillBuff?.onHitMagicDamage) {
        const onHitRaw =
          hero.skillBuff.onHitMagicDamage[starIdx] * apMult * skillCritMult * dmgAmpMult;
        if (mrShred > 0) shredActive = true;
        onHitDamage += applyMitigation(onHitRaw, 'magic');
        triggerBlighting(1);
      }

      // 智慧末刃：普攻固定额外魔伤
      if (onHitMagicDamage > 0) {
        if (mrShred > 0) shredActive = true;
        onHitDamage += applyMitigation(onHitMagicDamage * dmgAmpMult, 'magic');
        triggerBlighting(1);
      }

      // 巫妖之祸：施法后下次普攻触发高额咒刃魔伤
      if (spellbladeReady && spellbladeDamage > 0) {
        spellbladeReady = false;
        if (mrShred > 0) shredActive = true;
        onHitDamage += applyMitigation(spellbladeDamage * dmgAmpMult * skillCritMult, 'magic');
        triggerBlighting(1);
      }

      // 巨型九头蛇 / 恶火小斧：物理生命+AD附伤
      if (onHitMaxHpPhysRatio > 0 || onHitADPhysRatio > 0) {
        const physOnHitRaw =
          (heroMaxHP * onHitMaxHpPhysRatio + effectiveAD * onHitADPhysRatio) * dmgAmpMult;
        onHitDamage += applyMitigation(physOnHitRaw, 'physical');
      }

      // 奥恩斯塔缇克电刃：每第 3 次普攻多目标连锁魔伤
      if (shivHitCount > 0 && attackCount % 3 === 0) {
        if (mrShred > 0) shredActive = true;
        const shivRaw = (shivBase + currentAP * shivAPRatio) * dmgAmpMult * skillCritMult;
        onHitDamage += applyMitigation(shivRaw, 'magic') * shivHitCount;
        triggerBlighting(shivHitCount);
      }

      // 羊刀 / 烁刃叠层
      if (guinsooPerAttack > 0) {
        guinsooStacks += 1;
      }
      if ((every3rdADPercent > 0 || every3rdAP > 0) && attackCount % 3 === 0) {
        flickerADPercent += every3rdADPercent;
        flickerAP += every3rdAP;
      }
      if (hasStackTrackers) {
        for (let i = 0; i < stackTrackers.length; i++) {
          if (stackTrackers[i].stacks < stackTrackers[i].maxStacks) {
            stackTrackers[i].stacks += 1;
          }
        }
      }

      // 普攻回蓝（锁蓝期间不回蓝）
      if (manaLockRemaining <= 1e-6) {
        mana = Math.min(effectiveMaxMana, mana + BASE_MANA_PER_ATTACK + shojinMana);
      }
    }

    const totalNow = attackDamage + skillDamage + onHitDamage + burnDamage;
    if (step === 160) {
      // 160 * 0.05 = 8.0s
      burst8sDamage = totalNow;
    }

    // 每 0.5 秒记录一个时间轴采样点；dps 为该 0.5 秒窗口的真实瞬时 DPS，清晰展现爆发窗口
    if (recordTimeline && step % 10 === 0) {
      const windowDps = Math.round((totalNow - prevSampleDamage) / 0.5);
      prevSampleDamage = totalNow;
      timeline.push({
        time: +(t).toFixed(1),
        cumulativeDamage: Math.round(totalNow),
        dps: windowDps,
        currentAS: +currentAS.toFixed(2),
        currentAP: Math.round(currentAP),
      });
    }
  }

  const totalDamage = attackDamage + skillDamage + onHitDamage + burnDamage;
  if (ctx.duration < 8) {
    burst8sDamage = totalDamage;
  }

  const finalEffectiveArmor = ctx.targetArmor * (sunderActive ? 1 - armorSunder : 1);
  const finalEffectiveMR = Math.max(
    0,
    ctx.targetMR * (shredActive ? 1 - mrShred : 1) - blightingFlatMRShred
  );

  return {
    itemIds: items.map((i) => i.id),
    totalDamage: Math.round(totalDamage),
    averageDPS: Math.round(totalDamage / Math.max(1, ctx.duration)),
    burst8sDamage: Math.round(burst8sDamage),
    attackCount,
    castCount,
    breakdown: {
      attackDamage: Math.round(attackDamage),
      skillDamage: Math.round(skillDamage),
      onHitDamage: Math.round(onHitDamage),
      burnDamage: Math.round(burnDamage),
    },
    finalStats: {
      effectiveAD: Math.round(finalADSnapshot),
      effectiveAP: Math.round(finalAPSnapshot),
      peakAS: +Math.min(MAX_AS, peakAS).toFixed(2),
      effectiveCritChance: +(effCritChance * 100).toFixed(1),
      effectiveCritDamage: +(effCritDamage * 100).toFixed(1),
      totalDmgAmp: +(finalDmgAmpSnapshot * 100).toFixed(1),
      effectiveArmor: Math.round(finalEffectiveArmor),
      effectiveMR: Math.round(finalEffectiveMR),
      omnivamp: +(omnivamp * 100).toFixed(1),
    },
    timeline,
  };
}
