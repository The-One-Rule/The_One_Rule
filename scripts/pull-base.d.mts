import type pg from "pg";

export interface Bornes {
  depuis?: string;
  jusqua?: string;
  parLot?: number;
}
export function lignesArchivees(client: pg.Client, bornes?: Bornes): AsyncGenerator<string>;
export function litArguments(argv: readonly string[]): { depuis?: string; jusqua?: string };
