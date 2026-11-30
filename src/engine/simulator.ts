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

  // 1. 汇总静态属性与装备特效
  let bonusADPercent = ctx.traitADPercent;
  let bonusAP = ctx.traitAP;
  let bonusASPercent = ctx.traitASPercent;
  let bonusCritChance = ctx.traitCritChance;
  let bonusCritDamage = 0;
  let baseDmgAmp = ctx.traitDmgAmp;
  let bonusStartMana = 0;
  let omnivamp = 0;

  let canSpellCrit = ctx.hasJeweledLotus;
  let guinsooPerAttack = 0;
  let shojinMana = 0;
  let blueMaxManaReduce = 0;
  let blueManaRefund = 0;
  let archangelPer5s = 0;
  let nashorAS = 0;
  let armorSunder = ctx.allySunder ? 0.3 : 0;
  let mrShred = ctx.allyShred ? 0.3 : 0;
  let burnRate = 0;
  let burnOnAttack = false;
  let burnOnSkill = false;

  for (const item of items) {
    const e = item.effects;
    if (e.adPercent) bonusADPercent += e.adPercent;
    if (e.ap) bonusAP += e.ap;
    if (e.asPercent) bonusASPercent += e.asPercent;
    if (e.critChance) bonusCritChance += e.critChance;
    if (e.critDamage) bonusCritDamage += e.critDamage;
    if (e.dmgAmp) baseDmgAmp += e.dmgAmp;
    if (e.startMana) bonusStartMana += e.startMana;
    if (e.omnivamp) omnivamp += e.omnivamp;
    if (e.canSpellCrit) canSpellCrit = true;

    if (e.guinsooASPerAttack) guinsooPerAttack += e.guinsooASPerAttack;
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
  }

  // 2. 暴击率溢出转暴击伤害（金铲铲标准规则：超出 100% 部分按 50% 转爆伤）
  const rawCritChance = BASE_CRIT_CHANCE + bonusCritChance;
  const effCritChance = Math.min(1, Math.max(0, rawCritChance));
  const overflowCrit = Math.max(0, rawCritChance - 1);
  const effCritDamage = BASE_CRIT_DAMAGE + bonusCritDamage + overflowCrit * 0.5;

  const aaCritMult = 1 + effCritChance * (effCritDamage - 1);
  const skillCritMult = canSpellCrit ? aaCritMult : 1;

  const effectiveAD = baseAD * (1 + bonusADPercent);
  const dmgAmpMult = 1 + baseDmgAmp;
  const effectiveMaxMana = Math.max(10, hero.maxMana - blueMaxManaReduce);

  // 3. 离散时间轴状态变量
  let mana = Math.min(effectiveMaxMana, hero.startMana + bonusStartMana);
  let guinsooStacks = 0;
  let nashorRemaining = 0;
  let skillBuffRemaining = 0;
  let castRemaining = 0;
  let manaLockRemaining = 0;
  let attackCooldown = 0;
  let sunderActive = ctx.allySunder;
  let shredActive = ctx.allyShred;
  let burnRemaining = 0;
  let nextArchangelTick = 5.0;
  let archangelBonusAP = 0;

  let attackDamage = 0;
  let skillDamage = 0;
  let onHitDamage = 0;
  let burnDamage = 0;
  let attackCount = 0;
  let castCount = 0;
  let burst8sDamage = 0;
  let peakAS = baseAS * (1 + bonusASPercent);

  const timeline: TimelinePoint[] = [];
  if (recordTimeline) {
    timeline.push({
      time: 0,
      cumulativeDamage: 0,
      dps: 0,
      currentAS: Math.min(MAX_AS, peakAS),
      currentAP: 100 + bonusAP,
    });
  }

  const totalSteps = Math.round(ctx.duration / TICK_DT);
  const targets = Math.max(1, ctx.skillTargets);

  const applyMitigation = (raw: number, type: DamageType): number => {
    if (type === 'true') return raw;
    if (type === 'physical') {
      const armor = ctx.targetArmor * (sunderActive ? 1 - armorSunder : 1);
      return raw * calcMitigation(armor);
    }
    const mr = ctx.targetMR * (shredActive ? 1 - mrShred : 1);
    return raw * calcMitigation(mr);
  };

  for (let step = 1; step <= totalSteps; step++) {
    const t = +(step * TICK_DT).toFixed(3);

    // 计时器衰减
    if (nashorRemaining > 0) nashorRemaining = Math.max(0, nashorRemaining - TICK_DT);
    if (skillBuffRemaining > 0) skillBuffRemaining = Math.max(0, skillBuffRemaining - TICK_DT);
    if (castRemaining > 0) castRemaining = Math.max(0, castRemaining - TICK_DT);
    if (manaLockRemaining > 0) manaLockRemaining = Math.max(0, manaLockRemaining - TICK_DT);
    if (attackCooldown > 0) attackCooldown = Math.max(0, attackCooldown - TICK_DT);

    // 大天使每 5 秒触发一次
    if (archangelPer5s > 0 && t + 1e-6 >= nextArchangelTick) {
      archangelBonusAP += archangelPer5s;
      nextArchangelTick += 5.0;
    }

    // 灼烧真伤（每帧按比例结算）
    if (burnRemaining > 0 && burnRate > 0) {
      burnDamage += ctx.targetHP * burnRate * TICK_DT;
      burnRemaining = Math.max(0, burnRemaining - TICK_DT);
    }

    const currentAP = 100 + bonusAP + archangelBonusAP;
    const apMult = currentAP / 100;

    // 实时动态攻速
    let dynamicASPercent = bonusASPercent + guinsooStacks * guinsooPerAttack;
    if (nashorRemaining > 0) dynamicASPercent += nashorAS;
    if (skillBuffRemaining > 0 && hero.skillBuff?.bonusAS) {
      dynamicASPercent += hero.skillBuff.bonusAS;
    }
    const currentAS = Math.min(MAX_AS, Math.max(0.2, baseAS * (1 + dynamicASPercent)));
    if (currentAS > peakAS) peakAS = currentAS;

    // 检查是否满蓝且不在施法前摇中 -> 施放技能
    if (castRemaining <= 1e-6 && mana >= effectiveMaxMana) {
      castCount += 1;
      mana = blueManaRefund;
      castRemaining = hero.castTime;
      manaLockRemaining = Math.max(hero.castTime, hero.manaLock);
      attackCooldown = Math.max(attackCooldown, hero.castTime);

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

      // 击碎抗性（若技能类型匹配，当次技能即可享受到轻语/法穿或随后生效；按金铲铲惯例，轻语/法穿在造成伤害前或瞬间施加）
      if (hero.skillDamageType === 'physical' && armorSunder > 0) sunderActive = true;
      if (hero.skillDamageType === 'magic' && mrShred > 0) shredActive = true;
      if (burnOnSkill && burnRate > 0) burnRemaining = 10.0;

      const dealt = applyMitigation(singleTargetRaw, hero.skillDamageType) * targets;
      skillDamage += dealt;
    } else if (castRemaining <= 1e-6 && attackCooldown <= 1e-6) {
      // 执行一次普攻
      attackCount += 1;
      attackCooldown = 1 / currentAS;

      if (armorSunder > 0) sunderActive = true;
      if (burnOnAttack && burnRate > 0) burnRemaining = 5.0;

      const rawAA = effectiveAD * aaCritMult * dmgAmpMult;
      attackDamage += applyMitigation(rawAA, 'physical');

      // 技能附伤（如有）
      if (skillBuffRemaining > 0 && hero.skillBuff?.onHitMagicDamage) {
        const onHitRaw =
          hero.skillBuff.onHitMagicDamage[starIdx] * apMult * skillCritMult * dmgAmpMult;
        if (mrShred > 0) shredActive = true;
        onHitDamage += applyMitigation(onHitRaw, 'magic');
      }

      // 羊刀叠层
      if (guinsooPerAttack > 0) {
        guinsooStacks += 1;
      }

      // 普攻回蓝（锁蓝期间不回蓝）
      if (manaLockRemaining <= 1e-6) {
        mana = Math.min(effectiveMaxMana, mana + BASE_MANA_PER_ATTACK + shojinMana);
      }
    }

    const totalNow = attackDamage + skillDamage + onHitDamage + burnDamage;
    if (Math.abs(t - 8.0) < TICK_DT / 2) {
      burst8sDamage = totalNow;
    }

    // 每 0.5 秒记录一个时间轴采样点，图表顺滑且体积小
    if (recordTimeline && step % 10 === 0) {
      timeline.push({
        time: t,
        cumulativeDamage: Math.round(totalNow),
        dps: Math.round(totalNow / t),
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
  const finalEffectiveMR = ctx.targetMR * (shredActive ? 1 - mrShred : 1);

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
      effectiveAD: Math.round(effectiveAD),
      effectiveAP: Math.round(100 + bonusAP + archangelBonusAP),
      peakAS: +Math.min(MAX_AS, peakAS).toFixed(2),
      effectiveCritChance: +(effCritChance * 100).toFixed(1),
      effectiveCritDamage: +(effCritDamage * 100).toFixed(1),
      totalDmgAmp: +(baseDmgAmp * 100).toFixed(1),
      effectiveArmor: Math.round(finalEffectiveArmor),
      effectiveMR: Math.round(finalEffectiveMR),
      omnivamp: +(omnivamp * 100).toFixed(1),
    },
    timeline,
  };
}
