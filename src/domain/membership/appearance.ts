export const themes = ['sage', 'dew', 'peach', 'sea', 'moonlight'] as const;
export type ThemeId = (typeof themes)[number];
export const effects = ['classic', 'off', 'blossom', 'leaves'] as const;
export type CheckinEffect = (typeof effects)[number];
export const specialIcons = ['pro/sprout', 'pro/sunrise', 'pro/orbit', 'pro/cocoa'] as const;
export type SpecialIcon = (typeof specialIcons)[number];
export const isSpecialIcon = (id: string): id is SpecialIcon => specialIcons.some((icon) => icon === id);

export function effectiveAppearance(
  theme: unknown,
  effect: unknown,
  pro: boolean,
): { theme: ThemeId; effect: CheckinEffect } {
  return {
    theme: pro ? (themes.find((id) => id === theme) ?? 'sage') : 'sage',
    effect: effect === 'off' ? 'off' : pro ? (effects.find((id) => id === effect) ?? 'classic') : 'classic',
  };
}

export function canSaveIcon(id: string, original: string | undefined, pro: boolean) {
  return id === original || !isSpecialIcon(id) || pro;
}
