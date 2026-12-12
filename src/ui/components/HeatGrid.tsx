import { memo, useMemo } from 'react';
import Svg, { Path } from 'react-native-svg';

interface HeatGridProps {
  rows: readonly (readonly ({ level: number | null; perfect?: boolean } | null)[])[];
  palette: readonly string[];
  centerColor?: string;
  cell: number;
  gapX: number;
  gapY: number;
}

export const HeatGrid = memo(function HeatGrid({ rows, palette, centerColor, cell, gapX, gapY }: HeatGridProps) {
  const stepX = cell + gapX;
  const stepY = cell + gapY;
  const paths = useMemo(() => {
    const levels = Array<string>(palette.length).fill('');
    let centers = '';
    const edge = Math.max(0, cell - 4);
    const square = `h${edge}a2 2 0 0 1 2 2v${edge}a2 2 0 0 1 -2 2h-${edge}a2 2 0 0 1 -2 -2v-${edge}a2 2 0 0 1 2 -2Z`;
    const radius = Math.max(1.6, cell * 0.22);
    const arc = `a${radius} ${radius} 0 0 1`;
    rows.forEach((row, rowIndex) => {
      row.forEach((item, column) => {
        if (!item || item.level === null) return;
        const left = column * stepX;
        const top = rowIndex * stepY + gapY / 2;
        levels[item.level] += `M${left + 2} ${top}${square}`;
        if (item.perfect) {
          centers += `M${left + cell / 2 - radius} ${top + cell / 2}${arc} ${2 * radius} 0${arc} ${-2 * radius} 0Z`;
        }
      });
    });
    return { levels, centers };
  }, [cell, rows, stepX, stepY, gapY, palette.length]);

  if (!rows.length) return null;
  return (
    <Svg width={rows[0].length * stepX - gapX} height={rows.length * stepY} pointerEvents="none">
      {paths.levels.map((path, level) => (path ? <Path key={level} d={path} fill={palette[level]} /> : null))}
      {paths.centers && centerColor ? <Path d={paths.centers} fill={centerColor} /> : null}
    </Svg>
  );
});
