import { formaterDuree, formaterDureeOuvree } from './dates.js';

// Textes du badge SLA, partagés par « À traiter » et « Tous les tickets »

// Texte du badge SLA : « reste 28 min », « de 3 h » (en retard), « depuis 4 j » (suspendu)
export function detailSla(sla, minutesParJour) {
  if (!sla) return undefined;
  if (sla.niveau === 'SUSPENDU') return `depuis ${formaterDuree(sla.minutes)}`;
  const duree = formaterDureeOuvree(sla.minutes, minutesParJour);
  return sla.niveau === 'EN_RETARD' ? `de ${duree}` : `reste ${duree}`;
}

// Texte visible, court et direct (décision du 20/11) : « Reste 2 h », « Retard de 3 h »,
// « Depuis 4 j ». Le niveau se voit à la couleur, au fond et à l'icône ; le libellé complet
// (« Échéance proche · reste 25 min ») reste lu par les lecteurs d'écran et en infobulle.
export function texteSla(sla, minutesParJour) {
  if (sla.niveau === 'SUSPENDU') return `Depuis ${formaterDuree(sla.minutes)}`;
  const duree = formaterDureeOuvree(sla.minutes, minutesParJour);
  return sla.niveau === 'EN_RETARD' ? `Retard de ${duree}` : `Reste ${duree}`;
}
