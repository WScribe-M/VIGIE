import { CircleAlert, Search } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { TRAIT_ICONE } from '../styles/icones.js';
import { Avatar } from './Avatar.jsx';
import styles from './ChampDemandeur.module.css';

const RECHERCHE_MIN = 2;
const DELAI_RECHERCHE = 300;

function textePersonne(personne) {
  const n = personne.ticketsOuverts;
  const tickets =
    n === 0 ? 'aucun ticket ouvert' : `${n} ticket${n > 1 ? 's' : ''} ouvert${n > 1 ? 's' : ''}`;
  return `Client · ${tickets}`;
}

/**
 * Champ « Demandeur » : recherche dans l'annuaire (fiche 04), à 300 ms de la dernière frappe.
 * @param valeur     personne choisie ({ _id, prenom, nom, ticketsOuverts }) ou null
 * @param onChoisir  appelé avec la personne choisie, ou null quand on clique « Changer »
 * @param rechercher fonction asynchrone (texte) => liste de personnes
 * @param texteDetail texte affiché sous le nom (par défaut : nombre de tickets ouverts)
 * @param placeholder et messages variantes du champ pour VIGIE-28
 */
export function ChampDemandeur({
  libelle = 'Demandeur',
  obligatoire,
  aide,
  erreur,
  valeur,
  onChoisir,
  rechercher,
  texteDetail = textePersonne,
  placeholder = 'Rechercher une personne dans l’annuaire…',
  messageChargement = 'Recherche dans l’annuaire…',
  messageVide = 'Aucun utilisateur ne correspond à cette recherche.',
  messageErreur = 'Impossible de lire l’annuaire. Réessayez.',
}) {
  const id = useId();
  const [texte, setTexte] = useState('');
  const [reponse, setReponse] = useState(null); // { texte, personnes } ou { texte, erreur }
  const [ouvert, setOuvert] = useState(false);
  const [actif, setActif] = useState(0);

  const saisie = texte.trim();
  const assezLong = saisie.length >= RECHERCHE_MIN;

  // Une réponse arrivée après une frappe plus récente est ignorée (annulee)
  useEffect(() => {
    if (!assezLong) return;
    let annulee = false;
    const minuteur = setTimeout(() => {
      Promise.resolve()
        .then(() => rechercher(saisie))
        .then((personnes) => !annulee && setReponse({ texte: saisie, personnes }))
        .catch(() => !annulee && setReponse({ texte: saisie, erreur: true }));
    }, DELAI_RECHERCHE);
    return () => {
      annulee = true;
      clearTimeout(minuteur);
    };
  }, [saisie, assezLong, rechercher]);

  function choisir(personne) {
    onChoisir(personne);
    setTexte('');
    setReponse(null);
    setOuvert(false);
  }

  if (valeur) {
    return (
      <div className={styles.champ}>
        <span className={styles.libelle}>
          {libelle}
          {obligatoire && (
            <span className={styles.obligatoire} aria-hidden="true">
              {' '}
              *
            </span>
          )}
        </span>
        <div className={styles.choisie}>
          <Avatar id={valeur._id} prenom={valeur.prenom} nom={valeur.nom} taille={32} />
          <span className={styles.identite}>
            <span className={styles.nom}>
              {valeur.prenom} {valeur.nom}
            </span>
            <span className={styles.detail}>{texteDetail(valeur)}</span>
          </span>
          <button type="button" className={styles.changer} onClick={() => onChoisir(null)}>
            Changer
          </button>
        </div>
        {aide && (
          <p id={`${id}-aide`} className={styles.aide}>
            {aide}
          </p>
        )}
      </div>
    );
  }

  const aJour = reponse?.texte === saisie;
  let etat = 'invite';
  if (assezLong) {
    if (!aJour) etat = 'chargement';
    else if (reponse.erreur) etat = 'erreur';
    else if (reponse.personnes.length === 0) etat = 'vide';
    else etat = 'resultats';
  }
  const personnes = etat === 'resultats' ? reponse.personnes : [];
  const liste = ouvert && assezLong;
  const indexActif = Math.min(actif, Math.max(personnes.length - 1, 0));

  function touche(event) {
    if (event.key === 'ArrowDown' && personnes.length) {
      event.preventDefault();
      setActif((indexActif + 1) % personnes.length);
    } else if (event.key === 'ArrowUp' && personnes.length) {
      event.preventDefault();
      setActif((indexActif - 1 + personnes.length) % personnes.length);
    } else if (event.key === 'Enter') {
      // Jamais d'envoi du formulaire depuis ce champ ; on choisit seulement s'il y a un résultat
      event.preventDefault();
      if (liste && personnes.length) choisir(personnes[indexActif]);
    } else if (event.key === 'Escape') {
      setOuvert(false);
    }
  }

  return (
    <div className={styles.champ}>
      <label htmlFor={id} className={styles.libelle}>
        {libelle}
        {obligatoire && (
          <span className={styles.obligatoire} aria-hidden="true">
            {' '}
            *
          </span>
        )}
      </label>
      <div className={styles.recherche}>
        <Search className={styles.loupe} size={16} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={liste}
          aria-controls={liste ? `${id}-liste` : undefined}
          aria-autocomplete="list"
          aria-invalid={erreur ? true : undefined}
          aria-describedby={erreur ? `${id}-erreur` : aide ? `${id}-aide` : undefined}
          aria-activedescendant={liste && personnes.length ? `${id}-${indexActif}` : undefined}
          className={`${styles.saisie} ${erreur ? styles.enErreur : ''}`}
          placeholder={placeholder}
          autoComplete="off"
          value={texte}
          onChange={(event) => {
            setTexte(event.target.value);
            setOuvert(true);
            setActif(0);
          }}
          onFocus={() => setOuvert(true)}
          onBlur={() => setOuvert(false)}
          onKeyDown={touche}
        />
        {liste && (
          // onMouseDown empêche la perte du focus avant le clic sur une ligne
          <div className={styles.panneau} onMouseDown={(event) => event.preventDefault()}>
            {etat === 'resultats' ? (
              <ul id={`${id}-liste`} role="listbox" aria-label="Résultats" className={styles.liste}>
                {personnes.map((personne, index) => (
                  <li
                    key={personne._id}
                    id={`${id}-${index}`}
                    role="option"
                    aria-selected={index === indexActif}
                    className={`${styles.ligne} ${index === indexActif ? styles.active : ''}`}
                    onClick={() => choisir(personne)}
                  >
                    <Avatar id={personne._id} prenom={personne.prenom} nom={personne.nom} />
                    <span className={styles.identite}>
                      <span className={styles.nom}>
                        {personne.prenom} {personne.nom}
                      </span>
                      <span className={styles.detail}>{texteDetail(personne)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p id={`${id}-liste`} className={styles.message} role="status">
                {etat === 'chargement' && messageChargement}
                {etat === 'vide' && messageVide}
                {etat === 'erreur' && messageErreur}
              </p>
            )}
          </div>
        )}
      </div>
      {erreur ? (
        <p id={`${id}-erreur`} className={styles.erreur}>
          <CircleAlert size={14} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
          {erreur}
        </p>
      ) : (
        aide && (
          <p id={`${id}-aide`} className={styles.aide}>
            {aide}
          </p>
        )
      )}
    </div>
  );
}
