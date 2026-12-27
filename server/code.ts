/**
 * Codes de salon, identifiants, graines — tirés dans `node:crypto`.
 *
 * ⚠️ `Math.random` NE CONVENAIT PAS, et le défaut n'était pas théorique. V8 le
 * calcule par xorshift128+ : quelques sorties suffisent à retrouver son état,
 * donc à prédire toutes les suivantes. Or ce serveur PUBLIAIT ses sorties —
 * l'identifiant de chaque joueur et la graine de chaque match voyagent en clair
 * vers tout le salon — et tirait les codes des salons PRIVÉS dans le même flux.
 * Ouvrir quelques connexions donnait donc les codes des salons des autres, sans
 * un seul essai raté : la limite sur les échecs de `join` n'y voyait rien.
 */
import { randomBytes, randomInt } from "node:crypto";

/** Sans I, L, O, 0, 1 : un code se dicte à voix haute. */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LONGUEUR = 4;

/** Un code de salon libre. `tirage(n)` rend un entier dans `[0, n)` — injectable pour les tests. */
export function nouveauCode(pris: (code: string) => boolean, tirage: (n: number) => number = randomInt): string {
  for (let essai = 0; essai < 50; essai++) {
    let c = "";
    for (let i = 0; i < CODE_LONGUEUR; i++) c += CODE_ALPHABET[tirage(CODE_ALPHABET.length)];
    if (!pris(c)) return c;
  }
  throw new Error("plus de codes disponibles");
}

/** Pourrait-il désigner un salon ? Un code mal formé ne révèle rien. */
export const codeBienForme = (code: string): boolean =>
  code.length === CODE_LONGUEUR && [...code].every((ch) => CODE_ALPHABET.includes(ch));

/** Identifiant de connexion : 48 bits, douze caractères (le fil en accepte seize). */
export const nouvelIdentifiant = (): string => randomBytes(6).toString("hex");

/** Graine d'un match, sur 31 bits comme avant : elle part en clair chez tous les joueurs. */
export const nouvelleGraine = (): number => randomInt(2 ** 31);
