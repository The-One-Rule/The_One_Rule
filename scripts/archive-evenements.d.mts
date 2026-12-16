import type pg from "pg";

export const JOURS_RELUS: number;
export function joursARelire(maintenant?: number): string[];
export interface Rangee {
  jour: string;
  rang: number;
  recuLe: string;
  ev: string;
  appareil: string;
  donnees: string;
}
export function rangee(jour: string, rang: number, ligne: string): Rangee | null;
export interface BilanJour {
  jour: string;
  lues: number;
  nouvelles: number;
}
export function archive(o: {
  lireListes: (cles: string[]) => Promise<Array<string[] | null | undefined>>;
  client: pg.Client;
  maintenant?: number;
}): Promise<{ bilan: BilanJour[]; illisibles: number }>;
