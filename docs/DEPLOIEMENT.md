# Déploiement — The One Rule

Deux services séparés, et ils ne peuvent pas vivre au même endroit :

| | où | pourquoi |
|---|---|---|
| Front (jeu, solo, API) | **Vercel** | statique + fonctions (Node pour les comptes, edge pour la collecte) |
| Serveur de salons (WebSocket) | **Fly.io** ou Railway | Vercel ne maintient pas de WebSocket ouverte |

---

## 1. Le serveur de salons — Fly.io

**Cette étape vient en premier, et ce n'est pas un détail d'ordre :** son URL est
une entrée de compilation du front (`VITE_WS_URL`, §2). La faire après coûte un
redéploiement complet de Vercel.

Installation, une fois pour toutes :

```powershell
# Windows
pwsh -Command "iwr https://fly.io/install.ps1 -useb | iex"
# macOS / Linux : curl -L https://fly.io/install.sh | sh
```

L'installateur ouvre une fenêtre UAC — il crée un lien symbolique `fly.exe` —
puis demande de **rouvrir le terminal** : il vient de modifier le PATH.

**Il faut une carte bancaire sur le compte Fly, et ce n'est pas contournable
ici.** Depuis octobre 2024, un compte neuf n'a plus d'allocation gratuite mais un
essai de 2 heures-machine, dont les machines **s'arrêtent d'office au bout de 5
minutes d'exécution**. Nos salons vivent en mémoire : une machine qui s'arrête
tue toutes les parties en cours, ce qui est exactement ce que
`auto_stop_machines = "off"` existe pour empêcher. Une `shared-cpu-1x` de 512 Mo
allumée en permanence tourne autour de 2 $ par mois, et Fly exonère les factures
de moins de 5 $ sur les organisations personnelles.

```bash
fly auth login

# depuis la racine du projet (fly.toml y est déjà)
fly launch --no-deploy      # accepte le fly.toml existant, choisis un nom
fly deploy
```

Récupère l'URL affichée (`https://ton-app.fly.dev`) et vérifie la sonde :

```bash
curl https://ton-app.fly.dev/health
# {"ok":true,"rooms":0,"players":0,"uptime":12}
```

Cette sonde est servie **sur le même port que la WebSocket** : `fly.toml` la
tape toutes les 30 s, et une instance qui n'y répond pas est déclarée morte et
redémarrée en boucle.

### Prometheus et Grafana Fly

`fly.toml` configure le collecteur Fly pour lire `/metrics` sur le port 9091.
Ce port est distinct du port 8080 de la WebSocket et n'est pas déclaré dans
`[http_service]` : il ne devient donc pas une route publique. Le serveur
n'écoute sur toutes les interfaces pour ce port qu'en production. Les
métriques publiées sont :

| Métrique | Type | Signification |
|---|---|---|
| `tor_rooms` | jauge | salons actuellement actifs |
| `tor_players` | jauge | joueurs présents dans les salons |
| `tor_websocket_connections` | jauge | connexions WebSocket actives, salons ou non |
| `tor_process_uptime_seconds` | jauge | durée de fonctionnement du processus |
| `tor_process_resident_memory_bytes` | jauge | mémoire résidente du processus |
| `tor_caught_errors_total` | compteur | exceptions rattrapées depuis le démarrage |

