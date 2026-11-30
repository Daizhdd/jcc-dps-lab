import { useId } from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

/**
 * 铲铲数值实验室 · 极简纯矢量标志「柱状金铲」
 * 45° 精工金铲轮廓 + 铲面三道由低到高递增的数据柱负空间镂空，无底框拉丝香槟金质感
 */
export function BrandLogo({ size = 32, className = '' }: BrandLogoProps) {
  const uid = useId().replace(/:/g, '');
  const gradId = `jcc-gold-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={gradId}
          x1="4"
          y1="3"
          x2="27"
          y2="28"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#fae8b6" />
          <stop offset="32%" stopColor="#e4be6a" />
          <stop offset="56%" stopColor="#f3d998" />
          <stop offset="82%" stopColor="#c6953b" />
          <stop offset="100%" stopColor="#96691e" />
        </linearGradient>
      </defs>
      <g transform="translate(-1.4 1.4) rotate(45 16 16)">
        <path
          fill={`url(#${gradId})`}
          fillRule="evenodd"
          clipRule="evenodd"
          d="M 11.1 3.2 H 20.9 Q 23.5 3.2 23.5 5.8 V 15.6 Q 23.5 16.9 22.4 17.7 L 18.4 20.3 Q 17.7 20.8 17.7 21.6 V 28.1 A 1.7 1.7 0 0 1 14.3 28.1 V 21.6 Q 14.3 20.8 13.6 20.3 L 9.6 17.7 Q 8.5 16.9 8.5 15.6 V 5.8 Q 8.5 3.2 11.1 3.2 Z M 10.9 12.4 A 1 1 0 0 1 12.9 12.4 V 14.6 A 1 1 0 0 1 10.9 14.6 Z M 15 9.8 A 1 1 0 0 1 17 9.8 V 14.6 A 1 1 0 0 1 15 14.6 Z M 19.1 7.1 A 1 1 0 0 1 21.1 7.1 V 14.6 A 1 1 0 0 1 19.1 14.6 Z"
        />
      </g>
    </svg>
  );
}
