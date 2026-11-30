import { useState } from 'react';

export interface DisplayItemLike {
  id: string;
  name: string;
  shortName: string;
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

export function ItemBadge({ item, size = 'md', showLabel = true }: ItemBadgeProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <span
      className={`item-token item-token--${size}`}
      title={`${item.name}（${item.recipe}）：${item.summary}`}
    >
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
      {showLabel && <span className="item-token-label">{item.shortName}</span>}
    </span>
  );
}
