import {
  BookMarked,
  Briefcase,
  Church,
  Compass,
  GraduationCap,
  LifeBuoy,
  MessagesSquare,
  Receipt,
  ShieldCheck,
  Sparkles,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react'

/** Icons named by src/lib/help/content. A name not listed falls back to LifeBuoy. */
const ICONS: Record<string, LucideIcon> = {
  BookMarked,
  Briefcase,
  Church,
  Compass,
  GraduationCap,
  LifeBuoy,
  MessagesSquare,
  Receipt,
  ShieldCheck,
  Sparkles,
  UserRound,
  Users,
}

export function helpIcon(name: string): LucideIcon {
  return ICONS[name] ?? LifeBuoy
}

export const HELP_ICON_NAMES = Object.keys(ICONS)
