/**
 * LE JEU ENTIER, monté dans jsdom et piloté image par image.
 *
 * Un fichier de test = une application : `main.ts` s'exécute à l'import et ses
 * écouteurs ne se retirent pas. Poser d'abord ce que le navigateur aurait déjà
 * (sauvegarde, adresse), appeler `monte()`, puis importer `../src/main.ts`.
 */
import { pageHtml } from "./page";

let maintenant = 0;
let image: FrameRequestCallback | null = null;

export function monte(): void {
  document.documentElement.innerHTML = pageHtml().replace(/<script[\s\S]*?<\/script>/g, "");
  // Chaque méthode rend le contexte lui-même : un dégradé doit accepter
  // `addColorStop`, comme dans un vrai navigateur.
  const ctx: CanvasRenderingContext2D = new Proxy({}, { get: () => () => ctx }) as never;
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  Element.prototype.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 1000, height: 420, right: 1000, bottom: 420, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
    image = cb;
    return 0;
  }) as never;
  globalThis.performance = { now: () => maintenant } as never;
}

/** Avance le temps de `ms`, image par image. */
export function pompe(ms: number): void {
  for (let t = 0; t < ms; t += 16) {
    maintenant += 16;
    const cb = image;
    image = null;
    cb?.(maintenant);
  }
}

export const el = (id: string): HTMLElement => document.getElementById(id)!;
export const cache = (id: string): boolean => el(id).classList.contains("hidden");
export const clic = (id: string): void => void el(id).dispatchEvent(new MouseEvent("click", { bubbles: true }));
export const appuie = (id: string): void => void el(id).dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
export const touche = (key: string, plus: KeyboardEventInit = {}, cible: EventTarget = window): KeyboardEvent => {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...plus });
  cible.dispatchEvent(e);
  return e;
};

/** L'écran affiché, ou `"partie"` quand aucun menu ne l'est. */
export function ecran(): string {
  const ecrans = Array.from(document.querySelectorAll<HTMLElement>("#app .screen"));
  return ecrans.find((e) => !e.classList.contains("hidden"))?.id ?? "partie";
}

/** Le bouton PRÉCÉDENT du navigateur. */
export async function precedent(): Promise<void> {
  const fait = new Promise((ok) => window.addEventListener("popstate", () => setTimeout(ok, 0), { once: true }));
  history.back();
  await fait;
}

/** Une sauvegarde d'habitué, écrite comme le ferait un vrai appareil. */
export function habitue(plus: Record<string, unknown> = {}): void {
  localStorage.setItem(
    "oneRule.save.v1",
    JSON.stringify({
      v: 1,
      lang: "fr",
      onboarded: true,
      veteran: true,
      inviteVue: true,
      trainingPace: 1,
      encountered: { sang: { best: 9, cleared: false } },
      ...plus,
    }),
  );
}
