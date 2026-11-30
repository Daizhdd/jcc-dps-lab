import { useState } from 'react';
import type { ItemTier } from '../engine/types.ts';

export interface DisplayItemLike {
  id: string;
  name: string;
  shortName: string;
  tier?: ItemTier;
  recipe: string;
  color: string;
  iconUrl?: string;
  summary: string;
  isSustain?: boolean;
  isUtility?: boolean;
}

interface ItemBadgeProps {
  item: DisplayItemLike;
  size?: 'sm' | 'md' | 'lg';
  showLabel?: boolean;
}

const TIER_PREFIX: Record<ItemTier, string> = {
  standard: '',
  radiant: '【光明武器】',
  artifact: '【奥恩神器】',
};

export function ItemBadge({ item, size = 'md', showLabel = true }: ItemBadgeProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const tier: ItemTier = item.tier ?? 'standard';
  const tierClass = tier !== 'standard' ? `is-${tier}` : '';
  const pipText = tier === 'radiant' ? '光' : tier === 'artifact' ? '神' : '';

  return (
    <span
      className={`item-token item-token--${size} ${tierClass}`}
      title={`${TIER_PREFIX[tier]}${item.name}（${item.recipe}）：${item.summary}`}
    >
      <span className="item-token-icon-wrap">
        {item.iconUrl && !imgFailed ? (
          <img
            src={item.iconUrl}
            alt={item.shortName}
            className="item-token-img"
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <span className="item-token-dot" style={{ backgroundColor: item.color }} />
        )}
        {pipText && <span className={`item-tier-pip ${tierClass}`}>{pipText}</span>}
      </span>
      {showLabel && <span className="item-token-label">{item.shortName}</span>}
    </span>
  );
}
