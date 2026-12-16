export const EV_SONDE: "sonde";
export function corpsSonde(
  jeton: string,
  maintenant?: number,
): { id: string; day: number; batch: Array<{ ev: string; ts: number; jeton: string }> };
export function contientTemoin(lignes: readonly string[], jeton: string): boolean;
