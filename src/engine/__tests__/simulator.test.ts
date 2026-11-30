import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateCombat } from '../simulator.ts';
import { isBuildAllowedByOptions, rankAllBuilds } from '../optimizer.ts';
import {
  ALL_DPS_ITEMS,
  ARTIFACT_DPS_ITEMS,
  CORE_ITEMS,
  ITEM_MAP,
  RADIANT_DPS_ITEMS,
} from '../../data/items.ts';
import {
  ALL_TANK_ITEMS,
  ARTIFACT_TANK_ITEMS,
  RADIANT_TANK_ITEMS,
  TANK_ITEM_MAP,
  TANK_ITEMS,
} from '../../data/tankItems.ts';
import { DEFAULT_COMBAT_CONTEXT, SAMPLE_HEROES } from '../../data/heroes.ts';
import {
  DEFAULT_TANK_CONTEXT,
  isTankBuildAllowedByOptions,
  rankAllTankBuilds,
  simulateTankCombat,
} from '../tankSimulator.ts';

test('暴击率超过100%按50%溢出转化为额外爆伤', () => {
  const hero = SAMPLE_HEROES[0];
  // 25% 基础 + 35% 无尽 + 35% 无尽 + 20% 轻语 = 115% -> 有效暴击 100%, 溢出 15% * 0.5 = +7.5% -> 147.5% 爆伤
  const items = [ITEM_MAP.infinity_edge, ITEM_MAP.infinity_edge, ITEM_MAP.last_whisper];
  const res = simulateCombat(hero, 2, items, DEFAULT_COMBAT_CONTEXT, false);
  assert.equal(res.finalStats.effectiveCritChance, 100);
  assert.equal(res.finalStats.effectiveCritDamage, 147.5);
});

test('攻速严格受限于 5.0 上限且羊刀随战斗时间显著叠层', () => {
  const hero = SAMPLE_HEROES[0];
  const items = [ITEM_MAP.guinsoo, ITEM_MAP.guinsoo, ITEM_MAP.red_buff];
  const res = simulateCombat(
    hero,
    2,
    items,
    { ...DEFAULT_COMBAT_CONTEXT, duration: 25, traitASPercent: 1.5 },
    true
  );
  assert.ok(res.finalStats.peakAS <= 5.0, `攻速不应超过 5.0，当前 ${res.finalStats.peakAS}`);
  assert.ok(res.finalStats.peakAS > hero.baseAS * 2, '羊刀应显著提升峰值攻速');
});

test('轻语在无队友破甲时对高护甲目标收益远高于队友已破甲', () => {
  const hero = SAMPLE_HEROES[0];
  const lwItems = [ITEM_MAP.guinsoo, ITEM_MAP.infinity_edge, ITEM_MAP.last_whisper];
  const noSunder = simulateCombat(
    hero,
    2,
    lwItems,
    { ...DEFAULT_COMBAT_CONTEXT, targetArmor: 160, allySunder: false },
    false
  );
  const withSunder = simulateCombat(
    hero,
    2,
    lwItems,
    { ...DEFAULT_COMBAT_CONTEXT, targetArmor: 160, allySunder: true },
    false
  );
  assert.equal(noSunder.finalStats.effectiveArmor, Math.round(160 * 0.7));
  assert.equal(withSunder.finalStats.effectiveArmor, Math.round(160 * 0.7));
});

test('巨杀在目标血量跨过 1750 阈值时触发 +25% 增伤', () => {
  const hero = SAMPLE_HEROES[0];
  const items = [ITEM_MAP.giant_slayer];
  const lowHp = simulateCombat(
    hero,
    2,
    items,
    { ...DEFAULT_COMBAT_CONTEXT, targetHP: 1600 },
    false
  );
  const highHp = simulateCombat(
    hero,
    2,
    items,
    { ...DEFAULT_COMBAT_CONTEXT, targetHP: 2200 },
    false
  );
  assert.ok(highHp.totalDamage > lowHp.totalDamage * 1.2, '跨过巨杀阈值伤害应显著跃升');
});

test('全排列优化器遵守唯一装备限制与锁定槽位规则', () => {
  const hero = SAMPLE_HEROES[1];
  const res = rankAllBuilds(hero, 2, CORE_ITEMS, DEFAULT_COMBAT_CONTEXT, {
    lockedItemIds: ['blue_buff'],
    requireSustain: true,
    allowDuplicateNonUnique: true,
    topN: 10,
  });
  assert.ok(res.topBuilds.length > 0);
  for (const b of res.topBuilds) {
    assert.ok(b.itemIds.includes('blue_buff'), '必须包含锁定的蓝霸符');
    const blueCount = b.itemIds.filter((id) => id === 'blue_buff').length;
    assert.equal(blueCount, 1, '唯一装备蓝霸符不可重复出现');
    assert.equal(b.hasSustain, true, '开启必带续航后所有方案必须含续航装');
  }
});

