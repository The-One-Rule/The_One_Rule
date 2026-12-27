/**
 * Un serveur de salons de théâtre : une fausse `WebSocket` qu'on pilote à la
 * main, et le vrai client multijoueur branché dessus. Pour les échanges que
 * l'e2e ne peut pas provoquer à la milliseconde près (message en vol, coupure
 * au mauvais moment, serveur qui nomme une règle inconnue).
 */
import { vi } from "vitest";
import type { PlayerPublic, ServerMsg } from "../../shared/protocol";
import { pageHtml } from "./page";

export class FausseSocket {
  static OPEN = 1;
  static toutes: FausseSocket[] = [];
  static refuse = false;
  readyState = 0;
  envoyes: Array<{ t: string; [k: string]: unknown }> = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  onerror?: () => void;

  constructor(readonly url: string) {
    FausseSocket.toutes.push(this);
    setTimeout(() => {
      if (FausseSocket.refuse) {
        this.readyState = 3;
        this.onerror?.();
        this.onclose?.();
        return;
      }
      this.readyState = 1;
      this.onopen?.();
    }, 1);
  }

  send(brut: string): void {
    const m = JSON.parse(brut) as { t: string; sent?: number };
    this.envoyes.push(m);
    if (m.t === "hello") setTimeout(() => this.recoit({ t: "welcome", id: "moi", serverNow: Date.now() }), 1);
    if (m.t === "ping") setTimeout(() => this.recoit({ t: "pong", sent: m.sent, serverNow: Date.now() }), 1);
  }

  /** Ce que le serveur envoie. */
  recoit(m: ServerMsg | { t: string; [k: string]: unknown }): void {
    if (this.readyState === 1) this.onmessage?.({ data: JSON.stringify(m) });
  }

  coupe(): void {
    this.readyState = 3;
    this.onclose?.();
  }

  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    setTimeout(() => this.onclose?.(), 0);
  }
}

export const socket = (): FausseSocket => FausseSocket.toutes[FausseSocket.toutes.length - 1]!;
export const demandes = (t: string): number =>
  FausseSocket.toutes.reduce((n, s) => n + s.envoyes.filter((m) => m.t === t).length, 0);

const REGLAGES = { speed: 1, lives: 3, rotationEvery: 8, duo: false };

export const joueur = (id: string, plus: Partial<PlayerPublic> = {}): PlayerPublic =>
  ({
    id,
    name: id.toUpperCase(),
    ruleId: "",
    lives: 3,
    score: 0,
    spectator: false,
    host: id === "moi",
    connected: true,
    ...plus,
  }) as PlayerPublic;

export const salon = (code: string, players: PlayerPublic[], inMatch = false) => ({
  t: "room",
  code,
  players,
  inMatch,
  settings: REGLAGES,
  round: 0,
});

export const depart = (rules: Record<string, string>) => ({
  t: "match_start",
  seed: 1234,
  rules,
  firstRoundAt: Date.now() + 5,
  settings: REGLAGES,
  clavier: false,
  consignes: 6,
});

/** Le vrai client multijoueur, et la suite des écrans qu'il demande. */
export async function client(nom = "PIERRE") {
  vi.resetModules();
  vi.stubEnv("VITE_WS_URL", "ws://faux.localhost");
  localStorage.clear();
  document.documentElement.innerHTML = pageHtml().replace(/<script[\s\S]*?<\/script>/g, "");
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
  (globalThis as unknown as { WebSocket: unknown }).WebSocket = FausseSocket;
  FausseSocket.toutes.length = 0;
  FausseSocket.refuse = false;

  const P = await import("../../src/game/progress");
  P.mutate((s) => {
    s.ranked.name = nom;
  });
  const { Hud } = await import("../../src/render/hud");
  const { initMulti } = await import("../../src/multi");
  const hud = new Hud();
  let ecran: string | null = "home";
  const va = (id: string | null): void => {
    ecran = id;
    multi.onScreen(id);
  };
  const multi = initMulti((id) => va(id), hud);
  return { multi, P, va, ecran: () => ecran };
}

export const attends = (ms = 10): Promise<void> => vi.advanceTimersByTimeAsync(ms).then(() => undefined);
