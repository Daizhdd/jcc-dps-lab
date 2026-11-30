import { useState } from 'react';
import type { HeroDefinition } from '../engine/types.ts';

export const COST_COLORS: Record<HeroDefinition['cost'], string> = {
  1: '#8b95a5',
  2: '#38b87c',
  3: '#4da3e8',
  4: '#b774e8',
  5: '#e0b354',
};

interface HeroAvatarProps {
  hero: HeroDefinition;
  size?: 'sm' | 'md' | 'lg';
}

export function HeroAvatar({ hero, size = 'md' }: HeroAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const costColor = COST_COLORS[hero.cost];
  const dim = size === 'lg' ? 68 : size === 'sm' ? 40 : 58;
  const char = hero.name.slice(0, 1);

  return (
    <div
      className="hero-avatar"
      style={{
        width: dim,
        height: dim,
        borderColor: costColor,
      }}
    >
      {hero.avatarUrl && !imgFailed ? (
        <img
          src={hero.avatarUrl}
          alt={hero.name}
          className="hero-avatar-img"
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span className="hero-avatar-char" style={{ fontSize: size === 'lg' ? 24 : 20 }}>
          {char}
        </span>
      )}
      <span
        className="hero-avatar-cost tabular"
        style={{ backgroundColor: costColor }}
      >
        {hero.cost}
      </span>
    </div>
  );
}
