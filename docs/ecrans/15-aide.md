# 15 — Aide (FAQ)

Route proposée : `/aide` · Rôles : tous · Story : à créer (aucune clé Jira pour l'instant)

> **Écran absent du handoff de design** : il n'y a ni capture ni fiche d'origine. Mise en page composée
> d'après les cartes de « État des services » (10) et de « Mes demandes » (02) ; tous les textes sont
> **proposés** et à valider. Version minimale : contenu statique dans `client/src/contenu/faq.js`, sans
> API ni administration.

## Mise en page

En-tête : cloche et avatar. Contenu, colonne, écart 24 :

1. Titre « Aide » (`.text-display-lg`) + sous-titre 15 `--color-neutral-700` (écart 4).
2. **Recherche** : `TextField` 40 px, largeur max. 480, libellé au-dessus (`.text-label`).
3. **Une carte par groupe** (blanche, rayon 14, `--shadow-xs`) : titre `.text-heading-md` avec l'icône du
   service (20, `IconeService`) ; sous le titre, une rangée par question (`<details>` natif, filet haut
   `--color-neutral-100`, hauteur min. 56, marges 12 × 20, question 15/600, `chevron-down` 16 qui pivote à
   l'ouverture) ; réponse 15/24 `--color-neutral-700`, marges 0 20 16.
4. **Pied** (carte blanche, `space-between`) : « Vous n'avez pas trouvé votre réponse ? » + bouton Primaire
   « Créer un ticket » (Client, Gestionnaire, Administrateur ; absent pour le Lecteur, qui ne crée pas de ticket).

Entrée « Aide » (`circle-question-mark`) en dernière position du menu de tous les rôles
(`client/src/auth/roles.js`).

## Textes exacts _(proposés)_

- Sous-titre : « Les réponses aux questions les plus courantes, avant de créer un ticket. »
- Recherche : libellé « Rechercher une question » · placeholder « Imprimante, VPN, mot de passe… »
- Groupes : VPN · Messagerie · ERP · Imprimante · Poste de travail · Utiliser VIGIE (voir `faq.js`)
- Pied : « Vous n'avez pas trouvé votre réponse ? » · « Créer un ticket »
- Aucun résultat : `search` 32 · « Aucune réponse ne correspond » · « Essayez un autre mot, ou créez un
  ticket : le support vous répondra. » · Secondaire « Effacer la recherche »
- Numéro d'urgence : « appelez le 4400 », le même que l'écran d'erreur de « Mes demandes » (fiche 02).

## États

| État       | Rendu                                                                |
| ---------- | -------------------------------------------------------------------- |
| Normal     | Toutes les cartes, questions repliées.                               |
| Vide       | Recherche sans résultat : EmptyState avec « Effacer la recherche ».  |
| Chargement | Sans objet : le contenu est dans l'application, aucun appel à l'API. |
| Erreur     | Sans objet, pour la même raison.                                     |
| Temps réel | Sans objet : contenu fixe.                                           |

## Règles

- La recherche ignore les accents et les majuscules et exige **tous** les mots saisis, dans la question,
  la réponse ou le titre du groupe.
- Les réponses restent génériques : aucune procédure interne inventée, aucune donnée personnelle (cadrage 9.9).
- Évolutions possibles, hors de cette version : suggestion de 2 ou 3 entrées selon le service choisi sur
  « Nouveau ticket » ; contenu administrable en base.
