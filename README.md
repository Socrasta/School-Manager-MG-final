# SCHOOL MANAGER MG

## Aperçu du projet
- **Nom** : SCHOOL MANAGER MG (Gestion scolaire Premium)
- **Éditeur** : RAMAH CORPORATION
- **Objectif** : Application complète de gestion scolaire (offline-ready, PWA)
- **Fonctionnalités principales** : Élèves, Enseignants, Classes, Emploi du temps, Présences, Notes, Caisse, RH, Documents, Rapports, Journal d'activités, Paramètres

## URLs
- **Dev local** : http://localhost:3000
- **Dev sandbox** : voir GetServiceUrl
- **Production Vercel** : *(à générer après `vercel --prod`)*

## Architecture des données
- **Stockage** : 100% local — `localStorage` (clé `edumada_db_v1`) + `IndexedDB` (PWA)
- **Modèles** : `students`, `teachers`, `classes`, `subjects`, `timetable`, `attendance`, `grades`, `bulletins`, `cashier`, `hr_employees`, `hr_tasks`, `hr_schedules`, `hr_performances`, `documents`, `examens`, `journal`
- **Méta** : `meta` (nom établissement, année scolaire, directeur, adresse…)

---

## 🆕 Mise à jour 19 mai 2026 — v2.1.0 (Fluidité + Déploiement Vercel)

### ✨ Améliorations de fluidité (UX)

**Navigation entre vues** :
- **View Transitions API** activée (Chrome/Edge) : transitions automatiques fluides entre les sections.
- Fallback CSS `.view-enter` / `.view-enter-active` (translate3d + opacity, cubic-bezier `--ease-out`).
- `requestAnimationFrame` pour les updates de state de navigation.
- Suppression du `scroll smooth` (saccadé) → scroll instantané au changement de vue.

**Animations & transitions** :
- Toutes les animations utilisent `translate3d()` pour activer l'accélération GPU.
- Courbes d'easing naturelles : `--ease-out`, `--ease-in-out`, `--ease-spring` (Material/Apple).
- Boutons : effet d'appui (`scale(0.97)` au click), ombres dynamiques au hover.
- Cards avec hover lift (`-3px translateY`) + transition d'icônes.
- Modal : entrée spring + backdrop-filter animé.
- Sidebar nav : indicateur latéral animé (`scaleY`), micro-interaction `:active`.
- Drawer mobile : animation d'entrée/sortie via keyframes, ESC pour fermer.
- Toast : queue limitée à 4, click-to-dismiss, spring entrance.