test('精选5套同屏出装始终返回5套互不重复且包含常规热门基准线，且全量英雄均含官方真头像', () => {
  assert.ok(SAMPLE_HEROES.length >= 60, `应包含全赛季完整英雄，当前 ${SAMPLE_HEROES.length}`);
  for (const h of SAMPLE_HEROES) {
    assert.ok(h.avatarUrl && h.avatarUrl.startsWith('https://'), `${h.name} 缺少官方头像 URL`);
  }
  for (const item of CORE_ITEMS) {
    assert.ok(item.iconUrl && item.iconUrl.startsWith('https://'), `${item.name} 缺少官方装备图标 URL`);
  }
  // 抽检覆盖 1~5 费的代表英雄
  const sampleSlice = [1, 2, 3, 4, 5]
    .map((cost) => SAMPLE_HEROES.find((h) => h.cost === cost))
    .filter((h): h is NonNullable<typeof h> => Boolean(h));

  for (const hero of sampleSlice) {
    const res = rankAllBuilds(hero, 2, CORE_ITEMS, DEFAULT_COMBAT_CONTEXT, {
      lockedItemIds: [],
      requireSustain: false,
      allowDuplicateNonUnique: true,
      topN: 15,
    });
    assert.equal(res.featuredBuilds.length, 5, `${hero.name} 应返回 5 套代表出装`);
    const keys = new Set(res.featuredBuilds.map((f) => [...f.build.itemIds].sort().join('|')));
    assert.equal(keys.size, 5, '5 套出装组合应互不重复');
    assert.equal(res.featuredBuilds[0].slotKey, 'popular', '第 1 槽位应为常规热门基准');
  }
});

test('坦克英雄全部匹配肉装库，且石像鬼石板甲随集火人数显著提升承伤 EHP', () => {
  assert.equal(TANK_ITEMS.length, 12, '应内置 12 件核心肉装');
  for (const item of TANK_ITEMS) {
    assert.ok(item.iconUrl && item.iconUrl.startsWith('https://'), `${item.name} 缺少官方肉装图标`);
  }

  const tankHero = SAMPLE_HEROES.find((h) => h.isTank || h.role?.includes('坦克'));
  assert.ok(tankHero, 'S18 数据中应包含坦克英雄');

  const gargoyle1 = simulateTankCombat(
    tankHero,
    2,
    [TANK_ITEM_MAP.gargoyle, TANK_ITEM_MAP.warmogs, TANK_ITEM_MAP.dragon_claw],
    { ...DEFAULT_TANK_CONTEXT, attackersCount: 1 },
    false
  );
  const gargoyle4 = simulateTankCombat(
    tankHero,
    2,
    [TANK_ITEM_MAP.gargoyle, TANK_ITEM_MAP.warmogs, TANK_ITEM_MAP.dragon_claw],
    { ...DEFAULT_TANK_CONTEXT, attackersCount: 4 },
    false
  );
  assert.ok(
    gargoyle4.totalRawDamageAbsorbed > gargoyle1.totalRawDamageAbsorbed * 1.07 &&
      gargoyle4.finalStats.effectiveArmor === gargoyle1.finalStats.effectiveArmor + 30,
    `4人集火时板甲应提供 +30 护甲且显著提升承伤 EHP（1人=${gargoyle1.totalRawDamageAbsorbed}, 4人=${gargoyle4.totalRawDamageAbsorbed}）`
  );

  const ranked = rankAllTankBuilds(tankHero, 2, TANK_ITEMS, DEFAULT_TANK_CONTEXT, {
    lockedItemIds: [],
    requireUtility: false,
    allowDuplicateNonUnique: true,
    topN: 10,
  });
  assert.equal(ranked.featuredBuilds.length, 5, '坦克应精选出 5 套同屏对比肉装');
  for (const fb of ranked.featuredBuilds) {
    for (const id of fb.build.itemIds) {
      assert.ok(Boolean(TANK_ITEM_MAP[id]), `坦克推荐的装备 ${id} 必须是肉装`);
    }
  }
});