Ouvre [fly-metrics.net](https://fly-metrics.net/) et sélectionne l'application
pour consulter les métriques de plateforme et les métriques `tor_*`. Les
compteurs repartent à zéro au redémarrage du processus ; interprète-les comme
des compteurs Prometheus, avec les fonctions de taux adaptées, et surveille
également l'uptime et les redémarrages.

Fly ne configure pas à lui seul les alertes sur ces métriques. Pour recevoir
des notifications, configure un contact point et des règles d'alerte dans
Grafana. La disponibilité du front Vercel et la réussite réelle d'une poignée
de main WebSocket nécessitent en plus une sonde synthétique : les métriques de
la machine ne prouvent pas que le parcours joueur fonctionne.

Puis **verrouille les origines**. Tant que ce secret n'est pas posé, le serveur
refuse toute connexion navigateur en production — c'est volontaire, et c'est
testé (`tests/origin.test.ts`) :

```bash
fly secrets set ALLOWED_ORIGINS="https://www.theonerule.party,https://theonerule.party,https://the-one-rule-rho.vercel.app"
```

Plusieurs origines se séparent par des virgules. L'URL WebSocket à donner au
front est la même qu'au-dessus, en `wss://` : `wss://ton-app.fly.dev`.

**Chaque domaine ajouté doit repasser ici.** C'est la panne la plus sournoise
du projet : le solo continue de tourner, seul le multijoueur tombe, et le
message ressemble à une panne de serveur. Vérifié en une commande, depuis la
racine du dépôt :

```bash
node -e "import('ws').then(({default:W})=>{const w=new W('wss://the-one-rule-salons.fly.dev',{origin:'https://www.theonerule.party'});w.on('open',()=>{console.log('ACCEPTE');w.close()});w.on('unexpected-response',(_q,r)=>console.log('REFUSE',r.statusCode))})"
```

Le journal de démarrage dit lequel des deux cas s'applique — il affiche soit la
liste des origines autorisées, soit un avertissement explicite.

### Railway, en alternative

Railway détecte le `Dockerfile` tout seul. Crée le projet depuis le dépôt,
ajoute la variable `ALLOWED_ORIGINS`, et prends l'URL publique en `wss://`.

---

## 2. Le front — Vercel

Importe le dépôt (le `vercel.json` est déjà là), puis règle les variables
d'environnement **avant** le premier build — Vite les inline à la compilation,
les changer après exige un redéploiement :

| variable | valeur | note |
|---|---|---|
| `VITE_WS_URL` | `wss://ton-app.fly.dev` | **`wss://`**, jamais `ws://` — et la même adresse dans `connect-src` de `vercel.json`, sinon le navigateur refuse la connexion |
| `VITE_COLLECT_URL` | `/api/collect` | inutile sans le stockage du §5 |
| `VITE_RANKED_URL` | *(vide)* | classé hors routage (`api/_ranked.ts`) et non authentifié — à laisser éteint |

Les routes des comptes (`VITE_AUTH_URL`, `VITE_MOI_URL`, `VITE_PERF_URL`,
`VITE_AMIS_URL`) ont pour défaut les fonctions du dépôt : rien à poser.

---

## 2 bis. Les comptes — optionnels

Sans ces réglages, le bouton de connexion reste masqué et le jeu se comporte
exactement comme sans comptes : aucune fonctionnalité de jeu n'en dépend.

1. Un projet **Supabase** (PostgreSQL), et son schéma posé par **Prisma**
   (ADR 0012) :
   ```bash
   DIRECT_URL="<connexion directe, port 5432>" npm run base:migre
   ```
   Sur une base NEUVE, cela rejoue `0_ligne_de_base` puis chaque migration.
   ⚠️ **Sur la production d'avant Prisma (déjà à 0009)**, la ligne de base ne
   doit PAS s'exécuter : la marquer d'abord (`npx prisma migrate resolve
   --applied 0_ligne_de_base`), et ne poser la migration 1 qu'APRÈS le
   déploiement du code. Ordre, retour arrière et validation :
   [BASE-DE-DONNEES.md](BASE-DE-DONNEES.md) §8.
2. Deux applications OAuth (**Google**, **Discord**), avec pour URL de retour
   `https://www.theonerule.party/api/authcb`.
3. Les variables, côté **Vercel** : `TOR_AUTH_SECRET`, `TOR_APP_URL`,
   `DATABASE_URL`, `GOOGLE_CLIENT_ID/SECRET`, `DISCORD_CLIENT_ID/SECRET` — et
   côté **Fly** : `TOR_AUTH_SECRET`, **le même** (le serveur de salons vérifie
   les jetons sans base). `fly secrets set` redémarre la machine : à faire
   quand personne ne joue. `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` ne
   servent plus (l'API REST n'est plus appelée) : les retirer une fois la
   migration 1 posée.

   **`DATABASE_URL`, et pas n'importe laquelle.** Supabase → *Connect* →
   **Transaction pooler** (port **6543**, utilisateur `postgres.<projet>`).
   Une fonction Vercel peut avoir des dizaines d'instances : la connexion
   directe (5432) les laisserait épuiser les connexions de la base. Le pool
   côté fonction est volontairement petit (3, `api/_depot-prisma.ts`), le
   multiplexage est le travail du pooler. ⚠️ Non éprouvé avant la mise en
   ligne : `pg` y envoie des requêtes préparées SANS nom, que le mode
   transaction accepte — à confirmer sur la première connexion réelle
   (`GET /api/moi` connecté doit rendre 200).

   **`DIRECT_URL`** ne se pose PAS sur Vercel : elle ne sert qu'aux migrations,
   lancées depuis un poste (connexion directe, 5432, ou pooler en mode
   *session*).

4. **Les rôles à moindre privilège** (migration 6). Elle crée `tor_app`,
   `tor_archive` et `tor_lecture` SANS connexion : tant que rien d'autre ne
   change, tout tourne comme avant, en propriétaire. Pour basculer, une fois
   la migration posée, depuis l'éditeur SQL de Supabase :

   ```sql
   alter role tor_app     login password '<mot de passe fort>';
   alter role tor_archive login password '<un autre>';
   alter role tor_lecture login password '<un troisième>';
   ```

   puis remplacer, dans l'adresse, l'utilisateur `postgres.<projet>` par
   `tor_app.<projet>` (et son mot de passe) :

   | où | variable | rôle | mode du pooler |
   |---|---|---|---|
   | Vercel (Production) | `DATABASE_URL` | `tor_app` | transaction (6543) |
   | GitHub, env. `mesure` | `MESURE_DIRECT_URL` | `tor_archive` pour l'archive… | session (5432) |
   | GitHub, env. `sauvegarde` | `SAUVEGARDE_DIRECT_URL` | `tor_lecture` | session (5432) |

   ⚠️ Le flux du matin fait l'archive ET la réconciliation avec le même
   secret : `tor_archive` ne lit pas `utilisateur`, donc la réconciliation
   tomberait. Le garder en `tor_lecture` ne permettrait plus d'archiver.
   Tant que ce flux n'a qu'un secret, lui laisser le propriétaire, ou lui
   donner deux secrets (une ligne par étape). La sauvegarde, elle, passe
   entière sous `tor_lecture` (mesuré, `--enable-row-security` compris).

   Vérifier après la bascule : `GET /api/moi` connecté rend 200, et un achat
   de la boutique du compte passe toujours. Le contrat du dépôt tourne déjà
   sous `tor_app` en CI : un droit manquant y fait tomber les tests. Les
   migrations, elles, restent en propriétaire (`DIRECT_URL`, depuis un poste).

   ⚠️ **Non éprouvé sur Supabase** : qu'un rôle créé par migration se
   connecte par le pooler sous la forme `tor_app.<projet>`. Si le pooler le
   refuse, la connexion directe (5432) le dira d'abord.

---

## 3. Les quatre pièges qui coûtent une soirée

**`ws://` depuis une page `https://`** — le navigateur bloque silencieusement,
sans message lisible. Si le multijoueur « ne marche pas » en production alors
qu'il marche en local, c'est ça dans neuf cas sur dix.

**`ALLOWED_ORIGINS` oublié** — le deuxième cas le plus probable, et il ressemble
beaucoup au premier vu du navigateur : la socket est refusée à la poignée de
main. La différence se voit dans les logs du serveur, qui annoncent au démarrage
que toute connexion sera refusée.

**Une seule instance — et `fly.toml` ne suffit PAS à l'obtenir.** Les salons
vivent en mémoire : deux machines = deux jeux de salons disjoints, et un joueur
routé sur la mauvaise ne trouvera jamais le code de son ami.

`min_machines_running = 1` est un **minimum, pas un plafond**. Fly provisionne
deux machines par défaut pour la haute disponibilité, et ce réglage ne l'en
empêche pas. C'est arrivé en production le 27/08/2026 : deux machines, toutes
deux en `cdg` — donc même pas une histoire de distance, juste de répartition de
charge. Symptôme côté joueur : **« SALON INTROUVABLE » à chaque tentative**, ce
qui ressemble à une faute de frappe sur le code. Aucune erreur nulle part, les
deux joueurs voient un serveur qui répond parfaitement.

```bash
fly scale count 1 --app the-one-rule-salons
node scripts/check-salons.mjs https://the-one-rule-salons.fly.dev
```

Le sondage compare le champ `instance` de `/health` sur quatorze appels. **À
relancer après chaque `fly deploy`** : le nombre de machines est une décision de
jeu ici, pas une décision d'exploitation, et rien dans le dépôt ne peut
l'imposer à ta place. Ne remonte pas en échelle tant que les salons ne sont pas
dans un stockage partagé.

**Redémarrage = parties perdues.** Un déploiement coupe les salons en cours. Le
serveur ferme proprement ses sockets sur SIGTERM (code 1001, « going away »),
donc les clients le voient tout de suite au lieu de croire à un gel — mais la
partie est perdue quand même. Ne déploie pas pendant la soirée de test.

---

## 4. Avant d'inviter qui que ce soit

La CI (`.github/workflows/verification.yml`) refait tout ce qui suit sur
chaque PR. En local :

```bash
npm run lint && npm run typecheck && npm run coverage && npm run build
npm run e2e && npm run e2e:navigateur      # seuls, machine au repos
npm run integration                        # l'image reconstituée et lancée
```

L'e2e vérifie aussi la sonde `/health`, sur le même port que les sockets.

Pour éprouver la vraie image Docker sans déployer :

```bash
docker build -t one-rule-salons .
docker run --rm -p 8080:8080 -e ALLOWED_ORIGINS=https://integration.theonerule.test one-rule-salons
node scripts/integration-image.mjs --url http://localhost:8080
```

### Déployer et revenir en arrière depuis GitHub

Prérequis : le secret `FLY_API_TOKEN` (`fly tokens create deploy`) dans
l'environnement `production` du dépôt. Une règle *Required reviewers* sur cet
environnement fait attendre chaque déploiement, automatique compris, d'une
approbation.

- **Déploiement des salons** — part **seul après chaque fusion sur `master`**
  (25/11/2026), dès que la *Vérification* de ce commit est verte, et
  **seulement si** ce qui entre dans l'image a changé depuis la version en
  ligne (les `COPY` du Dockerfile, plus `Dockerfile`, `fly.toml`,
  `.dockerignore`) : une fusion du front ne redémarre pas les salons. S'il y a
  des salons en cours, il attend jusqu'à 30 minutes qu'ils se vident, puis
  abandonne. L'image est étiquetée du commit déployé, donc `/health` dit
  d'où vient la version en ligne. À la main aussi (*Run workflow*, taper
  `DEPLOYER`) : vérification rapide, refus s'il y a des salons en cours (sauf
  « forcer »). Dans les deux cas : `fly deploy`, `fly scale count 1`,
  `check-salons`, et l'image en place AVANT est écrite au résumé.
  ⚠️ Vercel déploie la fusion tout de suite, Fly à la fin de la Vérification :
  le front passe en premier. Une évolution du fil qui n'est pas négociée
  (ancien client, ancien serveur) se déploie encore à la main, Fly d'abord.
