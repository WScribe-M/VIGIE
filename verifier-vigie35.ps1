# Lancer depuis la racine du projet VIGIE, après extraction du correctif.
$ErrorActionPreference = 'Stop'
if (-not (Test-Path '.\package.json') -or -not (Test-Path '.\server\src\services\ticketService.js')) {
  throw 'Lance ce script depuis la racine du dossier VIGIE.'
}
$modifies = @(
  'server/src/services/ticketService.js',
  'server/src/services/pieceJointeService.js',
  'server/src/controllers/ticketController.js',
  'server/src/routes/ticketRoutes.js',
  'server/docs/openapi.yaml',
  'client/src/composants/FileDrop.jsx',
  'client/src/composants/FileDrop.module.css',
  'client/src/composants/PiecesJointesCreation.jsx',
  'client/src/composants/PiecesJointesTicket.jsx',
  'client/src/pages/Styleguide.jsx',
  'server/tests/services/ticketInteractionService.test.js',
  'server/tests/services/pieceJointeService.test.js',
  'server/tests/services/telechargementPieceJointeService.test.js',
  'server/tests/services/preparerDonneesCreation.test.js',
  'server/tests/app.test.js'
)
Write-Host 'Formatage des seuls fichiers du correctif...'
& .\node_modules\.bin\prettier.cmd --write $modifies
if ($LASTEXITCODE -ne 0) { throw 'Prettier a echoue' }
Write-Host 'Verification lint...'
npm run lint
if ($LASTEXITCODE -ne 0) { throw 'Lint a echoue' }
Write-Host 'Verification format...'
npm run format:check
if ($LASTEXITCODE -ne 0) { throw 'Format-check a echoue' }
Write-Host 'Tests serveur...'
npm test --workspace server
if ($LASTEXITCODE -ne 0) { throw 'Tests serveur ont echoue' }
Write-Host 'Compilation client...'
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Build a echoue' }
Write-Host 'Correctif valide localement. Verifie ensuite la fusion avec origin/main avant le push.'