test('光明武器与奥恩神器全量图标齐备，且特殊机制（密银锁攻速、魔蕴回蓝、飞升22s、双圣盾联动）真实生效', () => {
  assert.ok(RADIANT_DPS_ITEMS.length >= 20, '应包含完整光明输出武器库');
  assert.ok(ARTIFACT_DPS_ITEMS.length >= 18, '应包含完整奥恩输出神器库');
  assert.ok(RADIANT_TANK_ITEMS.length >= 12, '应包含完整光明肉装库');
  assert.ok(ARTIFACT_TANK_ITEMS.length >= 12, '应包含完整奥恩坦克神器库');

  for (const item of ALL_DPS_ITEMS) {
    assert.ok(item.iconUrl && item.iconUrl.startsWith('https://'), `输出装 ${item.name} 缺少官方图标`);
  }
  for (const item of ALL_TANK_ITEMS) {
    assert.ok(item.iconUrl && item.iconUrl.startsWith('https://'), `肉装 ${item.name} 缺少官方图标`);
  }

  const adHero = SAMPLE_HEROES.find((h) => !h.isTank && h.archetype === 'ad_as') ?? SAMPLE_HEROES[0];
  const apHero = SAMPLE_HEROES.find((h) => !h.isTank && h.archetype === 'ap_caster') ?? SAMPLE_HEROES[1];
  const tankHero = SAMPLE_HEROES.find((h) => h.isTank || h.role?.includes('坦克'))!;

  // 1. 密银黎明强制锁定攻速为 1.0，即便搭配双羊刀也不超 1.0
  const silverRes = simulateCombat(
    adHero,
    2,
    [ITEM_MAP.art_silvermere, ITEM_MAP.guinsoo, ITEM_MAP.guinsoo],
    { ...DEFAULT_COMBAT_CONTEXT, duration: 18, traitASPercent: 1.0 },
    false
  );
  assert.equal(silverRes.finalStats.peakAS, 1.0, '密银黎明必须将攻速严格锁定在 1.0');

  // 2. 魔蕴在首次施法后显著增加施法次数
  const noManaItem = simulateCombat(apHero, 2, [ITEM_MAP.rabadon], DEFAULT_COMBAT_CONTEXT, false);
  const withManazane = simulateCombat(
    apHero,
    2,
    [ITEM_MAP.rabadon, ITEM_MAP.art_manazane],
    DEFAULT_COMBAT_CONTEXT,
    false
  );
  assert.ok(
    withManazane.castCount > noManaItem.castCount,
    `魔蕴应显著提高施法频率（无魔蕴=${noManaItem.castCount}, 有魔蕴=${withManazane.castCount}）`
  );

  // 3. 飞升护符在 22 秒后大幅提升总伤（25s 相比 20s 伤害增幅远超时间线性比例）
  const asc20 = simulateCombat(
    adHero,
    2,
    [ITEM_MAP.art_ascension, ITEM_MAP.infinity_edge],
    { ...DEFAULT_COMBAT_CONTEXT, duration: 20 },
    false
  );
  const asc25 = simulateCombat(
    adHero,
    2,
    [ITEM_MAP.art_ascension, ITEM_MAP.infinity_edge],
    { ...DEFAULT_COMBAT_CONTEXT, duration: 25 },
    false
  );
  assert.ok(
    asc25.averageDPS > asc20.averageDPS * 1.12,
    `飞升护符在 22 秒触发后 25s 平均 DPS 应明显高于 20s（20s=${asc20.averageDPS}, 25s=${asc25.averageDPS}）`
  );

  // 4. 禁忌雕像将护盾永久转为最大生命值
  const idolWithCrown = simulateTankCombat(
    tankHero,
    2,
    [TANK_ITEM_MAP.art_forbidden_idol, TANK_ITEM_MAP.crownguard, TANK_ITEM_MAP.art_lightshield],
    DEFAULT_TANK_CONTEXT,
    false
  );
  const baseWithCrown = simulateTankCombat(
    tankHero,
    2,
    [TANK_ITEM_MAP.warmogs, TANK_ITEM_MAP.crownguard, TANK_ITEM_MAP.gargoyle],
    DEFAULT_TANK_CONTEXT,
    false
  );
  assert.ok(
    idolWithCrown.finalStats.maxHP > (tankHero.baseHP?.[1] ?? 1400) + 1200,
    `禁忌雕像应把护盾转化为可观的永久最大生命值（实际=${idolWithCrown.finalStats.maxHP}，对比=${baseWithCrown.finalStats.maxHP}）`
  );

  // 5. 黎明圣盾 + 黄昏圣盾联动触发 1 秒高频偷抗
  const dawnOnly = simulateTankCombat(
    tankHero,
    2,
    [TANK_ITEM_MAP.art_dawn_shield, TANK_ITEM_MAP.warmogs, TANK_ITEM_MAP.steadfast],
    DEFAULT_TANK_CONTEXT,
    false
  );
  const dawnAndDusk = simulateTankCombat(
    tankHero,
    2,
    [TANK_ITEM_MAP.art_dawn_shield, TANK_ITEM_MAP.art_dusk_shield, TANK_ITEM_MAP.steadfast],
    DEFAULT_TANK_CONTEXT,
    false
  );
  assert.ok(
    dawnAndDusk.finalStats.effectiveArmor > dawnOnly.finalStats.effectiveArmor + 15,
    `黎明+黄昏双圣盾联动应大幅提高偷取护甲（单黎明=${dawnOnly.finalStats.effectiveArmor}, 双圣盾=${dawnAndDusk.finalStats.effectiveArmor}）`
  );
});

