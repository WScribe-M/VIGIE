# 10 — État des services

Route proposée : `/services` · Rôles : tous (action réservée au Gestionnaire et à l'Administrateur)

> **VIGIE-42** (panne collective, cadrage 9.8) : un gestionnaire confirme la panne détectée et écrit le message
> public ; le service passe « Perturbé ». Codé dans `client/src/pages/EtatServices.jsx` ; entrée « État des
> services » (`activity`) dans la barre latérale de tous les rôles. API : `GET /api/services/etat`,
> `PATCH /api/services/:id/etat`.

![Vue Gestionnaire, temps réel](captures/10-etat-des-services.png)

## Mise en page

En-tête : cloche et avatar. Contenu, colonne, écart 24 :

1. Titre « État des services » (`.text-display-lg`) + sous-titre 15 `--color-neutral-700` (écart 4).
2. **Tableau** (carte blanche, rayon 14, `--shadow-xs`) :
   - grille `minmax(0, 1.3fr) 140px 170px minmax(0, 1.6fr) 150px`, écart 16, marges 0 20 ;
   - en-tête 40 px fond Lin, 12/600 Taupe ;
   - ligne : hauteur min. 64, marges 8 × 20, filet bas `--color-neutral-100` ;
     service = icône 20 Taupe + nom 15/600, puis le dernier message public 13 Taupe sur une ligne (entier en
     infobulle) ; domaine 14 `--color-neutral-700` ;
     état = badge (voir [02](02-mes-demandes.md) : Opérationnel / Perturbé) + « depuis … » 12 Taupe ;
     incidents en cours 14/20 ; action = bouton Secondaire sm aligné à droite.
   - ligne qui vient de changer : surbrillance `vigie-surbrillance`.
3. Note 13 Taupe sous le tableau.

## Textes exacts

Les textes marqués _(proposé)_ ne figurent pas dans le handoff : ajoutés par VIGIE-42, à valider.

- Sous-titre : « 2 services perturbés · visible par tous les utilisateurs » ; « 1 service perturbé · … » ;
  « Tous les services sont opérationnels · visible par tous les utilisateurs » _(proposé)_
- Colonnes : « Service » · « Domaine » · « État » · « Incidents en cours »
- États : « Opérationnel » · « Perturbé » ; détail « depuis 09:40 · Mamadou Koné », « à l’instant · Karim Benali », « depuis le 14 nov. »
- Incidents : « INC-1027 Coupure VPN sur le site de Lyon · INC-1024 VPN inaccessible » ; « (isolé) » pour un ticket seul ; « — » s'il n'y en a pas ;
  au-delà de 3 tickets : « · + 2 autres » _(proposé)_. Chaque ticket ouvre sa fiche.
- Actions : « Déclarer rétabli » (service perturbé) · « Signaler une perturbation » (service opérationnel)
- Règle d'affichage : « Vue Client et Lecteur : même liste, sans la colonne d’action. Changer l’état ouvre une fenêtre avec message public obligatoire. »
  (note du designer, non affichée).
- Note sous le tableau (support seulement) : « Le message public s’affiche aux clients qui déclarent un incident
  sur un service perturbé. » _(proposé)_
- Fenêtre _(proposé)_ : « Signaler une perturbation : VPN » ou « Déclarer VPN rétabli » ; champ « Message public * »
  (500 caractères) ; aide « Visible par tous les utilisateurs, et affiché aux clients qui déclarent un incident sur
  ce service. » (perturbation) ou « Visible par tous les utilisateurs. » (rétablissement) ; placeholders « Ce qui
  ne fonctionne pas, ce que fait le support… » et « Ce qui a été fait, que faire si le problème continue… » ;
  erreur « Écrivez le message public. » ; boutons « Annuler » · « Signaler la perturbation » / « Déclarer
  rétabli » → « Enregistrement… ».
- Confirmation _(proposé)_ : « VPN : perturbation signalée. » · « VPN : service déclaré rétabli. »
- Vide _(proposé)_ : `activity` 32 · « Aucun service à afficher » · « Le catalogue ne contient encore aucun
  service. » · Erreur : « Impossible de charger l’état des services » · « Le serveur ne répond pas. Réessayez
  dans un instant. » · « Réessayer ».

## Règles (VIGIE-42)

- Services actifs seulement, par ordre alphabétique, **sans « Autre / je ne sais pas »** (il ne peut pas être
  perturbé). Un service désactivé disparaît de l'écran avec son état ; réactivé, il le retrouve.
- **Incidents en cours** : tickets ouverts (ni Terminé ni Abandonné) que la personne **peut voir** : tous pour le
  support et le Lecteur, **ses propres tickets seulement pour un Client** (jamais le titre du ticket d'un
  autre). « (isolé) » n'est affiché qu'au support et au Lecteur, qui voient tous les tickets.
- **Message public obligatoire** pour signaler une perturbation et pour déclarer le service rétabli. 409 si un
  collègue a fait le même changement entre-temps.

## États

| État       | Rendu                                                                                                                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chargement | Lignes squelettes.                                                                                                                                                                          |
| Erreur     | ErrorState + « Réessayer ».                                                                                                                                                                 |
| Vide       | EmptyState (catalogue sans service).                                                                                                                                                        |
| Temps réel | `service:etat` : la ligne change d'état et se surligne. Création ou modification d'un ticket : la colonne « Incidents en cours » est relue. Notification « Services » aux clients (voir ⚠). |

## ⚠ Écarts avec les règles

- Domaines « Applications », « Matériel », « Postes » → libellés de `libelles.js`.
- Le modèle `Service` a désormais `etat`, `etatMessage`, `etatDepuis`, `etatPar` (VIGIE-42).
- Notification « Services » (fiche 11, décision du 10/12) : `SERVICE_PERTURBE` et `SERVICE_RETABLI`, envoyées à
  **tous les clients actifs** (une seule entreprise), pas au support ni par e-mail. Texte de la fiche 11 sans
  l'auteur : « **ERP** est passé en « Perturbé » · message public » ; un clic ouvre cet écran.