- **Retour arrière des salons** — coller cette image. `fly deploy --image`,
  une machine, une instance, et `/health` doit annoncer l'image demandée.

Le front, lui, se déploie et se ramène depuis Vercel (*Deployments* →
*Promote to Production*). Si le retour arrière des salons défait une évolution
du protocole, le front qui l'attend doit revenir aussi.

Puis, dans l'ordre :

1. Ouvre le front déployé sur **deux téléphones en données mobiles** — pas en
   wifi local. C'est le seul moyen de tester la synchro d'horloge avec de la
   vraie latence, et c'est le risque technique numéro un du multijoueur.
2. Vérifie qu'une partie solo se lance (elle doit marcher même si le serveur de
   salons est éteint).
3. Coupe volontairement le serveur et recharge : le bouton MULTIJOUEUR doit
   disparaître proprement, sans casser le solo.

---

## 5. Ce qu'on mesure pendant la bêta

**Cette étape n'est pas optionnelle si tu veux des chiffres.** Sans stockage,
`api/collect.ts` retombe sur `console.log` : les logs d'exécution Vercel sont
éphémères et les *log drains* sont payants, donc D1 se lirait à l'œil pendant la
soirée et D7 serait tout simplement incalculable.

Dans Vercel, onglet **Storage → Upstash for Redis** (offre gratuite). Rien
d'autre à configurer : les événements partent dans une liste par jour de
réception, qui expire au bout de 40 jours.

