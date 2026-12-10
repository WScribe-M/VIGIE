# VIGIE — Dossier de cadrage

Version Markdown de `Cadrage2.docx`, **mise à jour avec les décisions prises depuis** (section 9).
En cas de différence avec le document Word, ce fichier fait foi.
Pour l'interface (styles, composants, écrans, textes affichés), voir [design-system.md](design-system.md) et [ecrans/](ecrans/README.md) ; pour les règles métier, c'est ce fichier.

## 1. Contexte et besoin

Les incidents informatiques sont aujourd'hui signalés de manière informelle (e-mails, téléphone, échanges directs) : pas de visibilité, aucun historique, des demandes perdues ou en doublon, une communication peu efficace entre les utilisateurs et la DSI.

Besoins :

- le client crée un ticket immédiatement après un incident ;
- la DSI reçoit les incidents en temps réel et les priorise ;
- chacun suit l'avancement d'une demande et échange au même endroit ;
- une même panne signalée par plusieurs personnes ne génère pas autant de tickets ;
- la priorité est fiable : si le demandeur la choisit librement, tout devient « haute » ;
- la DSI dispose d'indicateurs de pilotage (charge, délais, retards, satisfaction).

**Objectif** : centraliser, tracer et suivre chaque incident de bout en bout dans une application web unique, avec des échanges et des alertes en temps réel.

## 2. Parties prenantes et rôles

| Partie prenante      | Rôle applicatif | Besoin principal                                                                                                                  |
| -------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Utilisateur / client | `CLIENT`        | Déclarer vite un incident, suivre son avancement, échanger, donner son avis. Peut suivre le ticket d'un collègue (suiveur, copie) |
| Technicien support   | `GESTIONNAIRE`  | Être alerté en temps réel, voir qui est déjà sur un ticket, s'assigner, traiter, commenter, faire avancer le statut               |
| Responsable DSI      | `GESTIONNAIRE`  | Répartir la charge, requalifier les priorités, suivre les retards SLA et les statistiques (vue « Pilotage »)                      |
| Administrateur       | `ADMIN`         | Gérer les utilisateurs, les rôles et le catalogue de services                                                                     |
| Direction / audit    | `LECTEUR`       | Consulter tous les tickets et le tableau de bord en lecture seule                                                                 |

Libellés affichés dans l'interface : **Client** (`CLIENT`), **Gestionnaire** (`GESTIONNAIRE`), **Administrateur** (`ADMIN`), **Lecteur** (`LECTEUR`).

**Visibilité** : un `CLIENT` ne voit que les tickets qu'il a créés et ceux où il est suiveur ou en copie. Être suiveur ou en copie est une relation propre à un ticket, pas un rôle : lecture de ce ticket, commentaires dans ses échanges et notifications (décision du 09/12 : une personne en copie commente comme un suiveur). La contestation et la note de satisfaction restent réservées au demandeur, et les notes internes ne leur sont jamais visibles. Le `GESTIONNAIRE` voit tous les tickets ; le `LECTEUR` les voit tous sans pouvoir les modifier.

## 3. Fonctionnalités

### 3.1 Tickets

