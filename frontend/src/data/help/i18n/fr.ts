// ─── Help Center in French ───────────────────────────────────────────────────
// Text only, laid over the English articles and guides (see ../locale.ts): one
// entry per English article and guide, block by block and node by node, with
// the same numbers, limits and steps. Labels in **bold** are what this
// language's UI shows; screens that are still English-only keep the English
// label. `npm test` (tests/help-translations.test.ts) checks the shape.

import type { HelpTranslation } from '../locale'

const fr: HelpTranslation = {
  articles: {
    // ── Bien démarrer ──
    'tour-of-avikeep': {
      title: 'Visite rapide d’AVIkeep',
      summary: 'À quoi sert chaque partie d’AVIkeep et où la trouver.',
      blocks: [
        'AVIkeep fonctionne sur le serveur de votre entreprise. Ses différentes parties se trouvent dans la barre de gauche, ou en bas de l’écran sur un téléphone.',
        [
          '**Fichiers** : vos propres fichiers, vos dossiers d’équipe et ce que d’autres partagent avec vous.',
          '**Espace** : des documents, feuilles de calcul et présentations privés, chiffrés de bout en bout.',
          '**Coffre** : vos mots de passe, notes et codes à usage unique, et les espaces confidentiels dont vous êtes membre.',
          '**Lens** : ce qui remplit votre stockage, et ce qui peut partir.',
          '**IA** : un assistant qui peut travailler sur vos fichiers et documents quand vous l’y autorisez.',
          '**Sauvegarde** : des sauvegardes chiffrées de dossiers de votre ordinateur.',
        ],
        'Votre photo, en haut, ouvre un menu avec **Paramètres** et **Aide**. Les personnes qui s’occupent du serveur y trouvent aussi **Administration**.',
      ],
      action: 'Aller aux fichiers',
      keywords: ['présentation', 'aperçu', 'démarrer', 'débuter', 'nouveau', 'navigation', 'menu'],
    },
    'first-steps': {
      title: 'Par où commencer',
      summary: 'Quelques minutes pour ne jamais perdre l’accès.',
      blocks: [
        [
          'Choisissez votre propre mot de passe à votre première connexion. Personne d’autre ne doit le connaître, pas même l’administrateur qui a créé votre compte.',
          'Conservez votre clé de récupération sur papier ou dans un autre gestionnaire de mots de passe. Si vous oubliez votre mot de passe, seule cette clé peut ouvrir votre Coffre et vos documents privés.',
          'Activez l’authentification à deux facteurs dans **Paramètres → Sécurité et authentification**, et gardez les 10 codes de secours en lieu sûr.',
          'Ajoutez une clé d’accès sur la même page. Vous vous connectez alors avec votre empreinte, votre visage ou le code PIN de votre appareil.',
          'Choisissez votre langue et la façon d’écrire les dates dans **Paramètres → Langue** et **Paramètres → Région et heure**.',
          'Ouvrez une fois le **Coffre** et choisissez un code PIN. C’est l’endroit pour ce que vous seul, ou quelques personnes, pouvez lire.',
        ],
      ],
      action: 'Ouvrir les paramètres de sécurité',
      keywords: ['liste', 'configuration', 'sécuriser', 'premiers pas', 'commencer', 'première connexion', 'nouveau compte'],
    },
    // ── Compte ──
    'update-your-profile': {
      title: 'Changer votre nom, votre photo ou votre adresse e-mail',
      summary: 'Tout se trouve dans votre profil.',
      blocks: [
        [
          'Ouvrez **Paramètres → Profil du compte**.',
          'Corrigez votre **Nom complet** et enregistrez.',
          'Choisissez **Importer une photo** pour une image, ou **Supprimer la photo de profil** pour revenir à vos initiales.',
          'Pour une nouvelle adresse e-mail, choisissez **Changer d’adresse**. Vous la confirmez avec un code.',
        ],
        'La page montre aussi votre rôle, l’identifiant de votre compte et ce qui s’est passé récemment sur votre compte.',
      ],
      action: 'Ouvrir le profil du compte',
      keywords: ['avatar', 'image', 'photo', 'nom', 'renommer', 'profil', 'changer d’adresse e-mail'],
    },
    'change-your-password': {
      title: 'Changer votre mot de passe',
      summary: 'En choisir un nouveau pendant que vous êtes connecté.',
      blocks: [
        [
          'Ouvrez **Paramètres → Sécurité et authentification** et trouvez **Changer le mot de passe**.',
          'Saisissez votre mot de passe actuel, un code de votre application d’authentification si les deux facteurs sont activés, et le nouveau mot de passe.',
          'Choisissez **Mettre à jour le mot de passe**. Vos autres appareils sont déconnectés. Tout ce que vous avez enregistré et votre clé de récupération restent inchangés.',
        ],
        'Un mot de passe a besoin d’au moins 12 caractères et doit être difficile à deviner. Quatre ou cinq mots sans rapport valent mieux qu’un mot court avec des caractères spéciaux.',
        'Vous avez oublié l’actuel ? Utilisez **Mot de passe oublié ?** sur la page de connexion, avec votre clé de récupération.',
      ],
      action: 'Ouvrir la sécurité',
      keywords: ['changer mot de passe', 'nouveau mot de passe', 'mot de passe fort', 'règles'],
    },
    'forgot-password': {
      title: 'J’ai oublié mon mot de passe',
      summary: 'Choisissez-en un nouveau avec votre clé de récupération. Rien n’est perdu.',
      blocks: [
        [
          'Sur la page de connexion, choisissez **Mot de passe oublié ?**.',
          'Saisissez votre adresse e-mail, votre clé de récupération et un nouveau mot de passe.',
          'Connectez-vous avec le nouveau mot de passe.',
        ],
        'Vos fichiers, votre Coffre et vos documents restent inchangés. Tous vos appareils sont déconnectés. La clé de récupération continue de fonctionner : remettez-la en lieu sûr. L’authentification à deux facteurs reste activée.',
        'Vous n’avez ni l’un ni l’autre ? Une clé d’accès marquée **Sans mot de passe** aide aussi : connectez-vous avec elle et créez aussitôt une nouvelle clé de récupération dans **Paramètres → Sécurité et authentification**.',
        'Sans mot de passe, sans clé de récupération et sans une telle clé d’accès, demandez à un administrateur de réinitialiser votre mot de passe. Vos fichiers et dossiers d’équipe sont alors toujours là. Mais plus personne ne peut ouvrir votre Coffre, vos documents privés, vos conversations avec l’IA et vos sauvegardes de dossiers : vous repartez de zéro pour ceux-ci.',
      ],
      action: 'Obtenir de l’aide pour se connecter',
      keywords: ['oublié', 'mot de passe perdu', 'réinitialiser', 'récupérer', 'bloqué', 'mot de passe réinitialisé par l’administrateur'],
    },
    'verify-your-email': {
      title: 'Utiliser une nouvelle adresse e-mail',
      summary: 'La nouvelle adresse compte dès que vous avez saisi le code qui y a été envoyé.',
      blocks: [
        [
          'Ouvrez **Paramètres → Profil du compte**, choisissez **Changer d’adresse** et saisissez la nouvelle adresse.',
          'Saisissez, sur la même page, le code à 6 chiffres qui y a été envoyé.',
        ],
        'D’ici là, rien ne change : vous vous connectez avec l’ancienne adresse. Un code est valable 10 minutes, et **Renvoyer le code** en envoie un autre. Un changement que personne ne confirme prend fin de lui-même après 24 heures.',
        'Si ce serveur ne peut pas envoyer d’e-mails, le code se trouve seulement dans son journal. Demandez-le à l’administrateur. Un administrateur peut aussi changer votre adresse pour vous.',
      ],
      action: 'Ouvrir le profil du compte',
      keywords: ['vérification', 'vérifier', 'code', 'confirmer l’e-mail', 'changer d’e-mail', 'nouvelle adresse'],
    },
    'download-your-data': {
      title: 'Voir ce qui est enregistré sur vous, ou partir',
      summary: 'Télécharger ce que le serveur sait de vous, et ce qui se passe à la fermeture de votre compte.',
      blocks: [
        '**Paramètres → Données et confidentialité → Télécharger mes données** enregistre un fichier avec votre compte, vos connexions et sessions, votre stockage et le nombre d’éléments de votre Coffre. Il ne contient ni fichiers ni secrets : téléchargez vos fichiers depuis **Fichiers**, et vos mots de passe avec **Importer / Exporter** dans le Coffre.',
        'Vous ne pouvez pas supprimer votre compte vous-même, car il appartient à votre entreprise. Demandez à un administrateur. Il décide si vos fichiers sont supprimés ou restent sous forme de dossier d’équipe. Votre Coffre, vos documents privés, vos conversations avec l’IA et vos sauvegardes de dossiers sont toujours supprimés avec le compte : enregistrez avant ce dont vous avez encore besoin.',
      ],
      action: 'Ouvrir Données et confidentialité',
      keywords: ['exporter', 'rgpd', 'copie des données', 'supprimer mon compte', 'fermer le compte', 'quitter l’entreprise'],
    },
    'login-history': {
      title: 'Voir où votre compte a été utilisé',
      summary: 'Consultez les connexions et accès récents pour repérer tout ce que vous ne reconnaissez pas.',
      blocks: [
        '**Paramètres → Données et confidentialité → Historique de connexion et d’accès** répertorie les connexions et les accès à votre compte, avec la date de dernière activité de chacun.',
        'Si quelque chose vous semble anormal : changez votre mot de passe, déconnectez les sessions que vous ne reconnaissez pas dans **Paramètres → Sécurité et authentification → Sessions actives**, et activez l’authentification à deux facteurs.',
      ],
      action: 'Ouvrir Données et confidentialité',
      keywords: ['historique', 'activité', 'connexions', 'journal d’accès', 'appareils', 'suspect'],
    },
    // ── Sécurité et connexion ──
    'how-encryption-works': {
      title: 'Deux sortes de stockage, et qui peut lire quoi',
      summary: 'Votre entreprise peut gérer les fichiers ordinaires. Ce qui est confidentiel ne s’ouvre pas sans clé.',
      blocks: [
        [
          '**Fichiers et dossiers d’équipe** : ils sont chiffrés sur les disques du serveur, avec des clés que le serveur possède. Votre entreprise peut donc les gérer, les restaurer et en faire des copies. Un administrateur peut les ouvrir, mais seulement avec une raison, pour un temps limité, et c’est consigné.',
          '**Le Coffre, les espaces confidentiels, les documents de l’Espace de travail, les conversations avec l’IA et les sauvegardes de dossiers** sont verrouillés dans votre navigateur avant l’envoi (chiffrement de bout en bout). Le serveur les conserve sans pouvoir les lire, et un administrateur non plus.',
        ],
        'Ce que vous seul ou quelques personnes pouvez lire, comme des salaires, des contrats ou des dossiers du personnel, a sa place dans le Coffre ou dans un espace confidentiel.',
        'Si vous perdez votre mot de passe, votre clé de récupération et toutes les clés d’accès marquées **Sans mot de passe**, plus personne ne peut ouvrir ce qui est chiffré de bout en bout. Il n’y a pas de porte dérobée, même pour l’administrateur.',
        'Une limite demeure : le serveur fournit aussi cette application. Qui contrôle le serveur pourrait la modifier. N’utilisez donc qu’un serveur tenu par des personnes de confiance.',
      ],
      action: 'Voir ce que les administrateurs peuvent voir',
      keywords: ['chiffrement', 'bout en bout', 'confidentialité', 'sécurité', 'clés', 'qui peut voir mes fichiers'],
    },
    'turn-on-two-factor': {
      title: 'Activer l’authentification à deux facteurs',
      summary: 'Demandez un code de votre téléphone en plus de votre mot de passe à la connexion.',
      blocks: [
        [
          'Ouvrez **Paramètres → Sécurité et authentification**.',
          'Sous **Authentification à deux facteurs**, choisissez **Configurer la 2FA**. AVIkeep peut vous redemander votre mot de passe.',
          'Scannez le code QR avec une application d’authentification, ou saisissez-y la clé secrète.',
          'Saisissez le code à 6 chiffres affiché par l’application pour terminer.',
          'Conservez vos 10 codes de secours en lieu sûr, loin de votre téléphone.',
        ],
        'Pour la désactiver plus tard, confirmez avec votre mot de passe et un code de l’application ou un code de secours. Pour un nouveau téléphone, choisissez plutôt **Utiliser une autre application d’authentification**.',
      ],
      action: 'Ouvrir Sécurité et authentification',
      keywords: ['2fa', 'a2f', 'deux facteurs', 'double authentification', 'mfa', 'authentificateur', 'totp', 'google authenticator', 'otp', 'code', 'configurer', 'configurer 2FA'],
    },
    'backup-codes': {
      title: 'Utiliser et renouveler vos codes de secours',
      summary: 'Des codes à usage unique pour vous connecter quand votre application d’authentification n’est pas disponible.',
      blocks: [
        'Quand vous activez l’authentification à deux facteurs, vous recevez 10 codes de secours. Chacun fonctionne une fois, à la place d’un code de votre application.',
        '**Paramètres → Sécurité et authentification → Codes de secours** indique combien il vous en reste. Choisissez **Régénérer les codes de secours** pour obtenir une nouvelle série : vous confirmez avec votre mot de passe et un code, et les anciens codes cessent aussitôt de fonctionner.',
      ],
      action: 'Ouvrir Sécurité et authentification',
      keywords: ['codes de secours', 'codes de récupération', 'téléphone perdu', 'codes 2fa', 'usage unique'],
    },
    'lost-two-factor-device': {
      title: 'J’ai perdu le téléphone avec mon application d’authentification',
      summary: 'Revenez avec un code de secours, une clé d’accès ou votre clé de récupération, puis configurez votre nouveau téléphone.',
      blocks: [
        [
          'Sur la page de connexion, saisissez un code de secours à la place du code de l’application. Chacun sert une fois. Ou connectez-vous avec une clé d’accès.',
          'Ni code de secours ni clé d’accès ? Choisissez **Téléphone et codes de secours perdus ?** sur la page de connexion. Votre mot de passe et votre clé de récupération ensemble désactivent les deux facteurs et retirent vos clés d’accès.',
          'Une fois connecté, ouvrez **Paramètres → Sécurité et authentification** et configurez les deux facteurs sur le nouveau téléphone, avec **Utiliser une autre application d’authentification** s’ils sont encore activés. Les codes de l’ancien téléphone cessent de fonctionner.',
        ],
        'La clé de récupération remplace une chose perdue, pas deux. Si vous ne l’avez pas, ou si vous venez de l’utiliser pour un mot de passe oublié, demandez à un administrateur de réinitialiser les deux facteurs. Cela n’ouvre rien de ce qui est chiffré de bout en bout.',
      ],
      action: 'Obtenir une aide guidée',
      keywords: ['téléphone perdu', 'nouveau téléphone', 'téléphone volé', 'code introuvable', 'réinitialiser'],
    },
    'passkeys': {
      title: 'Se connecter avec une clé d’accès',
      summary: 'Votre empreinte, votre visage ou une clé de sécurité à la place d’un mot de passe.',
      blocks: [
        [
          'Ouvrez **Paramètres → Sécurité et authentification → Clés d’accès** et choisissez **Ajouter une clé d’accès**.',
          'Confirmez avec votre mot de passe s’il vous est demandé, puis suivez ce que dit votre appareil.',
          'La prochaine fois, choisissez **Se connecter avec une clé d’accès** sur la page de connexion. Il ne faut ni adresse e-mail ni code.',
        ],
        'Vous pouvez avoir jusqu’à 10 clés d’accès, par exemple une par appareil. Une clé marquée **Sans mot de passe** ouvre aussi vos documents privés, sans votre mot de passe.',
        'Supprimez une clé d’accès quand vous donnez un appareil. Les sessions ouvertes avec elle se terminent aussitôt.',
      ],
      action: 'Ouvrir la sécurité',
      keywords: ['clé d’accès', 'empreinte', 'visage', 'clé de sécurité', 'sans mot de passe', 'windows hello', 'configurer une passkey'],
    },
    'recovery-key': {
      title: 'Votre clé de récupération',
      summary: 'Elle ouvre votre Coffre et vos documents privés si vous oubliez votre mot de passe.',
      blocks: [
        [
          'Elle est créée dans votre navigateur à la première connexion. Le serveur ne la voit jamais : personne ne peut donc vous la renvoyer.',
          'Gardez-la sur papier ou dans un autre gestionnaire de mots de passe, loin de votre mot de passe.',
          'Elle remplace une seule chose perdue : un mot de passe oublié ou, avec votre mot de passe, un téléphone perdu. Elle continue de fonctionner ensuite.',
        ],
        'Perdue alors que vous connaissez encore votre mot de passe ? Choisissez **Créer une nouvelle clé de récupération** dans **Paramètres → Sécurité et authentification**. L’ancienne clé fonctionne jusqu’à ce que vous ayez enregistré la nouvelle.',
      ],
      action: 'Ouvrir la sécurité',
      keywords: ['clé de récupération', 'clé perdue', 'nouvelle clé', 'clé de secours'],
    },
    'active-sessions': {
      title: 'Se déconnecter des autres appareils',
      summary: 'Voir où vous êtes connecté, et mettre fin à ce que vous ne reconnaissez pas.',
      blocks: [
        '**Paramètres → Sécurité et authentification → Sessions actives** montre les appareils connectés à votre compte, et où ils se trouvent si le serveur le sait.',
        'Terminez-en une avec **Révoquer la session**, ou toutes les autres d’un coup avec **Déconnecter les autres appareils**. Si vous n’en reconnaissez pas une, changez aussi votre mot de passe.',
      ],
      action: 'Ouvrir la sécurité',
      keywords: ['sessions', 'appareils', 'se déconnecter partout', 'révoquer', 'ordinateur perdu'],
    },
    'suspicious-sign-in': {
      title: 'Mots de passe erronés et connexion bloquée',
      summary: 'Ce qui se passe après des essais ratés, et que faire quand ils ne venaient pas de vous.',
      blocks: [
        [
          'Après 5 essais erronés de suite, vous recevez un e-mail, si ce serveur peut en envoyer.',
          'Après 10, la connexion est fermée pendant 15 minutes.',
          'Là où vous vous êtes connecté récemment, les essais erronés d’autres personnes ne peuvent pas vous bloquer.',
        ],
        'Ces essais ne venaient pas de vous ? Alors quelqu’un connaît votre adresse e-mail et devine. Changez votre mot de passe, déconnectez les autres appareils et activez l’authentification à deux facteurs.',
      ],
      action: 'Ouvrir la sécurité',
      keywords: ['bloqué', 'trop de tentatives', 'e-mail d’alerte', 'piraté', 'force brute', 'activité suspecte'],
    },
    'stay-safe-from-phishing': {
      title: 'Reconnaître les arnaques et les faux messages',
      summary: 'Ce que personne n’a besoin de savoir pour vous aider.',
      blocks: [
        'Personne n’a besoin de votre mot de passe, de votre clé de récupération, de vos codes de secours, de vos codes à deux facteurs ou du code PIN de votre coffre pour vous aider : ni l’administrateur de ce serveur, ni quelqu’un qui dit travailler sur AVIkeep. Ne les communiquez jamais.',
        [
          'Connectez-vous uniquement à l’adresse AVIkeep que vous utilisez d’habitude. Vérifiez-la avant de taper votre mot de passe.',
          'Méfiez-vous des messages qui vous pressent d’agir vite.',
          'Un doute sur un message ? Demandez à l’administrateur de ce serveur, de vive voix ou par téléphone, sans répondre au message.',
        ],
      ],
      action: 'Ouvrir Sécurité et authentification',
      keywords: ['hameçonnage', 'phishing', 'arnaque', 'escroquerie', 'fraude', 'faux e-mail', 'usurpation', 'ingénierie sociale'],
    },
    'what-administrators-can-see': {
      title: 'Ce que les administrateurs peuvent voir ou non',
      summary: 'Ce que peuvent lire les personnes qui s’occupent de ce serveur, et ce qui leur reste fermé.',
      blocks: [
        'Fermé pour eux :',
        [
          'Votre Coffre, et les noms de ce qu’il contient.',
          'Les espaces confidentiels dont ils ne sont pas membres : noms, fichiers et notes.',
          'Vos documents privés de l’Espace de travail, vos conversations avec l’IA et les sauvegardes de vos dossiers.',
          'Votre mot de passe, votre code PIN et votre clé de récupération. Ils ne quittent jamais votre navigateur.',
        ],
        'Ouvert pour eux :',
        [
          'Les fichiers et dossiers d’équipe, une fois ouverts avec une raison. S’il s’agit de vos propres fichiers, vous apprenez aussitôt qui l’a fait et pourquoi. Votre entreprise peut aussi l’interdire pour les fichiers personnels.',
          'Le journal d’audit : qui s’est connecté et d’où, et qui a téléversé, ouvert, partagé ou supprimé quoi.',
          'Votre nom, votre adresse, votre rôle et vos groupes, le stockage que vous utilisez, et combien d’espaces confidentiels existent.',
          'Les documents que vous ouvrez dans l’éditeur Office : le serveur lui-même peut les lire.',
        ],
        'Un administrateur peut réinitialiser votre mot de passe puis se connecter à votre place. Vous le remarquez : vous recevez un message, votre propre mot de passe ne marche plus, et c’est dans le journal d’audit. Même alors, ce qui est chiffré de bout en bout reste fermé.',
      ],
      keywords: ['confidentialité', 'administrateur', 'accès', 'l’admin peut-il voir mes fichiers', 'noms de fichiers', 'confiance', 'espionner'],
    },
    // ── Fichiers ──
    'upload-files': {
      title: 'Téléverser des fichiers et des dossiers',
      summary: 'Déposez-les sur la page ou utilisez le bouton Téléverser.',
      blocks: [
        [
          'Ouvrez **Fichiers** et allez dans le dossier voulu.',
          'Déposez des fichiers ou des dossiers sur la page, ou choisissez **Téléverser**, puis **Téléverser des fichiers** ou **Téléverser un dossier**.',
          'Si un nom est déjà pris, choisissez **Garder les deux**, **Remplacer** ou **Ignorer**. Avec **Remplacer**, l’ancien fichier est conservé comme version précédente.',
        ],
        'Si la connexion se coupe, l’envoi reprend là où il s’est arrêté. Un fichier peut faire jusqu’à 10 Go, sauf si votre entreprise a fixé une autre limite.',
        'Salaires, contrats et autres choses confidentielles ont leur place dans un espace confidentiel du **Coffre**, pas ici.',
      ],
      action: 'Aller aux fichiers',
      keywords: ['téléverser', 'importer', 'glisser-déposer', 'dossier', 'gros fichier', 'reprendre'],
    },
    'organize-files': {
      title: 'Garder vos fichiers en ordre',
      summary: 'Dossiers, déplacement, copie, renommage et favoris.',
      blocks: [
        [
          '**Nouveau dossier** crée un dossier là où vous êtes.',
          'Le menu d’un fichier ou d’un dossier contient **Déplacer vers**, **Copier vers** et **Renommer**. Pour en traiter plusieurs à la fois, sélectionnez-les d’abord.',
          '**Ajouter aux favoris** place un élément dans **Favoris**, pour le retrouver vite.',
        ],
        'Déplacer un élément ailleurs, par exemple de vos propres fichiers vers un dossier d’équipe, met fin à son partage et à ses liens publics. Ce sont alors les personnes du nouvel endroit qui y ont accès.',
      ],
      action: 'Aller aux fichiers',
      keywords: ['déplacer', 'copier', 'renommer', 'dossier', 'favori', 'organiser', 'sélectionner'],
    },
    'find-files': {
      title: 'Retrouver un fichier',
      summary: 'Cherchez par nom, ou parcourez un seul type de fichiers.',
      blocks: [
        'Saisissez une partie du nom dans le champ de recherche en haut. Il cherche dans vos propres fichiers, vos dossiers d’équipe et ce qui est partagé avec vous.',
        'À gauche, vous pouvez aussi afficher tous les documents, images, vidéos ou fichiers audio. **Favoris** contient ce que vous avez marqué.',
        'La recherche ne porte que sur les noms, pas sur le contenu des fichiers.',
      ],
      action: 'Aller aux fichiers',
      keywords: ['rechercher', 'trouver', 'filtrer', 'type', 'documents', 'photos', 'vidéos', 'fichier perdu'],
    },
    'preview-and-download': {
      title: 'Voir un fichier ou le télécharger',
      summary: 'L’ouvrir ici, ou l’enregistrer sur votre ordinateur.',
      blocks: [
        'Cliquez sur un fichier pour le voir. Images, vidéos, sons, PDF et fichiers texte s’ouvrent ici ; les autres, vous pouvez les télécharger.',
        '**Télécharger**, dans le menu d’un fichier ou d’un dossier, l’enregistre sur votre ordinateur. Un dossier, ou plusieurs fichiers sélectionnés, arrive en un seul fichier ZIP.',
        '**Détails** montre la taille, l’emplacement, qui l’a modifié en dernier, ses versions précédentes et ce qui lui est arrivé.',
      ],
      action: 'Aller aux fichiers',
      keywords: ['aperçu', 'ouvrir', 'voir', 'télécharger', 'enregistrer', 'zip', 'détails', 'vidéo', 'pdf'],
    },
    'delete-and-restore': {
      title: 'Supprimer des fichiers et les récupérer',
      summary: 'Les fichiers supprimés attendent dans la corbeille avant de disparaître pour de bon.',
      blocks: [
        '**Mettre à la corbeille** place un fichier ou un dossier dans la **Corbeille**. Personne ne peut l’y ouvrir, et ses liens publics cessent de fonctionner.',
        'Pour le récupérer, ouvrez la corbeille et choisissez **Restaurer**. Il revient à sa place, avec son partage et ses liens.',
        'Les éléments restent 30 jours dans la corbeille, sauf si votre entreprise a choisi une autre durée, et utilisent du stockage jusque-là. **Supprimer définitivement** libère l’espace tout de suite.',
        'Ce qui est supprimé définitivement ne peut pas être récupéré ici. Seule une sauvegarde de tout le serveur pourrait encore le contenir.',
        'Un dossier d’équipe a sa propre corbeille. Choisissez-la en haut, sous **Corbeille de**.',
      ],
      action: 'Ouvrir la corbeille',
      keywords: ['supprimer', 'corbeille', 'restaurer', 'récupérer', 'vider la corbeille', 'supprimé par erreur'],
    },
    'import-from-another-cloud': {
      title: 'Apporter vos fichiers d’un autre cloud',
      summary: 'Importez un dossier entier ou un fichier ZIP, avec tout ce qu’il contient.',
      blocks: [
        [
          'Téléchargez vos fichiers depuis Google Drive, Dropbox ou un autre service, ou utilisez le dossier que ce service tient sur votre ordinateur.',
          'Allez dans le dossier voulu et choisissez **Importer**.',
          'Choisissez **Un dossier** ou **Un fichier ZIP**, regardez ce qui a été trouvé, puis choisissez **Lancer l’import**.',
        ],
        'Les sous-dossiers restent tels quels. À la fin, un rapport liste chaque fichier qui n’a pas pu être importé, et pourquoi. Rien n’est supprimé à l’ancien endroit.',
      ],
      action: 'Aller aux fichiers',
      keywords: ['google drive', 'dropbox', 'onedrive', 'mega', 'nextcloud', 'migrer', 'importer', 'zip'],
    },
    'file-versions': {
      title: 'Revenir à une version précédente d’un fichier',
      summary: 'Quand un fichier est remplacé, le précédent est conservé.',
      blocks: [
        [
          'Ouvrez le menu du fichier et choisissez **Détails**, puis **Versions**.',
          'Téléchargez une version précédente, ou rétablissez-la. Le fichier actuel devient alors lui-même une version précédente.',
        ],
        'En général, les 10 dernières versions sont conservées ; votre entreprise peut fixer un autre nombre. Elles comptent dans le stockage, et vous pouvez en supprimer définitivement une à une.',
      ],
      action: 'Aller aux fichiers',
      keywords: ['version', 'version précédente', 'ancienne version', 'historique', 'écrasé', 'remplacé'],
    },
    'team-folders': {
      title: 'Les dossiers d’équipe',
      summary: 'Des dossiers qui appartiennent à l’entreprise, pas à une seule personne.',
      blocks: [
        'Vous trouvez les vôtres à gauche, sous **Dossiers d’équipe**. Leur contenu reste quand quelqu’un part, et ils ont leur propre limite de stockage.',
        [
          '**Peut consulter** : ouvrir et télécharger.',
          '**Peut modifier** : aussi téléverser, modifier et mettre à la corbeille.',
          '**Peut gérer** : aussi donner accès, créer des liens publics et supprimer définitivement.',
        ],
        'Un nouveau dossier d’équipe est créé par un administrateur, qui nomme aussi ses gestionnaires. Ceux-ci décident ensuite qui entre, avec **Partager**.',
        'Les administrateurs peuvent ouvrir les dossiers d’équipe avec une raison. Pour les salaires et autres choses confidentielles, utilisez un espace confidentiel du **Coffre**.',
      ],
      action: 'Aller aux fichiers',
      keywords: ['équipe', 'dossier partagé', 'dossier de groupe', 'service', 'rôles', 'droits'],
    },
    // ── Partage ──
    'share-a-secure-link': {
      title: 'Envoyer un lien public à quelqu’un d’extérieur',
      summary: 'Qui possède le lien peut ouvrir le fichier ou le dossier, sans compte.',
      blocks: [
        [
          'Ouvrez le menu du fichier ou du dossier et choisissez **Partager**, puis **Liens publics**.',
          'Choisissez **Nouveau lien**. Vous pouvez fixer un mot de passe, une date de fin et un nombre de téléchargements, ou n’autoriser que la consultation.',
          'Choisissez **Créer le lien**, copiez l’adresse et envoyez-la.',
        ],
        'Un lien fonctionne pour toute personne à qui il est transmis. Mettez un mot de passe et une date de fin, et envoyez le mot de passe autrement que le lien.',
        'Votre entreprise peut exiger un mot de passe ou une date de fin, demander d’abord l’accord d’un administrateur, ou désactiver les liens publics. Avec des collègues, partagez plutôt directement.',
      ],
      action: 'Aller aux fichiers',
      keywords: ['lien public', 'partager un lien', 'externe', 'envoyer un fichier', 'mot de passe', 'expiration', 'client', 'invité'],
    },
    'manage-shared-links': {
      title: 'Voir, modifier ou retirer vos liens publics',
      summary: 'Tous les liens que vous avez créés sont dans une seule liste.',
      blocks: [
        'Ouvrez **Partagés → Liens publics** dans Fichiers. Vous pouvez y recopier l’adresse d’un lien à tout moment.',
        [
          '**Modifier les réglages du lien** : un autre mot de passe, une autre date de fin ou un autre nombre de téléchargements.',
          '**Qui a utilisé le lien** : quand il a été ouvert, et ce qui a été téléchargé.',
          '**Retirer le lien** : il cesse aussitôt de fonctionner et ne peut pas être rétabli.',
        ],
        'Les administrateurs voient quels liens existent et peuvent les retirer.',
      ],
      action: 'Ouvrir les liens partagés',
      keywords: ['révoquer', 'supprimer un lien', 'ne plus partager', 'statistiques', 'téléchargements', 'expiration'],
    },
    'share-link-not-working': {
      title: 'Un lien public ne s’ouvre pas',
      summary: 'Ce que dit la page, et que faire.',
      blocks: [
        [
          '**Ce lien a expiré** : sa date de fin est passée.',
          '**Ce lien est épuisé** : tous les téléchargements autorisés ont été utilisés.',
          '**Ce lien n’est pas encore ouvert** : un administrateur doit encore l’approuver.',
          '**Ce lien ne fonctionne pas** : une partie de l’adresse manque, le lien a été retiré, ou le fichier est dans la corbeille.',
        ],
        'Vous avez reçu le lien ? Demandez-en un nouveau à la personne qui l’a envoyé. Vous l’avez créé ? Trouvez-le sous **Partagés → Liens publics** et changez sa date de fin ou son nombre de téléchargements, ou créez-en un nouveau.',
      ],
      action: 'Obtenir une aide guidée',
      keywords: ['lien cassé', 'expiré', 'introuvable', 'lien invalide', 'mot de passe du lien'],
    },
    'share-with-colleagues': {
      title: 'Partager avec des collègues',
      summary: 'Donnez à une personne, un groupe ou toute l’entreprise l’accès à un fichier ou un dossier.',
      blocks: [
        [
          'Ouvrez le menu du fichier ou du dossier et choisissez **Partager**, puis **Personnes**.',
          'Trouvez des personnes ou des groupes sous **Ajouter des personnes ou des groupes**.',
          'Choisissez ce qu’ils peuvent faire : **Peut consulter**, **Peut modifier** ou **Peut gérer**.',
        ],
        'Ils reçoivent un message et trouvent l’élément sous **Partagés**. Ce que vous partagez vous-même y figure sous **Par moi**. Dans la même fenêtre, vous pouvez modifier l’accès ou le retirer à tout moment.',
        'Qui a accès à un dossier a aussi accès à tout ce qu’il contient, y compris ce qui s’y ajoute plus tard.',
      ],
      action: 'Aller aux fichiers',
      keywords: ['partager', 'collègue', 'accès', 'droit', 'groupe', 'donner accès', 'ne plus partager'],
    },
    // ── Stockage ──
    'storage-quota': {
      title: 'Ce qui compte dans votre stockage',
      summary: 'La barre de gauche montre la part de votre stockage utilisée.',
      blocks: [
        [
          'Vos fichiers, y compris ceux de la corbeille, et leurs versions précédentes.',
          'Les sauvegardes de dossiers de votre ordinateur.',
          'Vos documents de l’Espace de travail et vos conversations avec l’IA.',
        ],
        'Ne comptent pas : votre Coffre, ce que d’autres partagent avec vous et les dossiers d’équipe. Les dossiers d’équipe et les espaces confidentiels ont leurs propres limites.',
        'Quand il est plein, les envois s’arrêtent jusqu’à ce qu’il y ait de nouveau de la place. Un administrateur peut vous en donner plus.',
      ],
      action: 'Ouvrir Space Lens',
      keywords: ['stockage', 'quota', 'limite', 'plein', 'espace utilisé', 'plus d’espace'],
    },
    'space-lens': {
      title: 'Voir ce qui utilise votre stockage',
      summary: 'Space Lens montre où part l’espace.',
      blocks: [
        [
          '**Vue d’ensemble** : les types de fichiers, la vitesse de croissance et la date à laquelle ce sera plein.',
          '**Carte** : dossiers et fichiers sous forme de tuiles. Plus la tuile est grande, plus elle utilise d’espace.',
          '**Nettoyage** : la corbeille, les doublons, les gros fichiers et ceux que personne n’a modifiés depuis longtemps.',
        ],
        '**Exporter en CSV** enregistre les chiffres sous forme de tableau.',
      ],
      action: 'Ouvrir Space Lens',
      keywords: ['space lens', 'analyse', 'carte du stockage', 'prévision', 'csv', 'plus gros fichiers'],
    },
    'free-up-space': {
      title: 'Libérer de l’espace',
      summary: 'Trouvez ce qui peut partir, et récupérez l’espace.',
      blocks: [
        [
          'Ouvrez **Lens** et allez dans **Nettoyage**.',
          'Parcourez **Doublons**, **Gros fichiers** et **Fichiers anciens**. Pour les doublons, **Sélectionner la suggestion** marque les copies en trop.',
          'Choisissez **Mettre à la corbeille**. L’espace est libre quand les fichiers ont quitté la corbeille : choisissez **Vider la corbeille** s’il vous le faut tout de suite.',
        ],
        'Space Lens ne sélectionne jamais pour vous des fichiers favoris ou partagés, et ne supprime rien de lui-même. Les fichiers comptent comme doublons quand le nom et la taille sont les mêmes : regardez avant de supprimer.',
      ],
      action: 'Ouvrir Space Lens',
      keywords: ['nettoyer', 'supprimer gros fichiers', 'doublons', 'stockage plein', 'vider la corbeille'],
    },
    // ── Coffre ──
    'vault-getting-started': {
      title: 'Débuter avec le Coffre',
      summary: 'Un endroit fermé pour les mots de passe, notes et codes que vous seul pouvez lire.',
      blocks: [
        [
          'Ouvrez le **Coffre** et choisissez un code PIN de 6 à 12 chiffres.',
          'Choisissez **Ajouter** : **Identifiant**, **Note sécurisée**, **Clé API**, **Code OTP**, **Fichier sécurisé** avec du texte libre, ou **Clé de récupération**.',
          'Choisissez **Verrouiller** quand vous avez fini. Le Coffre se verrouille aussi tout seul après un moment sans activité.',
        ],
        'Rangez vos éléments dans des dossiers, et mettez en favori ce qui sert souvent. L’onglet **Authentificateur** montre vos codes à usage unique, l’onglet **Espaces confidentiels** les espaces partagés avec quelques personnes.',
        'Tout est chiffré dans votre navigateur, même les noms des éléments. Si vous perdez votre mot de passe et votre clé de récupération, plus personne ne peut ouvrir le Coffre.',
      ],
      action: 'Ouvrir le Coffre',
      keywords: ['gestionnaire de mots de passe', 'coffre', 'note sécurisée', 'clé api', 'dossiers', 'favoris'],
    },
    'vault-pin': {
      title: 'Le code PIN du Coffre, et quand il se verrouille',
      summary: 'Ce qui se passe après des codes erronés, et comment en choisir un nouveau.',
      blocks: [
        'Le serveur compte les codes PIN erronés. Après 5 de suite, il faut attendre, un peu plus à chaque fois. Après 10, le PIN ne marche plus jusqu’à ce que vous en choisissiez un autre. Rien n’est supprimé.',
        'Pour choisir un nouveau PIN, choisissez **PIN oublié ?** et confirmez avec le mot de passe de votre compte, et un code de votre application si les deux facteurs sont activés.',
        '**Sécurité du coffre**, dans le Coffre, en offre davantage :',
        [
          '**Verrouiller après une période d’inactivité** : après combien de minutes le Coffre se verrouille seul.',
          '**Demander un code d’authentification** : ouvrir le Coffre demande alors un code de votre application en plus du PIN.',
          '**Verrouiller sur tous les appareils** : ferme le Coffre partout, par exemple après la perte d’un ordinateur.',
        ],
        'Un PIN plus long est bien plus difficile à deviner. Les dates et les suites comme 123456 sont refusées.',
      ],
      action: 'Ouvrir le Coffre',
      keywords: ['pin', 'pin oublié', 'changer le pin', 'coffre verrouillé', 'verrouillage automatique', 'réinitialiser le PIN', 'changer le PIN'],
    },
    'vault-health': {
      title: 'Santé du coffre et Assistant de sécurité',
      summary: 'Repérez les mots de passe faibles, réutilisés et anciens, et corrigez-les.',
      blocks: [
        '**Santé du coffre** attribue à vos identifiants un score sur 100 et signale les mots de passe **Faible**, **Réutilisé** ou **Ancien**. Sélectionnez un signalement pour voir les éléments concernés.',
        'L’**Assistant de sécurité** en tire une courte liste de ce qu’il faut corriger en priorité. Il fonctionne entièrement sur votre appareil : rien de votre coffre n’est envoyé nulle part pour le calculer.',
        'Utilisez le **Générateur** pour créer des mots de passe forts et uniques lorsque vous les mettez à jour.',
      ],
      action: 'Ouvrir le Coffre',
      keywords: ['santé', 'score', 'mot de passe faible', 'mot de passe réutilisé', 'ancien mot de passe', 'générateur', 'mot de passe fort', 'audit'],
    },
    'vault-import-export': {
      title: 'Apporter des mots de passe, ou les emporter',
      summary: 'Importer depuis un autre gestionnaire, ou enregistrer votre propre copie.',
      blocks: [
        'Choisissez **Importer / Exporter** dans le Coffre. Vous pouvez importer un fichier CSV de Chrome, Bitwarden ou 1Password, ou un fichier exporté d’AVIkeep. Il est lu sur votre appareil.',
        'Les fichiers exportés sont en texte clair : qui en ouvre un peut lire tous les mots de passe. Supprimez-le dès que vous n’en avez plus besoin.',
      ],
      action: 'Ouvrir le Coffre',
      keywords: ['importer mots de passe', 'exporter', 'bitwarden', '1password', 'chrome', 'csv'],
    },
    'vault-copy-safely': {
      title: 'Copier les mots de passe et les codes à usage unique en toute sécurité',
      summary: 'Les secrets copiés sont effacés automatiquement de votre presse-papiers.',
      blocks: [
        'Quand vous copiez un mot de passe ou un code depuis le coffre, AVIkeep efface votre presse-papiers 25 secondes plus tard, pour qu’il ne traîne pas là où d’autres applications peuvent le lire.',
        'Pour un élément **Code OTP**, ajoutez le secret en le collant ou avec **Importer une image de code QR** : le coffre affiche alors le code en cours, prêt à être copié.',
      ],
      action: 'Ouvrir le Coffre',
      keywords: ['copier', 'presse-papiers', 'coller', 'otp', 'code totp', 'code à usage unique', 'qr'],
    },
    'confidential-spaces': {
      title: 'Espaces confidentiels pour salaires, contrats et dossiers du personnel',
      summary: 'Des dossiers que seules les personnes que vous nommez peuvent ouvrir. Les administrateurs ne le peuvent pas.',
      blocks: [
        [
          'Ouvrez le **Coffre**, déverrouillez-le et choisissez **Espaces confidentiels**.',
          'Choisissez **Nouvel espace confidentiel** et donnez-lui un nom. Seuls les membres peuvent lire ce nom.',
          'Téléversez-y des fichiers et ajoutez les personnes qui peuvent les voir.',
        ],
        'Fichiers, noms et dossiers sont chiffrés dans le navigateur. Le serveur et ses administrateurs voient seulement qu’un espace existe, sa taille et ses membres. L’espace a sa propre corbeille, ses versions et un historique de qui a ouvert quoi.',
        'Si tous les membres perdent leur accès, personne ne peut récupérer le contenu de l’espace. Nommez au moins deux gestionnaires.',
        'Quelque chose de confidentiel se trouve déjà dans vos fichiers ? Téléchargez-le, téléversez-le dans l’espace, puis supprimez l’original définitivement. Les copies dans les sauvegardes du serveur ne disparaissent qu’à l’expiration de celles-ci.',
      ],
      action: 'Ouvrir le Coffre',
      keywords: ['salaires', 'paie', 'rh', 'contrats', 'confidentiel', 'fichiers secrets', 'finances', 'personnel'],
    },
    'confidential-space-members': {
      title: 'Donner accès à un espace confidentiel',
      summary: 'Ajouter des membres, vérifier que ce sont bien eux, et leur retirer l’accès.',
      blocks: [
        [
          'Ouvrez l’espace, choisissez **Membres**, puis **Ajouter une personne**.',
          'Choisissez la personne. Elle doit avoir ouvert son propre Coffre une fois.',
          'Comparez le numéro de sécurité avec elle, en personne ou par téléphone. Si vous voyez le même tous les deux, personne n’est entre vous.',
          'Choisissez ce qu’elle peut faire : **Peut consulter**, **Peut modifier** ou **Peut gérer**.',
        ],
        'Les nouveaux membres peuvent ouvrir tout ce qui est dans l’espace, y compris les versions précédentes. Si vous retirez quelqu’un, il perd aussitôt l’accès et l’espace reçoit une nouvelle clé. Ce qu’il a ouvert ou téléchargé avant peut encore être chez lui.',
        'Le numéro d’une personne que vous connaissez a changé ? Elle a peut-être tout recommencé après un mot de passe perdu, ou quelqu’un essaie de lire. Demandez-lui avant d’accepter.',
      ],
      action: 'Ouvrir le Coffre',
      keywords: ['membre', 'ajouter', 'retirer', 'numéro de sécurité', 'vérifier', 'gestionnaire', 'accès'],
    },
    'vault-warnings': {
      title: 'Un avertissement dans le Coffre ou un espace confidentiel',
      summary: 'AVIkeep vérifie que personne n’a rien modifié à votre insu. Voici ce que veulent dire les messages.',
      blocks: [
        [
          '**Votre coffre a été modifié en dehors d’AVIkeep**, ou **Le contenu de cet espace ne correspond pas à sa signature** : quelque chose a été modifié, retiré ou remis sans qu’un de vos appareils, ou celui d’un membre, l’ait signé.',
          '**Votre coffre a été ramené à une ancienne version**, ou **Cet espace est plus ancien que lors de votre dernière visite** : le serveur garde un état plus ancien que celui que vous avez déjà vu.',
        ],
        'Votre serveur vient d’être restauré depuis une sauvegarde ? Demandez à l’administrateur. C’est alors la raison habituelle, et vous pouvez accepter l’état après l’avoir parcouru. Ce qui a été ajouté depuis cette sauvegarde manque.',
        'Personne n’a rien restauré ? N’acceptez pas. Ne vous fiez pas aux éléments cités dans le message, et prévenez votre administrateur.',
      ],
      action: 'Ouvrir le Coffre',
      keywords: ['avertissement', 'altération', 'modifié', 'ancienne version', 'signature', 'intégrité', 'restauré'],
    },
    // ── Espace de travail ──
    'workspace-create': {
      title: 'Écrire des documents, feuilles de calcul et présentations',
      summary: 'Privés par défaut : vous seul pouvez les lire tant que vous ne partagez pas.',
      blocks: [
        [
          'Ouvrez l’**Espace** et choisissez **Document vierge**, **Feuille de calcul vierge** ou **Présentation vierge**, ou un modèle.',
          'Donnez un nom et commencez à écrire. L’enregistrement se fait tout seul.',
        ],
        'Les versions précédentes sont conservées, et vous pouvez revenir à l’une d’elles. Dans les présentations, **Présenter** affiche les diapositives en plein écran, et vous pouvez les télécharger en fichier PowerPoint.',
        'L’Espace de travail n’a pas de corbeille : un document supprimé disparaît pour de bon, avec toutes ses versions.',
      ],
      action: 'Ouvrir l’Espace de travail',
      keywords: ['document', 'feuille de calcul', 'présentation', 'diapositives', 'écrire', 'créer', 'modèle', 'powerpoint'],
    },
    'workspace-share': {
      title: 'Partager un document privé',
      summary: 'La personne reçoit sa propre clé, créée dans votre navigateur.',
      blocks: [
        [
          'Ouvrez le menu du document et choisissez **Partager**.',
          'Saisissez le nom ou l’adresse d’un collègue, et choisissez **Peut consulter** ou **Peut modifier**.',
          'La première fois, comparez le numéro de sécurité avec cette personne, par téléphone ou en personne. Si vous voyez le même tous les deux, personne n’est entre vous.',
        ],
        'La personne trouve le document sous **Partagés**. Il reste chiffré de bout en bout : le serveur ne peut toujours pas le lire.',
      ],
      action: 'Ouvrir l’Espace de travail',
      keywords: ['partager un document', 'collaborer', 'éditeur', 'lecteur', 'numéro de sécurité'],
    },
    'workspace-remove-access': {
      title: 'Retirer l’accès de quelqu’un à un document',
      summary: 'Choisissez entre retirer l’accès et changer aussi la clé.',
      blocks: [
        'Dans **Partager**, retirez la personne et choisissez l’une des deux options :',
        [
          '**Retirer et changer la clé** : la personne ne peut plus lire ce document ni aucune modification future. Toutes les personnes encore sur la liste reçoivent automatiquement la nouvelle clé.',
          '**Retirer l’accès seulement** : plus rapide, mais la personne garde la clé de ce que contient le document actuellement.',
        ],
        'Si la personne a pu garder une copie qui vous inquiète, utilisez **Retirer et changer la clé**.',
      ],
      action: 'Ouvrir l’Espace de travail',
      keywords: ['retirer l’accès', 'ne plus partager', 'révoquer', 'rotation de clé', 'arrêter de partager un document'],
    },
    'workspace-invitations': {
      title: 'Partager avec quelqu’un qui n’est pas encore prêt',
      summary: 'Un lien d’invitation fonctionne pour une personne, une seule fois, pendant 7 jours.',
      blocks: [
        'Une personne qui n’a jamais ouvert l’Espace de travail, ou qui n’a pas encore de compte, n’a pas de clé avec laquelle partager. La fenêtre de partage propose alors **Créer un lien d’invitation**.',
        [
          'Copiez le lien tout de suite : il n’est affiché que cette fois. Il contient la clé du document, envoyez-le donc seulement à la personne concernée.',
          'Il ne fonctionne qu’avec un compte pour cette adresse e-mail précise. Les comptes sont créés par l’administrateur.',
          '**Annuler l’invitation**, dans la même fenêtre, le rend inutilisable.',
        ],
      ],
      action: 'Ouvrir l’Espace de travail',
      keywords: ['inviter', 'invitation', 'lien', 'externe', 'nouveau collègue', 'sans compte', 'invitation expirée'],
    },
    'workspace-import-office': {
      title: 'Ouvrir des fichiers Word, Excel et PowerPoint',
      summary: 'Choisissez l’éditeur privé ou une copie exacte dans l’éditeur Office.',
      blocks: [
        'Dans l’Espace de travail, choisissez **Importer** et sélectionnez un fichier Word, Excel, PowerPoint, texte, Markdown ou CSV. Pour les fichiers Office, vous choisissez le mode d’édition :',
        [
          '**Éditeur privé** (recommandé) : chiffré de bout en bout. Le fichier est lu dans votre navigateur et seules des données chiffrées atteignent le serveur. La mise en page, les images, les formes, les tableaux et les notes sont conservés ; les animations, les graphiques, les vidéos et les macros ne le sont pas.',
          '**Éditeur Office, copie exacte** : votre fichier d’origine s’ouvre exactement comme dans Office, mais le serveur peut lire ce document. Vous pourrez le remettre en chiffrement de bout en bout plus tard.',
        ],
        'Les anciens formats (.doc, .xls, .ppt) ne peuvent pas être importés : enregistrez-les d’abord en .docx, .xlsx ou .pptx.',
      ],
      action: 'Ouvrir l’Espace de travail',
      keywords: ['importer', 'docx', 'xlsx', 'pptx', 'word', 'excel', 'powerpoint', 'office', 'onlyoffice', 'convertir'],
    },
    'workspace-conflicts': {
      title: '« Quelqu’un a enregistré avant vous »',
      summary: 'Que faire quand deux personnes modifient un document en même temps.',
      blocks: [
        'Vos modifications sont toujours là : rien n’a été perdu. Choisissez **Garder mes modifications** pour faire de votre version la version actuelle, ou **Charger leur version**. Dans les deux cas, l’autre version est conservée dans l’historique du document.',
      ],
      action: 'Ouvrir l’Espace de travail',
      keywords: ['conflit', 'quelqu’un a enregistré avant vous', 'écraser', 'modifications perdues', 'version'],
    },
    // ── Sauvegarde ──
    'backup-create-plan': {
      title: 'Sauvegarder un dossier de votre ordinateur',
      summary: 'Des sauvegardes chiffrées et versionnées, qui s’exécutent selon un calendrier.',
      blocks: [
        [
          'Ouvrez **Sauvegarde** dans la barre latérale et choisissez **Créer un plan de sauvegarde**.',
          'Choisissez le dossier à sauvegarder.',
          'Choisissez quand il s’exécute : manuellement, toutes les heures, chaque jour ou chaque semaine.',
        ],
        'Chaque version est chiffrée sur votre appareil avant d’être téléversée. Après chaque exécution, un échantillon de fichiers est restauré à titre de test et vérifié : vous savez ainsi que la sauvegarde fonctionne avant d’en avoir besoin.',
        'Les sauvegardes planifiées nécessitent Chrome, Edge ou Opera sur un ordinateur, avec AVIkeep ouvert dans un onglet. Dans les autres navigateurs, une sauvegarde ne s’exécute que lorsque vous la lancez et choisissez le dossier.',
      ],
      action: 'Ouvrir Sauvegarde',
      keywords: ['sauvegarde', 'sauvegarder', 'planification', 'sauvegarde de dossier', 'sauvegarde automatique', 'synchronisation', 'backup'],
    },
    'backup-restore': {
      title: 'Restaurer des fichiers depuis une sauvegarde',
      summary: 'Récupérez un fichier, un dossier entier ou une version plus ancienne.',
      blocks: [
        'Ouvrez le plan, choisissez une version et restaurez-la **Dans un dossier de cet appareil**, **En fichier ZIP**, ou fichier par fichier. Un nouveau dossier est toujours créé : une restauration n’écrase donc jamais vos fichiers actuels.',
        'Depuis un autre ordinateur, vous pouvez parcourir et restaurer les versions d’un plan. Pour y déplacer le plan, choisissez **Sauvegarder plutôt un dossier de cet appareil** : il cesse alors de s’exécuter sur le premier ordinateur.',
      ],
      action: 'Ouvrir Sauvegarde',
      keywords: ['restaurer', 'restauration', 'récupérer des fichiers', 'version précédente', 'ancienne version', 'zip', 'autre ordinateur'],
    },
    'backup-protection': {
      title: 'Protection anti-rançongiciel, verrous et versions',
      summary: 'Comment Sauvegarde garde une bonne copie même quand quelque chose tourne mal.',
      blocks: [
        [
          '**Protection anti-rançongiciel** : si des fichiers semblent soudain chiffrés ou disparaissent, l’exécution s’arrête avant que quoi que ce soit ne soit enregistré, et votre dernière bonne sauvegarde est épinglée. Si ces modifications venaient de vous, choisissez **Ces modifications viennent de moi : les enregistrer**.',
          '**Verrou de sauvegarde** : chaque nouvelle version peut être verrouillée pour une durée donnée. Personne ne peut la supprimer pendant ce temps, même avec votre mot de passe. Les versions verrouillées continuent d’occuper du stockage jusqu’à la fin du verrou.',
          '**Versions à conserver** : les anciennes versions sont espacées avec le temps ; les plus récentes et les versions verrouillées sont toujours conservées.',
        ],
      ],
      action: 'Ouvrir Sauvegarde',
      keywords: ['rançongiciel', 'ransomware', 'protection', 'verrou', 'conservation', 'versions à conserver', 'immuable'],
    },
    // ── IA AVIkeep ──
    'ai-getting-started': {
      title: 'Travailler avec l’assistant',
      summary: 'Posez des questions, ou laissez-le travailler sur vos fichiers et documents.',
      blocks: [
        [
          'Ouvrez l’**IA**, choisissez un modèle et écrivez ce qu’il vous faut.',
          'Pour des questions, utilisez **Chat**. Avec **Agent**, il peut aussi chercher, trier, écrire et modifier dans vos fichiers et documents.',
          'Il demande avant de voir vos fichiers ou documents, et montre chaque modification avant que vous l’approuviez. Beaucoup peuvent être annulées ensuite.',
        ],
        '**XWork** est un second agent, pour les travaux plus importants sur des documents. Il fait aussitôt les petites modifications, chacune avec **Annuler**, et demande avant tout ce qui est plus important.',
        'Un assistant peut se tromper. Vérifiez ce qui compte.',
        'La liste des modèles est vide ? Aucun n’est alors configuré sur ce serveur, ou votre entreprise n’autorise pas l’IA d’autres sociétés. Demandez à votre administrateur.',
      ],
      action: 'Ouvrir AVIkeep AI',
      keywords: ['ia', 'assistant', 'agent', 'xwork', 'chat', 'modèle', 'claude', 'gpt', 'gemini', 'ollama'],
    },
    'ai-privacy': {
      title: 'Ce que voit l’assistant, et où cela va',
      summary: 'C’est vous qui décidez ce qu’un modèle peut lire.',
      blocks: [
        [
          'Un modèle qui tourne sur ce serveur garde tout sur ce serveur. Son nom l’indique.',
          'Un modèle d’une autre société, comme Claude, GPT ou Gemini, reçoit vos messages et ce que vous partagez dans la conversation. Cela ne marche que si votre entreprise l’autorise ; sur un nouveau serveur, c’est désactivé.',
          'Avant que vos fichiers ou documents soient lus, on vous le demande, dans chaque conversation.',
          'Il ne voit jamais votre Coffre ni un espace confidentiel.',
        ],
        'Les conversations enregistrées sont chiffrées de bout en bout. En supprimer une l’efface pour de bon.',
      ],
      action: 'Ouvrir AVIkeep AI',
      keywords: ['confidentialité ia', 'données', 'tiers', 'anthropic', 'openai', 'google', 'modèle local'],
    },
    // ── administration ──
    'admin-people': {
      title: 'Ajouter des personnes, et ce qui se passe quand elles partent',
      summary: 'Les comptes sont créés ici. Personne ne peut s’inscrire tout seul.',
      blocks: [
        [
          'Ouvrez **Administration → Personnes** et choisissez **Ajouter une personne**.',
          'Saisissez le nom, l’adresse e-mail et le rôle, et combien la personne peut stocker.',
          'Donnez-lui le premier mot de passe en personne ou par téléphone. Il est affiché une fois et valable 7 jours. À sa première connexion, elle choisit le sien.',
        ],
        'Les rôles :',
        [
          '**Membre** : ses propres éléments et ce qui est partagé avec lui.',
          '**Auditeur** : voit aussi les personnes, les règles, les alertes et le journal d’audit, mais ne modifie rien.',
          '**Administrateur** : gère aussi les membres, les groupes, les dossiers d’équipe, les liens et les règles.',
          '**Propriétaire** : tout, y compris les sauvegardes, les réglages du serveur et les autres administrateurs. Ayez-en deux.',
        ],
        'Quelqu’un s’en va ? **Suspendre le compte** le déconnecte et garde tout. **Supprimer le compte** demande si ses fichiers restent comme dossier d’équipe. Son Coffre, ses documents privés et ses sauvegardes de dossiers sont supprimés dans tous les cas : laissez-le d’abord sortir ce dont l’entreprise a besoin.',
      ],
      action: 'Ouvrir Personnes',
      keywords: ['ajouter un utilisateur', 'nouveau compte', 'employé', 'rôle', 'auditeur', 'propriétaire', 'suspendre', 'départ'],
    },
    'admin-help-people': {
      title: 'Aider quelqu’un qui ne peut plus entrer',
      summary: 'Ce que vous pouvez faire sur la page d’une personne, et ce que cela lui coûte.',
      blocks: [
        '**Mot de passe oublié.** Avec sa clé de récupération, la personne s’en charge elle-même, avec **Mot de passe oublié ?** sur la page de connexion, et ne perd rien. Sans elle, choisissez **Réinitialiser le mot de passe** : vous lui donnez un nouveau premier mot de passe. Ses fichiers sont toujours là. Son Coffre, ses documents privés, ses conversations avec l’IA et ses sauvegardes de dossiers ne s’ouvrent qu’avec l’ancien mot de passe ou la clé de récupération ; si elle ne retrouve ni l’un ni l’autre, ils sont supprimés.',
        '**Téléphone perdu.** D’abord un code de secours ou une clé d’accès. Si elle n’a ni l’un ni l’autre, choisissez **Réinitialiser les deux facteurs**.',
        '**Ordinateur volé, ou connexion étrange.** Choisissez **Déconnecter partout** et faites-lui choisir un nouveau mot de passe.',
        'Assurez-vous que c’est bien cette personne qui demande, de préférence en personne ou par téléphone. Qui obtient de vous une réinitialisation obtient le compte. La personne est informée de chaque réinitialisation, et c’est dans le journal d’audit.',
      ],
      action: 'Ouvrir Personnes',
      keywords: ['réinitialiser mot de passe', 'réinitialiser 2fa', 'employé bloqué', 'téléphone perdu', 'ordinateur volé'],
    },
    'admin-open-files': {
      title: 'Ouvrir les fichiers de quelqu’un en tant qu’administrateur',
      summary: 'Pour les urgences : avec une raison, pour un temps limité, et c’est consigné.',
      blocks: [
        [
          'Ouvrez la personne sous **Personnes**, ou le dossier d’équipe sous **Dossiers d’équipe**, et choisissez **Ouvrir les fichiers**.',
          'Donnez une raison et dites pour combien de temps, de 5 minutes à 8 heures.',
        ],
        'Vous pouvez regarder et télécharger, mais pas modifier ni supprimer. Tout ce que vous ouvrez figure dans le journal d’audit. L’accès se termine tout seul, quand vous y mettez fin et quand vous vous déconnectez.',
        'S’il s’agit des fichiers personnels de quelqu’un, cette personne en est informée aussitôt, avec votre nom et votre raison. Pour un dossier d’équipe, c’est seulement consigné.',
        'Un propriétaire peut l’interdire pour les fichiers personnels, sous **Règles**. Le Coffre, les espaces confidentiels, les documents privés et les sauvegardes de dossiers ne s’ouvrent jamais ainsi.',
      ],
      action: 'Voir les fichiers ouverts',
      keywords: ['accéder aux fichiers', 'urgence', 'raison', 'enquête', 'collègue malade'],
    },
    'admin-rules': {
      title: 'Des règles pour tout le monde',
      summary: 'Ce que chacun doit respecter sur ce serveur, réuni en un seul endroit.',
      blocks: [
        '**Administration → Règles** décide notamment :',
        [
          'si tout le monde a besoin des deux facteurs, et après combien de temps sans activité on est déconnecté ;',
          'depuis quels réseaux on peut entrer ;',
          'qui peut créer des liens publics, pour combien de temps, et s’il leur faut un mot de passe ;',
          'si l’IA d’autres sociétés peut être utilisée, et si les administrateurs peuvent ouvrir les fichiers personnels ;',
          'combien chacun peut stocker, et combien de temps la corbeille, les anciennes versions et le journal d’audit sont conservés.',
        ],
        'Les liens en attente d’approbation se trouvent sous **Administration → Liens publics**.',
        'Réfléchissez bien avant de limiter les réseaux : à la maison ou en déplacement, plus personne n’entre alors, pas même vous.',
      ],
      action: 'Ouvrir les règles',
      keywords: ['politique', 'réglages', 'réseau', 'adresses ip', 'exiger 2fa', 'approbation', 'quota', 'conservation'],
    },
    'admin-backups-and-log': {
      title: 'Sauvegardes et journal d’audit',
      summary: 'Deux choses à regarder avant d’en avoir besoin.',
      blocks: [
        '**Sauvegardes.** Le serveur se sauvegarde chaque nuit. Les propriétaires trouvent les sauvegardes sous **Administration → Sauvegardes**.',
        [
          'Notez la clé des sauvegardes avec **Afficher la clé**, et gardez-la ailleurs que sur ce serveur. Sans elle, aucune sauvegarde ne s’ouvre.',
          'Gardez les sauvegardes sur un autre disque, ou à un autre endroit. La page vous prévient si elles sont sur le même disque que les fichiers.',
          'La restauration se fait avec une commande sur le serveur. La page l’affiche. Essayez une fois sur un autre ordinateur avant d’en avoir besoin.',
        ],
        '**Journal d’audit.** Il consigne qui s’est connecté et a ouvert, partagé, modifié ou supprimé quoi. Chaque entrée est signée et liée à la précédente, si bien qu’une modification se remarque : **Contrôler maintenant** vérifie le tout. **Exporter** l’enregistre, avec les signatures si vous voulez.',
        'Une sauvegarde contient aussi les Coffres et les espaces confidentiels, mais seulement chiffrés. La clé des sauvegardes ne les ouvre pas.',
      ],
      action: 'Ouvrir les sauvegardes',
      keywords: ['sauvegarde', 'restaurer', 'clé de sauvegarde', 'reprise', 'audit', 'journal', 'exporter', 'conformité'],
    },
    // ── Paramètres ──
    'language-and-region': {
      title: 'Changer la langue, le fuseau horaire et le format de date',
      summary: 'Utilisez AVIkeep dans votre langue, avec les dates et les heures écrites à votre façon.',
      blocks: [
        '**Paramètres → Langue** fait passer AVIkeep d’une langue à l’autre : English, Français, Español, Deutsch, Italiano, Português, Türkçe et Русский.',
        '**Paramètres → Région et heure** règle votre **Fuseau horaire** (automatique, ou celui que vous choisissez), votre **Région**, le **Format de date**, le **Format d’heure** et le **Premier jour de la semaine**. Un aperçu montre le résultat avant l’enregistrement.',
      ],
      action: 'Ouvrir les paramètres de langue',
      keywords: ['langue', 'traduire', 'traduction', 'français', 'anglais', 'espagnol', 'allemand', 'italien', 'portugais', 'turc', 'russe', 'fuseau horaire', 'format de date', '24 heures', 'semaine', 'heure'],
    },
    'appearance': {
      title: 'Changer l’apparence d’AVIkeep',
      summary: 'Mode clair ou sombre, couleur d’accent, taille du texte et animations.',
      blocks: [
        'Ouvrez **Paramètres → Apparence** pour choisir :',
        [
          '**Display Mode** (mode d’affichage) : Light (clair), Dark (sombre), Midnight (noir pur) ou System, qui suit votre appareil.',
          '**Accent Color** (couleur d’accent) pour les boutons, les liens et les sélections, ou un préréglage tout prêt.',
          '**Font Size** (taille du texte) : Small, Default ou Large.',
          '**Border Radius** (arrondi des angles) : de Sharp à Pill.',
          '**Supprimer les animations**, si les mouvements vous gênent ou si votre appareil est lent.',
        ],
      ],
      action: 'Ouvrir Apparence',
      keywords: ['thème', 'mode sombre', 'mode clair', 'couleur', 'taille de police', 'taille du texte', 'animations', 'accessibilité', 'contraste'],
    },
    'notification-settings': {
      title: 'Choisir les messages que vous recevez',
      summary: 'Trois interrupteurs, et quelques messages qui arrivent toujours.',
      blocks: [
        '**Paramètres → Notifications** a un interrupteur pour les connexions depuis un nouvel appareil, pour ce que d’autres partagent avec vous et pour un stockage presque plein.',
        'Les messages sur votre mot de passe, les deux facteurs, vos clés d’accès, votre clé de récupération et votre Coffre arrivent toujours. De même pour un administrateur qui a ouvert vos fichiers. C’est ainsi que vous remarquez ce que vous n’avez pas fait.',
        'Les e-mails n’arrivent que si ce serveur peut en envoyer. Dans l’application, les messages se trouvent sous la cloche.',
      ],
      action: 'Ouvrir les notifications',
      keywords: ['notifications', 'e-mails', 'alertes', 'désabonner', 'silence', 'cloche'],
    },
    // ── Dépannage ──
    'ask-your-administrator': {
      title: 'Demander de l’aide à votre administrateur',
      summary: 'Qui peut vous aider avec ce serveur, et quoi lui envoyer.',
      blocks: [
        'AVIkeep fonctionne sur un serveur privé, sans service d’assistance derrière. La personne qui gère le serveur, en général celle qui vous a donné votre compte, est celle qui peut vous aider.',
        [
          'À la fin d’un article ou d’un dépannage guidé, choisissez **Copier les détails techniques**.',
          'Collez-les dans un message à votre administrateur, et dites ce que vous faisiez et ce qui s’est passé à la place.',
          'Ajoutez une capture d’écran de l’erreur, s’il y en a une.',
        ],
        'Les détails indiquent la version de l’application, votre navigateur et votre appareil. Ils ne contiennent jamais de mot de passe, de clé ni de fichier. Choisissez **Voir ce qui est copié** pour les lire avant.',
        'N’envoyez pas de mots de passe, de clés de récupération, de codes de secours ni d’éléments du coffre. Personne n’en a besoin pour vous aider.',
      ],
      action: 'Ouvrir la page d’état',
      keywords: ['contact', 'assistance', 'support', 'signaler un problème', 'bug', 'administrateur', 'qui gère ce serveur', 'parler à quelqu’un', 'détails techniques'],
    },
    'service-status': {
      title: 'Vérifier qu’AVIkeep fonctionne normalement',
      summary: 'La page d’état affiche des vérifications en direct et l’historique de disponibilité.',
      blocks: [
        'La page **État** du Centre d’aide indique si la base de données, le stockage des fichiers et (lorsqu’il est activé) l’éditeur Office répondent, et à quelle vitesse.',
        [
          'Le serveur se vérifie lui-même toutes les 5 minutes et conserve 90 jours d’historique.',
          'Un jour gris signifie qu’aucune vérification n’a été enregistrée, par exemple pendant que le serveur lui-même était hors ligne ou redémarrait.',
          'Les maintenances prévues et les annonces de l’administrateur s’affichent en haut.',
        ],
      ],
      action: 'Ouvrir la page d’état',
      keywords: ['état', 'statut', 'panne', 'en panne', 'ne fonctionne pas', 'lent', 'disponibilité', 'maintenance', 'incident'],
    },
    'cant-sign-in': {
      title: 'Je n’arrive pas à me connecter',
      summary: 'Mot de passe erroné, code manquant ou porte fermée : que faire dans chaque cas.',
      blocks: [
        [
          '**Adresse e-mail ou mot de passe erroné** : vérifiez les fautes de frappe et le verrouillage des majuscules. Mot de passe oublié ? Utilisez **Mot de passe oublié ?** avec votre clé de récupération.',
          '**Un code que vous n’avez pas** : utilisez un code de secours ou une clé d’accès, ou choisissez **Téléphone et codes de secours perdus ?**.',
          '**Trop de tentatives** : attendez 15 minutes, puis réessayez.',
          '**Premier mot de passe expiré** : il est valable 7 jours. Demandez-en un nouveau à l’administrateur.',
          '**Pas depuis ce réseau, ou compte suspendu** : seul votre administrateur peut y changer quelque chose.',
        ],
      ],
      action: 'Lancer l’aide à la connexion',
      keywords: ['connexion', 'impossible de se connecter', 'bloqué', 'mot de passe erroné', 'suspendu', 'réseau', 'vpn'],
    },
    'upload-failed': {
      title: 'Un fichier ne se téléverse pas',
      summary: 'Ce que dit le message, et ce qui aide.',
      blocks: [
        [
          '**Trop volumineux** : un fichier peut faire jusqu’à 10 Go, sauf si votre entreprise a fixé une autre limite. Divisez-le, ou demandez à votre administrateur.',
          '**Il n’y a plus assez d’espace ici.** : libérez de l’espace, ou demandez-en plus à votre administrateur.',
          '**Le disque du serveur est plein. Prévenez votre administrateur.** : vous n’y pouvez rien vous-même. Vos fichiers sont en sécurité.',
          '**Il s’arrête en chemin** : gardez l’onglet ouvert et vérifiez la connexion. Il reprend tout seul, ou relancez-le : ce qui est déjà arrivé n’est pas envoyé deux fois.',
        ],
      ],
      action: 'Lancer l’aide au téléversement',
      keywords: ['erreur', 'envoi bloqué', 'trop volumineux', 'stockage plein', 'réseau', 'réessayer'],
    },
    'page-didnt-load': {
      title: '« Cette partie d’AVIkeep ne s’est pas chargée »',
      summary: 'En général, une mise à jour est arrivée pendant que votre onglet était ouvert. Rechargez la page.',
      blocks: [
        'Quand AVIkeep est mis à jour alors qu’un onglet est ouvert, cet onglet ne peut plus charger les parties qu’il n’a pas encore utilisées. Il se recharge une fois de lui-même ; si le message reste affiché, choisissez **Recharger la page**.',
        'Le même message apparaît quand la connexion est coupée. Reconnectez-vous, puis rechargez. Vos données ne sont pas touchées : une erreur à l’écran ne modifie rien de ce qui est stocké dans votre compte.',
        'Si cela se reproduit, ouvrez **Détails techniques** sur l’écran d’erreur, copiez-les et envoyez-les à votre administrateur.',
      ],
      action: 'Ouvrir la page d’état',
      keywords: ['page d’erreur', 'une erreur s’est produite', 'page blanche', 'ne s’est pas chargé', 'recharger', 'plantage', 'écran blanc', 'mise à jour'],
    },
    'vault-locked-screen': {
      title: 'Pourquoi AVIkeep redemande votre mot de passe ou votre PIN',
      summary: 'C’est le verrou devant ce que vous seul pouvez lire.',
      blocks: [
        '**Saisissez votre mot de passe** : ce navigateur n’a pas encore la clé de vos éléments chiffrés, par exemple après deux semaines, dans un nouveau navigateur, ou après une connexion avec une clé d’accès qui ne peut pas les ouvrir. Votre mot de passe les ouvre ici. Rien n’est perdu.',
        '**Le Coffre demande son PIN** à chaque fois qu’il s’est verrouillé : après un moment sans activité, après une déconnexion, et dans chaque nouvel onglet.',
        'Une clé d’accès marquée **Sans mot de passe** vous connecte et ouvre tout d’un coup, sauf le Coffre.',
      ],
      action: 'Ouvrir le Coffre',
      keywords: ['déverrouiller', 'verrouillé', 'redemande le mot de passe', 'pin', 'clé manquante', 'nouveau navigateur'],
    },
    'email-code-not-arriving': {
      title: 'Le code par e-mail n’est pas arrivé',
      summary: 'Regardez dans les spams, patientez un instant, puis demandez un nouveau code.',
      blocks: [
        [
          'Regardez dans votre dossier de spam ou courrier indésirable, et dans les autres onglets de votre messagerie.',
          'Patientez une minute : certains fournisseurs livrent avec du retard.',
          'Choisissez **Renvoyer le code**. Seul le code le plus récent fonctionne, pendant 10 minutes.',
          'L’adresse est-elle correcte ? Sinon, choisissez **Annuler le changement** et saisissez la bonne. Votre ancienne adresse fonctionne tant que la nouvelle n’est pas confirmée.',
          'Toujours rien ? Demandez à votre administrateur. Si le serveur ne peut pas envoyer d’e-mails, le code se trouve dans son journal.',
        ],
      ],
      keywords: ['pas d’e-mail', 'code non reçu', 'e-mail de vérification', 'spam', 'renvoyer'],
    },
  },
  guides: {
    'sign-in': {
      title: 'Je n’arrive pas à me connecter',
      summary: 'Trouvez pourquoi, et retrouvez l’accès à votre compte.',
      nodes: {
        what: {
          question: 'Que se passe-t-il quand vous essayez de vous connecter ?',
          options: [
            'L’adresse e-mail ou le mot de passe serait erroné',
            'On me demande un code que je n’ai pas',
            'Il y aurait eu trop de tentatives',
            'Un message parle du réseau, d’un compte suspendu ou d’un mot de passe expiré',
            'Je suis connecté, mais je lis « Saisissez votre mot de passe »',
          ],
        },
        password: {
          question: 'Êtes-vous sûr de l’adresse e-mail et du mot de passe ?',
          hint: 'Vérifiez les fautes de frappe, le verrouillage des majuscules et la disposition du clavier.',
          options: [
            'Oui, j’ai oublié mon mot de passe',
            'C’était une faute de frappe, ça marche',
          ],
        },
        recoveryKey: {
          question: 'Avez-vous votre clé de récupération ?',
          hint: 'Vous l’avez enregistrée à votre première connexion : sur papier, dans un fichier ou dans un autre gestionnaire de mots de passe.',
          options: [
            'Oui',
            'Non',
          ],
        },
        recover: {
          title: 'Choisir un nouveau mot de passe avec votre clé de récupération',
          body: [
            'Sur la page de connexion, choisissez **Mot de passe oublié ?**, puis saisissez votre adresse e-mail, votre clé de récupération et un nouveau mot de passe.',
            'Rien n’est perdu. Tous vos appareils sont déconnectés, et votre clé de récupération continue de fonctionner.',
          ],
        },
        noKey: {
          question: 'Y a-t-il un autre moyen d’entrer ?',
          options: [
            'Une clé d’accès',
            'Je suis encore connecté sur un autre appareil',
            'Ni l’un ni l’autre',
          ],
        },
        passkeyIn: {
          title: 'Connectez-vous avec la clé d’accès',
          body: [
            'Si elle est marquée **Sans mot de passe**, elle ouvre tout. Créez aussitôt une nouvelle clé de récupération dans **Paramètres → Sécurité et authentification**, et utilisez-la pour choisir un nouveau mot de passe.',
            'Si AVIkeep demande quand même votre mot de passe, cette clé d’accès ne peut pas ouvrir vos éléments chiffrés. Vos fichiers sont malgré tout accessibles.',
          ],
        },
        otherDevice: {
          title: 'Mettez-y d’abord vos affaires à l’abri',
          body: [
            'Ne vous déconnectez pas sur cet appareil. Exportez votre Coffre avec **Importer / Exporter**, et téléchargez les documents privés dont vous avez besoin.',
            'Demandez ensuite à votre administrateur de réinitialiser votre mot de passe. Vos fichiers et dossiers d’équipe restent. Ce qui était chiffré de bout en bout repart de zéro, et vous importez de nouveau vos mots de passe.',
          ],
        },
        lost: {
          title: 'Demandez à votre administrateur de réinitialiser votre mot de passe',
          body: [
            'Vos fichiers et vos dossiers d’équipe restent inchangés.',
            'Votre Coffre, vos documents privés, vos conversations avec l’IA et vos sauvegardes de dossiers ne s’ouvrent pas sans votre ancien mot de passe ou votre clé de récupération, pas même par l’administrateur. Cherchez-les donc encore une fois. Si vous en retrouvez un, saisissez-le à la prochaine connexion, et tout est de nouveau là.',
          ],
        },
        totp: {
          question: 'Avez-vous encore l’un de ces éléments ?',
          options: [
            'Mon application d’authentification, mais ses codes sont refusés',
            'Un code de secours',
            'Une clé d’accès',
            'Aucun',
          ],
        },
        clock: {
          title: 'Réglez l’horloge de votre téléphone',
          body: [
            'Les codes dépendent de l’heure. Réglez la date et l’heure de votre téléphone sur automatique, puis saisissez le code le plus récent de l’entrée AVIkeep.',
            'Chaque code ne sert qu’une fois. Si vous venez d’en utiliser un, attendez le suivant.',
          ],
        },
        useBackup: {
          title: 'Connectez-vous avec un code de secours',
          body: [
            'Saisissez-le là où la page de connexion demande le code. Chacun sert une fois.',
            'Ouvrez ensuite **Paramètres → Sécurité et authentification**, choisissez **Utiliser une autre application d’authentification** et configurez votre nouveau téléphone.',
          ],
        },
        usePasskey: {
          title: 'Connectez-vous avec la clé d’accès',
          body: [
            'Choisissez **Se connecter avec une clé d’accès** sur la page de connexion. Aucun code n’est nécessaire.',
          ],
        },
        noFactor: {
          title: 'Utilisez votre clé de récupération',
          body: [
            'Choisissez **Téléphone et codes de secours perdus ?** là où le code est demandé. Votre mot de passe et votre clé de récupération ensemble désactivent les deux facteurs, pour que vous puissiez les configurer de nouveau.',
            'Pas de clé de récupération non plus ? Demandez à votre administrateur de réinitialiser les deux facteurs.',
          ],
        },
        locked: {
          title: 'Attendez 15 minutes',
          body: [
            'Après 10 essais erronés, la connexion est fermée pendant 15 minutes. Ensuite, elle marche de nouveau toute seule.',
            'Si ces essais ne venaient pas de vous, quelqu’un devine. Changez votre mot de passe une fois connecté, et activez l’authentification à deux facteurs.',
          ],
        },
        rules: {
          title: 'Demandez à votre administrateur',
          body: [
            'Votre entreprise décide depuis quels réseaux on peut entrer, et qui a un compte. Connectez-vous à son réseau ou à son VPN, ou demandez à votre administrateur.',
            'Un premier mot de passe est valable 7 jours. Si le vôtre a expiré, on vous en donne un nouveau.',
          ],
        },
        unlock: {
          title: 'Saisissez votre mot de passe une fois',
          body: [
            'Ce navigateur n’a pas encore la clé de vos éléments chiffrés. Votre mot de passe les ouvre, et rien n’est perdu.',
          ],
        },
        solved: {
          title: 'Parfait',
          body: [
            'Avec une clé d’accès, vous n’aurez plus de mot de passe à saisir la prochaine fois.',
          ],
          action: 'Ouvrir la sécurité',
        },
      },
    },
    'two-factor': {
      title: 'Problèmes d’authentification à deux facteurs',
      summary: 'Codes refusés, nouveau téléphone, ou codes de secours presque épuisés.',
      nodes: {
        what: {
          question: 'Quel est le problème ?',
          options: [
            'Les codes de mon application d’authentification sont refusés',
            'Je change de téléphone',
            'J’ai perdu mon téléphone',
            'J’ai utilisé la plupart de mes codes de secours',
          ],
        },
        clock: {
          title: 'Corrigez l’horloge de votre téléphone',
          body: [
            'Les codes dépendent de l’heure. Réglez la date et l’heure de votre téléphone en automatique et essayez le code le plus récent.',
            'Vérifiez que vous lisez bien l’entrée AVIkeep dans votre application d’authentification.',
          ],
        },
        newPhone: {
          title: 'Transférez l’authentification à deux facteurs tant que vous avez l’ancien téléphone',
          body: [
            'Ouvrez **Paramètres → Sécurité et authentification** et choisissez **Utiliser une autre application d’authentification**. Confirmez avec votre mot de passe et un code de l’ancien téléphone, puis scannez le code QR avec le nouveau.',
            'Conservez les nouveaux codes de secours : les anciens cessent de fonctionner.',
          ],
          action: 'Ouvrir Sécurité et authentification',
        },
        lost: {
          question: 'Pouvez-vous encore vous connecter avec un code de secours ou une clé d’accès ?',
          options: [
            'Oui',
            'Non',
          ],
        },
        secure: {
          title: 'Configurez votre nouveau téléphone',
          body: [
            'Juste après la connexion, ouvrez **Paramètres → Sécurité et authentification**, choisissez **Utiliser une autre application d’authentification** et scannez le code QR avec votre nouveau téléphone.',
            'Les codes du téléphone perdu cessent de fonctionner. Conservez les nouveaux codes de secours : les anciens cessent aussi de fonctionner.',
            'Pensez à ajouter une clé d’accès au même endroit : c’est un autre moyen de vous connecter, sans l’application d’authentification.',
          ],
          action: 'Ouvrir Sécurité et authentification',
        },
        stuck: {
          title: 'Utilisez votre clé de récupération',
          body: [
            'Là où la page de connexion demande le code, choisissez **Téléphone et codes de secours perdus ?** Votre mot de passe et votre clé de récupération, ensemble, désactivent l’authentification à deux facteurs : vous pouvez alors vous connecter et la configurer de nouveau.',
            'Pas de clé de récupération non plus ? Demandez à l’administrateur de ce serveur de réinitialiser l’authentification à deux facteurs pour vous.',
          ],
        },
        codes: {
          title: 'Obtenez une nouvelle série de codes de secours',
          body: [
            'Ouvrez **Paramètres → Sécurité et authentification → Codes de secours** et choisissez **Régénérer les codes de secours**. Vous confirmez avec votre mot de passe et un code de votre application d’authentification.',
            'Les anciens codes cessent de fonctionner dès que les nouveaux sont créés.',
          ],
          action: 'Ouvrir Sécurité et authentification',
        },
      },
    },
    'upload': {
      title: 'Problèmes de téléversement',
      summary: 'Régler le cas d’un fichier qui ne se téléverse pas.',
      nodes: {
        what: {
          question: 'Que dit le message ?',
          options: [
            'Le fichier est trop volumineux',
            'Il n’y a plus assez d’espace ici',
            'Le disque du serveur est plein. Prévenez votre administrateur',
            'Il échoue, ou s’arrête en chemin',
          ],
        },
        tooLarge: {
          title: 'Le fichier dépasse la taille maximale',
          body: [
            'Un fichier peut faire jusqu’à 10 Go, sauf si votre entreprise a fixé une autre limite.',
            'Divisez une très grosse archive en plusieurs parties, ou demandez à votre administrateur.',
          ],
        },
        quota: {
          title: 'Libérez de l’espace, puis réessayez',
          body: [
            'Videz la **Corbeille** : ce qui s’y trouve compte encore, tout comme les versions précédentes des fichiers.',
            '**Lens → Nettoyage** trouve les doublons, les gros fichiers et les anciens fichiers.',
          ],
          action: 'Ouvrir Space Lens',
        },
        diskFull: {
          title: 'Prévenez votre administrateur',
          body: [
            'Le serveur n’a plus de place pour personne. Vos fichiers sont en sécurité.',
            'Dès qu’il y a de nouveau de la place, relancez le téléversement.',
          ],
        },
        network: {
          question: 'Est-ce que cela échoue à chaque fois, avec n’importe quel fichier ?',
          options: [
            'Seulement parfois, ou avec un gros fichier',
            'À chaque fois, même avec de petits fichiers',
          ],
        },
        retry: {
          title: 'Réessayez avec une connexion stable',
          body: [
            'Gardez l’onglet ouvert jusqu’au bout, et ne laissez pas l’ordinateur se mettre en veille.',
            'Choisissez ensuite de nouveau le même fichier, si possible sans VPN ni proxy. Un gros fichier reprend là où il s’est arrêté.',
          ],
        },
        always: {
          title: 'Le serveur a peut-être un problème',
          body: [
            'Regardez d’abord la page d’état. Si tout y est vert, envoyez les détails techniques ci-dessous à votre administrateur.',
          ],
          action: 'Ouvrir la page d’état',
        },
      },
    },
    'share-link': {
      title: 'Un lien public ne fonctionne pas',
      summary: 'Pour la personne qui a créé le lien, et pour celle qui l’a reçu.',
      nodes: {
        who: {
          question: 'Que se passe-t-il ?',
          options: [
            'Quelqu’un n’arrive pas à ouvrir un lien que j’ai envoyé',
            'Je n’arrive pas à ouvrir un lien que j’ai reçu',
            'Je n’arrive pas à créer un lien',
          ],
        },
        state: {
          question: 'Que lit-on à côté du lien ?',
          hint: 'Vous trouvez vos liens dans Fichiers, sous Partagés → Liens publics.',
          options: [
            'Actif',
            'Expiré',
            'Épuisé',
            'En attente d’approbation',
            'Autre chose, ou il n’y est pas',
          ],
        },
        address: {
          title: 'Renvoyez l’adresse',
          body: [
            'Choisissez **Copier le lien** et renvoyez-la, de préférence dans un simple message. Certaines applications coupent les longues adresses ou suppriment ce qui suit le #, et le lien ne s’ouvre plus.',
            'La page demande un mot de passe ? Envoyez-le aussi, autrement que le lien.',
          ],
        },
        renew: {
          title: 'Donnez-lui plus de temps, ou plus de téléchargements',
          body: [
            'Choisissez **Modifier les réglages du lien** et fixez une date de fin plus lointaine ou un nombre de téléchargements plus élevé. L’adresse reste la même.',
          ],
          action: 'Ouvrir les liens partagés',
        },
        pending: {
          title: 'Un administrateur doit l’approuver',
          body: [
            'Votre entreprise veut voir les liens publics avant qu’ils s’ouvrent. Vous êtes prévenu dès que c’est décidé.',
          ],
        },
        closed: {
          title: 'Faites ce que dit la liste',
          body: [
            'Elle dit pourquoi un lien est fermé : par exemple, il lui faut un mot de passe, ou son fichier est dans la corbeille. Mettez le mot de passe, ou remettez le fichier en place.',
            'Un lien retiré ne peut pas être rétabli. Créez-en un nouveau.',
          ],
        },
        received: {
          title: 'Demandez à la personne qui l’a envoyé',
          body: [
            'Copiez encore une fois l’adresse entière, jusqu’au dernier caractère. Souvent, il en manque une partie.',
            'Si la page dit que le lien a expiré ou est épuisé, seule la personne qui l’a créé peut y changer quelque chose.',
          ],
        },
        create: {
          title: 'Votre entreprise décide des liens publics',
          body: [
            'Elle peut les désactiver, demander l’accord d’un administrateur, ou exiger un mot de passe et une date de fin. La fenêtre de partage dit ce qui vaut pour vous.',
            'Dans un dossier d’équipe, seules les personnes avec le rôle **Peut gérer** peuvent créer des liens.',
          ],
        },
      },
    },
    'vault-access': {
      title: 'Le Coffre ne s’ouvre pas',
      summary: 'Un PIN oublié, trop d’essais erronés, ou des éléments introuvables.',
      nodes: {
        what: {
          question: 'Quel est le problème ?',
          options: [
            'J’ai oublié mon PIN',
            'Trop de PIN erronés, ou le PIN est désactivé',
            'Il demande un code de mon application d’authentification, et je ne l’ai pas',
            'Il s’ouvre, mais des éléments manquent',
          ],
        },
        pin: {
          title: 'Réinitialisez le PIN',
          body: [
            'Choisissez **PIN oublié ?** et confirmez avec le mot de passe de votre compte, et avec un code de votre application d’authentification si vous utilisez les deux facteurs.',
            'Vous choisissez ensuite un nouveau PIN. Vos éléments restent comme ils sont, et le Coffre se verrouille sur vos autres appareils.',
          ],
          action: 'Ouvrir le Coffre',
        },
        cooldown: {
          title: 'Attendez, ou réinitialisez le PIN',
          body: [
            'À partir du 5e PIN erroné, il faut attendre : 1 minute d’abord, puis deux fois plus longtemps à chaque fois. Le message dit quand vous pouvez réessayer.',
            'Après le 10e, le PIN ne fonctionne plus. Choisissez **Réinitialiser avec mon mot de passe** pour en définir un nouveau. Si ces essais ne venaient pas de vous, changez aussi le mot de passe de votre compte.',
          ],
        },
        code: {
          title: 'Configurez de nouveau votre application d’authentification',
          body: [
            'Le Coffre n’accepte pas de codes de secours. Utilisez-en un pour vous connecter, puis configurez votre nouveau téléphone dans **Paramètres → Sécurité et authentification**. Ses codes ouvrent ensuite le Coffre.',
          ],
          action: 'Ouvrir la sécurité',
        },
        missing: {
          title: 'Regardez dans tous les dossiers',
          body: [
            'Choisissez **Tous les dossiers**, videz le champ de recherche et effacez les filtres.',
            'Les éléments supprimés ne peuvent pas être rétablis. Si vous avez exporté votre Coffre auparavant, vous pouvez importer ce fichier.',
            'Le Coffre lui-même signale-t-il que quelque chose manque ou a été modifié ? Alors ne l’acceptez pas avant de savoir pourquoi.',
          ],
        },
      },
    },
  },
}

export default fr
