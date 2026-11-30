import { ALL_DPS_ITEMS } from '../data/items.ts';
import { ALL_TANK_ITEMS } from '../data/tankItems.ts';
import { rankAllBuilds, type OptimizeOptions } from '../engine/optimizer.ts';
import {
  rankAllTankBuilds,
  type TankCombatContext,
} from '../engine/tankSimulator.ts';
import type { CombatContext, HeroDefinition, ItemPoolMode, StarLevel } from '../engine/types.ts';

export type WorkerRequest =
  | {
      reqId: number;
      mode: 'dps';
      hero: HeroDefinition;
      star: StarLevel;
      ctx: CombatContext;
      options: OptimizeOptions;
    }
  | {
      reqId: number;
      mode: 'tank';
      hero: HeroDefinition;
      star: StarLevel;
      tankCtx: TankCombatContext;
      options: {
        lockedItemIds: string[];
        requireUtility: boolean;
        allowDuplicateNonUnique: boolean;
        poolMode?: ItemPoolMode;
        unlimitedSpecial?: boolean;
        topN?: number;
      };
    };

export type WorkerResponse =
  | {
      reqId: number;
      mode: 'dps';
      result: ReturnType<typeof rankAllBuilds>;
    }
  | {
      reqId: number;
      mode: 'tank';
      result: ReturnType<typeof rankAllTankBuilds>;
    };

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (msg.mode === 'dps') {
    const result = rankAllBuilds(msg.hero, msg.star, ALL_DPS_ITEMS, msg.ctx, msg.options);
    const response: WorkerResponse = { reqId: msg.reqId, mode: 'dps', result };
    self.postMessage(response);
  } else {
    const result = rankAllTankBuilds(
      msg.hero,
      msg.star,
      ALL_TANK_ITEMS,
      msg.tankCtx,
      msg.options
    );
    const response: WorkerResponse = { reqId: msg.reqId, mode: 'tank', result };
    self.postMessage(response);
  }
};