**Les noms de variables dépendent du chemin d'installation**, et c'est un piège
qui a coûté un aller-retour : l'intégration **Marketplace** injecte
`KV_REST_API_URL` / `KV_REST_API_TOKEN`, l'intégration **Upstash directe**
injecte `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`. Même API REST
derrière. `api/collect.ts` et `scripts/pull.mjs` acceptent désormais les deux —
mais si tu vois `KV_URL` et `REDIS_URL` dans `vercel env ls` sans jumeau
`*_REST_API_*`, c'est que l'intégration n'a pas exposé l'API REST, et le runtime
edge ne peut pas ouvrir de connexion TCP : il lui faut la variante REST.

Redéploie une fois l'intégration branchée — la fonction lit ces variables à
l'exécution, mais le front, lui, a besoin de `VITE_COLLECT_URL` au build.

### La séquence, dans cet ordre

L'ordre n'est pas cosmétique : chaque cran rend le suivant vérifiable, et le
seul cran qu'on ne peut pas rattraper est le temps. Un D7 exige sept jours
**après** que la collecte soit vivante. Chaque journée passée à croire qu'on
mesure alors qu'on ne mesure pas est une journée reculée sur la décision.

1. **Storage → Upstash for Redis** dans le projet Vercel.
2. Variable `VITE_COLLECT_URL=/api/collect` (Production).
3. **Redéployer.** Pas « sauvegarder la variable » : redéployer. Vite inline
   cette valeur à la compilation, la poser sans rebuild ne fait strictement rien.