**Performance** :
- CSS `contain: layout style` sur `#view-container` et `.card` → reflows isolés.
- Scripts CDN passés en `defer` (chargement non-bloquant).
- Préchargements (`<link rel="preload">`) des assets critiques : style, db, utils, app.
- `<link rel="preconnect">` vers cdn.jsdelivr.net, cdn.tailwindcss.com, fonts.googleapis.com.
- AI widget monté en `requestIdleCallback` (n'impacte plus le first paint).
- Splash écran réduit à 500ms (vs 800ms).
- `prefers-reduced-motion: reduce` respecté → animations désactivées pour l'accessibilité.

**Inputs & focus** :
- Hover state explicite sur input/select/textarea.
- Focus visible amélioré (`outline 2px solid accent`).
- `:focus-visible` accessible.
- Tap-highlight transparent sur iOS, `touch-action: manipulation` partout.

**Utilitaires JS** :
- `Utils.throttle(fn, ms)` : throttle classique.
- `Utils.rafThrottle(fn)` : throttle à 60fps via requestAnimationFrame.
- Toast queue : max 4 simultanés, click-to-dismiss.

**Raccourcis clavier** :
- `Cmd/Ctrl + K` → ouvre la recherche rapide.
- `ESC` → ferme le drawer / la modal / la recherche rapide.

**Scrollbar** :
- Fine (10px), arrondie, hover plus contrastée.
- Compatible Firefox (`scrollbar-width: thin`).

**Tables** :
- Header sticky (`position: sticky; top: 0`).
- Scroll horizontal avec `overscroll-behavior-x: contain`.
- Hover row avec transition fluide.

**Safe areas iOS** :
- `viewport-fit=cover` + `env(safe-area-inset-bottom)` pour la bottom-nav (iPhone notch).

### 🚀 Déploiement Vercel (NOUVEAU)

L'application est maintenant déployable sur **Vercel** en plus de Cloudflare Pages.

**Nouveaux fichiers** :
- `api/index.ts` : point d'entrée Hono pour Vercel (Serverless/Edge Function).
- `vercel.json` : configuration de routing (statics CDN + rewrites vers `/api/index`).
- `tsconfig.json` : inclut désormais `api/**/*`.

**Architecture Vercel** :
```
public/static/*  →  Servi directement par Vercel CDN (cache 1h)
public/static/img/*  →  Servi par Vercel CDN (cache 24h immutable)
/sw.js  →  Hono (avec Service-Worker-Allowed: /)
/api/*  →  Hono Functions
/*  →  Hono (HTML shell)
```

**Compatibilité conservée** :
- ✅ Cloudflare Pages (via `src/index.tsx` + `wrangler.jsonc`)
- ✅ Vercel (via `api/index.ts` + `vercel.json`)
- ✅ Dev local (Vite + `@hono/vite-dev-server`)

### 📦 Scripts npm
```bash
npm run dev              # Vite dev server
npm run build            # Build production (Vite SSR bundle)
npm run preview          # Preview avec Wrangler
npm run deploy:cf        # Déploie sur Cloudflare Pages
npm run deploy:vercel    # Déploie sur Vercel (prod)
npm run vercel-dev       # Vercel dev local
```

---

## 🚀 Comment déployer sur Vercel

### Option 1 : via CLI (recommandée)
```bash
# Dans /home/user/webapp
vercel login                 # Auth interactive (ou : export VERCEL_TOKEN=...)
vercel                       # Premier déploiement (preview)
vercel --prod                # Déploiement en production

# Optionnel : ajouter la clé Gemini en secret
vercel env add GEMINI_API_KEY production
```

### Option 2 : via GitHub
1. Push le repo sur GitHub.
2. Sur [vercel.com](https://vercel.com), "Add New Project" → import le repo.
3. Vercel détecte automatiquement Hono (zero-config grâce à `api/index.ts`).
4. Optionnel : ajouter `GEMINI_API_KEY` dans Settings → Environment Variables.

### Option 3 : token + CLI non-interactif
```bash
export VERCEL_TOKEN=xxxxxxxx
vercel --prod --token=$VERCEL_TOKEN --yes
```

**⚠️ Le déploiement n'a PAS été lancé** depuis le sandbox car aucun token Vercel n'était disponible. Toute la configuration est prête, il suffit d'exécuter `vercel --prod` localement ou via GitHub.

---

## Stack technique
- **Backend** : Hono 4 (Cloudflare Pages + Vercel)
- **Frontend** : Vanilla JS modulaire + Tailwind CSS (CDN) + FontAwesome 6
- **Charts** : Chart.js 4
- **PDF** : jsPDF + autotable
- **PWA** : Service Worker offline + manifest
- **Build** : Vite 6 + `@hono/vite-build`

## Structure du projet
```
webapp/
├── api/
│   └── index.ts              # ← NOUVEAU : entry Vercel
├── src/
│   ├── index.tsx             # Entry Cloudflare Pages
│   └── renderer.tsx
├── public/
│   └── static/               # Servi directement par Vercel CDN
│       ├── app.js            # ← Optimisé fluidité (View Transitions, RAF, ESC)
│       ├── style.css         # ← Optimisé GPU + cubic-bezier
│       ├── utils.js          # ← Throttle, rafThrottle, toast queue
│       ├── db.js
│       ├── i18n.js
│       ├── journal.js
│       ├── exports.js
│       ├── ai.js
│       ├── sw.js
│       ├── manifest.json
│       ├── img/
│       └── views/            # 13 vues modulaires
├── vercel.json               # ← NOUVEAU : config Vercel
├── wrangler.jsonc            # Config Cloudflare
├── vite.config.ts
├── tsconfig.json             # ← Mis à jour (api/**/* inclus)
├── package.json              # ← Mis à jour (scripts deploy:vercel)
└── ecosystem.config.cjs      # PM2 dev
```

## Guide rapide
1. Ouvrir l'application — splash School Manager MG.
2. Aller dans **Paramètres → Informations établissement** pour personnaliser le nom de l'école.
3. Utiliser les raccourcis 🌍 et 🪙 en haut à gauche pour changer langue/devise.
4. `Cmd/Ctrl + K` pour la recherche rapide.
5. **Emploi du temps** pour le calendrier hebdomadaire.
6. **Journal** pour l'historique des opérations.

## Déploiement
- **Plateformes supportées** : Cloudflare Pages ✅ | Vercel ✅
- **Status sandbox** : ✅ Application opérationnelle sur http://localhost:3000
- **Status Vercel** : ⏳ Prêt à déployer (CLI installée, configuration validée)
- **Dernière mise à jour** : 19 mai 2026 — v2.1.0 (Fluidité UX + Déploiement Vercel)