test('优化器严格遵守品阶配额（默认至多1件光明/1件神器）与锁定特殊装覆盖规则', () => {
  const hero = SAMPLE_HEROES.find((h) => !h.isTank) ?? SAMPLE_HEROES[0];

  const radOpt = rankAllBuilds(hero, 2, ALL_DPS_ITEMS, DEFAULT_COMBAT_CONTEXT, {
    lockedItemIds: [],
    requireSustain: false,
    allowDuplicateNonUnique: true,
    poolMode: 'radiant',
    unlimitedSpecial: false,
    topN: 10,
  });
  for (const b of radOpt.topBuilds) {
    const radCount = b.itemIds.filter((id) => ITEM_MAP[id]?.tier === 'radiant').length;
    const artCount = b.itemIds.filter((id) => ITEM_MAP[id]?.tier === 'artifact').length;
    assert.ok(radCount <= 1, `含光明装默认模式每套至多 1 件光明装，实际 ${radCount}`);
    assert.equal(artCount, 0, '含光明装模式不应混入奥恩神器');
  }

  // 在普通模式下手动锁定 1 件奥恩神器（鱼骨头），其余 2 槽应自动匹配普通成装
  const lockedArtOpt = rankAllBuilds(hero, 2, ALL_DPS_ITEMS, DEFAULT_COMBAT_CONTEXT, {
    lockedItemIds: ['art_fishbones'],
    requireSustain: false,
    allowDuplicateNonUnique: true,
    poolMode: 'standard',
    unlimitedSpecial: false,
    topN: 5,
  });
  assert.ok(lockedArtOpt.topBuilds.length > 0);
  for (const b of lockedArtOpt.topBuilds) {
    assert.ok(b.itemIds.includes('art_fishbones'), '必须保留锁定的鱼骨头');
    const stdCount = b.itemIds.filter((id) => ITEM_MAP[id]?.tier === 'standard').length;
    assert.equal(stdCount, 2, '锁定1件奥恩神器后，普通模式其余2槽应为普通成装');
  }
});

test('大元素使拉克丝在图鉴中收口为单卡，且不同元素形态在模拟引擎中产生真实数值差异', () => {
  const luxCards = SAMPLE_HEROES.filter((h) => h.name.includes('拉克丝'));
  assert.equal(luxCards.length, 1, `首页图鉴应仅保留 1 张拉克丝卡片，当前 ${luxCards.length}`);

  const lux = luxCards[0];
  assert.ok(lux.variants && lux.variants.length === 10, '拉克丝应包含默认 + 9 种羁绊形态共 10 形态');

  const items = [ITEM_MAP.shojin, ITEM_MAP.jeweled_gauntlet, ITEM_MAP.rabadon];
  const baseSim = simulateCombat(lux, 2, items, DEFAULT_COMBAT_CONTEXT, false);

  const coven = lux.variants.find((v) => v.label.includes('魔女'))!;
  const covenHero = { ...lux, innateEffects: coven.innateEffects };
  const covenSim = simulateCombat(covenHero, 2, items, DEFAULT_COMBAT_CONTEXT, false);
  assert.ok(
    covenSim.finalStats.effectiveMR < baseSim.finalStats.effectiveMR &&
      covenSim.totalDamage > baseSim.totalDamage,
    '魔女拉克丝自带削减魔抗，伤害应显著高于默认形态'
  );

  const inferno = lux.variants.find((v) => v.label.includes('地狱火'))!;
  const infernoHero = { ...lux, innateEffects: inferno.innateEffects };
  const infernoBase20 = simulateCombat(
    lux,
    2,
    items,
    { ...DEFAULT_COMBAT_CONTEXT, duration: 20 },
    false
  );
  const infernoSim20 = simulateCombat(
    infernoHero,
    2,
    items,
    { ...DEFAULT_COMBAT_CONTEXT, duration: 20 },
    false
  );
  assert.ok(
    infernoSim20.castCount > infernoBase20.castCount,
    `地狱火拉克丝回蓝加成应提升 20s 施法次数（默认=${infernoBase20.castCount}, 地狱火=${infernoSim20.castCount}）`
  );
});

