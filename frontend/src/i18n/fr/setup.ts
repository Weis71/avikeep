import type en from '../en/setup'

const setup: Record<keyof typeof en, string> = {
  'setup.checking': 'Vérification du serveur…',
  'setup.title': 'Configurez votre serveur',
  'setup.subtitle': 'Créez le premier compte de ce serveur AVIkeep. Personne ne peut s’inscrire ici de soi-même : ensuite, c’est vous qui décidez qui obtient un compte.',
  'setup.companySection': 'Votre entreprise',
  'setup.company': 'Nom de l’entreprise',
  'setup.companyHint': 'Tout le monde le voit sur la page de connexion. Vous pourrez le changer plus tard.',
  'setup.adminSection': 'Votre compte',
  'setup.adminHint': 'Vous devenez propriétaire : vous gérez le serveur et tous les comptes. Votre mot de passe ne quitte jamais ce navigateur.',
  'setup.fullName': 'Nom complet',
  'setup.email': 'E-mail',
  'setup.codeSection': 'Code de configuration',
  'setup.code': 'Code de configuration à usage unique',
  'setup.codeHint': 'Le programme d’installation l’a affiché à la fin. Vous l’avez perdu ? Relancez-le (il ne modifie rien), ou cherchez « Setup code » dans le journal du serveur.',
  'setup.submit': 'Configurer le serveur',
  'setup.submitting': 'Configuration du serveur…',

  'setup.closedTitle': 'Ce serveur est configuré',
  'setup.closedBody': 'Il a déjà un propriétaire, cette page est donc fermée. Connectez-vous, ou demandez un compte à votre administrateur.',
  'setup.closedMeanwhile': 'Ce serveur vient d’être configuré, cette page est donc fermée.',
  'setup.goSignIn': 'Aller à la connexion',

  'setup.doneTitle': 'Votre serveur est prêt',
  'setup.doneBody': 'Connectez-vous avec le compte que vous venez de créer. Vous recevez d’abord une clé de récupération : notez-la et conservez-la en lieu sûr.',
  'setup.done2fa': 'L’authentification à deux facteurs est obligatoire pour les propriétaires : juste après votre clé de récupération, vous la configurez avec une application d’authentification.',
  'setup.signIn': 'Se connecter',

  'setup.err.code': 'Ce code de configuration n’est pas le bon. Le serveur en crée un nouveau à chaque redémarrage : utilisez le dernier.',
  'setup.err.codeFormat': 'Un code de configuration compte 20 lettres et chiffres, en quatre groupes de cinq.',
  'setup.err.company': 'Saisissez un nom d’entreprise de 80 caractères au maximum.',
  'setup.err.name': 'Saisissez votre nom (100 caractères au maximum).',
  'setup.err.email': 'Saisissez une adresse e-mail valide.',
  'setup.err.rateLimited': 'Trop de tentatives. Patientez une minute puis réessayez.',
  'setup.err.generic': 'Une erreur s’est produite. Réessayez.',
}

export default setup