4. Vérifier le câblage — lecture seule, rien n'est écrit :

```bash
node scripts/check-deploy.mjs https://ton-app.vercel.app
```

5. Jouer **un vrai run** sur la production, puis vérifier que le stockage a
   retenu quelque chose :

```bash
node scripts/pull.mjs | node scripts/report.mjs
```

**`vercel env pull` ne suffit PAS pour ça, et c'est un piège.** Deux raisons
cumulées :

- sans argument, il télécharge l'environnement **`development`**, où les
  variables Upstash n'existent pas — elles sont sur *Production, Preview* ;
- et même avec `--environment production`, l'intégration marque ses variables
  comme **sensibles** : Vercel les renvoie **vides**, par conception.

Les identifiants se copient donc **à la main**, une fois, dans `.env.local` :
tableau de bord Upstash → ta base → l'encart `.env.local`. Il te faut
`KV_REST_API_URL` et `KV_REST_API_TOKEN` (les variantes REST : le runtime edge
n'ouvre pas de connexion TCP, donc `KV_URL` et `REDIS_URL` ne servent à rien
ici).

> ⚠️ `vercel env pull .env.local` **écrase** le fichier. Si tu l'utilises pour
> autre chose, remets ensuite ton `VITE_WS_URL=ws://localhost:8787` de dev et
> tes identifiants Upstash.

**Vérifier sans aucun identifiant.** `vercel logs <url>` diffuse les logs
d'exécution, et `api/collect.ts` a trois comportements distincts :

| état | ce qu'on voit dans les logs |
|---|---|
| Upstash OK | **rien** — les événements partent en Redis, silencieusement |
| Upstash absent | **une ligne JSON par événement** (repli `console.log`) |
| Upstash en échec | `collect_sink_error …` puis les lignes |
| Une limite atteinte | `collect_quota_appareil` ou `collect_plafond_jour …`, une fois (§7) |

Laisser le flux ouvert, ouvrir le jeu dans un onglet, et lire. Le silence est
la bonne réponse.

6. Seulement là, inviter la cohorte.

