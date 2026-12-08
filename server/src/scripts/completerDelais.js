import mongoose from 'mongoose';
import { Ticket } from '../models/index.js';
import { minutesOuvreesEntre } from '../services/slaService.js';

// Délais du Pilotage (VIGIE-24) pour les tickets créés avant leur enregistrement : calcule
// minutesPriseEnCharge et minutesResolution en minutes ouvrées à partir des dates déjà connues.
// À lancer une fois sur une base existante : npm run delais -w server. Relancé, il ne refait rien.
export async function completerDelais(modele = Ticket) {
  let completes = 0;
  const priseEnCharge = await modele
    .find({ datePriseEnCharge: { $ne: null }, minutesPriseEnCharge: null })
    .select('createdAt datePriseEnCharge')
    .lean();
  for (const ticket of priseEnCharge) {
    const minutes = minutesOuvreesEntre(ticket.createdAt, ticket.datePriseEnCharge);
    await modele.updateOne({ _id: ticket._id }, { $set: { minutesPriseEnCharge: minutes } });
    completes += 1;
  }
  // Tickets TERMINE seulement : un abandon n'est pas une résolution
  const resolution = await modele
    .find({ statut: 'TERMINE', dateCloture: { $ne: null }, minutesResolution: null })
    .select('createdAt dateCloture')
    .lean();
  for (const ticket of resolution) {
    const minutes = minutesOuvreesEntre(ticket.createdAt, ticket.dateCloture);
    await modele.updateOne({ _id: ticket._id }, { $set: { minutesResolution: minutes } });
    completes += 1;
  }
  return completes;
}

try {
  const { connecterBase } = await import('../config/db.js');
  await connecterBase();
  console.log(`Délais complétés : ${await completerDelais()}`);
} catch (erreur) {
  console.error('Calcul des délais impossible :', erreur.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
