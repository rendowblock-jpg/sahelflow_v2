/**
 * Deterministic muted avatar tone classes for Inbox contacts.
 *
 * Uses only design-system semantic soft/ink token pairs so every avatar clears
 * WCAG AA and the repo's contrast-contract across all 4 theme presets in both
 * light and dark modes.
 */
const AVATAR_TONES = [
  "bg-primary-soft text-primary-ink border-primary/25",
  "bg-info-soft text-info-ink border-info/25",
  "bg-success-soft text-success-ink border-success/25",
  "bg-warning-soft text-warning-ink border-warning/25",
  "bg-destructive-soft text-destructive-ink border-destructive/25",
  "bg-surface-3/80 text-foreground border-border/80",
] as const;

export function inboxAvatarToneClass(seed: string): string {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length] ?? AVATAR_TONES[0];
}