**Le piège que le point 4 attrape.** Sans `VITE_COLLECT_URL` au build, le
module de mesure est totalement inerte : pas de bandeau, pas de file, aucune
requête, aucune erreur. Le jeu tourne parfaitement. C'est indistinguable d'un
déploiement sain tant qu'on ne va pas chercher les chiffres — c'est-à-dire une
semaine trop tard. Le script lit le bundle servi et dit si l'URL y a été
inlinée. Vérifié à deux faces : il échoue sur un build sans la variable et
passe sur un build avec.

Le point 5 n'est pas redondant : le point 4 prouve que le navigateur *enverra*,
pas que le serveur *retient*. Sans Upstash, `api/collect.ts` retombe sur
`console.log`, répond 204, et tout a l'air normal — mais les logs d'exécution
Vercel sont éphémères, donc D7 restera incalculable.

`pull.mjs` ressort le NDJSON brut, `report.mjs` le lit sans rien savoir de
Redis : c'est la raison pour laquelle rien de plus savant qu'une ligne n'est
stocké. Le rapport marche donc aussi sur un fichier, ou sur une sortie de
`vercel logs`.

**Au-delà de 40 jours, c'est l'archive qu'on lit**, pas Redis :

```bash
DIRECT_URL=… node scripts/pull-base.mjs | node scripts/report.mjs
DIRECT_URL=… node scripts/pull-base.mjs --depuis 2026-11-01 --jusqua 2026-11-30 > nov.ndjson
```

Même objet JSON par ligne, dans l'ordre de réception, sans le témoin de la
CI ; jusqu'à la veille seulement (le jour en cours est dans Redis). Ne pas
concaténer sa sortie à celle de `pull.mjs` sans borner : les 45 derniers
jours écoulés sont dans les deux.

### La mesure quotidienne — `.github/workflows/mesure-quotidienne.yml`

Chaque matin (05:17 UTC), et à la main par « Run workflow » :

1. `check-deploy.mjs` — le paquet servi contient l'adresse de la collecte ;
2. `sonde-mesure.mjs` — un événement TÉMOIN (`ev: "sonde"`) part vers la
   vraie collecte et doit être retrouvé dans Redis en 30 s. C'est la seule
   preuve que la chaîne ENREGISTRE : la collecte répond 204 même sans
   Upstash. Le rapport écarte le témoin ;
3. `archive-evenements.mjs` — les 45 derniers jours écoulés passent de Redis
   (40 jours de vie) à la table `evenement` de la base (migration 5). La
   recopie est rejouable : un jour sauté se rattrape au passage suivant ;
4. `reconciliation.mjs` — chaque COPIE de la base comparée à sa source, en
   lecture seule (voir `docs/BASE-DE-DONNEES.md` §7). Elle tourne même si une
   étape précédente a échoué : elle ne dépend que de la base. Pour la lancer
   sur son poste, avec les identifiants de compte en clair :
   `DIRECT_URL=… node scripts/reconciliation.mjs --ids`.

Un échec rend le flux rouge et GitHub prévient par courriel. Le 16/12/2026,
trois semaines de mesures avaient disparu sans qu'aucun voyant ne s'allume :
c'est ce que ce flux existe pour empêcher.

**À poser une fois** — Settings → Environments → **New environment**
`mesure`, **sans** « Required reviewers » (un passage planifié attendrait une
approbation que personne ne donne), puis ses secrets :

| secret | valeur |
|---|---|
| `KV_REST_API_URL` | Vercel → Storage → la base Upstash de production |
| `KV_REST_API_TOKEN` | le jeton en **lecture seule** (`KV_REST_API_READ_ONLY_TOKEN`) : sonde et archive ne font que lire |
| `MESURE_DIRECT_URL` | PostgreSQL de production, pooler en mode **session** (:5432) — ⚠️ absent, le flux est **rouge** : un archivage sauté en vert, c'est une mesure perdue en silence |

Les seuils fixés au début du projet :

- **D1 ≥ 30 %**, **D7 ≥ 12 %**, session médiane **≥ 4 min**

Ce qui ne se mesure pas mais décide autant, et qui n'attend aucun stockage : à
observer pendant la soirée.

