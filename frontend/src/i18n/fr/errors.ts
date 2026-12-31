import type en from '../en/errors'

const errors: Record<keyof typeof en, string> = {
  'crash.pageTitle': 'Un problème est survenu sur cette page',
  'crash.pageBody': 'AVIkeep a rencontré un problème inattendu en affichant cette page. Réessayer suffit généralement.',
  'crash.panelTitle': 'Cette section n’a pas pu s’afficher',
  'crash.panelBody': 'Un problème est survenu dans cette partie de la page. Tout le reste d’AVIkeep fonctionne.',
  'crash.failedAgain': 'Le problème s’est reproduit. Recharger la page le résout généralement.',
  'crash.safe': 'Vos fichiers, mots de passe et paramètres sont en sécurité. Une erreur d’affichage ne modifie rien de ce qui est enregistré dans votre compte.',
  'crash.updatingTitle': 'Rechargement d’AVIkeep',
  'crash.updatingBody': 'Cet onglet se recharge pour obtenir la dernière version d’AVIkeep. Cela ne prend qu’un instant.',
  'crash.staleTitle': 'Cette partie d’AVIkeep ne s’est pas chargée',
  'crash.staleBody': 'AVIkeep a peut-être été mis à jour pendant que cet onglet était ouvert, ou la connexion a été brièvement interrompue. Rechargez la page pour continuer.',
  'crash.offlineTitle': 'Vous êtes hors ligne',
  'crash.offlineBody': 'Cette partie d’AVIkeep a besoin d’une connexion pour se charger. Reconnectez-vous, puis rechargez la page.',
  'crash.tryAgain': 'Réessayer',
  'crash.reload': 'Recharger la page',
  'crash.home': 'Retour à AVIkeep',
  'crash.details': 'Détails techniques',
  'crash.detailsHint': 'Si cela se reproduit, envoyez ces détails à l’administrateur de ce serveur.',
  'crash.copy': 'Copier les détails',
  'crash.copied': 'Copié',
}

export default errors
