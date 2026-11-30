import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Search,
  Sliders,
} from 'lucide-react';
import {
  ALL_DPS_ITEMS,
  ARTIFACT_DPS_ITEMS,
  ITEM_MAP,
  RADIANT_DPS_ITEMS,
  STANDARD_DPS_ITEMS,
} from './data/items.ts';
import {
  ALL_TANK_ITEMS,
  ARTIFACT_TANK_ITEMS,
  RADIANT_TANK_ITEMS,
  STANDARD_TANK_ITEMS,
  TANK_ITEM_MAP,
} from './data/tankItems.ts';
import { DEFAULT_COMBAT_CONTEXT, SAMPLE_HEROES, SEASON_META } from './data/heroes.ts';
import { diagnoseBuild, isBuildAllowedByOptions, rankAllBuilds } from './engine/optimizer.ts';
import { simulateCombat } from './engine/simulator.ts';
import {
  DEFAULT_TANK_CONTEXT,
  diagnoseTankBuild,
  isTankBuildAllowedByOptions,
  rankAllTankBuilds,
  simulateTankCombat,
  type RankedTankBuild,
  type TankCombatContext,
} from './engine/tankSimulator.ts';
import type {
  CombatContext,
  HeroDefinition,
  ItemPoolMode,
  ItemTier,
  RankedBuild,
  StarLevel,
} from './engine/types.ts';
import type { WorkerRequest, WorkerResponse } from './workers/optimizerWorker.ts';
import { BrandLogo } from './components/BrandLogo.tsx';
import { DpsChart, type ChartSeries } from './components/DpsChart.tsx';
import { HeroAvatar } from './components/HeroAvatar.tsx';
import { HeroGallery } from './components/HeroGallery.tsx';
import { ItemBadge } from './components/ItemBadge.tsx';

function sortedKey(ids: readonly string[]): string {
  return [...ids].sort().join('|');
}

