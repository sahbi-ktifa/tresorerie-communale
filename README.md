# Trésorerie communale — maquette

Tableau de bord qui projette, jour par jour, le solde du compte d'une commune au Trésor. Il croise :

- le solde connu à une date ;
- les échéances récurrentes : paie, charges sociales, emprunts, contrats, douzièmes de fiscalité, DGF, loyers ;
- les pièces en cours : engagements, mandats émis, titres émis, et les dépenses ou recettes prévues.

Une pièce ne touche la trésorerie qu'après un délai : de l'engagement au mandat, du mandat au paiement par le comptable public, du titre à l'encaissement. Ces délais se règlent dans les paramètres.

**Maquette : toutes les données sont fictives.** Elles restent dans le navigateur (localStorage) et peuvent être exportées en JSON.

## Lancer en local

```sh
python3 -m http.server 8000 -d site
```

puis ouvrir http://localhost:8000.

## Import CSV

Format provisoire, en attendant un export réel du logiciel financier : colonnes `type` (engagement, mandat, titre), `date` (JJ/MM/AAAA), `libelle`, `tiers`, `montant` (virgule décimale acceptée), séparées par `;` ou `,`. Voir `site/exemple-import.csv`. Un nouvel import remplace le précédent ; les lignes saisies à la main restent.

## Avant d'y mettre de vraies données

- Hébergement et comptes au nom de la commune.
- Une vraie authentification et un stockage partagé (par exemple Supabase, région Europe) : ce site statique n'a aucune protection.
- La paie en total mensuel seulement, jamais par agent.
