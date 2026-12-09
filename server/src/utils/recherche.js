// Le texte cherché est littéral : « C++ » ou « (VPN » ne doivent pas être lus comme une expression
// régulière. Insensible à la casse.
export function motifRecherche(texte) {
  return new RegExp(texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
}
