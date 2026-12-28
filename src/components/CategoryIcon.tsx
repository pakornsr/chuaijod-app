import {
  ArrowLeftRight,
  ArrowUpRight,
  Briefcase,
  Car,
  Film,
  GraduationCap,
  HeartPulse,
  Home,
  Laptop,
  MoreHorizontal,
  RotateCcw,
  ShoppingBag,
  Store,
  Tag,
  TrendingUp,
  Utensils,
  Wallet,
  Zap,
  type LucideIcon,
} from 'lucide-react';

const ICON_MAP: Record<string, LucideIcon> = {
  utensils: Utensils,
  car: Car,
  'shopping-bag': ShoppingBag,
  zap: Zap,
  home: Home,
  'heart-pulse': HeartPulse,
  film: Film,
  'graduation-cap': GraduationCap,
  'arrow-left-right': ArrowLeftRight,
  'arrow-up-right': ArrowUpRight,
  'more-horizontal': MoreHorizontal,
  briefcase: Briefcase,
  laptop: Laptop,
  store: Store,
  'trending-up': TrendingUp,
  'rotate-ccw': RotateCcw,
  wallet: Wallet,
  tag: Tag,
};

export const AVAILABLE_ICON_KEYS = Object.keys(ICON_MAP);

export function CategoryIcon({
  icon,
  color = '#9E9B93',
  size = 'md',
  inverted = false,
}: {
  icon: string;
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  inverted?: boolean;
}) {
  const Icon = ICON_MAP[icon] || Tag;
  const dims =
    size === 'xs'
      ? { box: 'w-7 h-7 rounded-xl', glyph: 'w-3.5 h-3.5' }
      : size === 'sm'
        ? { box: 'w-9 h-9 rounded-xl', glyph: 'w-4 h-4' }
        : size === 'lg'
          ? { box: 'w-12 h-12 rounded-2xl', glyph: 'w-5 h-5' }
          : { box: 'w-10 h-10 rounded-2xl', glyph: 'w-[18px] h-[18px]' };

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ${dims.box}`}
      style={
        inverted
          ? { backgroundColor: color, color: '#111211' }
          : { backgroundColor: `${color}24`, color }
      }
    >
      <Icon className={dims.glyph} strokeWidth={2} />
    </span>
  );
}
