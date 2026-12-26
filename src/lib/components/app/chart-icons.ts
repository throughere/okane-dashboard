import BarsIcon from "@lucide/svelte/icons/align-left";
import ColumnsIcon from "@lucide/svelte/icons/chart-column";
import StackedIcon from "@lucide/svelte/icons/chart-column-stacked";
import LineIcon from "@lucide/svelte/icons/chart-spline";
import AreaIcon from "@lucide/svelte/icons/chart-area";
import DonutIcon from "@lucide/svelte/icons/chart-pie";
import SplitIcon from "@lucide/svelte/icons/chart-bar-stacked";
import TilesIcon from "@lucide/svelte/icons/layout-grid";
import CalendarIcon from "@lucide/svelte/icons/grid-3x3";
import TableIcon from "@lucide/svelte/icons/table-2";
import HashIcon from "@lucide/svelte/icons/hash";
import type { ChartKind } from "#lib/engine/widgets.ts";

export const CHART_ICONS: Record<ChartKind, typeof BarsIcon> = {
  ranked: BarsIcon,
  bars: ColumnsIcon,
  stacked: StackedIcon,
  line: LineIcon,
  area: AreaIcon,
  donut: DonutIcon,
  split: SplitIcon,
  treemap: TilesIcon,
  heatmap: CalendarIcon,
  table: TableIcon,
  stat: HashIcon,
};

export const chartIcon = (id: string) => CHART_ICONS[id as ChartKind] ?? BarsIcon;
