import { CircleAlert, RefreshCw } from 'lucide-react';
import { Link } from 'react-router';
import { IconeService, TRAIT_ICONE } from '../styles/icones.js';
import { useEtatServices } from '../tempsReel/useEtatServices.js';
import { Button } from './Button.jsx';
import { Skeleton } from './Etats.jsx';
import { EtatServiceBadge } from './EtatServiceBadge.jsx';
import styles from './CarteEtatServices.module.css';

// Carte « État des services » de « Mes demandes » (VIGIE-42, fiche 02, colonne de droite).
// Sous un service perturbé : le message public du support. Pas d'estimation de rétablissement :
// la story n'en prévoit pas (la note « rétablissement estimé 16:30 » de la maquette est retirée).
// Ses propres états : la carte se charge à part, sans bloquer les demandes.
export function CarteEtatServices() {
  const { lignes, erreur, recharger, changes } = useEtatServices();

  let contenu;
  if (erreur) {
    contenu = (
      <div className={styles.erreur} role="alert">
        <CircleAlert size={18} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
        <div className={styles.texteErreur}>
          <p>Impossible de charger l’état des services.</p>
          <Button variante="tertiaire" taille="sm" icone={RefreshCw} onClick={recharger}>
            Réessayer
          </Button>
        </div>
      </div>
    );
  } else if (!lignes) {
    contenu = (
      <ul className={styles.liste} aria-busy="true" aria-label="Chargement de l’état des services">
        {Array.from({ length: 4 }, (_, index) => (
          <li key={index} className={styles.ligne}>
            <Skeleton largeur={20} hauteur={20} />
            <Skeleton largeur="50%" />
            <Skeleton largeur={100} hauteur={26} />
          </li>
        ))}
      </ul>
    );
  } else if (!lignes.length) {
    contenu = <p className={styles.vide}>Aucun service à afficher.</p>;
  } else {
    contenu = (
      <ul className={styles.liste}>
        {lignes.map((ligne) => (
          <li
            key={ligne._id}
            className={`${styles.ligne} ${changes.has(ligne._id) ? styles.surbrillance : ''}`}
          >
            <IconeService nom={ligne.nom} size={20} className={styles.icone} />
            <span className={styles.nom}>{ligne.nom}</span>
            <EtatServiceBadge etat={ligne.etat} discret />
            {ligne.etat === 'PERTURBE' && ligne.message && (
              <p className={styles.note}>{ligne.message}</p>
            )}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section className={styles.carte} aria-labelledby="etat-services">
      <div className={styles.entete}>
        <h2 id="etat-services" className={styles.titre}>
          État des services
        </h2>
        <Link to="/services" className={styles.lien}>
          Détail
        </Link>
      </div>
      {/* Un changement d'état arrive en direct : annoncé au lecteur d'écran */}
      <div aria-live="polite">{contenu}</div>
    </section>
  );
}