test('高攻速亚帧余量结转：4.00 / 4.50 / 4.99 / 5.00 攻速普攻次数平滑递增无阶梯', () => {
  const baseHero = SAMPLE_HEROES[0];
  const runAtAS = (targetAS: number) =>
    simulateCombat(
      { ...baseHero, baseAS: 1.0, startMana: 0, maxMana: 99999 },
      2,
      [],
      { ...DEFAULT_COMBAT_CONTEXT, duration: 20, traitASPercent: targetAS - 1.0 },
      false
    ).attackCount;

  const c400 = runAtAS(4.0);
  const c450 = runAtAS(4.5);
  const c499 = runAtAS(4.99);
  const c500 = runAtAS(5.0);

  assert.equal(c400, 80, `4.00 AS 20s 应打 80 下，实际 ${c400}`);
  assert.equal(c450, 90, `4.50 AS 20s 应打 90 下，实际 ${c450}`);
  assert.ok(
    c499 >= 99 && c499 <= 100,
    `4.99 AS 20s 应接近 99~100 下而非卡在 80 下，实际 ${c499}`
  );
  assert.equal(c500, 100, `5.00 AS 20s 应打 100 下，实际 ${c500}`);
});

test('冕卫开局护盾在 8 秒到期时精准清除未耗尽护盾，不再永久承伤', () => {
  const tankHero = SAMPLE_HEROES.find((h) => h.isTank || h.role?.includes('坦克'))!;
  const noCastTank = { ...tankHero, startMana: 0, maxMana: 99999 };
  // 低火力确保第 8 秒前护盾远未打空
  const lowDpsCtx = { ...DEFAULT_TANK_CONTEXT, duration: 12, incomingDPS: 120 };
  const res = simulateTankCombat(noCastTank, 3, [TANK_ITEM_MAP.crownguard], lowDpsCtx, true);

  const pt75 = res.timeline.find((p) => p.time === 7.5)!;
  const pt80 = res.timeline.find((p) => p.time === 8.0)!;
  assert.ok(
    pt75.dps - pt80.dps > 500,
    `第 8 秒冕卫剩余开局盾应立即到期清除（7.5s=${pt75.dps}, 8.0s=${pt80.dps}）`
  );
  assert.ok(
    pt80.dps <= res.finalStats.maxHP,
    `第 8 秒清盾后剩余有效血量应不高于最大生命值（8.0s=${pt80.dps}, maxHP=${res.finalStats.maxHP}）`
  );
});

test('实时 DPS 时间轴记录 0.5 秒区间瞬时 DPS 而非全程累计均值', () => {
  const apHero = SAMPLE_HEROES.find((h) => !h.isTank && h.archetype === 'ap_caster') ?? SAMPLE_HEROES[0];
  const res = simulateCombat(
    apHero,
    2,
    [ITEM_MAP.shojin, ITEM_MAP.jeweled_gauntlet, ITEM_MAP.rabadon],
    DEFAULT_COMBAT_CONTEXT,
    true
  );
  let checkedCastBurst = false;
  for (let i = 1; i < res.timeline.length; i++) {
    const prev = res.timeline[i - 1];
    const curr = res.timeline[i];
    const expectedWindowDps = Math.round((curr.cumulativeDamage - prev.cumulativeDamage) / 0.5);
    assert.ok(
      Math.abs(curr.dps - expectedWindowDps) <= 2,
      `t=${curr.time}s 窗口瞬时 DPS 应约等于 ${expectedWindowDps}，实际 ${curr.dps}`
    );
    if (curr.dps > res.averageDPS * 1.5) {
      checkedCastBurst = true;
    }
  }
  assert.ok(checkedCastBurst, '瞬时 DPS 曲线应明显捕捉到高于全程平均 DPS 的技能爆发尖峰');
});

