# Composants

Catalogue des composants du design system. **Fait** = codé dans `client/src/composants/` et visible sur
`/styleguide` (en développement) : c'est alors le code qui fait foi. **À faire** = à construire d'après cette
fiche et sa capture, puis à ajouter à `/styleguide`.

États génériques : par défaut · survol · focus clavier · actif · désactivé · erreur · chargement.
Couleurs : uniquement les tokens de `client/src/styles/tokens.css`.

| Composant                                                                     | État     | Capture                                                   |
| ----------------------------------------------------------------------------- | -------- | --------------------------------------------------------- |
| Button, IconButton, CopierLienTicket (VIGIE-51)                               | **Fait** | `composants-03-boutons.png`                               |
| StatusBadge, PriorityBadge, SlaBadge                                          | **Fait** | voir `/styleguide`                                        |
| Avatar                                                                        | **Fait** | `composants-03-echanges.png`                              |
| PersonnesEnCopie (VIGIE-28, variante de ChampDemandeur)                       | **Fait** | `/styleguide`                                             |
| Sidebar (barre haute sous 768 px)                                             | **Fait** | `composants-03-barre-laterale-et-en-tete.png`             |
| TextField, TextArea (SearchField, FileDrop : à faire)                         | **Fait** | `composants-03-champs.png`                                |
| ServiceSelect                                                                 | À faire  | `composants-03-liste-de-choix.png`                        |
| ChoiceCard (ChoiceGroup), DelayEstimate                                       | **Fait** | `composants-03-cartes-impact-et-urgence.png`              |
| DuplicatePanel                                                                | **Fait** | `composants-03-suggestion-de-doublon.png`                 |
| EtatServiceBadge, BandeauPerturbation, FenetreEtatService (VIGIE-42)          | **Fait** | `10-etat-des-services.png`, `02-mes-demandes-desktop.png` |
| CarteEtatServices, AlertesPanne (VIGIE-42, liés à l'API : hors `/styleguide`) | **Fait** | `02-mes-demandes-desktop.png`                             |
| TicketRow                                                                     | À faire  | `composants-03-ligne-de-ticket.png`                       |
| TicketCard                                                                    | À faire  | `composants-03-carte-de-ticket.png`                       |
| ProgressTracker                                                               | **Fait** | `composants-03-suivi-davancement.png`                     |
| TimelineItem                                                                  | **Fait** | `composants-03-frise.png`                                 |
| CommentBubble (VIGIE-52 ; variante « Note interne » : VIGIE-47)               | **Fait** | `composants-03-echanges.png`                              |
| TypingIndicator (VIGIE-13)                                                    | **Fait** | `composants-03-echanges.png`                              |
| PresenceAvatars (VIGIE-17)                                                    | **Fait** | `composants-03-echanges.png`                              |
| NotificationBell, NotificationPanel (panneau simple, sans filtres par type)   | **Fait** | `composants-03-notifications.png`                         |
| Toast (« nouveau ticket », « panne probable » ; succès et erreur : à faire)   | **Fait** | `composants-03-toasts.png`                                |
| Tabs, PuceFiltre, Pagination                                                  | **Fait** | `composants-onglets-souligne.png` (VIGIE-50)              |
| KpiCard                                                                       | À faire  | `composants-03-chiffres-cles.png`                         |
| Charts                                                                        | À faire  | `composants-03-graphiques.png`                            |
| DelaisParDomaine (barres « Délais moyens par domaine », VIGIE-24)             | **Fait** | `composants-03-graphiques.png`                            |
| Modal (et menu « Changer le statut » : MenuStatut)                            | **Fait** | `composants-03-modales.png`                               |
| EmptyState, ErrorState, Skeleton                                              | **Fait** | `composants-03-etats-vides-erreur-chargement.png`         |
| PageHeader (retour + avatar ; recherche, cloche : à faire)                    | **Fait** | `composants-03-barre-laterale-et-en-tete.png`             |

---

## Champs — TextField, TextArea, SearchField, FileDrop

![](captures/composants-03-champs.png)

- Hauteur 40 (44 dans les formulaires de création, 48 sur mobile), marges 0 12, rayon `--radius-md`, fond blanc,
  bordure 1 px `--color-neutral-300`, texte 14 ; libellé **au-dessus**, jamais dans le champ, 13/600, écart 6 ;
  astérisque `--color-feedback-danger-fg` ; aide 12/16 Taupe ; placeholder `--color-neutral-500`.
- Survol : bordure `--color-neutral-400`. Focus : bordure `--color-brand-600` + `--shadow-field-focus`.
- Erreur : bordure `--color-danger-button` + `0 0 0 1px` de la même couleur ; message 12/16
  `--color-feedback-danger-fg` avec `circle-alert` 14, écart 5.
- Désactivé : fond `--color-neutral-100`, bordure `--color-neutral-200`, texte et libellé `--color-neutral-500`.
- Chargement (recherche) : `search` 16 Taupe à gauche, `loader-circle` tournant à droite.
- TextArea : hauteur min. 112, marges 10 × 12, 14/20 ; compteur à droite de l'aide (« 126 / 2 000 »).
- FileDrop : 72 px (64 dans le formulaire), bordure `1.5px dashed --color-neutral-300`, fond Lin, `upload` 18
  Pétrole, « parcourez » souligné Pétrole 600 ; fichier ajouté : ligne bordée Sable, rayon 10, marges 8 × 12,
  `paperclip` 16, nom, « · 412 Ko » Taupe, `x` 16.
- Textes : « Résumez le problème en quelques mots. » · « 32 / 120 caractères » · « Le titre est obligatoire. » ·
  « Modifiable uniquement par le support. » · « Recherche dans l’annuaire… »

## CopierLienTicket (VIGIE-51)

IconButton `link` prÃ¨s de la rÃ©fÃ©rence `VIG-â€¦` des fiches 05 et 06.
Infobulle Â« Copier le lien du ticket (Alt + Maj + L) Â» ; URL absolue
et stable sans filtres.

SuccÃ¨s : icÃ´ne `check`, texte Â« Lien copiÃ© Â» pendant environ 2 secondes,
annoncÃ© par une rÃ©gion `aria-live="polite"` toujours prÃ©sente.
Le libellÃ© accessible du bouton reste inchangÃ©.

Si le presse-papiers est indisponible, le lien est affichÃ© et sÃ©lectionnÃ©
pour permettre une copie manuelle. Le raccourci est dÃ©sactivÃ© pendant
la saisie. DÃ©monstration disponible dans `/styleguide`.

## ChampDemandeur (VIGIE-14)

Champ de recherche dans l'annuaire des Clients (fiche 04) : combobox ARIA, recherche 300 ms après la frappe
(2 caractères minimum), résultats « Prénom Nom · Client · N tickets ouverts », états « Recherche dans
l'annuaire… », aucun résultat, erreur. Une fois choisie, la personne s'affiche avec « Changer ». Visible sur
`/styleguide`.

## PersonnesEnCopie (VIGIE-28)

Sur l'écran 03, le client choisit jusqu'à 20 collègues CLIENT actifs. Réutilise `ChampDemandeur`
(300 ms, flèches haut/bas, Entrée, Échap, `listbox` / `option`, `aria-describedby`) avec
une fonction de recherche différente et `texteDetail` personnalisable. Les personnes choisies
s'affichent en puces supprimables au-dessus du champ. Libellé `.text-label` (13/600),
champ 44 px, aide Taupe 12/16 sous le champ. Voir la fiche [03](03-creer-un-ticket.md).
Une personne en copie peut consulter **et commenter** le ticket, comme un suiveur.
La variante est présentée sur `/styleguide`.

## ServiceSelect

![](captures/composants-03-liste-de-choix.png)

Liste 40 px avec icône du service ; menu : bordure Sable, rayon 12, marges 6, écart 2, `--shadow-md` ; option
38 px, marges 0 10, rayon 8, écart 10, icône 16 ; survol `--color-neutral-100` ; choisie fond `--color-brand-50`,
texte `--color-brand-700` 600 + `check` Pétrole. Erreur : bordure 1,5 px `--color-danger-button`, « Choisissez un
service, ou « Autre / je ne sais pas ». » Désactivée : « Verrouillé après la prise en charge. » Variante
« Domaine technique » (Gestionnaire) : « Déduit du service, modifiable. » « Autre / je ne sais pas » toujours en dernier.

## ChoiceCard et DelayEstimate

![](captures/composants-03-cartes-impact-et-urgence.png)

- ChoiceCard : `role="radio"`, flèches au clavier ; hauteur min. 112, marges 16, rayon 14, écart 8, icône 22,
  titre 15/600, description 13/18 Taupe, rond 18 en haut à droite. Défaut : bordure Sable, `--shadow-xs`, icône
  Taupe, rond bordé 1,5 px `--color-neutral-400`. Survol : bordure `--color-neutral-400` + `--shadow-sm`. Focus :
  `--shadow-focus-on-surface`. Choisie : bordure 2 px `--color-brand-600`, fond `--color-brand-50`, icône Pétrole,
  rond plein Pétrole + coche blanche (trait 3). Désactivée : opacité 0,5, fond Lin.
- Descriptions : « Mon poste ou mon compte uniquement. » · « Plusieurs collègues de mon service. » · « Plusieurs
  services ou sites. » · « Gênant, mais je travaille normalement. » · « Je travaille, plus lentement ou autrement. » ·
  « Impossible de faire mon travail. »
- DelayEstimate calculé : voir [03](03-creer-un-ticket.md). En attente : fond Lin, bordure `1px dashed
--color-neutral-300`, `clock` Taupe, « Délai de traitement estimé · en attente » 13/600 Taupe, « Répondez aux
  deux questions pour connaître le délai. » 15/22 `--color-neutral-700`.

## DuplicatePanel

![](captures/composants-03-suggestion-de-doublon.png)

Voir [03](03-creer-un-ticket.md). Chargement : bordure Sable, rayon 14, marges 18, « Recherche de tickets
similaires… » 13 Taupe + 2 squelettes (70 % et 45 %, 14 px). Aucun résultat : `info` 18, « Aucun ticket ouvert
ne ressemble au vôtre. Continuez. »

## État des services (VIGIE-42)

Voir [10](10-etat-des-services.md), [02](02-mes-demandes.md), [03](03-creer-un-ticket.md) et [07](07-ma-file.md).

- **EtatServiceBadge** : hauteur 26, marges 0 10, rayon 6, 13/600, icône 15. Opérationnel = `circle-check`
  `--color-sla-ok-fg` sur `--color-feedback-success-bg` (écran 10) ou sans fond (`discret`, carte de « Mes
  demandes ») ; Perturbé = `circle-alert` `--color-sla-proche-fg` sur `--color-sla-proche-bg`. Libellés de
  `LIBELLES_ETAT_SERVICE` (`libelles.js`), icônes de `ICONES_ETAT_SERVICE` (`icones.js`).
- **BandeauPerturbation** (formulaire de création, Client) : même allure que DuplicatePanel (bordure
  `--color-brand-200`, fond `--color-brand-50`, rayon 14, marges 20) ; `activity` 20 Pétrole ; titre 16/600 ;
  badge Perturbé + « depuis 09:40 » 12 Taupe ; message public du support dans un encadré blanc bordé Sable,
  rayon 10, 14/20 ; bouton Secondaire sm « Je suis aussi concerné » (`users`), remplacé après le rattachement par
  la pastille « Vous suivez maintenant VIG-0027 · 8 personnes concernées. Voir le ticket ». Placé dans une
  région `aria-live="polite"`.
- **FenetreEtatService** : Modal avec une zone de texte « Message public * » (500 caractères, compteur) ;
  Secondaire « Annuler » + Primaire « Signaler la perturbation » ou « Déclarer rétabli » (→ « Enregistrement… »).
- **CarteEtatServices** (« Mes demandes ») et **AlertesPanne** (« À traiter ») : décrits dans leurs fiches ; ils
  lisent l'API, ils ne figurent donc pas sur `/styleguide`.
- **EncartIncident** (fiche 06) et **EtiquetteIncident** (fiches 07, 08) : ticket qui fait partie d'une panne
  probable ou d'un service perturbé (décision du 10/12), calculé par `useIncidentsServices`. Sur `/styleguide`.

## TicketRow

![](captures/composants-03-ligne-de-ticket.png)

Grille et cellules : [08](08-tous-les-tickets.md). États : défaut ; survol fond Lin ; sélectionnée fond
`--color-brand-50` + case cochée Pétrole ; **en retard** liseré gauche 3 px `--color-sla-retard-fg` ; **temps réel**
surbrillance `--color-highlight` → blanc en `--duration-highlight` ; focus `--shadow-focus-inset` ; chargement :
case 16 et blocs `--color-neutral-100` (titre 60 % avec reflet, statut 96 × 24 arrondi). Titre sur 1 ligne,
tronqué avec infobulle ; toute la ligne est cliquable ; 52 px confort / 44 px dense.

## TicketCard (vue Client)

![](captures/composants-03-carte-de-ticket.png)

Rayon 14, marges 16, écart 12, `--shadow-xs`. Méta « INC-1024 · 17 nov., 10:24 » 12 Taupe + icône du service 16 ;
titre 16/22/600 sur **2 lignes max.** ; StatusBadge 24 + SlaBadge court ; pied sous un filet : Avatar 24 +
« Mamadou Koné s’en occupe » 13 + concernés. Variante en attente : bandeau haut fond
`--color-status-en-attente-bg`, texte `--color-status-en-attente-fg` 13/600, `message-circle-question` 15 ;
« Le support attend votre réponse » ; Primaire 36 « Répondre ». Variante terminée : « Terminé » + « le 14 nov. » ;
« Le problème est-il résolu ? Contestation possible jusqu’au JJ/MM. » ; Primaire « Confirmer » + Secondaire
« Contester » (36 px, moitié chacun). La carte entière ouvre la fiche.

## ProgressTracker

![](captures/composants-03-suivi-davancement.png)

**4 jalons** (décision 9.11, VIGIE-7) : « Reçu → Vu par le support → Pris en charge → Terminé » ; la capture
montre les 3 étapes de la maquette, le style reste le même. Rond 28 (32 dans la fiche), bordure 2 : fait = plein
Pétrole + coche blanche ; en cours = contour Pétrole + point 10 px, libellé 700 ; à venir = bordure
`--color-neutral-300`, libellé 500 Taupe. En attente du demandeur : frise sur « Pris en charge » + mention
« En attente de votre réponse » aux couleurs du statut En attente. Abandonné : **pas de frise**, seulement le
message avec le motif. Trait 2 px Pétrole (Sable après le jalon courant).
Messages : « Votre demande est arrivée. Résolution prévue avant le 20/11 à 11 h. » · « Mamadou Koné s’en occupe depuis
11:02. Prochaine étape : résolution prévue avant 16:24. » · « Le support attend votre réponse. Le délai reprendra
quand le support reprendra votre demande. » · « Résolu le 14 nov. Confirmez, ou contestez jusqu’au JJ/MM. » · « Abandonné :
rattaché à INC-1015 (doublon). Vous suivez désormais ce ticket. »

**Position dans la file** (VIGIE-41, `SuiviFile.jsx`, sans maquette) : sur un ticket Nouveau, sous le message de la
frise, deux lignes 14/20 `--color-neutral-700`, écart 8, icône 16 Taupe : `list-ordered` + position 600
`--color-neutral-900` ; `clock` + fourchette, puis la note 13/18 Taupe. Chargement : deux squelettes de 14 px ;
erreur : une phrase 13 Taupe ; rien sous 10 tickets comparables (estimation) ni après la prise en charge. Textes :
voir [05](05-fiche-ticket-client.md).

## TimelineItem

![](captures/composants-03-frise.png)

Voir [06](06-fiche-ticket-gestionnaire.md), Historique. Changement de statut : deux StatusBadge 24 reliés par
`arrow-right` 14 Taupe ; changement de priorité : deux priorités sans fond reliées de même.
Codé dans `TimelineItem.jsx` (VIGIE-9) ; `HistoriqueTicket.jsx` traduit les entrées de l’API en éléments de
frise (la prise en charge, tracée en deux entrées statut + technicien, n’en affiche qu’une).

## CommentBubble, TypingIndicator, PresenceAvatars

![](captures/composants-03-echanges.png)

Voir [06](06-fiche-ticket-gestionnaire.md). Reçue : fond blanc, bordure Sable, rayon `4px 14px 14px 14px`.
Envoyée : fond `--color-brand-100`, texte `--color-brand-900`, rayon `14px 4px 14px 14px`, à droite.
Note interne (prop `interne`, VIGIE-47) : fond Lin, bordure `1px dashed --color-neutral-400`, étiquette `eye-off` « Note interne »
en fin d'en-tête ; la case « Note interne (invisible des demandeurs) » sous le champ de `EchangesTicket`, support seulement.
Marges 10 × 14, 14/20, largeur max. 78–80 %. Codée dans `CommentBubble.jsx` ; la carte à onglets des fiches 05 / 06 (fil, champ de réponse, historique) dans `EchangesTicket.jsx` (VIGIE-52). « en train d’écrire… » : 3 points de 6 px Taupe, opacité
0,25 → 1 en 1,2 s, décalés de 0,2 s. Codé dans `TypingIndicator.jsx` (avatar 32, pastille `--color-neutral-100`, texte 13 Taupe) ;
les événements `ecriture:debut` / `ecriture:fin` sont gérés par `tempsReel/useEcritureEnDirect.js`.

## NotificationBell, NotificationPanel

![](captures/composants-03-notifications.png)

Voir [11](11-notifications.md). Codés dans `NotificationBell.jsx` (cloche + panneau) et `Toasts.jsx`, avec `notifications/NotificationsContext.jsx` (état partagé, relu par l’API à chaque connexion) et `notifications/son.js` (son Web Audio). Visibles dans l’en-tête de toutes les pages connectées ; ils dépendent des notifications de l’utilisateur et ne figurent donc pas sur `/styleguide`.

## Toast

![](captures/composants-03-toasts.png)

En haut à droite, largeur 400, rayon 14, marges 16, grille `22px minmax(0, 1fr) 16px`, écart 12, `--shadow-lg` ;
entrée 280 ms (glissé + fondu) ; durée 6 s, sauf temps réel critique (reste jusqu'à une action) ; empilés, 3 au
maximum ; `aria-live="polite"` (critique : `assertive`) ; fermeture `x` 16 Taupe.

- Temps réel : `ticket` 22 Pétrole ; « En direct · à l’instant » 12/600 Taupe avec point 7 px Pétrole ; titre
  15/20/600 ; texte 13/18 `--color-neutral-700` ; PriorityBadge Critique ; pas de bouton : **un clic sur le toast ouvre le ticket**, la croix le ferme (décision du 20/11 : pas de « Prendre en charge » dans un toast).
- Succès : `circle-check` 22 `--color-feedback-success-fg` · « Votre ticket a été créé » · « INC-1028 · … » · lien
  « Suivre ma demande » 13/600 Pétrole.
- Erreur de connexion : `wifi-off` 22 `--color-feedback-danger-fg` · « Connexion en direct interrompue » · « Les
  mises à jour sont suspendues. Nouvelle tentative dans 5 s… » · « Réessayer maintenant ».
- Réponse reçue (Client) : Avatar 32 · « **Mamadou Koné** a répondu sur INC-1024 » · citation 13 · « Voir la conversation ».

## Tabs, FilterBar, Pagination

![](captures/composants-03-onglets-filtres-pagination.png)

### Tabs (fait, VIGIE-50)

![](captures/composants-onglets-souligne.png)

Style **souligné** (décision du 20/11, comme `nav-underline` de Bootstrap) : texte simple, sans cadre ni fond,
seul l'onglet actif est surligné. Il remplace le fond au survol de la capture. Utilisé par « À traiter » (07) ;
à réutiliser pour « Tous les tickets » (08) et la fiche ticket (Échanges / Historique).

- **Barre** `role="tablist"` : rangée sans retour à la ligne, écart 32, filet bas 1 px `--color-neutral-200` ;
  défilement horizontal quand la place manque (mobile).
- **Onglet** `role="tab"` : hauteur 48, marges 0 2, écart 8, 15 px 500 `--color-neutral-600` ; icône 16
  (facultative) ; compteur facultatif. Survol : texte `--color-neutral-900`, sans fond. Focus :
  `--shadow-focus-inset`.
- **Actif** (`aria-selected="true"`) : texte 600 `--color-neutral-900`, icône `--color-brand-600`, soulignement
  2 px `--color-brand-600` sur toute la largeur de l'onglet (icône et compteur compris), posé sur le filet.
  La largeur du texte en gras est réservée, pour que les onglets ne bougent pas quand on change d'onglet.
- **Compteur** : pastille 20 px, marges 0 7, 12/600 tabulaire ; inactif `--color-neutral-700` sur
  `--color-neutral-200` ; actif blanc sur `--color-brand-600`.
- **Icônes** : neutres (pas les couleurs des statuts), pour que seul l'onglet actif ressorte.
- **Signal** (`signal`) : point 8 px `--color-brand-600` après le compteur + texte caché fourni par l'écran
  (« nouveau ticket »).
- **Clavier** : un seul onglet dans l'ordre de tabulation (l'actif) ; ← → passent à l'onglet voisin et
  l'ouvrent (en boucle), Début et Fin au premier et au dernier.
- **Panneau** `role="tabpanel"`, relié à son onglet (`aria-controls` / `aria-labelledby`) : seul le panneau
  actif est affiché.

Barre de filtres et pagination : voir [08](08-tous-les-tickets.md) (à faire).

## KpiCard

![](captures/composants-03-chiffres-cles.png)

Rayon 14, marges 20, écart 10, `--shadow-xs` ; libellé 13/600 `--color-neutral-700` + icône 18 Taupe à droite
(**jamais dans un cercle**) ; chiffre `.text-numeric-xl` ; tendance **en texte** 13 (`arrow-up` 14 + « +3 depuis
hier »). Alerte : liseré gauche 3 px + libellé, icône et chiffre `--color-sla-retard-fg`, taux 15/600. Note sur 5 :
« 4,6 » + « /5 » 20 Taupe. Chargement : squelettes 55 % × 12, 40 % × 32 (reflet), 70 % × 12.

## Charts

![](captures/composants-03-graphiques.png)

Voir [09](09-pilotage.md). Axes 12 Taupe tabulaires ; grille 1 px Sable pointillée ; légende toujours textuelle ;
infobulle fond `--color-neutral-900`, texte `--color-neutral-50`, rayon 8, marges 8 × 10, 12/16. Palette
`--color-chart-*` ; seul le graphique « par statut » utilise les couleurs de statut, avec icônes.

## Modal

![](captures/composants-03-modales.png)

Largeur 480, rayon 20, marges 24, écart 14, `--shadow-lg`, voile `--color-overlay` ; **focus piégé, Échap
ferme**, retour du focus ; titre 20/28/600 ; texte 14/20 `--color-neutral-700` ; actions à droite (Secondaire
puis principale). Variantes : confirmation (« Prendre en charge INC-1027 ? ») ; motif obligatoire
(« Requalifier la priorité », motif facultatif) ; destructive (bouton Danger « Désactiver le compte »).

## EmptyState, ErrorState, Skeleton

![](captures/composants-03-etats-vides-erreur-chargement.png)

Carte bordée Sable (ou blanche dans un écran), rayon 14, marges 32 × 24 (40 × 24 dans un écran), centrée, écart
10 ; icône Lucide **32 px sans illustration** (Taupe ; `--color-feedback-danger-fg` pour une erreur) ; titre
16/600 ; texte 13–14/20 `--color-neutral-700` ; **une** action (Secondaire, ou Primaire « Réessayer » avec
`refresh-cw`). Squelettes : blocs `--color-neutral-100` rayon 4, reflet `linear-gradient(90deg, neutral-100 30%,
neutral-50 50%, neutral-100 70%)` sur 200 %, animation `vigie-reflet` 1,4 s linéaire. **Jamais de spinner isolé.**

## PageHeader

![](captures/composants-03-barre-laterale-et-en-tete.png)

Voir le gabarit commun dans le [README](README.md).

## Identité (logo)

![](captures/identite-01-identite.png)

- Symbole : `polygon 0,0 3.6,0 12,16.8 20.4,0 24,0 12,24` + `circle 12, 2.8, r 2.8` (grille 24 × 24) ; logotype
  « vigie » Figtree 600 minuscules, approche -0.035em. Déjà codé dans `Sidebar` (28 px).
- Couleurs : sur fond clair, symbole Pétrole `--color-brand-600` + logotype Encre `--color-neutral-900` ; sur fond
  sombre ou Pétrole, symbole `--color-brand-100` + logotype `--color-neutral-50`.
- Tailles minimales : logo horizontal 88 px de large (en dessous, symbole seul) ; symbole avec point 24 px de
  haut ; V seul 12 px (favicon, bras épaissis à 5,2 puis 6).
- Zone de protection : 2 × le diamètre du point sur les quatre côtés.
- Interdits : déformer, recolorer avec une couleur d'état, changer de police ou de casse, ajouter ombre, dégradé
  ou contour, poser sur un fond chargé.
