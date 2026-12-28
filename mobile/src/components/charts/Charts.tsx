import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { Typography } from '../../theme/tokens';
import { useTheme } from '../../theme/ThemeContext';

export interface BarDatum {
  label: string;
  value: number;
  color?: string;
}

export const BarChart: React.FC<{ data: BarDatum[]; height?: number }> = ({
  data,
  height = 190,
}) => {
  const { palette } = useTheme();
  if (!data.length) {
    return (
      <View style={styles.empty}>
        <Text style={[Typography.caption, { color: palette.textTertiary }]}>No chart data yet</Text>
      </View>
    );
  }
  const width = 320;
  const maxVal = Math.max(...data.map((d) => d.value), 1);
  const barGap = 14;
  const barWidth = Math.max(20, (width - barGap * (data.length + 1)) / data.length);
  const labelSpace = 34;
  const topSpace = 22;
  const chartBottom = height - labelSpace;
  const usableHeight = Math.max(30, chartBottom - topSpace);

  return (
    <View style={styles.wrap}>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <Defs>
          <SvgGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={palette.primary} stopOpacity="1" />
            <Stop offset="1" stopColor={palette.secondary} stopOpacity="0.85" />
          </SvgGradient>
        </Defs>
        {data.map((d, i) => {
          const h = Math.max(8, (d.value / maxVal) * usableHeight);
          const x = barGap + i * (barWidth + barGap);
          const y = chartBottom - h;
          const displayLabel = d.label.length > 9 ? `${d.label.slice(0, 8)}…` : d.label;
          return (
            <React.Fragment key={`${d.label}-${i}`}>
              <Rect
                x={x}
                y={y}
                width={barWidth}
                height={h}
                rx={8}
                fill={d.color || 'url(#barGrad)'}
              />
              <SvgText
                x={x + barWidth / 2}
                y={y - 6}
                fontSize={11}
                fontWeight="700"
                fill={palette.textPrimary}
                textAnchor="middle"
              >
                {d.value % 1 === 0 ? d.value : d.value.toFixed(1)}
              </SvgText>
              <SvgText
                x={x + barWidth / 2}
                y={height - 12}
                fontSize={10}
                fontWeight="500"
                fill={palette.textSecondary}
                textAnchor="middle"
              >
                {displayLabel}
              </SvgText>
            </React.Fragment>
          );
        })}
      </Svg>
    </View>
  );
};

export const TrendLineChart: React.FC<{ data: BarDatum[]; height?: number }> = ({
  data,
  height = 140,
}) => {
  const { palette } = useTheme();
  if (data.length < 2) {
    return (
      <View style={styles.empty}>
        <Text style={[Typography.caption, { color: palette.textTertiary }]}>
          Trend builds as tasks are scored
        </Text>
      </View>
    );
  }
  const width = 320;
  const padX = 18;
  const padY = 18;
  const maxVal = Math.max(...data.map((d) => d.value), 1);
  const stepX = (width - padX * 2) / Math.max(data.length - 1, 1);

  const pts = data.map((d, i) => ({
    x: padX + i * stepX,
    y: height - 24 - (d.value / maxVal) * (height - 24 - padY),
    label: d.label,
  }));

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const areaPath = `${linePath} L ${pts[pts.length - 1].x} ${height - 24} L ${pts[0].x} ${height - 24} Z`;

  return (
    <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
      <Defs>
        <SvgGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={palette.primary} stopOpacity="0.28" />
          <Stop offset="1" stopColor={palette.primary} stopOpacity="0.02" />
        </SvgGradient>
      </Defs>
      <Path d={areaPath} fill="url(#areaGrad)" />
      <Path d={linePath} stroke={palette.primary} strokeWidth={2.6} fill="none" strokeLinecap="round" />
      {pts.map((p, i) => (
        <React.Fragment key={i}>
          <Circle cx={p.x} cy={p.y} r={4} fill={palette.surface} stroke={palette.primary} strokeWidth={2.2} />
          <SvgText x={p.x} y={height - 6} fontSize={9} fill={palette.textTertiary} textAnchor="middle">
            {p.label.slice(-5)}
          </SvgText>
        </React.Fragment>
      ))}
    </Svg>
  );
};

export const ProgressRing: React.FC<{
  percent: number;
  size?: number;
  strokeWidth?: number;
  label?: string;
}> = ({ percent, size = 76, strokeWidth = 8, label }) => {
  const { palette } = useTheme();
  const r = (size - strokeWidth) / 2;
  const circ = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, percent || 0));
  const dashOffset = circ - (clamped / 100) * circ;

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={palette.surfaceMuted}
          strokeWidth={strokeWidth}
          fill="none"
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={palette.primary}
          strokeWidth={strokeWidth}
          fill="none"
          strokeDasharray={`${circ} ${circ}`}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <View style={StyleSheet.absoluteFill}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={[Typography.bodySemi, { color: palette.textPrimary }]}>{Math.round(clamped)}%</Text>
          {label ? (
            <Text style={[Typography.micro, { color: palette.textTertiary }]}>{label}</Text>
          ) : null}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { width: '100%' },
  empty: { paddingVertical: 28, alignItems: 'center' },
});
