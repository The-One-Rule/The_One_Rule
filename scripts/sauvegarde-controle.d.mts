import type pg from "pg";

export const CATALOGUE: Record<string, string>;
export const VIVANTES: string[];
export function controle(source: pg.Client, copie: pg.Client): Promise<string[]>;