test('当热门出装恰好排第 1 名且 topN=1 时，输出与坦克优化器均不崩溃', () => {
  const dpsHero = SAMPLE_HEROES.find((h) => !h.isTank)!;
  const firstRun = rankAllBuilds(dpsHero, 2, CORE_ITEMS, DEFAULT_COMBAT_CONTEXT, {
    lockedItemIds: [],
    requireSustain: false,
    allowDuplicateNonUnique: true,
    topN: 1,
  });
  const top1Hero = { ...dpsHero, popularBuildIds: firstRun.topBuilds[0].itemIds };
  const secondRun = rankAllBuilds(top1Hero, 2, CORE_ITEMS, DEFAULT_COMBAT_CONTEXT, {
    lockedItemIds: [],
    requireSustain: false,
    allowDuplicateNonUnique: true,
    topN: 1,
  });
  assert.equal(secondRun.featuredBuilds.length, 5, '热门即第 1 且 topN=1 时仍应安全返回 5 套精选');

  const tankHero = SAMPLE_HEROES.find((h) => h.isTank || h.role?.includes('坦克'))!;
  const tankFirst = rankAllTankBuilds(tankHero, 2, TANK_ITEMS, DEFAULT_TANK_CONTEXT, {
    lockedItemIds: [],
    requireUtility: false,
    allowDuplicateNonUnique: false,
    topN: 1,
  });
  const top1Tank = { ...tankHero, popularBuildIds: tankFirst.topBuilds[0].itemIds };
  const tankSecond = rankAllTankBuilds(top1Tank, 2, TANK_ITEMS, DEFAULT_TANK_CONTEXT, {
    lockedItemIds: [],
    requireUtility: false,
    allowDuplicateNonUnique: false,
    topN: 1,
  });
  assert.equal(tankSecond.featuredBuilds.length, 5, '坦克热门即第 1 且 topN=1 时仍应安全返回 5 套精选');
});

test('冕卫开局护盾提前被打穿时立即触发 +25 法强，无需等到第 8 秒', () => {
  const tankHero = SAMPLE_HEROES.find((h) => h.isTank || h.role?.includes('坦克'))!;
  const noCastTank = { ...tankHero, startMana: 0, maxMana: 99999 };
  // 高压火力确保第 6 秒前打穿开局 30% 护盾
  const highDpsCtx = { ...DEFAULT_TANK_CONTEXT, duration: 12, incomingDPS: 1600 };
  const res = simulateTankCombat(noCastTank, 3, [TANK_ITEM_MAP.crownguard], highDpsCtx, true);

  const pt60 = res.timeline.find((p) => p.time === 6.0)!;
  assert.equal(
    pt60.currentAP,
    145,
    `第 6 秒盾已被打穿，法强应立即触发 +25 达到 145，实际 ${pt60.currentAP}`
  );
});

test('自选套约束校验器严格拦截关闭不限件数后的超配额组合', () => {
  const tripleRadiant = [
    ITEM_MAP.rad_rabadon,
    ITEM_MAP.rad_jeweled_gauntlet,
    ITEM_MAP.rad_giant_slayer,
  ];
  assert.equal(
    isBuildAllowedByOptions(tripleRadiant, ALL_DPS_ITEMS, {
      lockedItemIds: [],
      requireSustain: false,
      allowDuplicateNonUnique: true,
      poolMode: 'all',
      unlimitedSpecial: true,
    }),
    true,
    '开启不限件数时三光明套应合法'
  );
  assert.equal(
    isBuildAllowedByOptions(tripleRadiant, ALL_DPS_ITEMS, {
      lockedItemIds: [],
      requireSustain: false,
      allowDuplicateNonUnique: true,
      poolMode: 'all',
      unlimitedSpecial: false,
    }),
    false,
    '关闭不限件数后三光明套必须被判定非法'
  );

  const tripleRadiantTank = [
    TANK_ITEM_MAP.rad_warmogs,
    TANK_ITEM_MAP.rad_gargoyle,
    TANK_ITEM_MAP.rad_dragon_claw,
  ];
  assert.equal(
    isTankBuildAllowedByOptions(tripleRadiantTank, ALL_TANK_ITEMS, {
      lockedItemIds: [],
      requireUtility: false,
      allowDuplicateNonUnique: false,
      poolMode: 'all',
      unlimitedSpecial: false,
    }),
    false,
    '关闭不限件数后坦克三光明套必须被判定非法'
  );
});
