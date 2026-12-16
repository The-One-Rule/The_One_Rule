export interface IdentifiantsUpstash {
  url: string;
  jeton: string;
}
export function identifiantsUpstash(env?: Record<string, string | undefined>): IdentifiantsUpstash | null;
export function pipeline(id: IdentifiantsUpstash, commandes: unknown[][]): Promise<unknown[]>;
export function cleDuJour(jour: string): string;
export function jourUtc(maintenant: number, decalage?: number): string;
