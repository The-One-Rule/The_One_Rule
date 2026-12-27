import type pg from "pg";

export const CONSERVATION: { mesures: number; avisLibres: number };
export function purge(
  client: pg.Client,
  o?: { maintenant?: number },
): Promise<{ mesures: number; avisLibres: number; avant: { mesures: string; avisLibres: string } }>;
