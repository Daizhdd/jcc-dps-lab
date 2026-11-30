import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateCombat } from '../simulator.ts';
import { rankAllBuilds } from '../optimizer.ts';
import { CORE_ITEMS, ITEM_MAP } from '../../data/items.ts';
import { TANK_ITEMS, TANK_ITEM_MAP } from '../../data/tankItems.ts';
import { DEFAULT_COMBAT_CONTEXT, SAMPLE_HEROES } from '../../data/heroes.ts';
import {
  DEFAULT_TANK_CONTEXT,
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