- relancent-ils une partie **sans qu'on le demande** ?
- ~~le chat vit-il **pendant les kill-cams** ?~~ — **réponse : non**, les
  joueurs soufflent pendant la pause plutôt que de lire (CLAUDE.md §12).
- quelqu'un **rit-il à voix haute** en voyant un autre se faire piéger ?
- le chat sert-il **pendant les premières manches** ? Si non, la fenêtre
  bavarde ne sert à rien et le facteur `1.45` de `tensionAt` doit descendre
  vers `1.15`.

---

## 6. La sauvegarde de la base — `.github/workflows/sauvegarde-base.yml`

Chaque dimanche (03:43 UTC), et à la main par « Run workflow » : `pg_dump` du
schéma `public` (historique de migrations compris), **restauré** dans une base
vierge de la même version, comparé à la source (`sauvegarde-controle.mjs` :
tables, migrations, catalogue ligne pour ligne, tables des joueurs non vides),
réconcilié (`reconciliation.mjs` sur la COPIE), puis **chiffré** avec `age` et
déposé en artefact du flux pendant 90 jours. Une sauvegarde qui ne se restaure
pas rend le flux rouge : c'est le seul moyen de savoir qu'elle en est une.

⚠️ **Le dépôt est public : ses artefacts aussi.** Le dump ne sort jamais en
clair ; sans clé, le flux est rouge et ne dépose rien. Les sauvegardes
quotidiennes de Supabase restent la première ligne (vérifier ce que le plan
garantit : durée, PITR) ; celle-ci est la copie HORS de Supabase.

**À poser une fois** — sur le poste de Pierre :

```bash
age-keygen -pq=false -o tor-sauvegarde.txt   # affiche « Public key: age1… »
```

⚠️ **`-pq=false` est nécessaire.** Depuis age 1.4.0 (01/12/2026),
`age-keygen` produit par défaut une clé POST-QUANTIQUE (`age1pq1…`, près de
2 000 caractères), et l'`age` du runner (Ubuntu, 1.1.1) ne sait pas
l'utiliser : le flux échouait au chiffrement, après tout le reste (premier
passage réel, 16/12/2026). Il la refuse désormais d'entrée. Si `age-keygen`
répond que `-pq` est inconnu, votre version est antérieure à 1.4.0 et
produit déjà une clé classique : retirer l'option.

`tor-sauvegarde.txt` est la clé PRIVÉE : hors du dépôt, en **deux** lieux
(gestionnaire de mots de passe + un second support). Perdue, toutes les
sauvegardes sont illisibles. Puis Settings → Environments → **New
environment** `sauvegarde`, **sans** « Required reviewers », et ses secrets :

| secret | valeur |
|---|---|
| `SAUVEGARDE_DIRECT_URL` | PostgreSQL de production, connexion directe ou pooler en mode **session** (`pg_dump` tient une transaction longue) |
| `SAUVEGARDE_CLE_AGE` | la clé **publique** `age1…` — le flux refuse tout autre chose |

Lancer une première fois à la main, et vérifier qu'il est vert.

### Restaurer pour de vrai

```bash
gh run download <id du flux> -n base-<id du flux>     # ou depuis la page du flux
age --decrypt -i tor-sauvegarde.txt -o base.dump base.dump.age
# 1. TOUJOURS d'abord dans une base jetable, et la contrôler :
createdb tor_restauree && psql -d tor_restauree -c "drop schema public cascade"
# les rôles que nomment les politiques RLS (migration 6) : un dump ne les porte pas
for r in tor_app tor_archive tor_lecture; do psql -d tor_restauree -c "create role $r nologin" 2>/dev/null; done
pg_restore --dbname tor_restauree --no-owner --no-privileges --exit-on-error base.dump
SOURCE_URL=<prod si elle répond encore> COPIE_URL=postgresql://…/tor_restauree node scripts/sauvegarde-controle.mjs
DIRECT_URL=postgresql://…/tor_restauree node scripts/reconciliation.mjs
```

