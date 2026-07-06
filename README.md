# BC-Automatique

Système de génération automatique de bons de commande à partir de fichiers Excel.

## Corrections importantes

- Base de données MySQL prise en charge pour hébergement.
- SQLite reste disponible seulement comme fallback local.
- Devise variable : les devises sont détectées depuis le fichier Excel importé.
- Les devises détectées sont enregistrées dans la table `currencies` et peuvent être modifiées via API.
- La devise du BC est modifiable avant génération PDF.
- Le PDF et l'interface n'utilisent plus l'euro en dur.

## Installation

```bash
npm install
```

## Configuration MySQL

Créer une base MySQL :

```sql
CREATE DATABASE bc_automatique CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Créer `.env` depuis `.env.example` puis adapter :

```env
DB_DIALECT=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=bc_automatique
DB_USERNAME=root
DB_PASSWORD=
DEFAULT_CURRENCY=EUR
```

## Lancement complet

```bash
npm run dev:full
```

Le serveur Express démarre sur `PORT=3001` par défaut. Le projet utilise Vite en middleware via proxy selon configuration actuelle.

## API devises

- `GET /api/v1/currencies` : liste des devises actives.
- `POST /api/v1/currencies` : ajouter ou mettre à jour une devise.
- `PATCH /api/v1/currencies/:id` : modifier une devise.

## Flux métier

1. Importer Excel.
2. Le système détecte les lignes `A COMMANDER FF`.
3. Il groupe par fournisseur + feuille.
4. Il détecte la devise depuis la colonne devise ou le prix.
5. La devise peut être corrigée dans la prévisualisation.
6. Le BC est réservé avec un numéro unique.
7. Le PDF est généré avec la bonne devise.
