/** Types de `scripts/catalogue.mjs`, pour les tests (ADR 0013). */

export interface LigneRegle {
  code: string;
  piege: boolean;
  maintien: boolean;
  /** Règle de salon seulement (migration 4). Absent = false. */
  salon?: boolean;
  nom_fr: string;
  nom_en: string;
  brief_fr: string;
  brief_en: string;
  brief_court_fr: string;
  brief_court_en: string;
  image: string | null;
}

export interface CatalogueLu {
  regles: LigneRegle[];
  chapitres: string[];
  skins: { code: string; prix: number }[];
}

export const FICHIER: string;
export function litCatalogue(url: string): Promise<CatalogueLu>;
export function ecrisModule(c: CatalogueLu): string;
