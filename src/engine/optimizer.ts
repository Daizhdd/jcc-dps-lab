import { simulateCombat } from './simulator.ts';
import type {
  BuildDiagnosis,
  CombatContext,
  HeroDefinition,
  ItemDefinition,
  ItemPoolMode,
  MultiplierDimension,
  RankedBuild,
  StarLevel,
} from './types.ts';

export interface OptimizeOptions {
  /** 已锁定在格子里的装备 ID（0~3 个） */
  lockedItemIds: string[];
  /** 是否要求至少包含 1 件续航装（科技枪/正义/饮血/死舞/智慧末刃） */
  requireSustain: boolean;
  /** 是否允许同件非唯一装备重复佩戴（如双羊刀/双大帽） */
  allowDuplicateNonUnique: boolean;
  /** 装备池模式（普通 / 含光明 / 含奥恩 / 全混搭） */
  poolMode?: ItemPoolMode;
  /** 是否不限制光明/神器件数（默认关闭，贴合实战最多 1 光明 / 1 神器） */
  unlimitedSpecial?: boolean;
  /** 返回前 N 名 */
  topN?: number;
}

export interface FeaturedBuild {
  slotKey: 'popular' | 'top1' | 'burst' | 'sustain' | 'alt';
  tag: string;
  subtitle: string;
  color: string;
  dashed?: boolean;
  build: RankedBuild;
}

function comboKey(itemIds: string[]): string {
  return [...itemIds].sort().join('|');
}

