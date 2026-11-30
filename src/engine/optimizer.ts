import { simulateCombat } from './simulator.ts';
import type {
  BuildDiagnosis,
  CombatContext,
  HeroDefinition,
  ItemDefinition,
  MultiplierDimension,
  RankedBuild,
  StarLevel,
} from './types.ts';

export interface OptimizeOptions {
  /** 已锁定在格子里的装备 ID（0~3 个） */
  lockedItemIds: string[];
  /** 是否要求至少包含 1 件续航装（科技枪/正义/饮血） */
  requireSustain: boolean;
  /** 是否允许同件非唯一装备重复佩戴（如双羊刀/双大帽） */
  allowDuplicateNonUnique: boolean;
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

/**
 * 判断三件装备组合是否合法（尊重唯一装备限制与重复开关）
 */
function isValidCombo(
  combo: ItemDefinition[],
  allowDuplicateNonUnique: boolean
): boolean {
  const counts = new Map<string, number>();
  for (const item of combo) {
    const next = (counts.get(item.id) ?? 0) + 1;
    if (next > 1) {
      if (item.unique || !allowDuplicateNonUnique) {
        return false;
      }
    }
    counts.set(item.id, next);
  }
  return true;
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

  // 计算默认热门出装作为基准线
  const popularItems = hero.popularBuildIds
    .map((id) => itemMap.get(id))
    .filter((i): i is ItemDefinition => Boolean(i));
  const popularSim = simulateCombat(hero, star, popularItems, ctx, true);

  const lockedItems = options.lockedItemIds
    .slice(0, 3)
    .map((id) => itemMap.get(id))
    .filter((i): i is ItemDefinition => Boolean(i));

  const slotsLeft = 3 - lockedItems.length;
  const candidateCombos: [ItemDefinition, ItemDefinition, ItemDefinition][] = [];

  if (slotsLeft === 0) {
    candidateCombos.push([lockedItems[0], lockedItems[1], lockedItems[2]]);
  } else if (slotsLeft === 1) {
    for (let i = 0; i < allItems.length; i++) {
      const combo: [ItemDefinition, ItemDefinition, ItemDefinition] = [
        lockedItems[0],
        lockedItems[1],
        allItems[i],
      ];
      if (isValidCombo(combo, options.allowDuplicateNonUnique)) {
        candidateCombos.push(combo);
      }
    }
  } else if (slotsLeft === 2) {
    for (let i = 0; i < allItems.length; i++) {
      for (let j = i; j < allItems.length; j++) {
        const combo: [ItemDefinition, ItemDefinition, ItemDefinition] = [
          lockedItems[0],
          allItems[i],
          allItems[j],
        ];
        if (isValidCombo(combo, options.allowDuplicateNonUnique)) {
          candidateCombos.push(combo);
        }
      }
    }
  } else {
    for (let i = 0; i < allItems.length; i++) {
      for (let j = i; j < allItems.length; j++) {
        for (let k = j; k < allItems.length; k++) {
          const combo: [ItemDefinition, ItemDefinition, ItemDefinition] = [
            allItems[i],
            allItems[j],
            allItems[k],
          ];
          if (isValidCombo(combo, options.allowDuplicateNonUnique)) {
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
  tryPush(
    'popular',
    '常规热门',
    '全网主流作业基准',
    '#38bdf8',
    popularBuild,
    true
  );

  // 2. 理论巅峰神装（TOP 1）
  if (scored.length > 0) {
    const top1Key = comboKey(scored[0].combo.map((i) => i.id));
    if (!usedKeys.has(top1Key)) {
      tryPush(
        'top1',
        '理论巅峰',
        `${ctx.duration}秒伤害天花板`,
        '#f5c86b',
        topBuilds[0]
      );
    } else if (scored.length > 1) {
      // 如果热门本身就是 TOP 1，展示紧咬其后的第 2 名
      tryPush(
        'top1',
        '最强紧咬',
        '仅次于热门的极限方案',
        '#f5c86b',
        topBuilds[1]
      );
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

  // 4. 实战续航最优（含科技枪/正义，且不重复）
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

  // 5. 过渡/稍次平替档（挑选大约落在总伤 82%~93% 区间且装备不完全重合的参考组合，方便看“差一点的出装差多少”）
  const targetLow = topDamage * 0.82;
  const targetHigh = topDamage * 0.93;
  let altIdx = scored.findIndex(
    (entry) =>
      entry.result.totalDamage <= targetHigh &&
      entry.result.totalDamage >= targetLow &&
      !usedKeys.has(comboKey(entry.combo.map((i) => i.id)))
  );
  if (altIdx < 0) {
    // 若锁槽位导致区间内没有，取靠后的未选方案做梯度对照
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

  // 兜底补齐到 5 套（若前面有未命中的槽位）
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
  ctx: CombatContext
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
      valueDisplay: isADHero ? `${stats.effectiveAD} AD (${Math.round(adRatio * 100)}%)` : `${stats.effectiveAP} AP`,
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
            ? '启动与平A/回蓝频率偏慢，补羊刀/红霸符/回蓝装提升大'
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
        ? `已击碎 30%（剩余 ${relevantRes}）`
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
      if (!isValidCombo(nextCombo, true)) continue;
      const candidateSim = simulateCombat(hero, star, nextCombo, ctx, false);
      const gain = ((candidateSim.totalDamage - sim.totalDamage) / Math.max(1, sim.totalDamage)) * 100;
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
    advice.push('当前为纯输出极限装（0% 全能吸血），实战中若易被 AOE 波及可参考绿色「实战续航」曲线。');
  }

  const headline = bestSwap
    ? `发现 +${bestSwap.gainPercent}% 换装提效空间`
    : '五大乘区配比均衡，接近当前理论上限';

  return { dimensions, headline, advice };
}
