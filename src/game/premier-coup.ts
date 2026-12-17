/**
 * LE PREMIER COUP — l'accueil d'un nouveau venu EST la première manche.
 *
 * Carte du kanban « Accueil jouable : le premier clic EST un coup ». Le
 * chiffre qui la commande, relevé du 06/11 au 26/11/2026 sur 61 visiteurs :
 *
 *   · 52 ne lancent JAMAIS une partie (85,2 %) ;
 *   · 44 repartent sans avoir touché l'écran UNE SEULE FOIS ;
 *   · sur les 17 qui cliquent, 11 visent d'abord une porte de jeu.
 *
 * Ce n'est donc pas le tutoriel qui perd ces visiteurs — ils n'y arrivent
 * pas. L'accueil leur montrait une démonstration qui RESSEMBLE au jeu (une
 * main clique le rond bleu) et qui ne répond pas au doigt ; la première vraie
 * pièce était derrière JOUER. Désormais la page est la manche : la consigne
 * est déjà posée, le terrain est le vrai, et le premier clic est jugé.
 *
 * Ce module ne porte que la DÉCISION et ses conséquences nommées — pur, testé.
 * Le reste (terrain, jugement, calque) est le tutoriel, qui existait déjà.
 *
 * ⚠️ LA PREMIÈRE MANCHE ATTEND. Aucun chrono tant que le visiteur n'a pas
 * réussi son premier coup : quelqu'un qui LIT la page, ou qui l'a ouverte
 * dans un onglet d'arrière-plan, ne doit pas être accueilli par « LE CADRE
 * S'EST VIDÉ ». Le cadre qui se vide se rencontre aux deux manches suivantes.
 *
 * ⚠️ ELLE NE VERROUILLE RIEN (directive du 30/09 : « le tuto ne doit plus être
 * la condition pour débloquer le jeu »). MENU mène au site d'un geste, et ne
 * marque PAS le visiteur comme passé par le tutoriel : il n'a rien passé, il
 * est allé voir. Le tutoriel l'attend à son premier JOUER, comme avant.
 */

/**
 * Arrive-t-on DANS la première manche ?
 *
 * Seulement à froid, sur l'accueil, pour quelqu'un qui n'a jamais joué. Une
 * adresse tapée (`/cartes`, `/multi`…) est un choix : elle passe avant. Les
 * liens de défi et d'invitation aussi — l'appelant les traite avant d'arriver
 * ici, et `lien` le redit pour que l'ordre ne tienne pas à une ligne de code.
 */
export function arriveEnJouant(o: { ecran: string; nouveau: boolean; lien: boolean }): boolean {
  return o.ecran === "home" && o.nouveau && !o.lien;
}

/** Ce que vaut le premier geste du visiteur, pour la mesure. */
export type PremierGeste = "juste" | "interdit" | "ailleurs" | "menu";

/**
 * La première manche attend-elle encore ?
 *
 * Elle attend tant qu'elle est la manche d'arrivée ET que le temps 1 n'est
 * pas gagné — y compris après une faute : la carte « Raté » rejoue la même
 * manche, toujours sans chrono. Dès le temps 2, c'est le tutoriel ordinaire.
 */
export function mancheAttend(arrivee: boolean, temps: number): boolean {
  return arrivee && temps === 1;
}
