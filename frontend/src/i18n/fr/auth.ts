import type en from '../en/auth'

const auth: Record<keyof typeof en, string> = {
  'login.showPassword': 'Afficher le mot de passe',
  'login.hidePassword': 'Masquer le mot de passe',
  'login.capsLock': 'Le verrouillage des majuscules est activé',
  'login.ruleMet': 'Respectée',
  'login.ruleNotMet': 'Non respectée',
  'login.changeLanguage': 'Changer de langue',
  'lang.failed': 'Cette langue n’a pas pu être chargée. Vérifiez votre connexion et réessayez.',
  'login.signedOut.idle': 'Vous avez été déconnecté, car cette page n’a pas été utilisée depuis un moment. Reconnectez-vous pour continuer.',
  'login.signedOut.suspended': 'Votre compte a été suspendu. Adressez-vous à votre administrateur.',
  'login.signedOut.ended': 'Votre session a pris fin. Cela arrive si vous vous déconnectez depuis un autre appareil ou changez de mot de passe, si un administrateur y met fin, ou après une longue période.',
  'login.suspended': 'Ce compte est suspendu. Adressez-vous à votre administrateur.',
  'login.suspendedReason': 'Ce compte est suspendu : {{reason}}',
  'login.networkBlocked': 'Vous ne pouvez pas vous connecter depuis ce réseau. Passez par le réseau ou le VPN de votre entreprise, ou adressez-vous à votre administrateur.',
  'login.passkeyNeeded': 'Le mot de passe est correct, mais ce compte exige aussi sa clé d’accès. Utilisez « Se connecter avec une clé d’accès ».',
  'login.passkeyLost': 'Clé d’accès perdue ?',
  'login.subtitle.company': 'Connectez-vous à {{company}}.',
  'login.side.headline': 'Les fichiers de votre entreprise, sur votre propre serveur.',
  'login.side.lead': 'Partagez et travaillez ensemble comme d’habitude. Ce qui est confidentiel reçoit un verrou que seules les personnes choisies peuvent ouvrir.',
  'login.side.point1': 'Votre mot de passe ne quitte jamais votre navigateur. Le serveur n’en reçoit qu’une preuve.',
  'login.side.point2': 'Le Coffre et les espaces confidentiels sont verrouillés dans votre navigateur. Même un administrateur ne peut pas les ouvrir.',
  'login.side.point3': 'Tous les autres fichiers sont chiffrés sur le serveur, et les administrateurs peuvent les gérer. Chaque ouverture de fichier est enregistrée.',
  'error.pwWeak': 'C’est trop facile à deviner. Les noms, les dates et les mots courants comptent peu : quatre mots sans rapport conviennent bien.',
  'pwRule.hard': 'Difficile à deviner',
  'login.sealedAlt': 'Exemple : le fichier « Salaries-2026.xlsx » dans un espace confidentiel, et ce que le serveur en conserve : son nom et son contenu, tous deux scellés.',
  'login.sealedDevice': 'Dans un espace confidentiel',
  'login.sealedServer': 'Ce que le serveur conserve',
  'login.sealedNote': 'Nom et contenu scellés dans votre navigateur',
  'login.sealedExample': 'Exemple',
}

export default auth
