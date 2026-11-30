import { useEffect, useMemo, useState } from 'react';
import type { SimulationResult } from '../engine/types.ts';

export interface ChartSeries {
  id: string;
  tag: string;
  itemsSummary: string;
  color: string;
  dashed?: boolean;
  result: SimulationResult;
}

interface DpsChartProps {
  series: ChartSeries[];
  activeSeriesId: string;
  onSelectSeries: (id: string) => void;
  duration: number;
  variant?: 'dps' | 'tank';
}

export function DpsChart({
  series,
  activeSeriesId,
  onSelectSeries,
  duration,
  variant = 'dps',
}: DpsChartProps) {
  const isTank = variant === 'tank';
  // 坦克模式默认优先展示「存活血+盾曲线」（从第0秒起5条线即清晰分离，含开局盾/冰甲弹盾/倒下节点）
  const [mode, setMode] = useState<'cumulative' | 'dps'>(isTank ? 'dps' : 'cumulative');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hiddenIds, setHiddenIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setMode(isTank ? 'dps' : 'cumulative');
    setHoverIdx(null);
  }, [isTank]);

  const visibleSeries = useMemo(
    () => series.filter((s) => !hiddenIds[s.id]),
    [series, hiddenIds]
  );

  const toggleHide = (id: string) => {
    setHiddenIds((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      if (series.filter((s) => !next[s.id]).length === 0) return prev;
      return next;
    });
  };

  const width = 820;
  const height = 300;
  const padL = 56;
  const padR = 84;
  const padT = 18;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const baseTimeline = series[0]?.result.timeline ?? [];
  const maxVal = Math.max(
    100,
    ...visibleSeries.flatMap((s) =>
      s.result.timeline.map((p) => (mode === 'cumulative' ? p.cumulativeDamage : p.dps))
    )
  );
  const niceMax = Math.ceil(maxVal / 500) * 500;

  const xOf = (time: number) => padL + (time / Math.max(1, duration)) * plotW;
  const yOf = (val: number) => padT + plotH - (val / niceMax) * plotH;

  const buildPath = (s: ChartSeries) =>
    s.result.timeline
      .map((p, idx) => {
        const val = mode === 'cumulative' ? p.cumulativeDamage : p.dps;
        return `${idx === 0 ? 'M' : 'L'} ${xOf(p.time).toFixed(1)} ${yOf(val).toFixed(1)}`;
      })
      .join(' ');

  const buildAreaPath = (s: ChartSeries) => {
    const pts = s.result.timeline;
    if (pts.length === 0) return '';
    const line = buildPath(s);
    const lastX = xOf(pts[pts.length - 1].time).toFixed(1);
    const firstX = xOf(pts[0].time).toFixed(1);
    const baseY = (padT + plotH).toFixed(1);
    return `${line} L ${lastX} ${baseY} L ${firstX} ${baseY} Z`;
  };

  const activeIdx =
    hoverIdx !== null && hoverIdx < baseTimeline.length
      ? hoverIdx
      : baseTimeline.length - 1;
  const activeTime = baseTimeline[activeIdx]?.time ?? duration;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => Math.round(niceMax * r));
  const xTickCount = 5;
  const xTicks = Array.from({ length: xTickCount + 1 }, (_, i) =>
    Math.round((duration / xTickCount) * i)
  );

  const endLabels = useMemo(() => {
    const raw = visibleSeries
      .map((s) => {
        const last = s.result.timeline[s.result.timeline.length - 1];
        const val = last ? (mode === 'cumulative' ? last.cumulativeDamage : last.dps) : 0;
        return {
          id: s.id,
          tag: s.tag,
          color: s.color,
          y: yOf(val),
        };
      })
      .sort((a, b) => a.y - b.y);

    const minGap = 16;
    for (let i = 1; i < raw.length; i++) {
      if (raw[i].y - raw[i - 1].y < minGap) {
        raw[i].y = raw[i - 1].y + minGap;
      }
    }
    return raw;
  }, [visibleSeries, mode, niceMax]);

  const instantRanking = useMemo(() => {
    return visibleSeries
      .map((s) => {
        const pt = s.result.timeline[activeIdx];
        return {
          s,
          dmg: pt?.cumulativeDamage ?? 0,
          dps: pt?.dps ?? 0,
        };
      })
      .sort((a, b) => (mode === 'cumulative' ? b.dmg - a.dmg : b.dps - a.dps));
  }, [visibleSeries, activeIdx, mode]);

  const activeSeriesObj = visibleSeries.find((s) => s.id === activeSeriesId);

  return (
    <div className="chart-canvas-area">
      <div className="chart-toolbar">
        <div className="chart-legend-row">
          {series.map((s) => {
            const isHidden = Boolean(hiddenIds[s.id]);
            const isActive = s.id === activeSeriesId;
            return (
              <button
                key={s.id}
                type="button"
                className={`legend-trigger ${isActive ? 'is-active' : ''} ${isHidden ? 'is-hidden' : ''}`}
                style={{ borderBottomColor: isActive ? s.color : 'transparent' }}
                onClick={() => onSelectSeries(s.id)}
                onDoubleClick={() => toggleHide(s.id)}
                title="单击高亮并诊断；双击隐藏或显示该曲线"
              >
                <span
                  className="legend-swatch"
                  style={{
                    background: s.dashed
                      ? `repeating-linear-gradient(90deg, ${s.color} 0 4px, transparent 4px 7px)`
                      : s.color,
                  }}
                />
                <span>{s.tag}</span>
              </button>
            );
          })}
        </div>

        <div className="segmented">
          {isTank ? (
            <>
              <button
                type="button"
                className={`segmented-item ${mode === 'dps' ? 'is-active' : ''}`}
                onClick={() => setMode('dps')}
              >
                存活血量+护盾曲线
              </button>
              <button
                type="button"
                className={`segmented-item ${mode === 'cumulative' ? 'is-active' : ''}`}
                onClick={() => setMode('cumulative')}
              >
                高压累计承伤曲线
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={`segmented-item ${mode === 'cumulative' ? 'is-active' : ''}`}
                onClick={() => setMode('cumulative')}
              >
                累计总伤曲线
              </button>
              <button
                type="button"
                className={`segmented-item ${mode === 'dps' ? 'is-active' : ''}`}
                onClick={() => setMode('dps')}
              >
                实时 DPS 曲线
              </button>
            </>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="chart-svg"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          {activeSeriesObj && (
            <linearGradient id="activeAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={activeSeriesObj.color} stopOpacity="0.16" />
              <stop offset="100%" stopColor={activeSeriesObj.color} stopOpacity="0.0" />
            </linearGradient>
          )}
        </defs>

        {/* 水平标尺网格线 */}
        {yTicks.map((tick) => {
          const y = yOf(tick);
          return (
            <g key={tick}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="rgba(226, 232, 240, 0.08)"
                strokeWidth="1"
              />
              <text
                x={padL - 10}
                y={y + 4}
                textAnchor="end"
                fontSize="11"
                fill="#6c778a"
              >
                {tick >= 1000 ? `${(tick / 1000).toFixed(1)}k` : tick}
              </text>
            </g>
          );
        })}

        {/* X 轴时间刻度 */}
        {xTicks.map((t) => (
          <text
            key={t}
            x={xOf(t)}
            y={height - 6}
            textAnchor="middle"
            fontSize="11"
            fill="#6c778a"
          >
            {t}s
          </text>
        ))}

        {/* 当前高亮曲线的极淡面积底纹 */}
        {activeSeriesObj && (
          <path d={buildAreaPath(activeSeriesObj)} fill="url(#activeAreaGrad)" />
        )}

        {/* 5 条曲线绘制 */}
        {visibleSeries
          .slice()
          .sort((a, b) =>
            a.id === activeSeriesId ? 1 : b.id === activeSeriesId ? -1 : 0
          )
          .map((s) => {
            const isActive = s.id === activeSeriesId;
            return (
              <path
                key={s.id}
                d={buildPath(s)}
                fill="none"
                stroke={s.color}
                strokeOpacity={isActive ? 1 : 0.62}
                strokeWidth={isActive ? 3.2 : s.dashed ? 1.8 : 2}
                strokeDasharray={s.dashed ? '6 4' : undefined}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          })}

        {/* 右侧端点防重叠标注 */}
        {endLabels.map((lbl) => (
          <text
            key={lbl.id}
            x={width - padR + 10}
            y={lbl.y + 4}
            fontSize="11.5"
            fontWeight={lbl.id === activeSeriesId ? 700 : 500}
            fill={lbl.color}
            opacity={lbl.id === activeSeriesId ? 1 : 0.78}
          >
            {lbl.tag}
          </text>
        ))}

        {/* 悬停十字标尺与采样点 */}
        {baseTimeline.length > 0 && (
          <g>
            <line
              x1={xOf(activeTime)}
              y1={padT}
              x2={xOf(activeTime)}
              y2={padT + plotH}
              stroke="rgba(214, 170, 84, 0.35)"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            {visibleSeries.map((s) => {
              const pt = s.result.timeline[activeIdx];
              if (!pt) return null;
              const val = mode === 'cumulative' ? pt.cumulativeDamage : pt.dps;
              const isActive = s.id === activeSeriesId;
              return (
                <circle
                  key={s.id}
                  cx={xOf(pt.time)}
                  cy={yOf(val)}
                  r={isActive ? 5 : 3.2}
                  fill={s.color}
                  stroke="#0b0e13"
                  strokeWidth="1.8"
                />
              );
            })}
          </g>
        )}

        {/* 交互热区 */}
        {baseTimeline.map((pt, idx) => {
          const sliceW = plotW / Math.max(1, baseTimeline.length - 1);
          return (
            <rect
              key={pt.time}
              x={Math.max(padL, xOf(pt.time) - sliceW / 2)}
              y={padT}
              width={sliceW}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(idx)}
              onClick={() => setHoverIdx(idx)}
            />
          );
        })}
      </svg>

      {/* 极简底部瞬时读数行 */}
      <div className="instant-bar tabular">
        <span className="instant-clock">{activeTime.toFixed(1)}s 瞬时</span>
        <div className="instant-entries">
          {instantRanking.map(({ s, dmg, dps }, i) => (
            <button
              key={s.id}
              type="button"
              className={`instant-entry ${s.id === activeSeriesId ? 'is-active' : ''}`}
              onClick={() => onSelectSeries(s.id)}
            >
              <strong style={{ color: s.color }}>
                #{i + 1} {s.tag}
              </strong>
              <span>
                {isTank
                  ? mode === 'cumulative'
                    ? `扛 ${dmg.toLocaleString()} (剩 ${dps})`
                    : `剩 ${dps.toLocaleString()} (扛 ${dmg})`
                  : `${dmg.toLocaleString()} (${dps}/s)`}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
