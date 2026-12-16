import type pg from "pg";

export interface Controle {
  code: string;
  gravite: "erreur" | "avertissement";
  titre: string;
  pourquoi: string;
  sql: string;
}
export interface Resultat extends Controle {
  lignes: Array<Record<string, unknown>>;
}
export const CONTROLES: Controle[];
export function reconcilie(client: pg.Client): Promise<Resultat[]>;
export function bilan(resultats: Resultat[], o?: { ids?: boolean; exemples?: number }): string;
export function erreurs(resultats: Resultat[]): number;
