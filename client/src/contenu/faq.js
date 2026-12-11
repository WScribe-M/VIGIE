// Contenu de la page « Aide » (FAQ). Du texte écrit à l'avance, sans appel à l'API : une réponse est
// une liste de paragraphes. Un groupe par service du catalogue (server/src/scripts/seedServices.js),
// plus « Utiliser VIGIE ». Les consignes sont volontairement génériques : aucune procédure interne
// n'est inventée, et rien de personnel (mot de passe, identifiant) ne doit y figurer.

// Numéro d'urgence déjà donné par l'écran « Mes demandes » en cas d'erreur (fiche 02)
export const NUMERO_URGENCE = '4400';

export const GROUPES_FAQ = [
  {
    cle: 'vpn',
    titre: 'VPN',
    service: 'VPN',
    questions: [
      {
        question: 'Le VPN ne se connecte pas',
        reponse: [
          'Vérifiez d’abord que votre connexion Internet fonctionne en ouvrant une page web.',
          'Fermez complètement le client VPN, puis relancez-le. Si cela ne suffit pas, redémarrez votre poste.',
          'Toujours bloqué ? Créez un ticket en recopiant le message d’erreur affiché.',
        ],
      },
      {
        question: 'Le VPN se coupe régulièrement',
        reponse: [
          'Notez l’heure des coupures et si vous êtes en Wi-Fi ou en câble. Essayez de changer de réseau pour voir si cela continue.',
          'Ces informations aident beaucoup le support : indiquez-les dans votre ticket, avec « depuis quand » le problème dure.',
        ],
      },
    ],
  },
  {
    cle: 'messagerie',
    titre: 'Messagerie',
    service: 'Messagerie',
    questions: [
      {
        question: 'Je ne reçois plus mes messages',
        reponse: [
          'Regardez le dossier courrier indésirable, puis vérifiez que votre boîte n’est pas pleine.',
          'Fermez et rouvrez l’application de messagerie. Vérifiez aussi que votre connexion Internet fonctionne.',
        ],
      },
      {
        question: 'Un message ne part pas',
        reponse: [
          'Ouvrez la boîte d’envoi : un message bloqué y reste. Une pièce jointe trop lourde en est la cause la plus fréquente.',
          'Essayez sans la pièce jointe, ou envoyez-la autrement. Si le message reste bloqué, créez un ticket.',
        ],
      },
    ],
  },
  {
    cle: 'erp',
    titre: 'ERP',
    service: 'ERP',
    questions: [
      {
        question: 'Je n’arrive pas à me connecter à l’ERP',
        reponse: [
          'Vérifiez que le verrouillage des majuscules n’est pas activé, puis ressaisissez votre identifiant avec soin.',
          'Essayez avec un autre navigateur. Si l’ERP affiche que votre compte est verrouillé, créez un ticket : seul le support peut le débloquer.',
        ],
      },
      {
        question: 'L’ERP est très lent',
        reponse: [
          'Fermez les onglets et les applications dont vous n’avez pas besoin.',
          'Regardez la page « État des services » : si l’ERP y est signalé comme perturbé, le support est déjà au courant. Sinon, créez un ticket en précisant l’écran concerné et l’heure.',
        ],
      },
    ],
  },
  {
    cle: 'imprimante',
    titre: 'Imprimante',
    service: 'Imprimante',
    questions: [
      {
        question: 'L’impression ne part pas',
        reponse: [
          'Vérifiez que l’imprimante est allumée, qu’il reste du papier et qu’aucun bourrage n’est signalé.',
          'Contrôlez que vous avez choisi la bonne imprimante. Annulez les impressions en attente, puis relancez.',
        ],
      },
      {
        question: 'L’impression est de mauvaise qualité',
        reponse: [
          'Vérifiez le niveau de toner ou d’encre et lancez un nettoyage depuis le menu de l’imprimante.',
          'Si les traces persistent, créez un ticket en joignant une photo de la page.',
        ],
      },
    ],
  },
  {
    cle: 'poste',
    titre: 'Poste de travail',
    service: 'Poste de travail',
    questions: [
      {
        question: 'Mon poste est lent ou ne répond plus',
        reponse: [
          'Enregistrez votre travail, fermez les applications ouvertes, puis redémarrez le poste.',
          'Si la lenteur revient après le redémarrage, créez un ticket en précisant quand elle apparaît.',
        ],
      },
      {
        question: 'L’écran reste noir',
        reponse: [
          'Vérifiez que l’écran est allumé et que les câbles d’alimentation et d’image sont bien enfoncés.',
          'Essayez une autre prise. Si l’écran reste noir alors que le poste semble démarrer, créez un ticket.',
        ],
      },
    ],
  },
  {
    cle: 'vigie',
    titre: 'Utiliser VIGIE',
    service: null,
    questions: [
      {
        question: 'Quand créer un ticket ?',
        reponse: [
          'Quand le problème vous empêche de travailler et que les conseils de cette page n’ont pas suffi.',
          'Dès que vous tapez le titre, VIGIE propose les tickets déjà signalés. Si l’un d’eux correspond, cliquez sur « Je suis aussi concerné » : vous suivrez le même ticket, sans en créer un de plus.',
        ],
      },
      {
        question: 'Comment la priorité est-elle fixée ?',
        reponse: [
          'Vous ne la choisissez pas : elle est calculée à partir de l’impact et de l’urgence que vous indiquez. Répondez le plus fidèlement possible.',
          'Le support peut la requalifier, en vous en expliquant la raison dans le ticket.',
        ],
      },
      {
        question: 'Mon problème est urgent',
        reponse: [
          `En cas d’urgence, appelez le ${NUMERO_URGENCE}. Créez aussi un ticket pour garder une trace et suivre la prise en charge.`,
        ],
      },
      {
        question: 'Puis-je contester une résolution ?',
        reponse: [
          'Oui, pendant 15 jours après la résolution : ouvrez le ticket et contestez-la si le problème est toujours là. Le ticket est alors rouvert.',
        ],
      },
      {
        question: 'Que ne dois-je pas écrire dans un ticket ?',
        reponse: [
          'Jamais de mot de passe ni de donnée personnelle dans le titre, la description ou les commentaires. Décrivez le problème, pas les identifiants.',
        ],
      },
    ],
  },
];

// Texte sans accents ni majuscules, pour comparer la recherche et les questions
export function normaliserTexte(texte) {
  return texte
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

// Groupes dont au moins une question (ou sa réponse, ou le nom du groupe) contient tous les mots
// saisis. Sans saisie, tout est renvoyé. Les groupes sans résultat disparaissent.
export function filtrerFaq(recherche, groupes = GROUPES_FAQ) {
  const mots = normaliserTexte(recherche ?? '')
    .split(/\s+/)
    .filter(Boolean);
  if (mots.length === 0) return groupes;
  return groupes
    .map((groupe) => ({
      ...groupe,
      questions: groupe.questions.filter((q) => {
        const texte = normaliserTexte(`${groupe.titre} ${q.question} ${q.reponse.join(' ')}`);
        return mots.every((mot) => texte.includes(mot));
      }),
    }))
    .filter((groupe) => groupe.questions.length > 0);
}