- **Création** : titre, **description guidée** (que se passe-t-il ? depuis quand ? quel message d'erreur ?), service, pièces jointes, personnes en copie, et deux questions guidées à la place d'une priorité libre : **impact** et **urgence**.
- **Statuts** (un sens unique chacun, pour des compteurs fiables) :

| Statut                 | Libellé affiché         | Sens                                                             |
| ---------------------- | ----------------------- | ---------------------------------------------------------------- |
| `NOUVEAU`              | Nouveau                 | Pas encore pris en charge                                        |
| `EN_COURS`             | En cours                | Un gestionnaire travaille dessus                                 |
| `EN_ATTENTE_DEMANDEUR` | En attente du demandeur | On attend une réponse du demandeur ; **SLA suspendu**            |
| `TERMINE`              | Terminé                 | Solution apportée ; le demandeur peut contester pendant 15 jours |
| `ABANDONNE`            | Abandonné               | Annulé ou doublon                                                |

- **Transitions de statut** (validées et codées par VIGIE-7 le 20/11, table `TRANSITIONS` de `server/src/services/statutService.js` ; tout `GESTIONNAIRE` ou `ADMIN` peut les déclencher, une seule équipe support) :

| Depuis                 | Vers                                           | Condition                                                                                                                          |
| ---------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `NOUVEAU`              | `EN_COURS`                                     | Prise en charge **atomique** par un technicien (`409` si déjà pris)                                                                |
| `NOUVEAU`              | `ABANDONNE`                                    | Motif obligatoire, ou doublon d'un autre ticket                                                                                    |
| `EN_COURS`             | `EN_ATTENTE_DEMANDEUR`, `TERMINE`, `ABANDONNE` | Par le technicien ; motif obligatoire pour `ABANDONNE`                                                                             |
| `EN_ATTENTE_DEMANDEUR` | `EN_COURS`                                     | Par le technicien, quand la réponse du demandeur lui permet de reprendre (le SLA reprend) ; jamais automatique (décision du 09/12) |
| `EN_ATTENTE_DEMANDEUR` | `TERMINE`, `ABANDONNE`                         | Par le technicien ; motif obligatoire pour `ABANDONNE`                                                                             |
| `TERMINE`              | `EN_COURS`                                     | Contestation par le demandeur dans les 15 jours, ou réouverture par le technicien avec un motif                                    |
| `ABANDONNE`            | —                                              | Définitif                                                                                                                          |

Aucun retour vers `NOUVEAU`. Chaque transition ajoute une entrée dans l'historique.

- **Catalogue de services** : le client choisit un service dans son vocabulaire (VPN, Messagerie, ERP, Imprimante, Poste de travail, « Autre / je ne sais pas »). Chaque service est lié par l'admin à un domaine technique (réseau, infrastructure, applicatif, base de données) : le domaine est déduit. Le technicien peut le corriger (tracé). « Autre » déclenche une qualification manuelle. Une seule équipe support.
- **Priorité calculée** : déduite de l'impact et de l'urgence (matrice, section 9.1). Le gestionnaire peut la requalifier, avec un **motif facultatif** (VIGIE-5, décision du 10/12/2026) ; c'est tracé. Libellés affichés : Basse, Moyenne, Haute, Critique.
- **Un seul technicien par ticket** : il s'assigne depuis la fiche du ticket, après l'avoir ouvert depuis « À traiter » (décision du 20/11), ou le responsable DSI le lui attribue. La prise en charge est **atomique**.
- **Doublons** : à la saisie du titre, suggestions de tickets ouverts similaires et bouton « Je suis aussi concerné » (rattache comme suiveur). Le gestionnaire peut marquer un ticket comme doublon d'un autre : il passe `ABANDONNE` avec un lien, et son demandeur devient suiveur du ticket principal.
- **Réouverture** : après `TERMINE`, le demandeur peut contester pendant **15 jours**. Motif obligatoire, retour `EN_COURS` chez le même technicien, notifié, tracé, SLA recalculé, compteur de réouvertures incrémenté. Passé ce délai, le bouton « Contester » n'est plus proposé et le client crée un nouveau ticket ; le ticket n'est pas verrouillé et le technicien peut toujours le rouvrir, avec un motif.
- **Résolution** : au passage à `TERMINE`, le technicien renseigne obligatoirement la **cause** et la **solution** (section 9.9).
- **Relances sans action automatique** : aucun ticket n'est jamais verrouillé, clôturé ou abandonné automatiquement. Relance après 3 jours (paramétrable) : réponse attendue (`EN_ATTENTE_DEMANDEUR`) ou invitation à contester ou à noter (`TERMINE`) ; un ticket clos par le technicien est résolu par défaut, le demandeur n'a rien à confirmer (décision du 09/12, section 9.11). Le technicien décide seul d'abandonner, avec un motif.
- **Ticket pour le compte d'un tiers** : le technicien crée le ticket au nom d'un utilisateur, avec le canal d'origine (téléphone, e-mail, en direct ; libellés affichés : Téléphone, E-mail, Sur place ; un ticket créé par le demandeur lui-même a le canal `APPLICATION`, affiché « Vigie »). Le tiers devient le demandeur ; le technicien reste tracé comme créateur.
- **Commentaires** visibles par le demandeur et la DSI.
- **Notes internes** (VIGIE-47, `Should`, section 9.11) : un gestionnaire peut cocher « Note interne (invisible des demandeurs) » sur un commentaire. Une note interne est visible des rôles `GESTIONNAIRE`, `ADMIN` et `LECTEUR`, **jamais d'un `CLIENT`** (demandeur et suiveurs compris) : le serveur la retire des réponses de l'API selon le rôle du JWT, et ne l'émet jamais dans la room `ticket:<id>` (section 5).
- **Historique (timeline)** : qui a modifié quoi et quand (statut, assignation, priorité, domaine). Il alimente les temps de résolution, la suspension du SLA et les statistiques.

### 3.2 Vues par rôle (compteurs mis à jour en direct)

- **« Mes demandes »** (`CLIENT`) : mes tickets par statut, ceux où je suis suiveur, ceux qui attendent ma réponse, ceux terminés que je peux contester ou noter.
- **« À traiter »** (technicien) : nouveaux tickets à prendre, mes tickets en cours triés par échéance et priorité, ceux proches du SLA ou en retard, ceux en attente du demandeur avec l'ancienneté de l'attente.
- **« Pilotage »** (`GESTIONNAIRE` dont le responsable DSI, `ADMIN`, `LECTEUR`, comme dans la barre latérale des maquettes) : incidents par statut, retards, charge par technicien, répartition par priorité et domaine, délais, satisfaction.
- **« Tous les tickets »** (`GESTIONNAIRE`, `ADMIN`, `LECTEUR` en lecture seule) et **panneau de notifications** (tous les rôles : non lues / toutes, filtres par type).

Liste des tickets : tri (échéance, priorité, statut), recherche (ticket, service), filtres, pagination.
Écrans, textes et états de chaque vue : [ecrans/](ecrans/README.md).

**Statistiques** (Aggregation Pipelines) : temps moyen de prise en charge et de résolution par domaine ; top des services ; répartition par domaine et priorité ; évolution hebdomadaire ; charge par gestionnaire ; taux de retard, de requalification et de réouverture ; répartition par canal ; doublons évités ; note moyenne de satisfaction.

### 3.3 Temps réel (Socket.io)

Notification instantanée d'un nouveau ticket (badge et son), commentaires en direct et « en train d'écrire… », présence sur un ticket, mise à jour live des trois vues.

Rendu attendu (détaillé dans [ecrans/](ecrans/README.md) et [ecrans/parcours.md](ecrans/parcours.md)) :

- **Nouveau ticket** : toast « Nouveau ticket · Critique · VPN » envoyé à **tous les gestionnaires** (une seule équipe support), avec « Ouvrir » seulement (décision du 20/11 : on s’assigne depuis la fiche) ; la ligne apparaît dans « À traiter », surlignée 1,5 s.
- **Présence** : « Karim Benali et Sophie Laurent consultent aussi ce ticket », avatars dans l'en-tête de la fiche. Aide visuelle, pas un verrou.
- **« En train d'écrire… »** : « Awa Diallo est en train d'écrire… » sous le dernier message.
- **Coupure** : toast « Connexion en direct interrompue », reconnexion automatique, puis resynchronisation par l'API.

### 3.4 Délais et qualité

- **SLA** : échéance déduite de la priorité, calculée à l'ouverture, suspendue en `EN_ATTENTE_DEMANDEUR`, recalculée en cas de requalification ou de réouverture. Le client ne saisit aucun délai. Détails en section 9.2. Niveaux affichés : **Dans les temps**, **Échéance proche** (75 %), **En retard** (100 %), **Suspendu** (`EN_ATTENTE_DEMANDEUR`).
- **Satisfaction** (VIGIE-25) : note de 1 à 5, facultative, proposée au passage à `TERMINE`, au **demandeur seul** (pas aux suiveurs). Décision du 09/12 : elle se **corrige pendant 10 minutes** après la première note (l'interface la laisse modifiable tant que le demandeur reste sur la fiche), puis elle est **définitive** ; elle se donne dans les **7 jours** qui suivent la dernière clôture (`dateCloture`, comme la contestation) ; une **réouverture l'efface**, et le demandeur peut noter de nouveau après la clôture suivante. Pas de note sur un ticket `ABANDONNE`.

### 3.5 Connexion et rôles

Authentification JWT pour le MVP, quatre rôles globaux : `ADMIN`, `GESTIONNAIRE`, `CLIENT`, `LECTEUR`. Évolution prévue, hors périmètre : IAM centralisé via OIDC.

## 4. Architecture

- **Full Stack JavaScript** : React.js → API REST Node.js/Express → MongoDB via Mongoose.
- **Collections** : `users`, `services` (nom, domaine, actif, état et message public, VIGIE-42), `tickets` (service, domaine, impact, urgence, priorité calculée et finale, échéance SLA, suiveurs, copie, `doublonDe`, pièces jointes, commentaires, historique, index textuel sur titre et description), `notifications` (destinataire, type, ticket ou service, lu, date).
- **SLA** : tâche planifiée côté serveur qui calcule le niveau d'alerte et le diffuse via Socket.io.
- **Concurrence** : prise en charge par `findOneAndUpdate` conditionnel (« pas encore assigné ») ; le second technicien reçoit `409` « Déjà pris par… ». Les autres écritures utilisent le contrôle de version de Mongoose. La présence est une aide visuelle, pas un verrou.
- **Données de démonstration** : `npm run seed` génère environ 300 tickets sur 6 mois, un historique cohérent et un compte par rôle.
- **Montée en charge (réflexion)** : replica set MongoDB, sharding si besoin, clustering Node.js avec adaptateur Redis pour Socket.io.

## 5. Temps réel : conception Socket.io

- **Authentification** : le JWT est transmis dans le handshake ; un middleware le vérifie, ainsi que le compte (actif, rôle inchangé), sinon la connexion est refusée. Identité et rôle lus dans le jeton. Le serveur ferme la connexion à l'expiration du jeton ; le client renouvelle son jeton avant (`POST /api/auth/renouveler`) et se reconnecte avec le nouveau.
- **Rooms** (droits vérifiés côté serveur) :

| Room                  | Accès                                                       | Événements                                                          |
| --------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------- |
| `user:<id>`           | La personne concernée (automatique)                         | Notifications personnelles, alerte SLA                              |
| `ticket:<id>`         | Demandeur, suiveurs, en copie, GESTIONNAIRE, LECTEUR, ADMIN | Commentaire, « en train d'écrire… », présence, changement de statut |
| `ticket:<id>:interne` | GESTIONNAIRE, LECTEUR, ADMIN ayant ouvert le ticket         | **Notes internes** uniquement                                       |
| `support`             | GESTIONNAIRE, ADMIN                                         | Nouveau ticket (badge et son), mise à jour de « À traiter »         |
| `pilotage`            | GESTIONNAIRE, LECTEUR, ADMIN                                | Compteurs et retards                                                |

- **Notes internes** (VIGIE-47) : quand un utilisateur non `CLIENT` rejoint `ticket:<id>`, le serveur l'ajoute aussi à `ticket:<id>:interne`. Une note interne n'est émise **que** dans cette room, jamais dans `ticket:<id>` ni dans `user:<id>` d'un client.
- **Événements** : noms **en français**, au format `objet:action` (décision de VIGIE-12). Les noms anglais du handoff de design sont remplacés ; la story qui émet un événement en précise le contenu.

| Événement                              | Émis par | Room(s)                                                                                                                 | Effet dans l'interface                                                  |
| -------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `ticket:cree`                          | serveur  | `support`                                                                                                               | Toast à **tous** les gestionnaires + ligne surlignée dans « À traiter » |
| `ticket:modifie`                       | serveur  | `ticket:<id>`, `support`, `pilotage`                                                                                    | Statut, priorité, technicien mis à jour                                 |
| `suiveur:ajoute`                       | serveur  | `ticket:<id>`, `support`                                                                                                | Compteur de personnes concernées                                        |
| `file:modifiee`                        | serveur  | `user:<id>` des personnes de chaque ticket `NOUVEAU`                                                                    | Position dans la file rechargée par l'API (sans données, VIGIE-41)      |
| `commentaire:cree`                     | serveur  | `ticket:<id>` (note interne : `ticket:<id>:interne`)                                                                    | Nouveau message dans les échanges                                       |
| `ecriture:debut` / `ecriture:fin`      | client   | `ticket:<id>`, ou `ticket:<id>:interne` pendant une note interne (`ticketId`, `interne` ; auteur ajouté par le serveur) | « … est en train d'écrire… » (éphémère)                                 |
| `ticket:rejoindre` / `ticket:quitter`  | client   | `ticket:<id>` (`ticketId`, accusé de réception)                                                                         | Entrer dans la room du ticket ou en sortir (droits vérifiés, VIGIE-12)  |
| `presence:arrivee` / `presence:depart` | serveur  | `ticket:<id>`                                                                                                           | Avatars « consultent aussi ce ticket » (éphémère)                       |
| `service:etat`                         | serveur  | tous les connectés (`{ _id, etat }`)                                                                                    | État des services relu par l'API (VIGIE-42, section 9.8)                |
| `panne:detectee`                       | serveur  | `support` (service, nombre de tickets, fenêtre ; aucun ticket)                                                          | Bandeau « Panne probable » dans « À traiter » et toast (VIGIE-42)       |
| `notification:nouvelle`                | serveur  | `user:<id>`                                                                                                             | Compteur de la cloche, panneau de notifications                         |

Les événements émis par le client sont **éphémères** ; toute modification passe par l'API REST, puis le serveur émet.

- **Persistance** : chaque notification est d'abord enregistrée en base, puis émise. À la (re)connexion, le client récupère les non lues par l'API. Les événements éphémères ne sont pas conservés.
- **Source de vérité** : l'API REST. Après une coupure, le client se resynchronise par l'API.

## 6. Méthode

- **Kanban** (les sprints ont été abandonnés : 7 jours de projet). Backlog trié par priorité et dépendances, une story en cours par personne. Voir [CONTRIBUTING.md](../CONTRIBUTING.md).
- **MoSCoW** : `Must`, `Should`, `Could`, `Won't`.
- **Story points** : suite de Fibonacci de 0 à 13 ; une story estimée à 13 est redécoupée.
- **Dépendances** : liens « bloque » dans Jira.

## 7. Hors périmètre (Won't)

OIDC / IAM externe, SLA avancés, multi-équipes, assignation automatique par compétence (seule l'attribution au technicien responsable du service est faite, décision du 10/12/2026), jours fériés dans le calcul SLA, scan antivirus des pièces jointes, assistant IA de résolution (RAG, section 9.9).

## 8. Ordre d'abandon en cas de manque de temps

1. Satisfaction (VIGIE-25)
2. Présence (VIGIE-17)
3. « En train d'écrire… » (VIGIE-13)

## 9. Décisions prises depuis le cadrage

### 9.1 Matrice impact × urgence (VIGIE-5)

Impact : moi seul (`FAIBLE`) / mon équipe (`MOYEN`) / toute l'entreprise (`FORT`).
Urgence : je peux continuer (`FAIBLE`) / mode dégradé (`MOYENNE`) / je suis bloqué (`HAUTE`).

| Impact \ Urgence | Faible  | Moyenne | Haute    |
| ---------------- | ------- | ------- | -------- |
| **Fort**         | Moyenne | Haute   | Critique |
| **Moyen**        | Basse   | Moyenne | Haute    |
| **Faible**       | Basse   | Basse   | Haute    |

Décision du 09/12 : « Moi seul » + « Je suis bloqué » passe de Moyenne (3 jours ouvrés) à **Haute** (1 jour ouvré). Une personne qui ne peut plus travailler du tout est au moins en Haute, et en Critique si toute l'entreprise est bloquée. Le risque d'abus est encadré par la requalification motivée du support (VIGIE-5) et l'indicateur de requalifications par demandeur (VIGIE-26). Les tickets existants gardent leur priorité.

### 9.2 SLA (VIGIE-20)

- Délais : **Critique 4 h, Haute 1 jour, Moyenne 3 jours, Basse 5 jours**.
- Comptés en **heures ouvrées** : du lundi au vendredi, de 9 h à 18 h. Jours fériés hors périmètre.
- Alerte **orange à 75 %** du délai écoulé, **rouge à 100 %** (Critique : orange à 3 h).
- Suspendu en `EN_ATTENTE_DEMANDEUR`.
- **Requalification de la priorité** (décision du 20/11, VIGIE-5) : nouveau délai complet de la nouvelle priorité, compté **à partir de la requalification**, en heures ouvrées. Un ticket passé en Critique a donc 4 h ouvrées pour être résolu, même s’il est ouvert depuis deux jours. Le risque de « remettre le compteur à zéro » est encadré par la trace dans l’historique (auteur, date, ancienne et nouvelle priorité ; motif facultatif depuis le 10/12/2026) et l’indicateur de requalifications (VIGIE-26).
- **Suspension** (VIGIE-20) : à la sortie d'`EN_ATTENTE_DEMANDEUR`, l'échéance est repoussée du temps passé en attente, compté en **minutes ouvrées** comme le délai (une attente du vendredi 17 h au lundi 10 h coûte 2 h, pas 65 h), et le niveau d'alerte déjà envoyé est conservé s'il vaut encore pour la nouvelle échéance (le plus faible des deux) : une alerte n'est jamais renvoyée pour un même niveau. Une requalification pendant l'attente calcule le délai complet de la nouvelle priorité depuis l'entrée en attente (`dateStatut` ne change pas : « Suspendu depuis… » et l'ordre de l'onglet « En attente » restent justes) ; la reprise ajoute ensuite toute l'attente.
- **Alertes** (VIGIE-20) : une tâche planifiée (toutes les `SLA_CHECK_INTERVAL_SECONDS`, 60 par défaut) alerte au passage à ORANGE puis à ROUGE, jamais deux fois pour un même niveau (`niveauAlerteSla`). Destinataire : le technicien du ticket s'il est un gestionnaire actif ; sinon (ticket `NOUVEAU`, technicien ADMIN ou désactivé), tous les gestionnaires actifs ; jamais l'ADMIN. Chaque alerte est une notification `ALERTE_SLA` enregistrée en base (donc retrouvée hors ligne), plus un `ticket:modifie` vers `support` et `pilotage` pour mettre les badges à jour. Un ticket en attente du demandeur ou clos n'alerte pas.
- Horaires et seuil paramétrables (`SLA_WORK_DAYS`, `SLA_WORK_START`, `SLA_WORK_END`, `SLA_WARNING_RATIO`).

### 9.3 Suggestions de doublons (VIGIE-15)

Une suggestion affiche uniquement le **titre, le service, le statut et la date d'ouverture** : jamais la description, le demandeur, les commentaires ni les pièces jointes. Après « Je suis aussi concerné », le client devient suiveur et voit le ticket complet. Le formulaire invite à ne pas mettre de données personnelles dans le titre.
Plan B si les titres sont jugés trop sensibles : service, statut, date et nombre de personnes concernées.

### 9.4 Pièces jointes (VIGIE-35)

- Passées de `Could` (lot 4) à **`Should`** : une capture d'écran évite des allers-retours qui suspendent le SLA.
- Types : png, jpg, pdf, txt, log, csv, docx, xlsx. **5 Mo par fichier, 5 fichiers par ticket.**
- Type vérifié côté serveur (extension et type MIME).
- Fichiers renommés et stockés sur le disque (multer), jamais dans MongoDB (limite de 16 Mo par document).
- Les personnes en copie restent en `Could` (VIGIE-28) et réutilisent la liste des suiveurs.

### 9.5 Sécurité et e-mails

- **bcrypt obligatoire**, coût de 10 à 12 (VIGIE-2).
- **Mailtrap** en développement et pour la démo ; configuration SMTP par variables d'environnement (VIGIE-22).

### 9.6 Ajouts au backlog

- **VIGIE-36** Initialisation du projet.
- **VIGIE-37** Administration des utilisateurs et des rôles (`Should`) : seul le catalogue était couvert.
- **VIGIE-38** Préparation de la soutenance.
- **VIGIE-39** Guide de contribution et documentation.

### 9.7 Choix techniques

- Monorepo `client/` (React + Vite) et `server/` (Express) avec workspaces npm.
- Organisation du serveur : `routes/`, `controllers/`, `services/`, `middlewares/`, `models/`, `config/`.
- Tests avec `node:test`.
- Client en **JavaScript (JSX)**, pas TypeScript (le handoff de design le recommandait) ; icônes `lucide-react`, police Figtree servie en local (`@fontsource/figtree`) ; styles en variables CSS (`client/src/styles/`) et CSS Modules par composant.

### 9.8 Suivi de la prise en charge et panne collective (VIGIE-41, VIGIE-42)

**Technicien responsable du service (décision du 10/12/2026)** : chaque service peut avoir un technicien responsable (un GESTIONNAIRE actif, choisi par l'administrateur). Un nouveau ticket de ce service lui est attribué automatiquement mais **reste Nouveau** : il est désigné, pas pris en charge. Le jalon « Pris en charge », le délai de prise en charge (pilotage) et la position dans la file ne changent pas. Tout le support peut encore prendre le ticket (« Me l’assigner ») ; le technicien désigné lit « Prendre en charge ». Un service sans responsable, ou dont le responsable est désactivé : ticket non assigné, comme avant.

Deux fonctionnalités `Could` (lot 4), ajoutées pour répondre plus finement à deux besoins de la section 1.

**Suivi de la prise en charge (VIGIE-41)** : « chacun suit l'avancement d'une demande ». Un statut `NOUVEAU` qui dure ne dit rien au client, qui relance alors par téléphone ou par e-mail : exactement ce que VIGIE doit remplacer.

- Sur un ticket `NOUVEAU`, le demandeur et les suiveurs voient leur **position dans la file** : un simple nombre, dans l'ordre de « À traiter » (`prioriteFinale` décroissante, puis `echeanceSla` croissante, puis le plus ancien à échéance égale). Aucune information sur les autres tickets n'est exposée.
- **Estimation de prise en charge** en fourchette : 25e à 75e percentile du délai de prise en charge (en heures ouvrées) des tickets de même priorité sur **90 jours**. Rien n'est affiché sous **10 tickets** comparables. C'est une estimation, pas un engagement : l'engagement reste l'échéance SLA.
- **Jalons** (décision du 19/11, section 9.11) : **Reçu → Vu par le support → Pris en charge → Terminé** (« Pris en charge » et « En cours » arrivent au même instant). « Vu par le support » (`vuParSupportLe`) est posé une seule fois, à la première ouverture par un `GESTIONNAIRE`. La frise est codée avec la fiche ticket (VIGIE-7), même sans le reste de VIGIE-41.
- Mise à jour en direct quand la file change.

**Panne collective (VIGIE-42)** : « une même panne signalée par plusieurs personnes ne génère pas autant de tickets ». Complète VIGIE-15 (doublons par titre) par une détection par service et par volume, avant même la saisie du titre.

- **Détection** : au moins **5 tickets** créés sur un même service en **30 minutes** (fenêtre glissante) et ni `TERMINE` ni `ABANDONNE` (`PANNE_SEUIL_TICKETS`, `PANNE_FENETRE_MINUTES` dans `.env`). Le service « Autre / je ne sais pas » et les services désactivés sont exclus. Aggregation Pipeline (`panneService.detecterPannes()`, index `{ service, createdAt }`), relancée à chaque création de ticket.
- **La détection alerte, un humain confirme** (décision du 19/11) : la rafale n'alerte que les gestionnaires (room `support`, `panne:detectee`, bandeau « Panne probable : Messagerie, 7 tickets en 30 min » dans « À traiter »), **une fois par fenêtre et par service** (`alertePanneLe`, écriture conditionnelle), et plus du tout une fois le service déclaré perturbé. Les clients ne voient rien tant que ce n'est pas confirmé.
- **État des services** : un `GESTIONNAIRE` ou un `ADMIN` signale une perturbation (après une rafale ou sans) avec un **message public obligatoire** ; le service passe `PERTURBE`. « Déclarer rétabli » le remet `OPERATIONNEL`, avec un message public obligatoire lui aussi. Écriture atomique (état attendu dans le filtre, `409` sinon). Champs `etat`, `etatMessage`, `etatDepuis`, `etatPar` sur `Service`. Diffusé à tous par `service:etat` ; chacun relit l'API.
- **Service perturbé** : écran « État des services » visible de tous, carte de « Mes demandes », et bandeau non bloquant dans le formulaire de création (message public et nombre de personnes concernées, décision du 10/12 ; sans titre, description ni nom). « Je suis aussi concerné » réutilise la route de VIGIE-15 sur le **plus ancien ticket ouvert du service créé depuis le début de la perturbation moins une fenêtre** (la rafale qui l'a fait déclarer) ; sans ticket, pas de bouton. Les rattachements comptent dans les doublons évités (entrée d'historique `concerne`).
- **Visibilité** : la colonne « Incidents en cours » ne montre que les tickets que la personne peut voir (`filtreTicketsVisibles`) : un client ne voit que les siens.
- Pas de rattachement automatique d'un ticket créé malgré le bandeau (le support peut le marquer comme doublon, VIGIE-16), pas d'estimation de rétablissement.
- **Notification « Services »** (décision du 10/12) : quand un service est déclaré perturbé puis rétabli, **tous les `CLIENT` actifs** reçoivent une notification dans la cloche (`SERVICE_PERTURBE`, `SERVICE_RETABLI`, avec le message public), sans e-mail ; le support, qui fait le changement, n'en reçoit pas. VIGIE sert **une seule entreprise** (la DSI et ses utilisateurs) : une panne les concerne tous. Si l'application servait plusieurs entreprises, il faudrait une `organisation` sur les utilisateurs et les services, et ne prévenir que les clients de la même organisation.
- **Toast « Panne probable »** (décision du 10/12) : à la détection, chaque gestionnaire connecté reçoit aussi un toast sur toute page (« Panne probable · Messagerie », « 7 tickets en 30 min »), qui ouvre « À traiter ». Il n'est pas enregistré dans la cloche.

Les seuils (5 tickets en 30 min, 90 jours, 10 tickets minimum) sont des valeurs de départ, à ajuster avec les données du seed.

### 9.9 Tickets homogènes et résolution structurée, pour un futur RAG (VIGIE-44)

Conseil du formateur : construire tous les tickets de la même façon, pour pouvoir un jour faire du **RAG** (_Retrieval-Augmented Generation_). À l'arrivée d'un incident, on retrouve les tickets passés les plus proches, et une IA s'appuie sur leur résolution pour proposer une solution. Un RAG n'est utile que si les données retrouvées sont propres et comparables.

Déjà en place : schéma imposé par Mongoose, service choisi dans un catalogue, domaine, impact, urgence et priorité en valeurs fixes, historique tracé avec les mêmes champs.

Décisions :

- **Résolution structurée** (VIGIE-44, `Should`) : au passage à `TERMINE`, **cause** et **solution** obligatoires (texte court, 500 caractères au plus), stockées dans un sous-document `resolution` du ticket. Non demandées pour `ABANDONNE`. À la réouverture, la résolution précédente reste dans l'historique et la clôture suivante la redemande.
- **Description guidée** (VIGIE-3) : trois questions plutôt qu'un champ libre (que se passe-t-il ? depuis quand ? quel message d'erreur ?).
- **Pas de données personnelles** dans le texte libre (titre, description, cause, solution) : le formulaire le rappelle. Ces textes pourraient un jour être envoyés à une IA (RGPD).
- **Seed** (VIGIE-23) : causes et solutions réalistes pour les tickets terminés.

Hors périmètre : le RAG lui-même (vecteurs d'embedding, MongoDB Atlas Vector Search, appel à une IA). Il est présenté comme évolution dans le dossier technique : les vecteurs pourraient être stockés dans la collection `tickets`, sans nouvelle base.

### 9.10 Schéma conçu à partir des requêtes (VIGIE-45)

En MongoDB, on modélise pour les requêtes : chaque requête de l'application (écran, story, fréquence, filtre, tri) a été confrontée au schéma. Décisions validées en équipe :

- **Tri par priorité** sur un champ numérique `rangPriorite` (1 à 4), recalculé depuis `prioriteFinale` : le texte se triait par ordre alphabétique.
- **Numéro lisible** `numero`, affiché VIG-0042, attribué par un compteur atomique (collection `compteurs`) ; la recherche « par ticket » l'accepte.
- **Champs de suivi** : `dateStatut` (entrée dans le statut actuel) et `derniereRelance` pour les relances, `datePriseEnCharge` pour les statistiques et l'estimation, `niveauAlerteSla` (`AUCUNE`, `ORANGE`, `ROUGE`) pour n'alerter qu'au changement de niveau.
- **`dateCloture`** : remplie au passage à `TERMINE` ou `ABANDONNE`, remise à `null` à la réouverture ; le délai de contestation de 15 jours part de la dernière clôture. Le temps de résolution des statistiques ne compte que les tickets `TERMINE`. Décision du 08/12 (VIGIE-24) : délais de prise en charge et de résolution en **heures ouvrées**, comme le SLA (attentes du demandeur comprises), enregistrés dans le ticket (`minutesPriseEnCharge`, `minutesResolution`) pour que l'agrégation en fasse la moyenne ; `npm run delais -w server` complète une base existante.
- **Index** : `suiveurs` et `enCopie` (sinon le filtre de visibilité d'un `CLIENT` parcourt toute la collection), « À traiter » `{statut, rangPriorite, echeanceSla}`, tâche SLA `{statut, echeanceSla}`, tickets d'un technicien `{technicien, statut, echeanceSla}`, panne collective `{service, createdAt}`, index textuel **en français**.
- **Notifications** lues supprimées après 90 jours (index TTL partiel) ; les non lues sont conservées.
- Critères de VIGIE-4 liés au ticket (correction du domaine, « Autre » signalé dans « À traiter », file unique) reportés sur VIGIE-3. Gestionnaire : tickets similaires affichés sur la fiche (VIGIE-16).
- Seuils de départ confirmés : 5 tickets en 30 minutes (VIGIE-42), 90 jours d'historique et 10 tickets minimum (VIGIE-41), 500 caractères pour la cause et la solution (VIGIE-44).

### 9.11 Handoff de design (VIGIE-46)

Le handoff de design du 17 nov. 2026 a été transféré dans le code (`client/src/styles/`, `client/src/composants/`, page `/styleguide`) et dans les fiches d'écran ([ecrans/](ecrans/README.md)). Quand il diverge de ce cadrage, l'équipe a tranché ainsi (revue du 19/11) :

- **Contestation** : 15 jours (section 3.1), et non 7 jours comme dans les maquettes.
- **Fin d'un ticket terminé** (décision du 09/12) : pas de bouton « Confirmer la résolution ». Un ticket clos par le technicien est résolu par défaut ; le demandeur ne fait rien s'il est d'accord, sinon il conteste. La note de satisfaction (VIGIE-25, section 3.4) se corrige tant que le demandeur reste sur la fiche (10 minutes au plus côté serveur), puis elle est définitive ; elle se donne dans les 7 jours après la clôture et s'efface à la réouverture. En revenant sur la fiche, les étoiles sont figées.
- **Notes internes** (VIGIE-47, `Should`) : invisibles de tout `CLIENT` dans l'API et dans Socket.io (sections 3.1 et 5).
- **Une seule équipe support** : le toast « nouveau ticket » va à tous les gestionnaires, pas aux « gestionnaires du domaine » ; « À traiter » n'est pas filtrée par domaine.
- **Suivi de la demande** : **4 jalons** — Reçu → Vu par le support → Pris en charge → Terminé (« Pris en charge » et « En cours » arrivent au même instant). La frise est codée **avec la fiche ticket (VIGIE-7)**, même sans VIGIE-41 (champ `vuParSupportLe`). En attente du demandeur : frise sur « Pris en charge » + « En attente de votre réponse ». Abandonné : pas de frise, un message avec le motif.
- **Délai à la création** : pas de « Prise en charge sous 30 min » (promesse sans fondement : un ticket Critique a 4 h de SLA). On affiche l'**échéance SLA** : « Résolution prévue avant le 20/11 à 11 h ».
- **Requalification de la priorité** : motif **facultatif** (VIGIE-5 ; obligatoire jusqu'à la décision du 10/12/2026).
- **Menus par rôle** : ceux de `client/src/auth/roles.js`, complétés story par story ; pas de lien vers une page qui n'existe pas.
- **Textes** : **formulations neutres**, sans accord (« Connexion réussie » plutôt que « Vous êtes connectée »).
- **État des services** : fusionné dans **VIGIE-42** (section 9.8) ; un gestionnaire confirme la panne détectée et écrit le message public, le service passe « Perturbé » (bandeau et écran 10).
- **Client en JavaScript (JSX)**, pas en TypeScript.
- **Le métier l'emporte sur le texte des maquettes** ; chaque fiche d'écran signale l'écart par ⚠ et donne le texte à utiliser :
  - pièces jointes à 5 Mo et 5 fichiers (9.4), pas « 10 Mo » ;
  - aucune clôture automatique (3.1) : « Sans réponse de votre part, nous vous relancerons le JJ/MM. » ;
  - suggestions de doublons limitées au plan A (9.3) : pas de nombre de concernés ni de technicien avant de rejoindre ;
  - une seule échéance SLA, celle de la résolution (9.2) ;
  - domaines de `constantes.js` (Réseau, Infrastructure, Applicatif, Base de données, À qualifier), pas « Applications, Matériel, Postes » ;
  - page 403 : le pilotage est aussi accessible à l'Administrateur ;
  - description guidée en **trois questions** (9.9, VIGIE-3), là où la maquette montre un seul champ ;
  - au passage en `TERMINE`, **cause et solution** obligatoires (9.9, VIGIE-44), et non un « motif de résolution » unique.

**Éléments du design sans story** (ne pas les coder sans story) :

- Connexion : « Mot de passe oublié ? », blocage après 3 tentatives, « Rester connecté ».
- Export CSV (Lecteur, Pilotage), interrupteur « Notifications activées » sur la fiche, capacité cible de 10 tickets en cours par technicien.
