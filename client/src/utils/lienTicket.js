// VIGIE-51 : l'URL ne dépend ni de l'onglet, ni du filtre, ni des paramètres courants.
export function construireLienTicket(origine, ticketId) {
  return new URL(`/tickets/${encodeURIComponent(ticketId)}`, origine).href;
}

// Alt + Maj + L (touche physique KeyL, indépendant de la disposition clavier) ; hors champs et éditeurs.
export function estRaccourciCopie(event) {
  if (
    !event.altKey ||
    !event.shiftKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.repeat ||
    event.code !== 'KeyL'
  ) {
    return false;
  }
  const cible = event.target;
  return !(
    cible?.isContentEditable || cible?.closest?.('input, textarea, select, [contenteditable]')
  );
}
