import type en from '../en/emailChange'

const emailChange: Record<keyof typeof en, string> = {
  'emailChange.title': 'Confirmez votre nouvelle adresse',
  'emailChange.sent': 'Saisissez le code à 6 chiffres envoyé à {{email}}.',
  'emailChange.inLog': 'Ce serveur n’envoie pas d’e-mails. Le code pour {{email}} se trouve dans le journal du serveur : demandez-le à l’administrateur.',
  'emailChange.until': 'D’ici là, rien ne change : vous vous connectez toujours avec {{email}}.',
  'emailChange.expiry': 'Un code est valable 10 minutes. Sans code, le changement prend fin de lui-même au bout de 24 heures.',
  'emailChange.confirm': 'Confirmer l’adresse',
  'emailChange.cancel': 'Annuler le changement',
  'emailChange.resentLog': 'Un nouveau code se trouve dans le journal du serveur.',
  'emailChange.done': 'Votre nouvelle adresse est confirmée. Utilisez-la lors de votre prochaine connexion.',
  'emailChange.cancelled': 'Le changement a été annulé. Votre adresse reste la même.',
  'emailChange.over': 'Ce changement n’est plus en attente. Si vous le souhaitez toujours, saisissez de nouveau la nouvelle adresse.',
  'emailChange.taken': 'Cette adresse e-mail est déjà utilisée.',
  'emailChange.invalid': 'Saisissez une adresse e-mail valide.',
  'emailChange.limit': 'Trop de codes demandés aujourd’hui. Réessayez plus tard.',
  'emailChange.same': 'C’est déjà votre adresse.',
  'emailChange.noMail': 'Ce serveur ne peut pas envoyer d’e-mails : une nouvelle adresse ne peut pas être confirmée. Un administrateur peut la changer pour vous.',
  'emailChange.start': 'Changer d’adresse',
  'emailChange.newAddress': 'Nouvelle adresse',
}

export default emailChange