function resolveTierQuotas(
  poolMode: ItemPoolMode,
  unlimitedSpecial: boolean,
  lockedItems: ItemDefinition[]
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

/**
 * 判断三件装备组合是否合法（尊重唯一装备限制、同族唯一光明/普通互斥、重复开关及品阶上限）
 */
function isValidCombo(
  combo: ItemDefinition[],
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

/**
 * 校验任意三件套是否满足当前锁装、续航开关、重复规则与品阶配额（供 UI 实时校验自选套合法性）
 */
export function isBuildAllowedByOptions(
  combo: ItemDefinition[],
  allItems: ItemDefinition[],
  options: OptimizeOptions
): boolean {
  if (combo.length !== 3) return false;
  const itemMap = new Map(allItems.map((i) => [i.id, i]));
  const lockedItems = options.lockedItemIds
    .slice(0, 3)
    .map((id) => itemMap.get(id))
    .filter((i): i is ItemDefinition => Boolean(i));

  // 检查是否包含全部锁定装备（考虑同一件装锁多次的情况）
  const remaining = [...combo];
  for (const req of lockedItems) {
    const idx = remaining.findIndex((x) => x.id === req.id);
    if (idx < 0) return false;
    remaining.splice(idx, 1);
  }

  if (options.requireSustain && !combo.some((i) => i.isSustain)) return false;

  const poolMode: ItemPoolMode = options.poolMode ?? 'standard';
  const { maxRadiant, maxArtifact } = resolveTierQuotas(
    poolMode,
    Boolean(options.unlimitedSpecial),
    lockedItems
  );
  return isValidCombo(combo, options.allowDuplicateNonUnique, maxRadiant, maxArtifact);
}

/**
 * 暴力枚举所有合法三件套组合，同时自动精选 5 套对比度最强的代表出装用于同屏曲线对比
 */
export function rankAllBuilds(
  hero: HeroDefinition,
  star: StarLevel,
  allItems: ItemDefinition[],
  ctx: CombatContext,
  options: OptimizeOptions
): {
  topBuilds: RankedBuild[];
  popularBuild: RankedBuild;
  featuredBuilds: FeaturedBuild[];
  totalEvaluated: number;
  elapsedMs: number;
} {
  const t0 = performance.now();
  const itemMap = new Map(allItems.map((i) => [i.id, i]));
  const poolMode: ItemPoolMode = options.poolMode ?? 'standard';
  const unlimitedSpecial = Boolean(options.unlimitedSpecial);

  // 计算默认热门出装作为基准线
  const popularItems = hero.popularBuildIds
    .map((id) => itemMap.get(id))
    .filter((i): i is ItemDefinition => Boolean(i));
  const popularSim = simulateCombat(hero, star, popularItems, ctx, true);

  const lockedItems = options.lockedItemIds
    .slice(0, 3)
    .map((id) => itemMap.get(id))
    .filter((i): i is ItemDefinition => Boolean(i));

  const { maxRadiant, maxArtifact } = resolveTierQuotas(
    poolMode,
    unlimitedSpecial,
    lockedItems
  );

  // 仅保留当前池子允许参与填充的候选装备（若普通模式则排除光明/神器，加速遍历）
  let lockedRad = 0;
  let lockedArt = 0;
  for (const it of lockedItems) {
    if (it.tier === 'radiant') lockedRad++;
    else if (it.tier === 'artifact') lockedArt++;
  }
  const canAddRadiant = lockedRad < maxRadiant;
  const canAddArtifact = lockedArt < maxArtifact;

  const fillableItems = allItems.filter((it) => {
    if (it.tier === 'radiant') return canAddRadiant;
    if (it.tier === 'artifact') return canAddArtifact;
    return true;
  });

  const slotsLeft = 3 - lockedItems.length;
  const candidateCombos: [ItemDefinition, ItemDefinition, ItemDefinition][] = [];

  if (slotsLeft === 0) {
    candidateCombos.push([lockedItems[0], lockedItems[1], lockedItems[2]]);
  } else if (slotsLeft === 1) {
    for (let i = 0; i < fillableItems.length; i++) {
      const combo: [ItemDefinition, ItemDefinition, ItemDefinition] = [
        lockedItems[0],
        lockedItems[1],
        fillableItems[i],
      ];
      if (isValidCombo(combo, options.allowDuplicateNonUnique, maxRadiant, maxArtifact)) {
        candidateCombos.push(combo);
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

        const combo: [ItemDefinition, ItemDefinition, ItemDefinition] = [lockedItems[0], a, b];
        if (isValidCombo(combo, options.allowDuplicateNonUnique, maxRadiant, maxArtifact)) {
          candidateCombos.push(combo);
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

          const combo: [ItemDefinition, ItemDefinition, ItemDefinition] = [a, b, c];
          if (isValidCombo(combo, options.allowDuplicateNonUnique, maxRadiant, maxArtifact)) {
            candidateCombos.push(combo);
          }
        }
      }
    }
  }

  const filteredCombos = options.requireSustain
    ? candidateCombos.filter((combo) => combo.some((i) => i.isSustain))
    : candidateCombos;

  // 第一遍快速评估（不记录时间轴数组）
  const scored = filteredCombos.map((combo) => {
    const result = simulateCombat(hero, star, combo, ctx, false);
    return { combo, result };
  });

  scored.sort((a, b) => b.result.totalDamage - a.result.totalDamage);

  const topDamage = Math.max(1, scored[0]?.result.totalDamage ?? popularSim.totalDamage);
  const popDamage = Math.max(1, popularSim.totalDamage);

  const toRanked = (
    combo: [ItemDefinition, ItemDefinition, ItemDefinition],
    rank: number
  ): RankedBuild => {
    const fullResult = simulateCombat(hero, star, combo, ctx, true);
    return {
      rank,
      itemIds: [combo[0].id, combo[1].id, combo[2].id],
      result: fullResult,
      diffFromTopPercent:
        rank === 1
          ? 0
          : +(((fullResult.totalDamage - topDamage) / topDamage) * 100).toFixed(1),
      diffFromPopularPercent: +(
        ((fullResult.totalDamage - popDamage) / popDamage) *
        100
      ).toFixed(1),
      hasSustain: combo.some((i) => i.isSustain),
    };
  };

  const topN = options.topN ?? 15;
  const topBuilds: RankedBuild[] = scored
    .slice(0, topN)
    .map((entry, idx) => toRanked(entry.combo, idx + 1));

  const popKey = comboKey(hero.popularBuildIds);
  const popularRankIndex = scored.findIndex(
    (entry) => comboKey(entry.combo.map((i) => i.id)) === popKey
  );

  const popularBuild: RankedBuild = {
    rank: popularRankIndex >= 0 ? popularRankIndex + 1 : -1,
    itemIds: hero.popularBuildIds,
    result: popularSim,
    diffFromTopPercent: +(
      ((popularSim.totalDamage - topDamage) / topDamage) *
      100
    ).toFixed(1),
    diffFromPopularPercent: 0,
    hasSustain: popularItems.some((i) => i.isSustain),
  };

  // ---- 智能挑选 5 套最具对比价值的代表出装（同屏 5 条曲线） ----
  const featuredBuilds: FeaturedBuild[] = [];
  const usedKeys = new Set<string>();

  const tryPush = (
    slotKey: FeaturedBuild['slotKey'],
    tag: string,
    subtitle: string,
    color: string,
    build: RankedBuild,
    dashed = false
  ): boolean => {
    const k = comboKey(build.itemIds);
    if (usedKeys.has(k)) return false;
    usedKeys.add(k);
    featuredBuilds.push({ slotKey, tag, subtitle, color, dashed, build });
    return true;
  };

  // 1. 常规热门出装（必留锚点）
  tryPush('popular', '常规热门', '全网主流作业基准', '#38bdf8', popularBuild, true);

  // 2. 理论巅峰神装（TOP 1）
  const topSubtitle =
    poolMode === 'radiant'
      ? '含光明武器伤害天花板'
      : poolMode === 'artifact'
        ? '含奥恩神器伤害天花板'
        : poolMode === 'all'
          ? '全装混搭伤害天花板'
          : `${ctx.duration}秒伤害天花板`;

  if (scored.length > 0) {
    const top1Key = comboKey(scored[0].combo.map((i) => i.id));
    if (!usedKeys.has(top1Key)) {
      const firstBuild = topBuilds[0] ?? toRanked(scored[0].combo, 1);
      tryPush('top1', '理论巅峰', topSubtitle, '#f5c86b', firstBuild);
    } else if (scored.length > 1) {
      const secondBuild = topBuilds[1] ?? toRanked(scored[1].combo, 2);
      tryPush('top1', '最强紧咬', '仅次于热门的极限方案', '#f5c86b', secondBuild);
    }
  }

  // 3. 8 秒快启动爆发最强（与已有不重复）
  const byBurst = [...scored]
    .map((entry, idx) => ({ entry, rank: idx + 1 }))
    .sort((a, b) => b.entry.result.burst8sDamage - a.entry.result.burst8sDamage);
  const burstCandidate = byBurst.find(
    (x) => !usedKeys.has(comboKey(x.entry.combo.map((i) => i.id)))
  );
  if (burstCandidate) {
    tryPush(
      'burst',
      '快启动爆发',
      '前8秒抢伤最猛',
      '#fb7185',
      toRanked(burstCandidate.entry.combo, burstCandidate.rank)
    );
  }

  // 4. 实战续航最优（含吸血/续航装，且不重复）
  const sustainIdx = scored.findIndex(
    (entry) =>
      entry.combo.some((i) => i.isSustain) &&
      !usedKeys.has(comboKey(entry.combo.map((i) => i.id)))
  );
  if (sustainIdx >= 0) {
    tryPush(
      'sustain',
      '实战续航',
      '兼顾吸血容错最高伤',
      '#34d399',
      toRanked(scored[sustainIdx].combo, sustainIdx + 1)
    );
  }

  // 5. 若开启了光明/奥恩池，优先给出「纯普通最优」做提升锚点；否则给「平替对照」
  let pushedSlot5 = false;
  if (poolMode !== 'standard' && lockedRad === 0 && lockedArt === 0) {
    const stdIdx = scored.findIndex(
      (entry) =>
        entry.combo.every((i) => i.tier === 'standard') &&
        !usedKeys.has(comboKey(entry.combo.map((i) => i.id)))
    );
    if (stdIdx >= 0) {
      pushedSlot5 = tryPush(
        'alt',
        '纯普通最优',
        '无光明/神器时的上限对照',
        '#c084fc',
        toRanked(scored[stdIdx].combo, stdIdx + 1)
      );
    }
  }

  if (!pushedSlot5) {
    const targetLow = topDamage * 0.82;
    const targetHigh = topDamage * 0.93;
    let altIdx = scored.findIndex(
      (entry) =>
        entry.result.totalDamage <= targetHigh &&
        entry.result.totalDamage >= targetLow &&
        !usedKeys.has(comboKey(entry.combo.map((i) => i.id)))
    );
    if (altIdx < 0) {
      for (let i = Math.min(scored.length - 1, 6); i >= 0; i--) {
        if (!usedKeys.has(comboKey(scored[i].combo.map((it) => it.id)))) {
          altIdx = i;
          break;
        }
      }
    }
    if (altIdx >= 0) {
      tryPush(
        'alt',
        '平替对照',
        '散件不胡时的备选档',
        '#c084fc',
        toRanked(scored[altIdx].combo, altIdx + 1)
      );
    }
  }

  // 兜底补齐到 5 套
  const fallbackColors = ['#f5c86b', '#fb7185', '#34d399', '#c084fc', '#fb923c'];
  for (let i = 0; i < scored.length && featuredBuilds.length < 5; i++) {
    const k = comboKey(scored[i].combo.map((it) => it.id));
    if (!usedKeys.has(k)) {
      tryPush(
        'alt',
        `备选 #${i + 1}`,
        `全组合排第 ${i + 1} 名`,
        fallbackColors[featuredBuilds.length % fallbackColors.length],
        toRanked(scored[i].combo, i + 1)
      );
    }
  }

  return {
    topBuilds,
    popularBuild,
    featuredBuilds,
    totalEvaluated: filteredCombos.length,
    elapsedMs: +(performance.now() - t0).toFixed(1),
  };
}

/**
 * 乘区稀释诊断器：输出五大乘区健康度 + 单件替换提效建议
 */
export function diagnoseBuild(
  hero: HeroDefinition,
  star: StarLevel,
  items: ItemDefinition[],
  allItems: ItemDefinition[],
  ctx: CombatContext,
  poolMode: ItemPoolMode = 'standard',
  unlimitedSpecial = false
): BuildDiagnosis {
  const sim = simulateCombat(hero, star, items, ctx, false);
  const stats = sim.finalStats;
  const isADHero = hero.archetype === 'ad_as' || hero.skillDamageType === 'physical';

  const baseAD = hero.baseAD[star - 1];
  const adRatio = stats.effectiveAD / baseAD;
  const apRatio = stats.effectiveAP / 100;

  const primaryPowerRatio = isADHero ? adRatio : apRatio;
  const primaryPowerSat = Math.min(100, Math.round(((primaryPowerRatio - 1) / 1.4) * 100));

  const asRatio = stats.peakAS / hero.baseAS;
  const asSat = Math.min(100, Math.round(((asRatio - 1) / 2.2) * 100));

  const critMult = 1 + (stats.effectiveCritChance / 100) * (stats.effectiveCritDamage / 100 - 1);
  const critSat = Math.min(100, Math.round(((critMult - 1.1) / 0.65) * 100));

  const ampSat = Math.min(100, Math.round((stats.totalDmgAmp / 65) * 100));

  const relevantRes = isADHero ? stats.effectiveArmor : stats.effectiveMR;
  const penActive = isADHero
    ? stats.effectiveArmor < ctx.targetArmor
    : stats.effectiveMR < ctx.targetMR;
  const penSat = penActive ? 82 : relevantRes >= 80 ? 18 : 55;

  const statusOf = (sat: number): 'low' | 'balanced' | 'saturated' =>
    sat >= 78 ? 'saturated' : sat <= 32 ? 'low' : 'balanced';

  const dimensions: MultiplierDimension[] = [
    {
      key: 'power',
      label: isADHero ? '攻击力乘区' : '法术强度乘区',
      valueDisplay: isADHero
        ? `${stats.effectiveAD} AD (${Math.round(adRatio * 100)}%)`
        : `${stats.effectiveAP} AP`,
      saturation: primaryPowerSat,
      status: statusOf(primaryPowerSat),
      tip:
        primaryPowerSat >= 78
          ? '基础面板已堆得很高，继续叠同乘区收益稀释明显'
          : primaryPowerSat <= 32
            ? '基础伤害面板偏薄，补高面板装收益显著'
            : '面板乘区配比健康',
    },
    {
      key: 'speed',
      label: '攻速 / 施法频率',
      valueDisplay: `峰值 ${stats.peakAS} AS · ${sim.castCount} 次技能`,
      saturation: asSat,
      status: statusOf(asSat),
      tip:
        stats.peakAS >= 4.8
          ? '已逼近 5.0 攻速上限，额外攻速严重溢出！'
          : asSat <= 32
            ? '启动与平A/回蓝频率偏慢，补羊刀/红霸符/回蓝装或魔蕴提升大'
            : '攻速与回蓝节奏顺畅',
    },
    {
      key: 'crit',
      label: '暴击期望乘区',
      valueDisplay: `${stats.effectiveCritChance}% 暴击 / ${stats.effectiveCritDamage}% 爆伤`,
      saturation: critSat,
      status: statusOf(critSat),
      tip:
        critSat <= 32
          ? '缺少技能暴击或暴击乘区偏低，无尽/法爆往往能带来质变'
          : critSat >= 78
            ? '暴击乘区已拉满，溢出暴击按 50% 转爆伤收益递减'
            : '暴击收益处于黄金区间',
    },
    {
      key: 'amp',
      label: '伤害增幅乘区',
      valueDisplay: `+${stats.totalDmgAmp}% 增伤`,
      saturation: ampSat,
      status: statusOf(ampSat),
      tip:
        ampSat <= 32
          ? '独立增伤乘区偏低，巨杀/破防者/大帽的独立乘法收益很高'
          : ampSat >= 78
            ? '增伤乘区已较高，优先补其他短板乘区'
            : '增伤乘区发挥充分',
    },
    {
      key: 'pen',
      label: isADHero ? '物理破甲穿透' : '法术减抗穿透',
      valueDisplay: penActive
        ? `已削抗（剩余 ${relevantRes}）`
        : `未破抗（目标 ${relevantRes}）`,
      saturation: penSat,
      status: penActive ? 'balanced' : relevantRes >= 80 ? 'low' : 'balanced',
      tip: penActive
        ? '抗性击碎已覆盖，切肉效率大幅提升'
        : relevantRes >= 80
          ? `目标双抗高达 ${relevantRes}，无破抗导致约 ${Math.round((1 - 100 / (100 + relevantRes)) * 100)}% 伤害被减免！`
          : '当前目标抗性较低，不急着补穿透装',
    },
  ];

  const { maxRadiant, maxArtifact } = resolveTierQuotas(poolMode, unlimitedSpecial, items);

  let bestSwap: {
    removeName: string;
    addName: string;
    gainPercent: number;
  } | null = null;

  for (let slot = 0; slot < items.length; slot++) {
    for (const candidate of allItems) {
      if (candidate.id === items[slot].id) continue;
      const nextCombo = [...items];
      nextCombo[slot] = candidate;
      if (!isValidCombo(nextCombo, true, maxRadiant, maxArtifact)) continue;
      const candidateSim = simulateCombat(hero, star, nextCombo, ctx, false);
      const gain =
        ((candidateSim.totalDamage - sim.totalDamage) / Math.max(1, sim.totalDamage)) * 100;
      if (gain > 1.5 && (!bestSwap || gain > bestSwap.gainPercent)) {
        bestSwap = {
          removeName: items[slot].shortName,
          addName: candidate.shortName,
          gainPercent: +gain.toFixed(1),
        };
      }
    }
  }

  const advice: string[] = [];
  if (bestSwap) {
    advice.push(
      `调优建议：把「${bestSwap.removeName}」换成「${bestSwap.addName}」，${ctx.duration}秒理论总伤可直接提升 +${bestSwap.gainPercent}%！`
    );
  } else {
    advice.push(`当前三件套在 ${ctx.duration} 秒模型下已经非常接近局部最优解！`);
  }

  const weakDims = dimensions.filter((d) => d.status === 'low');
  const saturatedDims = dimensions.filter((d) => d.status === 'saturated');
  if (saturatedDims.length > 0 && weakDims.length > 0) {
    advice.push(
      `乘区失衡提示：「${saturatedDims[0].label}」偏高而「${weakDims[0].label}」偏弱，把溢出属性转移到短板乘区乘法收益最高。`
    );
  }
  if (stats.omnivamp <= 0) {
    advice.push(
      '当前为纯输出极限装（0% 全能吸血），实战中若易被 AOE 波及可参考绿色「实战续航」曲线。'
    );
  }

  const headline = bestSwap
    ? `发现 +${bestSwap.gainPercent}% 换装提效空间`
    : '五大乘区配比均衡，接近当前理论上限';

  return { dimensions, headline, advice };
}
