import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider, useAuth } from './auth/AuthContext.jsx';
import { RouteProtegee } from './auth/RouteProtegee.jsx';
import { accueilDuRole } from './auth/roles.js';
import { MiseEnPage } from './composants/MiseEnPage.jsx';
import { Aide } from './pages/Aide.jsx';
import { Connexion } from './pages/Connexion.jsx';
import { EtatServices } from './pages/EtatServices.jsx';
import { FicheTicket } from './pages/FicheTicket.jsx';
import { MaFile } from './pages/MaFile.jsx';
import { MesDemandes } from './pages/MesDemandes.jsx';
import { NouveauTicket } from './pages/NouveauTicket.jsx';
import { Pilotage } from './pages/Pilotage.jsx';
import { ServicesAdministration } from './pages/ServicesAdministration.jsx';
import { TousLesTickets } from './pages/TousLesTickets.jsx';
import { Utilisateurs } from './pages/Utilisateurs.jsx';

// Catalogue des composants : chargé seulement en développement, absent du build de production
const Styleguide = import.meta.env.DEV
  ? lazy(() => import('./pages/Styleguide.jsx').then((module) => ({ default: module.Styleguide })))
  : null;

function Accueil() {
  const { utilisateur, chargement } = useAuth();
  if (chargement) return <p>Chargement…</p>;
  return <Navigate to={utilisateur ? accueilDuRole(utilisateur.role) : '/connexion'} replace />;
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/connexion" element={<Connexion />} />
          {Styleguide && (
            <Route
              path="/styleguide"
              element={
                <Suspense>
                  <Styleguide />
                </Suspense>
              }
            />
          )}

          {/* Pages réservées aux utilisateurs connectés, filtrées par rôle */}
          <Route element={<RouteProtegee />}>
            <Route element={<MiseEnPage />}>
              <Route element={<RouteProtegee roles={['CLIENT']} />}>
                <Route path="/mes-demandes" element={<MesDemandes />} />
              </Route>
              {/* Client : pour lui-même ; Gestionnaire et Administrateur : pour un tiers (VIGIE-14) */}
              <Route element={<RouteProtegee roles={['CLIENT', 'GESTIONNAIRE', 'ADMIN']} />}>
                <Route path="/tickets/nouveau" element={<NouveauTicket />} />
              </Route>
              {/* Tous les rôles : l'API ne renvoie le ticket qu'à qui peut le voir */}
              <Route path="/tickets/:id" element={<FicheTicket />} />
              {/* État des services (VIGIE-42) : tous les rôles ; l'action est réservée au support */}
              <Route path="/services" element={<EtatServices />} />
              <Route path="/aide" element={<Aide />} />
              <Route element={<RouteProtegee roles={['GESTIONNAIRE']} />}>
                <Route path="/ma-file" element={<MaFile />} />
              </Route>
              <Route element={<RouteProtegee roles={['GESTIONNAIRE', 'LECTEUR', 'ADMIN']} />}>
                <Route path="/tickets" element={<TousLesTickets />} />
                <Route path="/pilotage" element={<Pilotage />} />
              </Route>
              <Route element={<RouteProtegee roles={['ADMIN']} />}>
                <Route path="/administration/utilisateurs" element={<Utilisateurs />} />
                <Route path="/administration/services" element={<ServicesAdministration />} />
                {/* Ancienne adresse de l'administration : on ouvre la première page, Utilisateurs */}
                <Route
                  path="/administration"
                  element={<Navigate to="/administration/utilisateurs" replace />}
                />
              </Route>
            </Route>
          </Route>

          <Route path="*" element={<Accueil />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
