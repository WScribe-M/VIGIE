// Taille d'une pièce jointe (VIGIE-35), au format fr-FR : « 412 Ko », « 1,2 Mo ».
// Un petit fichier affiche « 1 Ko » plutôt que « 0 Ko », qui laisserait croire à un fichier vide.
// Espace insécable entre le nombre et l'unité (design system)
const ESPACE = ' ';
const MO = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const KO = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

export function formaterTaille(octets) {
  if (octets >= 1024 * 1024) return `${MO.format(octets / (1024 * 1024))}${ESPACE}Mo`;
  return `${KO.format(Math.max(1, Math.round(octets / 1024)))}${ESPACE}Ko`;
}
