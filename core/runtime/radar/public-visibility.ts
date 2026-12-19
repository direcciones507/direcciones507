/**
 * Radar remains fully installed and administered. Its public navigation entry
 * points are hidden by default and can be restored with a single environment
 * switch: AD507_RADAR_PUBLIC_ENABLED=true.
 */
export function radarPublicEnabled(env: Record<string, string | undefined> = process.env) {
  return env.AD507_RADAR_PUBLIC_ENABLED === 'true';
}
