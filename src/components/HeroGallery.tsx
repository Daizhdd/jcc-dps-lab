import { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { ITEM_MAP } from '../data/items.ts';
import { TANK_ITEM_MAP } from '../data/tankItems.ts';
import { SEASON_META } from '../data/heroes.ts';
import galleryCacheRaw from '../data/s18GalleryCache.json' with { type: 'json' };
import type { HeroDefinition, StarLevel } from '../engine/types.ts';
import { COST_COLORS, HeroAvatar } from './HeroAvatar.tsx';
import { ItemBadge, type DisplayItemLike } from './ItemBadge.tsx';

interface CachedHeroSummary {
  mode: 'dps' | 'tank';
  itemIds: [string, string, string];
  averageDPS: number;
  survivalSeconds?: number;
  totalDamage: number;
  diffFromPopularPercent: number;
}

const GALLERY_CACHE = galleryCacheRaw as unknown as Record<
  string,
  Record<string, CachedHeroSummary>
>;

type RoleTab = 'all' | 'ad' | 'ap' | 'tank';

interface HeroGalleryProps {
  heroes: HeroDefinition[];
  star: StarLevel;
  query: string;
  onSelectHero: (hero: HeroDefinition) => void;
}

export function HeroGallery({
  heroes,
  star,
  query,
  onSelectHero,
}: HeroGalleryProps) {
  const [costFilter, setCostFilter] = useState<number>(0);
  const [roleFilter, setRoleFilter] = useState<RoleTab>('all');

  const starCache = GALLERY_CACHE[String(star)] ?? {};

  const costCounts = useMemo(() => {
    const map: Record<number, number> = { 0: heroes.length, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const h of heroes) {
      map[h.cost] = (map[h.cost] || 0) + 1;
    }
    return map;
  }, [heroes]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return heroes.filter((hero) => {
      const isTank = Boolean(hero.isTank || (hero.role || '').includes('坦克'));
      if (costFilter > 0 && hero.cost !== costFilter) return false;
      if (roleFilter === 'tank' && !isTank) return false;
      if (roleFilter === 'ad' && (isTank || hero.archetype !== 'ad_as')) return false;
      if (roleFilter === 'ap' && (isTank || hero.archetype === 'ad_as')) return false;
      if (q) {
        const variantText = (hero.variants ?? [])
          .map((v) => `${v.label} ${v.traits.join(' ')}`)
          .join(' ');
        const text = `${hero.name} ${hero.title} ${hero.role ?? ''} ${(hero.traits ?? []).join(' ')} ${variantText}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [heroes, costFilter, roleFilter, query]);

  return (
    <main className="page-container">
      <header className="gallery-header">
        <div>
          <h1 className="gallery-title">全英雄理论最优出装图鉴</h1>
          <p className="gallery-subtitle">
            覆盖 {SEASON_META.season}（v{SEASON_META.version}）全部 {heroes.length}{' '}
            位英雄。输出位演算 DPS 曲线，前排坦克演算承伤与存活曲线，点击任意棋子查看 5 套出装同屏对比。
          </p>
        </div>
      </header>

      <div className="gallery-toolbar">
        <div className="filter-tabs">
          <div className="tab-strip" role="tablist" aria-label="按费用筛选">
            {[0, 5, 4, 3, 2, 1].map((c) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={costFilter === c}
                className={`tab-btn ${costFilter === c ? 'is-active' : ''}`}
                onClick={() => setCostFilter(c)}
              >
                {c === 0 ? '全部' : `${c}费`}
                <span className="tab-count tabular">{costCounts[c]}</span>
              </button>
            ))}
          </div>

          <div className="tab-strip" role="tablist" aria-label="按定位筛选">
            {(
              [
                ['all', '全部定位'],
                ['ad', '物理输出'],
                ['ap', '法系混伤'],
                ['tank', '前排坦克'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={roleFilter === key}
                className={`tab-btn ${roleFilter === key ? 'is-active' : ''}`}
                onClick={() => setRoleFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="hero-grid">
        {filtered.map((hero) => {
          const isTank = Boolean(hero.isTank || (hero.role || '').includes('坦克'));
          const summary = starCache[hero.id];
          const itemIds = summary?.itemIds ?? hero.popularBuildIds;
          const diffPop = summary?.diffFromPopularPercent ?? 0;
          const costColor = COST_COLORS[hero.cost];

          const lookupItem = (id: string): DisplayItemLike | undefined =>
            isTank ? TANK_ITEM_MAP[id] ?? ITEM_MAP[id] : ITEM_MAP[id] ?? TANK_ITEM_MAP[id];

          return (
            <button
              key={hero.id}
              type="button"
              className="hero-tile"
              style={{ '--tile-cost-color': costColor } as React.CSSProperties}
              onClick={() => onSelectHero(hero)}
            >
              <div className="hero-tile-head">
                <HeroAvatar hero={hero} />
                <div className="hero-tile-meta">
                  <div className="hero-tile-name-line">
                    <span className="hero-tile-name">
                      {hero.name}
                      {hero.variants && hero.variants.length > 1 && (
                        <span className="hero-variant-count"> · {hero.variants.length}形态</span>
                      )}
                    </span>
                    <span className={`hero-tile-role ${isTank ? 'is-tank' : ''}`}>
                      {hero.archetypeLabel}
                    </span>
                  </div>
                  <div className="hero-tile-traits" title={hero.title}>
                    {hero.title}
                  </div>
                  <div className="hero-tile-stat tabular">
                    {isTank ? (
                      <>
                        <span>
                          承伤 <strong>{(summary?.totalDamage ?? 0).toLocaleString()}</strong>
                        </span>
                        <span>活 {summary?.survivalSeconds ?? 20}s</span>
                      </>
                    ) : (
                      <>
                        <span>
                          <strong>{summary?.averageDPS ?? 0}</strong> DPS
                        </span>
                        {diffPop > 1 && (
                          <span className="stat-gain">比热门 +{diffPop}%</span>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="hero-tile-footer">
                <div className="hero-tile-items">
                  {itemIds.map((id, i) => {
                    const item = lookupItem(id);
                    return item ? (
                      <ItemBadge key={`${id}-${i}`} item={item} size="sm" />
                    ) : null;
                  })}
                </div>
                <ChevronRight size={16} className="tile-arrow" />
              </div>
            </button>
          );
        })}
      </div>

      {filtered.length === 0 && (
        <div className="empty-box">没有找到匹配的英雄，试试更换搜索词或筛选条件。</div>
      )}

      <footer className="site-footer">
        金铲铲之战 {SEASON_META.season}（v{SEASON_META.version}）离散时间轴数值模型 · C 位输出 DPS 与前排承伤 EHP 双引擎
      </footer>
    </main>
  );
}
