# Relais bancaire Mbongo (Cloudflare Worker + Enable Banking)

Ce dossier contient le micro-relais **gratuit** (offre Free de Cloudflare Workers + Cloudflare KV) permettant à Mbongo de se connecter à **Caisse d’Épargne**, **N26** et plus de 2 500 banques européennes via **Enable Banking (DSP2)**.

> **Confidentialité** : Le Worker ne stocke **aucune transaction, aucun montant et aucun libellé**. Cloudflare KV conserve uniquement les identifiants techniques de session bancaire (`session_id`, liste des comptes, date d’expiration du consentement). Toutes vos opérations restent stockées à 100 % localement dans votre navigateur (IndexedDB).

---

## Prérequis (tout est gratuit)

1. Un compte [Enable Banking](https://enablebanking.com/sign-in/) (usage perso *Restricted Production* gratuit).
2. Un compte [Cloudflare](https://dash.cloudflare.com/) (offre Workers Free : 100 000 requêtes/jour).
3. Node.js 18+ (pour exécuter `npx wrangler`).

---

## Étape 1 — Créer l’application sur Enable Banking

1. Connectez-vous sur <https://enablebanking.com/sign-in/> (lien par email, sans carte bancaire).
2. Allez dans **API applications → Add a new application** :
   - **Environment** : choisissez **Production** (pas Sandbox).
   - **Application name** : ex. `Mbongo Perso`.
   - **Redirect URLs** : mettez provisoirement `https://mbongo-bank-proxy.VOTRE-SOUS-DOMAINE.workers.dev/callback` (nous la mettrons à jour exactement après le déploiement Cloudflare).
   - **Key generation** : laissez l’option par défaut (*Generate in the browser*).
3. Validez : votre navigateur télécharge un fichier `<APP_ID>.pem` (conservez-le précieusement, le nom du fichier est votre `EB_APP_ID`).
4. **Très important (mode gratuit *Restricted Production*)** :
   Sur la page de votre application dans le Control Panel, cliquez sur **Activate by linking accounts** (ou **Link accounts**) et autorisez :
   - votre **caisse régionale Caisse d’Épargne** (France),
   - votre compte **N26** (sous **France** ou **Allemagne** selon l’IBAN de votre compte).
   *Sans cette étape de whitelisting (max 5 comptes perso), Enable Banking renverra une liste de comptes vide lors des connexions.*

---

## Étape 2 — Déployer le Cloudflare Worker + KV

Depuis le dossier `worker/` :

```bash
cd worker
npm install
npx wrangler login
```

1. **Créer le namespace KV** :

   ```bash
   npx wrangler kv namespace create MBONGO_KV
   ```

   Copiez l’`id` affiché dans `worker/wrangler.toml` à la place de `REPLACE_WITH_YOUR_KV_NAMESPACE_ID`.

2. **Vérifier `wrangler.toml`** :
   - `ALLOWED_ORIGIN` : mettez l’origine exacte où Mbongo est hébergé (par défaut `https://clmtb9.github.io` — vous pouvez ajouter `http://localhost:8000` séparé par une virgule pour vos tests locaux).
   - `MBONGO_APP_URL` : URL complète de votre PWA (par défaut `https://clmtb9.github.io/mbongo/`).

3. **Configurer les 3 secrets chiffrés** :

   ```bash
   # 1. UUID de votre application Enable Banking (le nom du fichier .pem)
   npx wrangler secret put EB_APP_ID

   # 2. Contenu complet de votre fichier .pem (cat VOTRE_APP_ID.pem)
   npx wrangler secret put EB_PRIVATE_KEY

   # 3. Un mot de passe / jeton personnel fort (généré par ex. avec `openssl rand -hex 24`)
   npx wrangler secret put API_TOKEN
   ```

   *(Astuce : si vous collez la clé PEM dans l’interface web Cloudflare Dashboard, veillez à garder les retours à la ligne ou les `\n` — le Worker accepte les deux ainsi que les formats PKCS#8 et PKCS#1).*

4. **Déployer** :

   ```bash
   npx wrangler deploy
   ```

   Wrangler affiche l’URL publique de votre Worker, par exemple :
   `https://mbongo-bank-proxy.moncompte.workers.dev`

5. **Finaliser la Redirect URL sur Enable Banking** :
   Dans le Control Panel Enable Banking → votre application → **Redirect URLs**, vérifiez que `https://mbongo-bank-proxy.moncompte.workers.dev/callback` correspond **exactement** à l’URL de votre Worker suivie de `/callback`.

---

## Étape 3 — Configurer Mbongo

1. Ouvrez Mbongo → onglet **Réglages**.
2. Activez **Mode API** avec le switch en haut.
3. Renseignez :
   - **URL du relais Worker** : `https://mbongo-bank-proxy.moncompte.workers.dev`
   - **Jeton secret (`API_TOKEN`)** : le jeton choisi à l’étape 2.
4. Cliquez sur **Enregistrer** puis **Tester la connexion** (le voyant doit passer au vert).
5. Cliquez sur **Connecter une banque** pour lier **Caisse d’Épargne** et **N26**, puis cliquez sur **Synchroniser** !

---

## Bon à savoir (DSP2)

- **Renouvellement** : les banques imposent de revalider votre consentement tous les **90 à 180 jours**. Mbongo affiche les jours restants et un bouton **Renouveler**.
- **Quotas journaliers** : la réglementation limite généralement à ~4 synchronisations par jour et par compte en arrière-plan.
- **Tests locaux du Worker** :

  ```bash
  npm test
  ```