export function App() {
  const [view, setView] = useState<'gallery' | 'detail'>('gallery');
  const [heroes, setHeroes] = useState<HeroDefinition[]>(SAMPLE_HEROES);
  const [selectedHeroId, setSelectedHeroId] = useState<string>(SAMPLE_HEROES[0].id);
  const [star, setStar] = useState<StarLevel>(2);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [detailMode, setDetailMode] = useState<'dps' | 'tank'>('dps');

  // 输出模式状态
  const [ctx, setCtx] = useState<CombatContext>(DEFAULT_COMBAT_CONTEXT);
  const [lockedIds, setLockedIds] = useState<string[]>([]);
  const [requireSustain, setRequireSustain] = useState<boolean>(false);
  const [allowDuplicate, setAllowDuplicate] = useState<boolean>(true);
  const [customDpsItemIds, setCustomDpsItemIds] = useState<[string, string, string] | null>(null);

  // 坦克模式状态
  const [tankCtx, setTankCtx] = useState<TankCombatContext>(DEFAULT_TANK_CONTEXT);
  const [lockedTankIds, setLockedTankIds] = useState<string[]>([]);
  const [requireUtility, setRequireUtility] = useState<boolean>(false);
  const [allowTankDuplicate, setAllowTankDuplicate] = useState<boolean>(false);
  const [customTankItemIds, setCustomTankItemIds] = useState<[string, string, string] | null>(null);

  // 异步 Web Worker 演算结果，避免大装备池阻塞主线程滑块拖动
  const [dpsOpt, setDpsOpt] = useState<ReturnType<typeof rankAllBuilds> | null>(null);
  const [tankOpt, setTankOpt] = useState<ReturnType<typeof rankAllTankBuilds> | null>(null);
  const [isComputing, setIsComputing] = useState<boolean>(false);
  const workerRef = useRef<Worker | null>(null);
  const reqIdRef = useRef<number>(0);
  const inFlightHeavyRef = useRef<boolean>(false);

  // 装备池模式（普通成装 / 含光明装 / 含奥恩神器 / 全混搭）
  const [poolMode, setPoolMode] = useState<ItemPoolMode>('standard');
  const [unlimitedSpecial, setUnlimitedSpecial] = useState<boolean>(false);
  const [pickerTab, setPickerTab] = useState<ItemTier>('standard');

  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [activeSlotKey, setActiveSlotKey] = useState<string>('top1');
  const [showWorkbench, setShowWorkbench] = useState<boolean>(false);
  const [showHeroEditor, setShowHeroEditor] = useState<boolean>(false);
  const [showAllRanks, setShowAllRanks] = useState<boolean>(false);

  const handleSelectPoolMode = (mode: ItemPoolMode) => {
    setPoolMode(mode);
    setCustomDpsItemIds(null);
    setCustomTankItemIds(null);
    if (mode === 'radiant') setPickerTab('radiant');
    else if (mode === 'artifact') setPickerTab('artifact');
    else if (mode === 'standard') setPickerTab('standard');
  };

  const baseHero = useMemo(
    () => heroes.find((h) => h.id === selectedHeroId) ?? heroes[0],
    [heroes, selectedHeroId]
  );

  const activeVariant = useMemo(() => {
    if (!baseHero.variants || baseHero.variants.length === 0) return null;
    return (
      baseHero.variants.find((v) => v.id === selectedVariantId) ?? baseHero.variants[0]
    );
  }, [baseHero, selectedVariantId]);

  const hero = useMemo<HeroDefinition>(() => {
    if (!activeVariant) return baseHero;
    return {
      ...baseHero,
      name: activeVariant.fullName,
      traits: activeVariant.traits,
      title: activeVariant.traits.join(' · ') || baseHero.title,
      avatarUrl: activeVariant.avatarUrl || baseHero.avatarUrl,
      skillDesc: activeVariant.skillDesc,
      skillBaseDamage: activeVariant.skillBaseDamage ?? baseHero.skillBaseDamage,
      skillBuff: activeVariant.skillBuff ?? baseHero.skillBuff,
      innateEffects: activeVariant.innateEffects,
    };
  }, [baseHero, activeVariant]);

  const handleOpenHero = (h: HeroDefinition) => {
    const isTank = Boolean(h.isTank || (h.role || '').includes('坦克'));
    setSelectedHeroId(h.id);
    setSelectedVariantId(h.variants?.[0]?.id ?? null);
    setDetailMode(isTank ? 'tank' : 'dps');
    setLockedIds([]);
    setLockedTankIds([]);
    setCustomDpsItemIds(null);
    setCustomTankItemIds(null);
    setActiveSlotKey('top1');
    setShowWorkbench(false);
    setCtx((prev) => ({ ...prev, skillTargets: h.defaultSkillTargets }));
    setView('detail');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSwitchMode = (mode: 'dps' | 'tank') => {
    setDetailMode(mode);
    setActiveSlotKey('top1');
    setCustomDpsItemIds(null);
    setCustomTankItemIds(null);
  };

  const updateHeroField = <K extends keyof HeroDefinition>(
    key: K,
    value: HeroDefinition[K]
  ) => {
    setHeroes((prev) =>
      prev.map((h) => (h.id === baseHero.id ? { ...h, [key]: value } : h))
    );
  };

  const updateHeroStarArray = (
    key: 'baseAD' | 'skillBaseDamage' | 'skillADRatio',
    val: number
  ) => {
    const next: [number, number, number] = [...hero[key]];
    next[star - 1] = val;

    // 多形态英雄编辑技能基伤时，精准写入当前选中的形态（避免被 activeVariant.skillBaseDamage 遮蔽或误改默认形态）
    if (key === 'skillBaseDamage' && activeVariant && baseHero.variants?.length) {
      const isDefaultVariant = activeVariant.id === baseHero.variants[0].id;
      setHeroes((prev) =>
        prev.map((h) => {
          if (h.id !== baseHero.id) return h;
          return {
            ...h,
            ...(isDefaultVariant ? { skillBaseDamage: next } : {}),
            variants: h.variants?.map((v) =>
              v.id === activeVariant.id ? { ...v, skillBaseDamage: next } : v
            ),
          };
        })
      );
      return;
    }

    updateHeroField(key, next);
  };

  const toggleLockItem = (id: string) => {
    if (detailMode === 'tank') {
      setCustomTankItemIds(null);
      setLockedTankIds((prev) => {
        const idx = prev.indexOf(id);
        if (idx >= 0) {
          const copy = [...prev];
          copy.splice(idx, 1);
          return copy;
        }
        if (prev.length >= 3) return prev;
        const target = TANK_ITEM_MAP[id];
        if (target?.unique) {
          const fam = target.baseItemId ?? target.id;
          if (prev.some((p) => (TANK_ITEM_MAP[p]?.baseItemId ?? p) === fam && TANK_ITEM_MAP[p]?.unique)) {
            return prev;
          }
        }
        return [...prev, id];
      });
      return;
    }

    setCustomDpsItemIds(null);
    setLockedIds((prev) => {
      const idx = prev.indexOf(id);
      if (idx >= 0) {
        const copy = [...prev];
        copy.splice(idx, 1);
        return copy;
      }
      if (prev.length >= 3) return prev;
      const target = ITEM_MAP[id];
      if (target?.unique) {
        const fam = target.baseItemId ?? target.id;
        if (prev.some((p) => (ITEM_MAP[p]?.baseItemId ?? p) === fam && ITEM_MAP[p]?.unique)) {
          return prev;
        }
      }
      return [...prev, id];
    });
  };

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (view !== 'detail') return;

    const isHeavy =
      poolMode === 'all' ||
      unlimitedSpecial ||
      (poolMode !== 'standard' && (detailMode === 'tank' ? tankCtx.duration : ctx.duration) >= 20);
    const delayMs = isHeavy ? 75 : 0;

    const dispatch = () => {
      const reqId = ++reqIdRef.current;

      if (typeof Worker === 'undefined') {
        if (detailMode === 'dps') {
          setDpsOpt(
            rankAllBuilds(hero, star, ALL_DPS_ITEMS, ctx, {
              lockedItemIds: lockedIds,
              requireSustain,
              allowDuplicateNonUnique: allowDuplicate,
              poolMode,
              unlimitedSpecial,
              topN: 15,
            })
          );
        } else {
          setTankOpt(
            rankAllTankBuilds(hero, star, ALL_TANK_ITEMS, tankCtx, {
              lockedItemIds: lockedTankIds,
              requireUtility,
              allowDuplicateNonUnique: allowTankDuplicate,
              poolMode,
              unlimitedSpecial,
              topN: 15,
            })
          );
        }
        setIsComputing(false);
        return;
      }

      // 若后台正在跑上一个陈旧的重型演算，直接中断重建以优先响应最新滑块值
      if (inFlightHeavyRef.current && workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
        inFlightHeavyRef.current = false;
      }

      if (!workerRef.current) {
        const w = new Worker(new URL('./workers/optimizerWorker.ts', import.meta.url), {
          type: 'module',
        });
        w.onmessage = (event: MessageEvent<WorkerResponse>) => {
          const res = event.data;
          if (res.reqId !== reqIdRef.current) return;
          inFlightHeavyRef.current = false;
          setIsComputing(false);
          if (res.mode === 'dps') {
            setDpsOpt(res.result);
          } else {
            setTankOpt(res.result);
          }
        };
        workerRef.current = w;
      }

      setIsComputing(true);
      inFlightHeavyRef.current = isHeavy;

      const payload: WorkerRequest =
        detailMode === 'dps'
          ? {
              reqId,
              mode: 'dps',
              hero,
              star,
              ctx,
              options: {
                lockedItemIds: lockedIds,
                requireSustain,
                allowDuplicateNonUnique: allowDuplicate,
                poolMode,
                unlimitedSpecial,
                topN: 15,
              },
            }
          : {
              reqId,
              mode: 'tank',
              hero,
              star,
              tankCtx,
              options: {
                lockedItemIds: lockedTankIds,
                requireUtility,
                allowDuplicateNonUnique: allowTankDuplicate,
                poolMode,
                unlimitedSpecial,
                topN: 15,
              },
            };

      workerRef.current.postMessage(payload);
    };

    if (delayMs === 0) {
      dispatch();
      return;
    }

    setIsComputing(true);
    const timer = window.setTimeout(dispatch, delayMs);
    return () => window.clearTimeout(timer);
  }, [
    view,
    detailMode,
    hero,
    star,
    ctx,
    lockedIds,
    requireSustain,
    allowDuplicate,
    tankCtx,
    lockedTankIds,
    requireUtility,
    allowTankDuplicate,
    poolMode,
    unlimitedSpecial,
  ]);

  // 自选对比套始终按当前英雄/星级/场景实时重算，并严格校验是否满足当前配额/锁装/筛选约束
  const customDpsBuild = useMemo<RankedBuild | null>(() => {
    if (!customDpsItemIds || !dpsOpt) return null;
    const items = customDpsItemIds.map((id) => ITEM_MAP[id]).filter(Boolean);
    if (items.length !== 3) return null;
    const allowed = isBuildAllowedByOptions(items, ALL_DPS_ITEMS, {
      lockedItemIds: lockedIds,
      requireSustain,
      allowDuplicateNonUnique: allowDuplicate,
      poolMode,
      unlimitedSpecial,
    });
    if (!allowed) return null;

    const sim = simulateCombat(hero, star, items, ctx, true);
    const topDamage = Math.max(
      1,
      dpsOpt.topBuilds[0]?.result.totalDamage ?? dpsOpt.popularBuild.result.totalDamage
    );
    const popDamage = Math.max(1, dpsOpt.popularBuild.result.totalDamage);
    const key = sortedKey(customDpsItemIds);
    const matched = dpsOpt.topBuilds.find((b) => sortedKey(b.itemIds) === key);
    return {
      rank: matched?.rank ?? -1,
      itemIds: customDpsItemIds,
      result: sim,
      diffFromTopPercent: +(((sim.totalDamage - topDamage) / topDamage) * 100).toFixed(1),
      diffFromPopularPercent: +(((sim.totalDamage - popDamage) / popDamage) * 100).toFixed(1),
      hasSustain: items.some((i) => i.isSustain),
    };
  }, [
    customDpsItemIds,
    dpsOpt,
    hero,
    star,
    ctx,
    lockedIds,
    requireSustain,
    allowDuplicate,
    poolMode,
    unlimitedSpecial,
  ]);

  const customTankBuild = useMemo<RankedTankBuild | null>(() => {
    if (!customTankItemIds || !tankOpt) return null;
    const items = customTankItemIds.map((id) => TANK_ITEM_MAP[id]).filter(Boolean);
    if (items.length !== 3) return null;
    const allowed = isTankBuildAllowedByOptions(items, ALL_TANK_ITEMS, {
      lockedItemIds: lockedTankIds,
      requireUtility,
      allowDuplicateNonUnique: allowTankDuplicate,
      poolMode,
      unlimitedSpecial,
    });
    if (!allowed) return null;

    const sim = simulateTankCombat(hero, star, items, tankCtx, true);
    const topEhp = Math.max(
      1,
      tankOpt.topBuilds[0]?.result.totalRawDamageAbsorbed ??
        tankOpt.popularBuild.result.totalRawDamageAbsorbed
    );
    const popEhp = Math.max(1, tankOpt.popularBuild.result.totalRawDamageAbsorbed);
    const key = sortedKey(customTankItemIds);
    const matched = tankOpt.topBuilds.find((b) => sortedKey(b.itemIds) === key);
    return {
      rank: matched?.rank ?? -1,
      itemIds: customTankItemIds,
      result: sim,
      diffFromTopPercent: +(
        ((sim.totalRawDamageAbsorbed - topEhp) / topEhp) *
        100
      ).toFixed(1),
      diffFromPopularPercent: +(
        ((sim.totalRawDamageAbsorbed - popEhp) / popEhp) *
        100
      ).toFixed(1),
      hasUtility: items.some((i) => i.isUtility),
    };
  }, [
    customTankItemIds,
    tankOpt,
    hero,
    star,
    tankCtx,
    lockedTankIds,
    requireUtility,
    allowTankDuplicate,
    poolMode,
    unlimitedSpecial,
  ]);

  // 当约束切换导致已有自选套不再合法时，及时清理选中状态
  useEffect(() => {
    if (customDpsItemIds && dpsOpt && !customDpsBuild) {
      setCustomDpsItemIds(null);
    }
  }, [customDpsItemIds, dpsOpt, customDpsBuild]);

  useEffect(() => {
    if (customTankItemIds && tankOpt && !customTankBuild) {
      setCustomTankItemIds(null);
    }
  }, [customTankItemIds, tankOpt, customTankBuild]);

  const fiveLineups = useMemo(() => {
    if (detailMode === 'tank' && tankOpt) {
      const base = tankOpt.featuredBuilds.map((f, idx) => ({
        id: `${f.slotKey}-${idx}`,
        slotKey: f.slotKey,
        tag: f.tag,
        subtitle: f.subtitle,
        color: f.color,
        dashed: f.dashed,
        itemIds: f.build.itemIds,
        primaryVal: f.build.result.totalRawDamageAbsorbed,
        secondaryVal: f.build.result.survivalSeconds,
        diffFromPopularPercent: f.build.diffFromPopularPercent,
        timeline: f.build.result.timeline,
        tankBuild: f.build,
        dpsBuild: null as RankedBuild | null,
      }));
      if (customTankBuild && base.length >= 5) {
        const customKey = sortedKey(customTankBuild.itemIds);
        const alreadyInFront = base.slice(0, 4).some((l) => sortedKey(l.itemIds) === customKey);
        if (!alreadyInFront) {
          base[4] = {
            id: 'custom-slot',
            slotKey: 'utility',
            tag: customTankBuild.rank > 0 ? `自选 #${customTankBuild.rank}` : '自选对比',
            subtitle: '榜单自选肉装（按当前场景实时重算）',
            color: '#b784f5',
            dashed: false,
            itemIds: customTankBuild.itemIds,
            primaryVal: customTankBuild.result.totalRawDamageAbsorbed,
            secondaryVal: customTankBuild.result.survivalSeconds,
            diffFromPopularPercent: customTankBuild.diffFromPopularPercent,
            timeline: customTankBuild.result.timeline,
            tankBuild: customTankBuild,
            dpsBuild: null,
          };
        }
      }
      return base;
    }

    if (dpsOpt) {
      const base = dpsOpt.featuredBuilds.map((f, idx) => ({
        id: `${f.slotKey}-${idx}`,
        slotKey: f.slotKey,
        tag: f.tag,
        subtitle: f.subtitle,
        color: f.color,
        dashed: f.dashed,
        itemIds: f.build.itemIds,
        primaryVal: f.build.result.totalDamage,
        secondaryVal: f.build.result.burst8sDamage,
        diffFromPopularPercent: f.build.diffFromPopularPercent,
        timeline: f.build.result.timeline,
        tankBuild: null as RankedTankBuild | null,
        dpsBuild: f.build,
      }));
      if (customDpsBuild && base.length >= 5) {
        const customKey = sortedKey(customDpsBuild.itemIds);
        const alreadyInFront = base.slice(0, 4).some((l) => sortedKey(l.itemIds) === customKey);
        if (!alreadyInFront) {
          base[4] = {
            id: 'custom-slot',
            slotKey: 'alt',
            tag: customDpsBuild.rank > 0 ? `自选 #${customDpsBuild.rank}` : '自选对比',
            subtitle: '榜单自选出装（按当前场景实时重算）',
            color: '#b784f5',
            dashed: false,
            itemIds: customDpsBuild.itemIds,
            primaryVal: customDpsBuild.result.totalDamage,
            secondaryVal: customDpsBuild.result.burst8sDamage,
            diffFromPopularPercent: customDpsBuild.diffFromPopularPercent,
            timeline: customDpsBuild.result.timeline,
            tankBuild: null,
            dpsBuild: customDpsBuild,
          };
        }
      }
      return base;
    }

    return [];
  }, [detailMode, tankOpt, dpsOpt, customTankBuild, customDpsBuild]);

  const activeLineup = useMemo(() => {
    return (
      fiveLineups.find((l) => l.id === activeSlotKey || l.slotKey === activeSlotKey) ??
      fiveLineups[1] ??
      fiveLineups[0]
    );
  }, [fiveLineups, activeSlotKey]);

  const chartSeries: ChartSeries[] = useMemo(
    () =>
      fiveLineups.map((l) => ({
        id: l.id,
        tag: l.tag,
        itemsSummary: l.itemIds
          .map((id) => (detailMode === 'tank' ? TANK_ITEM_MAP[id] : ITEM_MAP[id])?.shortName ?? id)
          .join('+'),
        color: l.color,
        dashed: l.dashed,
        result: {
          itemIds: l.itemIds,
          totalDamage: l.primaryVal,
          averageDPS: l.secondaryVal,
          burst8sDamage: l.secondaryVal,
          attackCount: 0,
          castCount: 0,
          breakdown: { attackDamage: 0, skillDamage: 0, onHitDamage: 0, burnDamage: 0 },
          finalStats: {
            effectiveAD: 0,
            effectiveAP: 100,
            peakAS: 1,
            effectiveCritChance: 25,
            effectiveCritDamage: 140,
            totalDmgAmp: 0,
            effectiveArmor: 0,
            effectiveMR: 0,
            omnivamp: 0,
          },
          timeline: l.timeline,
        },
      })),
    [fiveLineups, detailMode]
  );

  const diagnosis = useMemo(() => {
    if (!activeLineup) return null;
    if (detailMode === 'tank') {
      const items = activeLineup.itemIds.map((id) => TANK_ITEM_MAP[id]).filter(Boolean);
      return items.length
        ? diagnoseTankBuild(hero, star, items, ALL_TANK_ITEMS, tankCtx, poolMode, unlimitedSpecial)
        : null;
    }
    const items = activeLineup.itemIds.map((id) => ITEM_MAP[id]).filter(Boolean);
    return items.length
      ? diagnoseBuild(hero, star, items, ALL_DPS_ITEMS, ctx, poolMode, unlimitedSpecial)
      : null;
  }, [activeLineup, detailMode, hero, star, tankCtx, ctx, poolMode, unlimitedSpecial]);

  const isTankMode = detailMode === 'tank';
  const currentLocked = isTankMode ? lockedTankIds : lockedIds;
  const currentDuration = isTankMode ? tankCtx.duration : ctx.duration;
  const pickerItems = isTankMode
    ? pickerTab === 'radiant'
      ? RADIANT_TANK_ITEMS
      : pickerTab === 'artifact'
        ? ARTIFACT_TANK_ITEMS
        : STANDARD_TANK_ITEMS
    : pickerTab === 'radiant'
      ? RADIANT_DPS_ITEMS
      : pickerTab === 'artifact'
        ? ARTIFACT_DPS_ITEMS
        : STANDARD_DPS_ITEMS;
  const poolModeLabel =
    poolMode === 'standard'
      ? '普通成装池'
      : poolMode === 'radiant'
        ? unlimitedSpecial
          ? '光明装池（不限件数）'
          : '含至多1件光明装'
        : poolMode === 'artifact'
          ? unlimitedSpecial
            ? '奥恩神器池（不限件数）'
            : '含至多1件奥恩神器'
          : unlimitedSpecial
            ? '全装混搭（不限件数）'
            : '全装混搭（至多1光明+1神器）';
  const totalEvaluated = isTankMode
    ? (tankOpt?.totalEvaluated ?? 0)
    : (dpsOpt?.totalEvaluated ?? 0);
  const elapsedMs = isTankMode ? (tankOpt?.elapsedMs ?? 0) : (dpsOpt?.elapsedMs ?? 0);
  const hasNoSolution =
    !isComputing &&
    ((isTankMode && tankOpt !== null && tankOpt.totalEvaluated === 0) ||
      (!isTankMode && dpsOpt !== null && dpsOpt.totalEvaluated === 0));
  const topDiffPop = isTankMode
    ? (tankOpt?.topBuilds[0]?.diffFromPopularPercent ?? 0)
    : (dpsOpt?.topBuilds[0]?.diffFromPopularPercent ?? 0);

  const activeDpsBuild = activeLineup?.dpsBuild;
  const activeTankBuild = activeLineup?.tankBuild;
  const breakdownTotal = activeDpsBuild
    ? Math.max(1, activeDpsBuild.result.totalDamage)
    : 1;

  return (
    <>
      {/* 全局单行吸顶无边框导航 */}
      <nav className="site-nav">
        <div className="site-nav-inner">
          <button
            type="button"
            className="brand-mark"
            onClick={() => setView('gallery')}
          >
            <span className="brand-emblem">
              <BrandLogo size={32} />
            </span>
            <div>
              <div className="brand-wordmark">铲铲数值实验室</div>
              <div className="brand-meta">
                {SEASON_META.season} · v{SEASON_META.version}
              </div>
            </div>
          </button>

          <div className="nav-right">
            {view === 'gallery' ? (
              <>
                <label className="search-input-wrap">
                  <Search size={14} color="#6c778a" />
                  <input
                    type="text"
                    placeholder="搜索英雄或羁绊..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </label>

                <div className="segmented" role="group" aria-label="星级基准">
                  {([1, 2, 3] as StarLevel[]).map((s) => (
                    <button
                      key={s}
                      type="button"
                      className={`segmented-item ${star === s ? 'is-active' : ''}`}
                      onClick={() => setStar(s)}
                    >
                      {s}星
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="detail-back-btn"
                  onClick={() => setView('gallery')}
                >
                  <ArrowLeft size={15} />
                  返回图鉴
                </button>

                <div className="segmented" role="group" aria-label="演算模式">
                  <button
                    type="button"
                    className={`segmented-item ${isTankMode ? 'is-active' : ''}`}
                    onClick={() => handleSwitchMode('tank')}
                  >
                    扛伤肉装
                  </button>
                  <button
                    type="button"
                    className={`segmented-item ${!isTankMode ? 'is-active' : ''}`}
                    onClick={() => handleSwitchMode('dps')}
                  >
                    输出伤害
                  </button>
                </div>

                <div className="segmented" role="group" aria-label="英雄星级">
                  {([1, 2, 3] as StarLevel[]).map((s) => (
                    <button
                      key={s}
                      type="button"
                      className={`segmented-item ${star === s ? 'is-active' : ''}`}
                      onClick={() => {
                        setStar(s);
                      }}
                    >
                      {s}星
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </nav>

      {view === 'gallery' ? (
        <HeroGallery
          heroes={heroes}
          star={star}
          query={searchQuery}
          onSelectHero={handleOpenHero}
        />
      ) : (
        <main className="page-container">
          {/* 详情页简洁页头 */}
          <header className="detail-header">
            <div className="detail-identity">
              <HeroAvatar hero={hero} size="lg" />
              <div>
                <div className="detail-hero-line">
                  <h1 className="detail-hero-title">{hero.name}</h1>
                  <span className="detail-hero-sub">
                    {hero.archetypeLabel} · {hero.title}
                  </span>
                </div>
                <div className="detail-hero-sub tabular">
                  {isTankMode
                    ? `生命 ${hero.baseHP?.[star - 1] ?? 1400} · 护甲 ${hero.baseArmor ?? 50} · 魔抗 ${hero.baseMR ?? 50} · 法力 ${hero.startMana}/${hero.maxMana}`
                    : `基础攻击 ${hero.baseAD[star - 1]} · 攻速 ${hero.baseAS} · 法力 ${hero.startMana}/${hero.maxMana} · 锁蓝 ${hero.manaLock}s`}
                  {isComputing
                    ? ' · 后台演算中...'
                    : ` · 本地遍历 ${totalEvaluated} 套 (${elapsedMs}ms)`}
                </div>
                <p className="detail-hero-skill">
                  <strong>{hero.skillName}：</strong>
                  {hero.skillDesc}
                </p>
                {baseHero.variants && baseHero.variants.length > 1 && activeVariant && (
                  <div className="variant-bar">
                    <div className="variant-pills" role="tablist" aria-label="英雄元素形态切换">
                      {baseHero.variants.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          role="tab"
                          aria-selected={v.id === activeVariant.id}
                          className={`variant-pill ${v.id === activeVariant.id ? 'is-active' : ''}`}
                          onClick={() => {
                            setSelectedVariantId(v.id);
                          }}
                        >
                          {v.label}
                        </button>
                      ))}
                    </div>
                    <div className="variant-note">
                      <strong>当前形态机制：</strong>
                      {activeVariant.effectSummary}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="detail-controls">
              <div className="segmented" role="group" aria-label="装备池筛选">
                {(
                  [
                    ['standard', '普通成装'],
                    ['radiant', '含光明装'],
                    ['artifact', '含奥恩神器'],
                    ['all', '全装混搭'],
                  ] as const
                ).map(([modeKey, label]) => (
                  <button
                    key={modeKey}
                    type="button"
                    className={`segmented-item ${poolMode === modeKey ? 'is-active' : ''}`}
                    onClick={() => handleSelectPoolMode(modeKey)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {isTankMode ? (
                <div className="segmented" role="group" aria-label="敌方伤害构成">
                  <button
                    type="button"
                    className={`segmented-item ${tankCtx.physicalShare >= 0.7 ? 'is-active' : ''}`}
                    onClick={() => setTankCtx((p) => ({ ...p, physicalShare: 0.8 }))}
                  >
                    抗物理队
                  </button>
                  <button
                    type="button"
                    className={`segmented-item ${tankCtx.physicalShare > 0.3 && tankCtx.physicalShare < 0.7 ? 'is-active' : ''}`}
                    onClick={() => setTankCtx((p) => ({ ...p, physicalShare: 0.5 }))}
                  >
                    抗混伤
                  </button>
                  <button
                    type="button"
                    className={`segmented-item ${tankCtx.physicalShare <= 0.3 ? 'is-active' : ''}`}
                    onClick={() => setTankCtx((p) => ({ ...p, physicalShare: 0.2 }))}
                  >
                    抗法系队
                  </button>
                </div>
              ) : (
                <div className="segmented" role="group" aria-label="目标防御预设">
                  <button
                    type="button"
                    className={`segmented-item ${ctx.targetArmor <= 50 ? 'is-active' : ''}`}
                    onClick={() =>
                      setCtx((p) => ({ ...p, targetArmor: 45, targetMR: 45, targetHP: 1600 }))
                    }
                  >
                    打脆皮
                  </button>
                  <button
                    type="button"
                    className={`segmented-item ${ctx.targetArmor > 50 && ctx.targetArmor <= 120 ? 'is-active' : ''}`}
                    onClick={() =>
                      setCtx((p) => ({ ...p, targetArmor: 90, targetMR: 90, targetHP: 2400 }))
                    }
                  >
                    打常规
                  </button>
                  <button
                    type="button"
                    className={`segmented-item ${ctx.targetArmor > 120 ? 'is-active' : ''}`}
                    onClick={() =>
                      setCtx((p) => ({ ...p, targetArmor: 170, targetMR: 150, targetHP: 3800 }))
                    }
                  >
                    打大肉
                  </button>
                </div>
              )}

              <button
                type="button"
                className={`action-btn ${showWorkbench ? 'is-active' : ''}`}
                onClick={() => setShowWorkbench((v) => !v)}
              >
                <Sliders size={14} />
                <span>
                  {showWorkbench
                    ? '收起工作台'
                    : isTankMode
                      ? '锁肉装 / 调集火'
                      : '锁装备 / 调参数'}
                  {currentLocked.length > 0 ? ` (${currentLocked.length})` : ''}
                </span>
              </button>
            </div>
          </header>

          {/* 可折叠调参工作台 */}
          {showWorkbench && (
            <section className="workbench-panel">
              <div>
                <div className="panel-heading">
                  <h2>锁定手头已有{isTankMode ? '肉装' : '装备'} ({currentLocked.length}/3)</h2>
                  {currentLocked.length > 0 && (
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={() => {
                        if (isTankMode) {
                          setLockedTankIds([]);
                          setCustomTankItemIds(null);
                        } else {
                          setLockedIds([]);
                          setCustomDpsItemIds(null);
                        }
                      }}
                    >
                      <RotateCcw size={13} />
                      清空锁定
                    </button>
                  )}
                </div>

                <div className="locked-row">
                  {[0, 1, 2].map((slotIdx) => {
                    const id = currentLocked[slotIdx];
                    const item = id
                      ? isTankMode
                        ? TANK_ITEM_MAP[id]
                        : ITEM_MAP[id]
                      : null;
                    return (
                      <div
                        key={slotIdx}
                        className={`locked-slot ${item ? 'is-filled' : ''}`}
                        onClick={() => item && toggleLockItem(item.id)}
                      >
                        {item ? (
                          <ItemBadge item={item} size="sm" />
                        ) : (
                          `空槽位 ${slotIdx + 1}`
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="tab-strip equip-picker-tabs" role="tablist" aria-label="装备品阶分类">
                  {(
                    [
                      [
                        'standard',
                        '普通成装',
                        isTankMode ? STANDARD_TANK_ITEMS.length : STANDARD_DPS_ITEMS.length,
                      ],
                      [
                        'radiant',
                        '光明武器',
                        isTankMode ? RADIANT_TANK_ITEMS.length : RADIANT_DPS_ITEMS.length,
                      ],
                      [
                        'artifact',
                        '奥恩神器',
                        isTankMode ? ARTIFACT_TANK_ITEMS.length : ARTIFACT_DPS_ITEMS.length,
                      ],
                    ] as const
                  ).map(([tierKey, label, count]) => (
                    <button
                      key={tierKey}
                      type="button"
                      role="tab"
                      aria-selected={pickerTab === tierKey}
                      className={`tab-btn ${pickerTab === tierKey ? 'is-active' : ''}`}
                      onClick={() => setPickerTab(tierKey)}
                    >
                      {label}
                      <span className="tab-count tabular">{count}</span>
                    </button>
                  ))}
                </div>

                <div className="equip-grid">
                  {pickerItems.map((item) => {
                    const isSelected = currentLocked.includes(item.id);
                    const tierClass = item.tier !== 'standard' ? `is-${item.tier}` : '';
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`equip-cell ${tierClass} ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => toggleLockItem(item.id)}
                        title={`${item.name}（${item.recipe}）：${item.summary}`}
                      >
                        <span className="equip-cell-icon">
                          {item.iconUrl ? (
                            <img
                              src={item.iconUrl}
                              alt={item.shortName}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <span
                              className="item-token-dot"
                              style={{ backgroundColor: item.color }}
                            />
                          )}
                          {item.tier === 'radiant' && (
                            <span className="item-tier-pip is-radiant">光</span>
                          )}
                          {item.tier === 'artifact' && (
                            <span className="item-tier-pip is-artifact">神</span>
                          )}
                        </span>
                        <span>{item.shortName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="panel-heading">
                  <h2>{isTankMode ? '承伤环境与前排羁绊' : '实战参数与羁绊注入'}</h2>
                  {!isTankMode && (
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={() => setShowHeroEditor((v) => !v)}
                    >
                      {showHeroEditor ? '收起英雄数值' : '编辑英雄面板'}
                    </button>
                  )}
                </div>

                {isTankMode ? (
                  <>
                    <div className="switch-row">
                      <button
                        type="button"
                        className={`switch-item ${requireUtility ? 'is-on' : ''}`}
                        onClick={() => {
                          setRequireUtility((v) => !v);
                          setCustomTankItemIds(null);
                        }}
                      >
                        必带功能装 · {requireUtility ? '开' : '关'}
                      </button>
                      <button
                        type="button"
                        className={`switch-item ${allowTankDuplicate ? 'is-on' : ''}`}
                        onClick={() => {
                          setAllowTankDuplicate((v) => !v);
                          setCustomTankItemIds(null);
                        }}
                      >
                        允许重复肉装 · {allowTankDuplicate ? '开' : '关'}
                      </button>
                      {poolMode !== 'standard' && (
                        <button
                          type="button"
                          className={`switch-item ${unlimitedSpecial ? 'is-on' : ''}`}
                          onClick={() => {
                            setUnlimitedSpecial((v) => !v);
                            setCustomTankItemIds(null);
                          }}
                          title="默认贴合真实对局（至多 1 件光明装 / 1 件奥恩神器），开启后可演算 3 光明或 3 神器娱乐极限"
                        >
                          不限光明/神器件数 · {unlimitedSpecial ? '开' : '关'}
                        </button>
                      )}
                    </div>

                    <div className="sliders-grid tabular">
                      <div className="slider-field">
                        <div className="slider-label">
                          <span>同时集火人数（影响板甲）</span>
                          <strong>{tankCtx.attackersCount} 人</strong>
                        </div>
                        <input
                          type="range"
                          min={1}
                          max={5}
                          step={1}
                          value={tankCtx.attackersCount}
                          onChange={(e) =>
                            setTankCtx((p) => ({
                              ...p,
                              attackersCount: Number(e.target.value),
                            }))
                          }
                        />
                      </div>
                      <div className="slider-field">
                        <div className="slider-label">
                          <span>敌方每秒原始火力</span>
                          <strong>{tankCtx.incomingDPS} DPS</strong>
                        </div>
                        <input
                          type="range"
                          min={800}
                          max={3200}
                          step={50}
                          value={tankCtx.incomingDPS}
                          onChange={(e) =>
                            setTankCtx((p) => ({ ...p, incomingDPS: Number(e.target.value) }))
                          }
                        />
                      </div>
                      <div className="slider-field">
                        <div className="slider-label">
                          <span>敌方物理伤害占比</span>
                          <strong>
                            {Math.round(tankCtx.physicalShare * 100)}% 物 /{' '}
                            {Math.round((1 - tankCtx.physicalShare) * 100)}% 魔
                          </strong>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={10}
                          value={Math.round(tankCtx.physicalShare * 100)}
                          onChange={(e) =>
                            setTankCtx((p) => ({
                              ...p,
                              physicalShare: Number(e.target.value) / 100,
                            }))
                          }
                        />
                      </div>
                      <div className="slider-field">
                        <div className="slider-label">
                          <span>最大模拟时长</span>
                          <strong>{tankCtx.duration} 秒</strong>
                        </div>
                        <input
                          type="range"
                          min={12}
                          max={30}
                          step={1}
                          value={tankCtx.duration}
                          onChange={(e) =>
                            setTankCtx((p) => ({ ...p, duration: Number(e.target.value) }))
                          }
                        />
                      </div>
                    </div>

                    <div className="inputs-4">
                      <div className="input-box">
                        <label>羁绊额外血量</label>
                        <input
                          type="number"
                          value={tankCtx.traitHP}
                          onChange={(e) =>
                            setTankCtx((p) => ({ ...p, traitHP: Number(e.target.value) || 0 }))
                          }
                        />
                      </div>
                      <div className="input-box">
                        <label>羁绊生命 %</label>
                        <input
                          type="number"
                          value={Math.round(tankCtx.traitHPPercent * 100)}
                          onChange={(e) =>
                            setTankCtx((p) => ({
                              ...p,
                              traitHPPercent: (Number(e.target.value) || 0) / 100,
                            }))
                          }
                        />
                      </div>
                      <div className="input-box">
                        <label>羁绊双抗</label>
                        <input
                          type="number"
                          value={tankCtx.traitRes}
                          onChange={(e) =>
                            setTankCtx((p) => ({ ...p, traitRes: Number(e.target.value) || 0 }))
                          }
                        />
                      </div>
                      <div className="input-box">
                        <label>羁绊减伤 %</label>
                        <input
                          type="number"
                          value={Math.round(tankCtx.traitDurability * 100)}
                          onChange={(e) =>
                            setTankCtx((p) => ({
                              ...p,
                              traitDurability: (Number(e.target.value) || 0) / 100,
                            }))
                          }
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="switch-row">
                      <button
                        type="button"
                        className={`switch-item ${requireSustain ? 'is-on' : ''}`}
                        onClick={() => {
                          setRequireSustain((v) => !v);
                          setCustomDpsItemIds(null);
                        }}
                      >
                        必带续航装 · {requireSustain ? '开' : '关'}
                      </button>
                      <button
                        type="button"
                        className={`switch-item ${allowDuplicate ? 'is-on' : ''}`}
                        onClick={() => {
                          setAllowDuplicate((v) => !v);
                          setCustomDpsItemIds(null);
                        }}
                      >
                        允许重复装 · {allowDuplicate ? '开' : '关'}
                      </button>
                      <button
                        type="button"
                        className={`switch-item ${ctx.allySunder ? 'is-on' : ''}`}
                        onClick={() => setCtx((p) => ({ ...p, allySunder: !p.allySunder }))}
                      >
                        队友已破甲 · {ctx.allySunder ? '有' : '无'}
                      </button>
                      <button
                        type="button"
                        className={`switch-item ${ctx.allyShred ? 'is-on' : ''}`}
                        onClick={() => setCtx((p) => ({ ...p, allyShred: !p.allyShred }))}
                      >
                        队友已减抗 · {ctx.allyShred ? '有' : '无'}
                      </button>
                      <button
                        type="button"
                        className={`switch-item ${ctx.hasJeweledLotus ? 'is-on' : ''}`}
                        onClick={() =>
                          setCtx((p) => ({ ...p, hasJeweledLotus: !p.hasJeweledLotus }))
                        }
                      >
                        珠光莲花 · {ctx.hasJeweledLotus ? '开' : '关'}
                      </button>
                      {poolMode !== 'standard' && (
                        <button
                          type="button"
                          className={`switch-item ${unlimitedSpecial ? 'is-on' : ''}`}
                          onClick={() => {
                            setUnlimitedSpecial((v) => !v);
                            setCustomDpsItemIds(null);
                          }}
                          title="默认贴合真实对局（至多 1 件光明装 / 1 件奥恩神器），开启后可演算 3 光明或 3 神器娱乐极限"
                        >
                          不限光明/神器件数 · {unlimitedSpecial ? '开' : '关'}
                        </button>
                      )}
                    </div>

                    <div className="sliders-grid tabular">
                      <div className="slider-field">
                        <div className="slider-label">
                          <span>战斗时长</span>
                          <strong>{ctx.duration} 秒</strong>
                        </div>
                        <input
                          type="range"
                          min={8}
                          max={25}
                          step={1}
                          value={ctx.duration}
                          onChange={(e) =>
                            setCtx((p) => ({ ...p, duration: Number(e.target.value) }))
                          }
                        />
                      </div>
                      <div className="slider-field">
                        <div className="slider-label">
                          <span>目标双抗</span>
                          <strong>{ctx.targetArmor}</strong>
                        </div>
                        <input
                          type="range"
                          min={20}
                          max={220}
                          step={10}
                          value={ctx.targetArmor}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setCtx((p) => ({ ...p, targetArmor: v, targetMR: v }));
                          }}
                        />
                      </div>
                      <div className="slider-field">
                        <div className="slider-label">
                          <span>目标生命值</span>
                          <strong>{ctx.targetHP} HP</strong>
                        </div>
                        <input
                          type="range"
                          min={1000}
                          max={5000}
                          step={100}
                          value={ctx.targetHP}
                          onChange={(e) =>
                            setCtx((p) => ({ ...p, targetHP: Number(e.target.value) }))
                          }
                        />
                      </div>
                      <div className="slider-field">
                        <div className="slider-label">
                          <span>技能命中人数</span>
                          <strong>{ctx.skillTargets} 人</strong>
                        </div>
                        <input
                          type="range"
                          min={1}
                          max={4}
                          step={1}
                          value={ctx.skillTargets}
                          onChange={(e) =>
                            setCtx((p) => ({ ...p, skillTargets: Number(e.target.value) }))
                          }
                        />
                      </div>
                    </div>

                    <div className="inputs-4">
                      <div className="input-box">
                        <label>羁绊 AD %</label>
                        <input
                          type="number"
                          value={Math.round(ctx.traitADPercent * 100)}
                          onChange={(e) =>
                            setCtx((p) => ({
                              ...p,
                              traitADPercent: (Number(e.target.value) || 0) / 100,
                            }))
                          }
                        />
                      </div>
                      <div className="input-box">
                        <label>羁绊 AP</label>
                        <input
                          type="number"
                          value={ctx.traitAP}
                          onChange={(e) =>
                            setCtx((p) => ({ ...p, traitAP: Number(e.target.value) || 0 }))
                          }
                        />
                      </div>
                      <div className="input-box">
                        <label>羁绊攻速 %</label>
                        <input
                          type="number"
                          value={Math.round(ctx.traitASPercent * 100)}
                          onChange={(e) =>
                            setCtx((p) => ({
                              ...p,
                              traitASPercent: (Number(e.target.value) || 0) / 100,
                            }))
                          }
                        />
                      </div>
                      <div className="input-box">
                        <label>羁绊增伤 %</label>
                        <input
                          type="number"
                          value={Math.round(ctx.traitDmgAmp * 100)}
                          onChange={(e) =>
                            setCtx((p) => ({
                              ...p,
                              traitDmgAmp: (Number(e.target.value) || 0) / 100,
                            }))
                          }
                        />
                      </div>
                    </div>

                    {showHeroEditor && (
                      <div className="inputs-4">
                        <div className="input-box">
                          <label>{star}星攻击力</label>
                          <input
                            type="number"
                            value={hero.baseAD[star - 1]}
                            onChange={(e) =>
                              updateHeroStarArray('baseAD', Number(e.target.value) || 0)
                            }
                          />
                        </div>
                        <div className="input-box">
                          <label>基础攻速</label>
                          <input
                            type="number"
                            step="0.05"
                            value={hero.baseAS}
                            onChange={(e) =>
                              updateHeroField('baseAS', Number(e.target.value) || 0.5)
                            }
                          />
                        </div>
                        <div className="input-box">
                          <label>最大蓝量</label>
                          <input
                            type="number"
                            value={hero.maxMana}
                            onChange={(e) =>
                              updateHeroField('maxMana', Math.max(10, Number(e.target.value) || 10))
                            }
                          />
                        </div>
                        <div className="input-box">
                          <label>技能类型</label>
                          <select
                            value={hero.skillDamageType}
                            onChange={(e) =>
                              updateHeroField(
                                'skillDamageType',
                                e.target.value as HeroDefinition['skillDamageType']
                              )
                            }
                          >
                            <option value="physical">物理伤害</option>
                            <option value="magic">魔法伤害</option>
                            <option value="true">真实伤害</option>
                          </select>
                        </div>
                        <div className="input-box">
                          <label>{star}星固定伤(AP)</label>
                          <input
                            type="number"
                            value={hero.skillBaseDamage[star - 1]}
                            onChange={(e) =>
                              updateHeroStarArray('skillBaseDamage', Number(e.target.value) || 0)
                            }
                          />
                        </div>
                        <div className="input-box">
                          <label>{star}星AD倍率</label>
                          <input
                            type="number"
                            step="0.1"
                            value={hero.skillADRatio[star - 1]}
                            onChange={(e) =>
                              updateHeroStarArray('skillADRatio', Number(e.target.value) || 0)
                            }
                          />
                        </div>
                        <div className="input-box">
                          <label>初始蓝量</label>
                          <input
                            type="number"
                            value={hero.startMana}
                            onChange={(e) =>
                              updateHeroField('startMana', Number(e.target.value) || 0)
                            }
                          />
                        </div>
                        <div className="input-box">
                          <label>锁蓝(秒)</label>
                          <input
                            type="number"
                            step="0.1"
                            value={hero.manaLock}
                            onChange={(e) =>
                              updateHeroField('manaLock', Number(e.target.value) || 0.5)
                            }
                          />
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </section>
          )}

          {/* 核心主舞台：结论顶栏 + 5 曲线高清图 + 无缝 5 联战术面板 */}
          <section className="stage-section">
            <div className="stage-top">
              <div>
                <h2 className="stage-verdict">
                  {hasNoSolution ? (
                    <span className="stat-loss">
                      当前锁定与筛选条件冲突（0 套合法组合）
                    </span>
                  ) : isTankMode ? (
                    topDiffPop > 2 ? (
                      <>
                        理论最硬肉装比常规热门多扛{' '}
                        <span className="stat-gain">+{topDiffPop}%</span> 有效伤害
                      </>
                    ) : (
                      <>当前集火环境下，常规热门肉装已接近理论最硬上限</>
                    )
                  ) : topDiffPop > 2 ? (
                    <>
                      理论巅峰比常规热门高出{' '}
                      <span className="stat-gain">+{topDiffPop}%</span> 总伤害
                    </>
                  ) : (
                    <>当前场景下，常规热门出装已接近理论伤害上限</>
                  )}
                </h2>
                <p className="stage-verdict-sub">
                  {hasNoSolution ? (
                    <>
                      所锁装备与「{isTankMode ? '必带功能装' : '必带续航装'}」等规则互斥，下方仅保留常规热门基准线参考。{' '}
                      <button
                        type="button"
                        className="ghost-btn"
                        style={{ marginLeft: 8, padding: '2px 8px' }}
                        onClick={() => {
                          if (isTankMode) {
                            if (requireUtility) setRequireUtility(false);
                            else setLockedTankIds([]);
                          } else {
                            if (requireSustain) setRequireSustain(false);
                            else setLockedIds([]);
                          }
                        }}
                      >
                        一键解除冲突
                      </button>
                    </>
                  ) : isTankMode ? (
                    `${poolModeLabel} · ${tankCtx.attackersCount} 人集火 · ${Math.round(tankCtx.physicalShare * 100)}% 物理 / ${Math.round((1 - tankCtx.physicalShare) * 100)}% 魔法 · 划过曲线查看任意秒存活差距`
                  ) : (
                    `${poolModeLabel} · ${ctx.duration} 秒木桩 · 目标双抗 ${ctx.targetArmor} · 目标血量 ${ctx.targetHP} · 划过曲线查看任意秒反超节点`
                  )}
                </p>
              </div>

              {activeLineup && (
                <div className="stage-kpis tabular">
                  <div className="stage-kpi">
                    <div className="stage-kpi-label">
                      {isTankMode ? `理论承伤 (${activeLineup.tag})` : `总伤害 (${activeLineup.tag})`}
                    </div>
                    <div className="stage-kpi-num" style={{ color: activeLineup.color }}>
                      {activeLineup.primaryVal.toLocaleString()}
                    </div>
                  </div>
                  <div className="stage-kpi">
                    <div className="stage-kpi-label">
                      {isTankMode ? '实战存活' : '平均 DPS'}
                    </div>
                    <div className="stage-kpi-num" style={{ color: '#f2f4f7' }}>
                      {isTankMode
                        ? `${activeTankBuild?.result.survivalSeconds ?? 0}s`
                        : activeDpsBuild?.result.averageDPS ?? 0}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <DpsChart
              series={chartSeries}
              activeSeriesId={activeLineup?.id ?? ''}
              onSelectSeries={(id) => setActiveSlotKey(id)}
              duration={currentDuration}
              variant={detailMode}
            />

            {/* 5 联战术选择条 */}
            <div className="lineup-dock">
              {fiveLineups.map((l) => {
                const isSelected = l.id === activeLineup?.id;
                const diffPop = l.diffFromPopularPercent;
                return (
                  <button
                    key={l.id}
                    type="button"
                    className={`lineup-col ${isSelected ? 'is-active' : ''}`}
                    style={{ '--col-accent': l.color } as React.CSSProperties}
                    onClick={() => setActiveSlotKey(l.id)}
                  >
                    <div className="lineup-col-top">
                      <span className="lineup-col-title" style={{ color: l.color }}>
                        {l.tag}
                      </span>
                      <span
                        className={`lineup-col-delta tabular ${
                          l.slotKey === 'popular'
                            ? ''
                            : diffPop > 0
                              ? 'stat-gain'
                              : diffPop < 0
                                ? 'stat-loss'
                                : ''
                        }`}
                      >
                        {l.slotKey === 'popular'
                          ? '基准'
                          : diffPop > 0
                            ? `+${diffPop}%`
                            : `${diffPop}%`}
                      </span>
                    </div>

                    <div className="lineup-col-desc">{l.subtitle}</div>

                    <div className="lineup-col-icons">
                      {l.itemIds.map((id, i) => {
                        const item = isTankMode ? TANK_ITEM_MAP[id] : ITEM_MAP[id];
                        return item ? (
                          <ItemBadge key={`${id}-${i}`} item={item} size="sm" />
                        ) : null;
                      })}
                    </div>

                    <div className="lineup-col-foot tabular">
                      {isTankMode ? (
                        <>
                          <span>
                            扛 <strong>{l.primaryVal.toLocaleString()}</strong>
                          </span>
                          <span>
                            活 <strong>{l.secondaryVal}s</strong>
                          </span>
                        </>
                      ) : (
                        <>
                          <span>
                            总伤 <strong>{l.primaryVal.toLocaleString()}</strong>
                          </span>
                          <span>
                            8s <strong>{l.secondaryVal.toLocaleString()}</strong>
                          </span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 五大乘区诊断（编辑级两栏精密仪表） */}
          {activeLineup && diagnosis && (
            <section className="diagnosis-grid">
              <div>
                <div className="panel-heading">
                  <h2>
                    {isTankMode ? '五大坦度乘区分析' : '五大输出乘区分析'} ·{' '}
                    <span style={{ color: activeLineup.color }}>{activeLineup.tag}</span>
                  </h2>
                  <span className="panel-caption tabular">
                    {isTankMode
                      ? `${activeTankBuild?.result.castCount ?? 0} 次技能 · 盾奶 +${(activeTankBuild?.result.totalShieldAndHeal ?? 0).toLocaleString()}`
                      : `${activeDpsBuild?.result.attackCount ?? 0} 次普攻 · ${activeDpsBuild?.result.castCount ?? 0} 次技能`}
                  </span>
                </div>

                <div className="meter-list tabular">
                  {diagnosis.dimensions.map((d) => (
                    <div key={d.key} className="meter-row">
                      <div className="meter-head">
                        <span className="meter-name">{d.label}</span>
                        <span className="meter-value">{d.valueDisplay}</span>
                      </div>
                      <div className="meter-track">
                        <div
                          className={`meter-fill ${d.status}`}
                          style={{ width: `${Math.max(8, Math.min(100, d.saturation))}%` }}
                        />
                      </div>
                      <div className="meter-note">{d.tip}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="diagnosis-side">
                <div>
                  <div className="panel-heading" style={{ marginBottom: 8 }}>
                    <h2>当前方案装备与构成</h2>
                  </div>
                  <div className="hero-tile-items" style={{ gap: 12 }}>
                    {activeLineup.itemIds.map((id, i) => {
                      const item = isTankMode ? TANK_ITEM_MAP[id] : ITEM_MAP[id];
                      return item ? (
                        <ItemBadge key={`${id}-${i}`} item={item} size="lg" />
                      ) : null;
                    })}
                  </div>

                  {!isTankMode && activeDpsBuild && (
                    <div style={{ marginTop: 14 }}>
                      <div className="breakdown-strip">
                        <div
                          style={{
                            width: `${(activeDpsBuild.result.breakdown.attackDamage / breakdownTotal) * 100}%`,
                            background: '#e0b354',
                          }}
                        />
                        <div
                          style={{
                            width: `${(activeDpsBuild.result.breakdown.skillDamage / breakdownTotal) * 100}%`,
                            background: '#b784f5',
                          }}
                        />
                        <div
                          style={{
                            width: `${(activeDpsBuild.result.breakdown.onHitDamage / breakdownTotal) * 100}%`,
                            background: '#55b3f3',
                          }}
                        />
                        <div
                          style={{
                            width: `${(activeDpsBuild.result.breakdown.burnDamage / breakdownTotal) * 100}%`,
                            background: '#f06e82',
                          }}
                        />
                      </div>
                      <div className="breakdown-keys tabular">
                        <span>
                          普攻{' '}
                          {Math.round(
                            (activeDpsBuild.result.breakdown.attackDamage / breakdownTotal) * 100
                          )}
                          %
                        </span>
                        <span>
                          技能{' '}
                          {Math.round(
                            (activeDpsBuild.result.breakdown.skillDamage / breakdownTotal) * 100
                          )}
                          %
                        </span>
                        {activeDpsBuild.result.breakdown.onHitDamage > 0 && (
                          <span>
                            附伤{' '}
                            {Math.round(
                              (activeDpsBuild.result.breakdown.onHitDamage / breakdownTotal) * 100
                            )}
                            %
                          </span>
                        )}
                        {activeDpsBuild.result.breakdown.burnDamage > 0 && (
                          <span>
                            灼烧{' '}
                            {Math.round(
                              (activeDpsBuild.result.breakdown.burnDamage / breakdownTotal) * 100
                            )}
                            %
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <div className="panel-heading" style={{ marginBottom: 10 }}>
                    <h2>换装调优建议</h2>
                  </div>
                  <div className="advice-stack">
                    {diagnosis.advice.map((line, idx) => (
                      <div key={idx} className="advice-line">
                        {line}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* 进阶 TOP 15 折叠全榜 */}
          <section className="rank-section">
            <div className="panel-heading" style={{ marginBottom: 0 }}>
              <div>
                <h2>
                  完整 TOP 15 {isTankMode ? '肉装承伤排行' : '三件套伤害排行'}
                </h2>
                <span className="panel-caption">
                  点击任意一行，即可替换上方第 5 条曲线同屏对比
                </span>
              </div>
              <button
                type="button"
                className="ghost-btn"
                onClick={() => setShowAllRanks((v) => !v)}
              >
                {showAllRanks ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                {showAllRanks ? '收起全榜' : '展开全榜'}
              </button>
            </div>

            {showAllRanks && (
              <div className="rank-table-scroll">
                <table className={`rank-table tabular ${isComputing ? 'is-computing' : ''}`}>
                  <thead>
                    <tr>
                      <th>排名</th>
                      <th>三件套装备</th>
                      <th>{isTankMode ? '理论总承伤 EHP' : `${ctx.duration}秒总伤害`}</th>
                      <th>{isTankMode ? '存活时长' : '平均 DPS'}</th>
                      <th>{isTankMode ? '护盾与回血' : '8秒爆发'}</th>
                      <th>较热门出装</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hasNoSolution ? (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', color: '#a2adbe', padding: '24px 12px' }}>
                          当前筛选条件下无合法三件套组合，请放宽锁装或取消「{isTankMode ? '必带功能装' : '必带续航装'}」。
                        </td>
                      </tr>
                    ) : isTankMode && tankOpt
                      ? tankOpt.topBuilds.map((b, idx) => {
                          const bKey = sortedKey(b.itemIds);
                          const existingSlot = fiveLineups.find(
                            (l) => l.id !== 'custom-slot' && sortedKey(l.itemIds) === bKey
                          );
                          const isSelectedRow =
                            activeLineup && sortedKey(activeLineup.itemIds) === bKey;
                          return (
                            <tr
                              key={`${b.itemIds.join('-')}-${idx}`}
                              className={`rank-tr ${isSelectedRow ? 'is-selected' : ''}`}
                              onClick={() => {
                                if (isComputing) return;
                                if (existingSlot) {
                                  setActiveSlotKey(existingSlot.id);
                                } else {
                                  setCustomTankItemIds(b.itemIds);
                                  setActiveSlotKey('custom-slot');
                                }
                              }}
                            >
                              <td className={`rank-idx ${b.rank <= 3 ? 'is-top' : ''}`}>
                                #{b.rank}
                              </td>
                              <td>
                                <div className="hero-tile-items" style={{ gap: 10 }}>
                                  {b.itemIds.map((id, i) => (
                                    <ItemBadge key={`${id}-${i}`} item={TANK_ITEM_MAP[id]} size="sm" />
                                  ))}
                                </div>
                              </td>
                              <td style={{ fontWeight: 700 }}>
                                {b.result.totalRawDamageAbsorbed.toLocaleString()}
                              </td>
                              <td>{b.result.survivalSeconds}s</td>
                              <td style={{ color: '#a2adbe' }}>
                                +{b.result.totalShieldAndHeal.toLocaleString()}
                              </td>
                              <td
                                className={
                                  b.diffFromPopularPercent > 0
                                    ? 'stat-gain'
                                    : b.diffFromPopularPercent < 0
                                      ? 'stat-loss'
                                      : ''
                                }
                              >
                                {b.diffFromPopularPercent > 0
                                  ? `+${b.diffFromPopularPercent}%`
                                  : `${b.diffFromPopularPercent}%`}
                              </td>
                            </tr>
                          );
                        })
                      : dpsOpt?.topBuilds.map((b, idx) => {
                          const bKey = sortedKey(b.itemIds);
                          const existingSlot = fiveLineups.find(
                            (l) => l.id !== 'custom-slot' && sortedKey(l.itemIds) === bKey
                          );
                          const isSelectedRow =
                            activeLineup && sortedKey(activeLineup.itemIds) === bKey;
                          return (
                            <tr
                              key={`${b.itemIds.join('-')}-${idx}`}
                              className={`rank-tr ${isSelectedRow ? 'is-selected' : ''}`}
                              onClick={() => {
                                if (isComputing) return;
                                if (existingSlot) {
                                  setActiveSlotKey(existingSlot.id);
                                } else {
                                  setCustomDpsItemIds(b.itemIds);
                                  setActiveSlotKey('custom-slot');
                                }
                              }}
                            >
                              <td className={`rank-idx ${b.rank <= 3 ? 'is-top' : ''}`}>
                                #{b.rank}
                              </td>
                              <td>
                                <div className="hero-tile-items" style={{ gap: 10 }}>
                                  {b.itemIds.map((id, i) => (
                                    <ItemBadge key={`${id}-${i}`} item={ITEM_MAP[id]} size="sm" />
                                  ))}
                                </div>
                              </td>
                              <td style={{ fontWeight: 700 }}>
                                {b.result.totalDamage.toLocaleString()}
                              </td>
                              <td>{b.result.averageDPS}</td>
                              <td style={{ color: '#a2adbe' }}>
                                {b.result.burst8sDamage.toLocaleString()}
                              </td>
                              <td
                                className={
                                  b.diffFromPopularPercent > 0
                                    ? 'stat-gain'
                                    : b.diffFromPopularPercent < 0
                                      ? 'stat-loss'
                                      : ''
                                }
                              >
                                {b.diffFromPopularPercent > 0
                                  ? `+${b.diffFromPopularPercent}%`
                                  : `${b.diffFromPopularPercent}%`}
                              </td>
                            </tr>
                          );
                        })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <footer className="site-footer">
            铲铲数值实验室 · 纯前端 0.05s 步进离散引擎 · 零框架依赖，可直接迁移至微信小程序
          </footer>
        </main>
      )}
    </>
  );
}

export default App;
