import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_HEROES, DEFAULT_COMBAT_CONTEXT } from '../src/data/heroes.ts';
import { CORE_ITEMS } from '../src/data/items.ts';
import { TANK_ITEMS } from '../src/data/tankItems.ts';
import { rankAllBuilds } from '../src/engine/optimizer.ts';
import { DEFAULT_TANK_CONTEXT, rankAllTankBuilds } from '../src/engine/tankSimulator.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

async function main() {
  const t0 = performance.now();
  const cache = { 1: {}, 2: {}, 3: {} };

  for (const star of [1, 2, 3]) {
    for (const hero of ALL_HEROES) {
      if (hero.isTank || hero.role?.includes('坦克')) {
        const res = rankAllTankBuilds(hero, star, TANK_ITEMS, DEFAULT_TANK_CONTEXT, {
          lockedItemIds: [],
          requireUtility: false,
          allowDuplicateNonUnique: false,
          topN: 1,
        });
        const top1 = res.topBuilds[0];
        cache[star][hero.id] = {
          mode: 'tank',
          itemIds: top1.itemIds,
          averageDPS: top1.result.totalRawDamageAbsorbed,
          survivalSeconds: top1.result.survivalSeconds,
          totalDamage: top1.result.totalRawDamageAbsorbed,
          diffFromPopularPercent: top1.diffFromPopularPercent,
        };
      } else {
        const ctx = { ...DEFAULT_COMBAT_CONTEXT, skillTargets: hero.defaultSkillTargets };
        const res = rankAllBuilds(hero, star, CORE_ITEMS, ctx, {
          lockedItemIds: [],
          requireSustain: false,
          allowDuplicateNonUnique: true,
          topN: 1,
        });
        const top1 = res.topBuilds[0];
        cache[star][hero.id] = {
          mode: 'dps',
          itemIds: top1.itemIds,
          averageDPS: top1.result.averageDPS,
          totalDamage: top1.result.totalDamage,
          diffFromPopularPercent: top1.diffFromPopularPercent,
        };
      }
    }
  }

  const outPath = path.join(ROOT, 'src', 'data', 's18GalleryCache.json');
  await fs.writeFile(outPath, JSON.stringify(cache), 'utf8');
  console.log(
    `预计算缓存完成（输出+坦克双引擎）！${ALL_HEROES.length} 英雄 x 3 星级耗时 ${Math.round(performance.now() - t0)}ms -> ${outPath}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