Remplacer la production est une décision, pas une commande : elle efface
tout ce qui a été écrit depuis le dump (au pire une semaine). Si on la
prend : couper `DATABASE_URL` sur Vercel (le jeu tourne sans comptes, n°12),
restaurer dans le schéma `public` de la production, reposer les droits de la
migration 3 (`revoke … from anon, authenticated`), puis remettre la variable.
Le `drop schema public cascade` est nécessaire : un dump `--schema=public`
porte son propre `CREATE SCHEMA`, qui échoue sur un schéma existant (mesuré
au premier essai du flux). Les rôles aussi : un dump ne contient pas les
rôles (globaux au serveur), mais les politiques RLS les nomment — sans eux,
« role "tor_lecture" does not exist » (premier passage réel du flux,
16/12/2026). La production, elle, les a déjà.

---

## 7. Sous charge — ce que répond l'API, et ce qui reste à poser

Constat du 16/12/2026 (test de charge d'un ami) : sous un flot, les routes
répondaient **500**, la même réponse qu'un bug — et `moi`, `amis`, `auth`
servaient la page d'erreur de la plateforme. Depuis `api/_panne.ts` :

| statut | quand | en-têtes |
|---|---|---|
| **429** | le compte a épuisé son quota (écriture OU lecture, `api/_debit.ts`) — vérifié **avant** toute lecture en base | `Retry-After: 60` |
| **503** `{ error: "indisponible" }` | la base est **saturée** : pool plein, transaction qui ne démarre pas, statement timeout, trop de connexions, serveur injoignable | `Retry-After: 5` |
| **500** `{ error: "interne" }` | tout le reste : un vrai bug | — |

Les formes d'erreur qui valent « saturée » ont été MESURÉES contre
PostgreSQL (le code Prisma `P2010` couvre aussi bien un délai dépassé qu'une
division par zéro : le tri se fait sur la cause rapportée par l'adaptateur).
Dans les journaux Vercel : `<route>_base_saturee …` pour une saturation,
`<route>_erreur …` pour un bug — seul le second appelle une correction.

La **répartition du jour** (`/api/perf?a=repartition`, jusqu'à 5 000 scores,
sans jeton) est servie par le CDN 30 s : un flot ne l'atteint plus.

### ⚠️ Reste ouvert : les lectures ANONYMES

Le **podium** (`/api/perf?a=top` sans jeton) se lit sans compte — c'est voulu
(décision n°12) —, donc sans identité à limiter, et il ne peut pas aller au
CDN (un jeton y marque SA ligne). Le limiter par IP dans notre code irait
contre la décision n°12 (aucune IP manipulée). La place de ce garde est le
**pare-feu de Vercel**, qui compte en bordure, avant la fonction, sans
qu'aucune IP n'entre dans notre code ni nos journaux :

Vercel → le projet → **Firewall** → **Configure** → **+ New Rule** :
- *If* : `Request Path` **starts with** `/api/`
- *Then* : **Rate Limit**, *Fixed Window*, par **IP**, par exemple **120
  requêtes par 60 s** (un joueur réel en fait quelques-unes par minute)
- *Save*, puis **Publish**.

Sur le plan Hobby, une seule règle de limitation par projet : celle-ci, sur
tout `/api/`, couvre aussi la collecte. Le 429 du pare-feu a son propre
corps : le client du jeu ne lit que le statut, rien à changer. **C'est une
décision d'équipe** (un réglage de production, pas du code) : la poser, et
choisir le seuil.

### Ce que la collecte accepte en un jour

`/api/collect` est public et sans compte, et tout ce qui y entre est archivé en
base. Trois limites dans `api/collect.ts`, en plus du pare-feu ; au-delà,
l'événement est ignoré, la réponse reste 204 et le jeu ne voit rien :

| limite | valeur | relevé réel (40 jours, 27/12/2026) |
|---|---|---|
| par appareil et par jour | 2 000 événements | 48 au plus |
| pour tout le site et par jour | 50 000 événements | 112 au plus |
| par ligne | 1 000 caractères | 153 au plus |

L'identifiant d'appareil vient du client : quelqu'un qui en change à chaque
envoi n'est arrêté que par le plafond du site et par le pare-feu. Si le jeu
approche des 50 000 un jour ordinaire (environ 1 700 joueurs actifs), relever
`MAX_PAR_JOUR` : le journal dit `collect_plafond_jour` ce jour-là.
