// ─── Help Center in Spanish ───────────────────────────────────────────────────
// Text only, laid over the English articles and guides (see ../locale.ts): one
// entry per English article and guide, block by block and node by node, with
// the same numbers, limits and steps. Labels in **bold** are what this
// language's UI shows; screens that are still English-only keep the English
// label. `npm test` (tests/help-translations.test.ts) checks the shape.

import type { HelpTranslation } from '../locale'

const es: HelpTranslation = {
  articles: {
    // ── Primeros pasos ──
    'tour-of-avikeep': {
      title: 'Un recorrido rápido por AVIkeep',
      summary: 'Para qué sirve cada parte de AVIkeep y dónde está.',
      blocks: [
        'AVIkeep funciona en el servidor de tu propia empresa. Sus partes están en la barra de la izquierda, o en la parte inferior de la pantalla en un teléfono.',
        [
          '**Archivos**: tus propios archivos, tus carpetas de equipo y lo que otros comparten contigo.',
          '**Espacio**: documentos, hojas de cálculo y presentaciones privados, cifrados de extremo a extremo.',
          '**Bóveda**: tus contraseñas, notas y códigos de un solo uso, y los espacios confidenciales de los que eres miembro.',
          '**Lens**: qué ocupa tu almacenamiento y qué se puede quitar.',
          '**IA**: un asistente que puede trabajar con tus archivos y documentos cuando se lo permites.',
          '**Copias**: copias de seguridad cifradas de carpetas de tu ordenador.',
        ],
        'Tu foto, arriba, abre un menú con **Configuración** y **Ayuda**. Quienes se ocupan del servidor encuentran allí también **Administración**.',
      ],
      action: 'Ir a Archivos',
      keywords: ['introducción', 'empezar', 'nuevo', 'productos', 'navegación', 'menú'],
    },
    'first-steps': {
      title: 'Qué hacer primero',
      summary: 'Unos minutos para no perder nunca el acceso.',
      blocks: [
        [
          'Elige tu propia contraseña cuando inicies sesión por primera vez. Nadie más debe conocerla, tampoco quien administra y creó tu cuenta.',
          'Guarda tu clave de recuperación en papel o en otro gestor de contraseñas. Si olvidas tu contraseña, solo esta clave puede abrir tu Bóveda y tus documentos privados.',
          'Activa la autenticación de dos factores en **Configuración → Seguridad y autenticación** y guarda los 10 códigos de respaldo en un lugar seguro.',
          'Añade una clave de acceso en la misma página. Así entras con tu huella, tu cara o el PIN de tu dispositivo.',
          'Elige tu idioma y cómo se escriben las fechas en **Configuración → Idioma** y **Configuración → Región y hora**.',
          'Abre una vez la **Bóveda** y pon un PIN. Es el lugar para lo que solo tú, o unas pocas personas, podéis leer.',
        ],
      ],
      action: 'Abrir los ajustes de seguridad',
      keywords: ['lista', 'configuración', 'proteger', 'primeros pasos', 'empezar', 'primer inicio de sesión', 'cuenta nueva'],
    },
    // ── Cuenta ──
    'update-your-profile': {
      title: 'Cambiar tu nombre, tu foto o tu correo',
      summary: 'Todo está en tu perfil.',
      blocks: [
        [
          'Abre **Configuración → Perfil de la cuenta**.',
          'Corrige tu **Nombre completo** y guárdalo.',
          'Elige **Subir foto** para poner una imagen, o **Eliminar foto de perfil** para volver a tus iniciales.',
          'Para un correo nuevo, elige **Cambiar dirección**. Lo confirmas con un código.',
        ],
        'La página muestra también tu rol, el identificador de tu cuenta y lo que ha pasado últimamente en ella.',
      ],
      action: 'Abrir el perfil de la cuenta',
      keywords: ['avatar', 'imagen', 'foto', 'nombre', 'renombrar', 'perfil', 'cambiar correo electrónico'],
    },
    'change-your-password': {
      title: 'Cambiar tu contraseña',
      summary: 'Poner una nueva mientras tienes la sesión abierta.',
      blocks: [
        [
          'Abre **Configuración → Seguridad y autenticación** y busca **Cambiar contraseña**.',
          'Escribe tu contraseña actual, un código de tu aplicación de autenticación si tienes los dos factores activados, y la contraseña nueva.',
          'Elige **Actualizar contraseña**. La sesión se cierra en tus otros dispositivos. Todo lo que guardaste y tu clave de recuperación siguen igual.',
        ],
        'Una contraseña necesita al menos 12 caracteres y tiene que ser difícil de adivinar. Cuatro o cinco palabras sin relación son mejores que una corta con caracteres especiales.',
        '¿Olvidaste la actual? Usa **¿Olvidaste tu contraseña?** en la página de inicio de sesión, con tu clave de recuperación.',
      ],
      action: 'Abrir la seguridad',
      keywords: ['cambiar contraseña', 'contraseña nueva', 'contraseña segura', 'reglas'],
    },
    'forgot-password': {
      title: 'He olvidado mi contraseña',
      summary: 'Pon una nueva con tu clave de recuperación. No se pierde nada.',
      blocks: [
        [
          'En la página de inicio de sesión, elige **¿Olvidaste tu contraseña?**.',
          'Escribe tu correo, tu clave de recuperación y una contraseña nueva.',
          'Inicia sesión con la contraseña nueva.',
        ],
        'Tus archivos, tu Bóveda y tus documentos siguen igual. Se cierra la sesión en todos tus dispositivos. La clave de recuperación sigue sirviendo: devuélvela a su lugar seguro. La autenticación de dos factores sigue activada.',
        '¿No tienes ninguna de las dos? También ayuda una clave de acceso marcada como **Sin contraseña**: entra con ella y crea enseguida una clave de recuperación nueva en **Configuración → Seguridad y autenticación**.',
        'Sin tu contraseña, tu clave de recuperación o una clave de acceso así, pide a un administrador que restablezca tu contraseña. Tus archivos y carpetas de equipo seguirán ahí. Pero ya nadie podrá abrir tu Bóveda, tus documentos privados, tus conversaciones con la IA ni tus copias de carpetas, y empezarás con unos vacíos.',
      ],
      action: 'Ayuda paso a paso para entrar',
      keywords: ['olvidé', 'contraseña perdida', 'restablecer', 'recuperar', 'bloqueado', 'contraseña restablecida por el administrador'],
    },
    'verify-your-email': {
      title: 'Usar un correo nuevo',
      summary: 'El correo nuevo cuenta en cuanto escribes el código enviado allí.',
      blocks: [
        [
          'Abre **Configuración → Perfil de la cuenta**, elige **Cambiar dirección** y escribe la dirección nueva.',
          'Escribe en la misma página el código de 6 dígitos que se envió allí.',
        ],
        'Hasta entonces nada cambia: inicias sesión con la dirección antigua. Un código vale 10 minutos, y **Reenviar código** envía otro. Un cambio que nadie confirma termina solo a las 24 horas.',
        'Si este servidor no puede enviar correos, el código solo está en su registro. Pídeselo a quien lo administra. Un administrador también puede cambiar tu dirección por ti.',
      ],
      action: 'Abrir el perfil de la cuenta',
      keywords: ['verificación', 'verificar', 'código', 'confirmar correo', 'cambiar correo', 'correo nuevo'],
    },
    'download-your-data': {
      title: 'Ver qué se guarda sobre ti, o irte',
      summary: 'Descarga lo que el servidor sabe de ti, y qué pasa cuando se cierra tu cuenta.',
      blocks: [
        '**Configuración → Datos y privacidad → Descargar mis datos** guarda un archivo con tu cuenta, tus inicios de sesión y sesiones, tu almacenamiento y cuántos elementos tiene tu Bóveda. No contiene archivos ni secretos: descarga los archivos desde **Archivos** y tus contraseñas con **Importar / Exportar** en la Bóveda.',
        'No puedes eliminar tu cuenta, porque pertenece a tu empresa. Pídeselo a un administrador. Decide si tus archivos se eliminan o quedan como carpeta de equipo. Tu Bóveda, tus documentos privados, tus conversaciones con la IA y tus copias de carpetas se eliminan siempre con la cuenta: guarda antes lo que aún necesites.',
      ],
      action: 'Abrir Datos y privacidad',
      keywords: ['exportar', 'rgpd', 'copia de datos', 'eliminar cuenta', 'cerrar cuenta', 'dejar la empresa'],
    },
    'login-history': {
      title: 'Ver dónde se ha usado tu cuenta',
      summary: 'Revisa los inicios de sesión y accesos recientes para detectar cualquier cosa que no reconozcas.',
      blocks: [
        '**Configuración → Datos y privacidad → Historial de acceso e inicio de sesión** muestra los inicios de sesión y accesos a tu cuenta, con la última vez que se vio cada uno.',
        'Si algo no te cuadra: cambia tu contraseña, cierra las sesiones que no reconozcas en **Configuración → Seguridad y autenticación → Sesiones activas** y activa la autenticación de dos factores.',
      ],
      action: 'Abrir Datos y privacidad',
      keywords: ['historial', 'actividad', 'inicios de sesión', 'registro de accesos', 'dispositivos', 'sospechoso'],
    },
    // ── Seguridad e inicio de sesión ──
    'how-encryption-works': {
      title: 'Dos tipos de almacenamiento, y quién puede leer qué',
      summary: 'Tu empresa puede gestionar los archivos corrientes. Lo confidencial no lo abre nadie sin una clave.',
      blocks: [
        [
          '**Archivos y carpetas de equipo**: están cifrados en los discos del servidor, con claves que tiene el servidor. Así tu empresa puede gestionarlos, recuperarlos y hacer copias. Un administrador puede abrirlos, pero solo con un motivo, por tiempo limitado, y queda registrado.',
          '**La Bóveda, los espacios confidenciales, los documentos del Espacio de trabajo, las conversaciones con la IA y las copias de carpetas** se cierran en tu navegador antes de enviarse (cifrado de extremo a extremo). El servidor los guarda, pero no puede leerlos, y un administrador tampoco.',
        ],
        'Lo que solo tú o unas pocas personas podéis leer, como salarios, contratos o expedientes del personal, va en la Bóveda o en un espacio confidencial.',
        'Si pierdes tu contraseña, tu clave de recuperación y todas las claves de acceso marcadas como **Sin contraseña**, nadie podrá volver a abrir lo que está cifrado de extremo a extremo. No hay puerta trasera, tampoco para el administrador.',
        'Queda un límite: el servidor también entrega esta aplicación. Quien controla el servidor podría cambiarla, así que usa solo un servidor de gente en la que confíes.',
      ],
      action: 'Ver qué pueden ver los administradores',
      keywords: ['cifrado', 'extremo a extremo', 'privacidad', 'seguridad', 'claves', 'quién puede ver mis archivos'],
    },
    'turn-on-two-factor': {
      title: 'Activar la autenticación de dos factores',
      summary: 'Pide un código de tu teléfono además de tu contraseña al iniciar sesión.',
      blocks: [
        [
          'Abre **Configuración → Seguridad y autenticación**.',
          'En **Autenticación de dos factores**, elige **Configurar 2FA**. Puede que AVIkeep te pida la contraseña otra vez.',
          'Escanea el código QR con una app de autenticación o escribe en ella la clave secreta.',
          'Introduce el código de 6 dígitos que muestra la app para terminar.',
          'Guarda tus 10 códigos de respaldo en un lugar seguro, lejos de tu teléfono.',
        ],
        'Para desactivarla más adelante, confirmas con tu contraseña y un código de la app o de respaldo. Si cambias de teléfono, elige en su lugar **Usar otra app de autenticación**.',
      ],
      action: 'Abrir Seguridad y autenticación',
      keywords: ['2fa', 'dos factores', 'doble factor', 'verificación en dos pasos', 'mfa', 'autenticador', 'totp', 'google authenticator', 'otp', 'código', 'configurar 2FA'],
    },
    'backup-codes': {
      title: 'Usar y renovar tus códigos de respaldo',
      summary: 'Códigos de un solo uso para iniciar sesión cuando no tienes a mano tu app de autenticación.',
      blocks: [
        'Al activar la autenticación de dos factores recibes 10 códigos de respaldo. Cada uno funciona una vez, en lugar de un código de tu app.',
        '**Configuración → Seguridad y autenticación → Códigos de respaldo** muestra cuántos te quedan. Elige **Regenerar códigos de respaldo** para obtener un juego nuevo: confirmas con tu contraseña y un código, y los códigos anteriores dejan de funcionar de inmediato.',
      ],
      action: 'Abrir Seguridad y autenticación',
      keywords: ['códigos de respaldo', 'códigos de recuperación', 'teléfono perdido', 'códigos 2fa', 'un solo uso'],
    },
    'lost-two-factor-device': {
      title: 'Perdí el teléfono con mi aplicación de autenticación',
      summary: 'Vuelve a entrar con un código de respaldo, una clave de acceso o tu clave de recuperación, y configura el teléfono nuevo.',
      blocks: [
        [
          'En la página de inicio de sesión, escribe un código de respaldo en lugar del código de la aplicación. Cada uno sirve una vez. O entra con una clave de acceso.',
          '¿Ni código de respaldo ni clave de acceso? Elige **¿Has perdido el teléfono y los códigos de respaldo?** en la página de inicio de sesión. Tu contraseña y tu clave de recuperación juntas desactivan los dos factores y quitan tus claves de acceso.',
          'Cuando hayas entrado, abre **Configuración → Seguridad y autenticación** y configura los dos factores en el teléfono nuevo, con **Usar otra app de autenticación** si siguen activados. Los códigos del teléfono viejo dejan de servir.',
        ],
        'La clave de recuperación sustituye una cosa perdida, no dos. Si no la tienes, o acabas de usarla por una contraseña olvidada, pide a un administrador que restablezca los dos factores. Eso no abre nada de lo cifrado de extremo a extremo.',
      ],
      action: 'Ayuda paso a paso',
      keywords: ['teléfono perdido', 'teléfono nuevo', 'teléfono robado', 'sin código', 'restablecer'],
    },
    'passkeys': {
      title: 'Entrar con una clave de acceso',
      summary: 'Tu huella, tu cara o una llave de seguridad en lugar de una contraseña.',
      blocks: [
        [
          'Abre **Configuración → Seguridad y autenticación → Claves de acceso** y elige **Añadir una clave de acceso**.',
          'Confirma con tu contraseña si te la piden y sigue lo que diga tu dispositivo.',
          'La próxima vez elige **Iniciar sesión con una clave de acceso** en la página de inicio de sesión. No hace falta correo ni código.',
        ],
        'Puedes tener hasta 10 claves de acceso, por ejemplo una por dispositivo. Una clave marcada como **Sin contraseña** abre también tus documentos privados, sin tu contraseña.',
        'Quita una clave de acceso cuando regales un dispositivo. Las sesiones abiertas con ella terminan enseguida.',
      ],
      action: 'Abrir la seguridad',
      keywords: ['clave de acceso', 'huella', 'cara', 'llave de seguridad', 'sin contraseña', 'windows hello', 'configurar clave de acceso', 'configurar passkey'],
    },
    'recovery-key': {
      title: 'Tu clave de recuperación',
      summary: 'Abre tu Bóveda y tus documentos privados si olvidas tu contraseña.',
      blocks: [
        [
          'Se crea en tu navegador la primera vez que entras. El servidor nunca la ve, así que nadie puede enviártela otra vez.',
          'Guárdala en papel o en otro gestor de contraseñas, lejos de tu contraseña.',
          'Sustituye una sola cosa perdida: una contraseña olvidada o, junto con tu contraseña, un teléfono perdido. Después sigue sirviendo.',
        ],
        '¿La perdiste pero aún sabes tu contraseña? Elige **Crear una nueva clave de recuperación** en **Configuración → Seguridad y autenticación**. La clave antigua sirve hasta que hayas guardado la nueva.',
      ],
      action: 'Abrir la seguridad',
      keywords: ['clave de recuperación', 'clave perdida', 'clave nueva'],
    },
    'active-sessions': {
      title: 'Cerrar la sesión en otros dispositivos',
      summary: 'Mira dónde tienes la sesión abierta y termina lo que no reconozcas.',
      blocks: [
        '**Configuración → Seguridad y autenticación → Sesiones activas** muestra los dispositivos con la sesión abierta en tu cuenta, y dónde están si el servidor lo sabe.',
        'Termina una con **Revocar sesión**, o todas las demás a la vez con **Cerrar las demás sesiones**. Si no reconocías alguna, cambia también tu contraseña.',
      ],
      action: 'Abrir la seguridad',
      keywords: ['sesiones', 'dispositivos', 'cerrar sesión en todas partes', 'revocar', 'portátil perdido'],
    },
    'suspicious-sign-in': {
      title: 'Contraseñas erróneas e inicio de sesión bloqueado',
      summary: 'Qué pasa tras intentos fallidos, y qué hacer cuando no eran tuyos.',
      blocks: [
        [
          'Tras 5 intentos erróneos seguidos recibes un correo, si este servidor puede enviarlos.',
          'Tras 10, el inicio de sesión se cierra 15 minutos.',
          'Donde has entrado hace poco, los intentos erróneos de otros no pueden dejarte fuera.',
        ],
        '¿No eran tuyos? Entonces alguien conoce tu correo y está adivinando. Cambia tu contraseña, cierra la sesión en los otros dispositivos y activa la autenticación de dos factores.',
      ],
      action: 'Abrir la seguridad',
      keywords: ['bloqueado', 'demasiados intentos', 'correo de aviso', 'pirateado', 'fuerza bruta', 'actividad sospechosa'],
    },
    'stay-safe-from-phishing': {
      title: 'Reconocer estafas y mensajes falsos',
      summary: 'Lo que nadie necesita saber para ayudarte.',
      blocks: [
        'Nadie necesita tu contraseña, tu clave de recuperación, tus códigos de respaldo, tus códigos de dos factores ni el PIN de tu bóveda para ayudarte: ni el administrador de este servidor ni alguien que diga trabajar en AVIkeep. No los compartas nunca.',
        [
          'Inicia sesión solo en la dirección de AVIkeep que usas normalmente. Compruébala antes de escribir tu contraseña.',
          'Desconfía de los mensajes que te presionan para actuar rápido.',
          '¿No sabes si un mensaje es auténtico? Pregunta al administrador de este servidor en persona o por teléfono, sin responder al mensaje.',
        ],
      ],
      action: 'Abrir Seguridad y autenticación',
      keywords: ['phishing', 'suplantación', 'estafa', 'fraude', 'correo falso', 'timo', 'ingeniería social'],
    },
    'what-administrators-can-see': {
      title: 'Qué pueden ver los administradores y qué no',
      summary: 'Lo que puede leer quien se ocupa de este servidor, y lo que queda cerrado para ellos.',
      blocks: [
        'Cerrado para ellos:',
        [
          'Tu Bóveda, y los nombres de lo que contiene.',
          'Los espacios confidenciales de los que no son miembros: nombres, archivos y notas.',
          'Tus documentos privados del Espacio de trabajo, tus conversaciones con la IA y las copias de tus carpetas.',
          'Tu contraseña, tu PIN y tu clave de recuperación. Nunca salen de tu navegador.',
        ],
        'Abierto para ellos:',
        [
          'Los archivos y carpetas de equipo, cuando los han abierto con un motivo. Si son tus propios archivos, sabrás enseguida quién fue y por qué. Tu empresa también puede impedirlo para los archivos personales.',
          'El registro de auditoría: quién entró y desde dónde, y quién subió, abrió, compartió o eliminó qué.',
          'Tu nombre, tu dirección, tu rol y tus grupos, cuánto almacenamiento usas y cuántos espacios confidenciales hay.',
          'Los documentos que abres en el editor de Office: esos los puede leer el propio servidor.',
        ],
        'Un administrador puede restablecer tu contraseña y después entrar como si fueras tú. Lo notas: recibes un mensaje, tu contraseña deja de funcionar y queda en el registro de auditoría. Incluso entonces, lo cifrado de extremo a extremo sigue cerrado.',
      ],
      keywords: ['privacidad', 'administrador', 'acceso', 'el administrador puede ver mis archivos', 'nombres de archivos', 'confianza', 'espiar'],
    },
    // ── Archivos ──
    'upload-files': {
      title: 'Subir archivos y carpetas',
      summary: 'Suéltalos en la página o usa el botón Subir.',
      blocks: [
        [
          'Abre **Archivos** y ve a la carpeta donde deben estar.',
          'Suelta archivos o carpetas en la página, o elige **Subir** y después **Subir archivos** o **Subir una carpeta**.',
          'Si un nombre ya existe, elige **Conservar ambos**, **Reemplazar** o **Omitir**. Con **Reemplazar**, el archivo anterior se conserva como versión anterior.',
        ],
        'Si se corta la conexión, la subida sigue donde se quedó. Un archivo puede tener hasta 10 GB, salvo que tu empresa haya puesto otro límite.',
        'Los salarios, los contratos y otras cosas confidenciales van en un espacio confidencial de la **Bóveda**, no aquí.',
      ],
      action: 'Ir a Archivos',
      keywords: ['subir', 'añadir archivos', 'arrastrar y soltar', 'carpeta', 'archivo grande', 'reanudar'],
    },
    'organize-files': {
      title: 'Mantener tus archivos en orden',
      summary: 'Carpetas, mover, copiar, cambiar nombres y favoritos.',
      blocks: [
        [
          '**Nueva carpeta** crea una carpeta donde estás.',
          'El menú de un archivo o una carpeta tiene **Mover a**, **Copiar en** y **Cambiar nombre**. Para hacerlo con varios a la vez, selecciónalos antes.',
          '**Destacar** pone algo en **Favoritos**, para encontrarlo rápido.',
        ],
        'Mover algo a otro lugar, por ejemplo de tus archivos a una carpeta de equipo, termina lo compartido y sus enlaces públicos. Desde entonces tienen acceso las personas del lugar nuevo.',
      ],
      action: 'Ir a Archivos',
      keywords: ['mover', 'copiar', 'renombrar', 'carpeta', 'favorito', 'organizar', 'seleccionar varios'],
    },
    'find-files': {
      title: 'Encontrar un archivo',
      summary: 'Busca por el nombre, o mira un solo tipo de archivos.',
      blocks: [
        'Escribe parte del nombre en el campo de búsqueda de arriba. Busca en tus propios archivos, en tus carpetas de equipo y en lo que comparten contigo.',
        'A la izquierda también puedes ver todos los documentos, imágenes, vídeos o archivos de audio. En **Favoritos** está lo que has destacado.',
        'La búsqueda mira solo los nombres, no lo que hay escrito dentro de un archivo.',
      ],
      action: 'Ir a Archivos',
      keywords: ['buscar', 'encontrar', 'filtrar', 'tipo', 'documentos', 'fotos', 'vídeos', 'archivo perdido'],
    },
    'preview-and-download': {
      title: 'Ver un archivo o descargarlo',
      summary: 'Ábrelo aquí o guárdalo en tu ordenador.',
      blocks: [
        'Haz clic en un archivo para verlo. Las imágenes, los vídeos, el sonido, los PDF y los textos se abren aquí; los demás puedes descargarlos.',
        '**Descargar**, en el menú de un archivo o una carpeta, lo guarda en tu ordenador. Una carpeta, o varios archivos seleccionados, llega como un solo archivo ZIP.',
        '**Detalles** muestra el tamaño, el lugar, quién lo cambió por última vez, sus versiones anteriores y lo que ha pasado con él.',
      ],
      action: 'Ir a Archivos',
      keywords: ['vista previa', 'abrir', 'ver', 'descargar', 'guardar', 'zip', 'detalles', 'vídeo', 'pdf'],
    },
    'delete-and-restore': {
      title: 'Eliminar archivos y recuperarlos',
      summary: 'Los archivos eliminados esperan en la papelera antes de desaparecer.',
      blocks: [
        '**Mover a la papelera** pone un archivo o una carpeta en la **Papelera**. Allí nadie puede abrirlo, y sus enlaces públicos dejan de funcionar.',
        'Para recuperarlo, abre la papelera y elige **Restaurar**. Vuelve a su lugar, con lo compartido y sus enlaces.',
        'Las cosas quedan 30 días en la papelera, salvo que tu empresa haya elegido otro tiempo, y hasta entonces ocupan almacenamiento. **Eliminar definitivamente** libera el espacio ya.',
        'Lo que se elimina definitivamente no se puede recuperar aquí. Solo una copia de seguridad de todo el servidor podría tenerlo aún.',
        'Una carpeta de equipo tiene su propia papelera. Elígela arriba, en **Papelera de**.',
      ],
      action: 'Abrir la papelera',
      keywords: ['eliminar', 'papelera', 'restaurar', 'recuperar', 'vaciar papelera', 'borrado por error'],
    },
    'import-from-another-cloud': {
      title: 'Traer tus archivos de otra nube',
      summary: 'Importa una carpeta entera o un archivo ZIP, con todo lo que contiene.',
      blocks: [
        [
          'Descarga tus archivos de Google Drive, Dropbox u otro servicio, o usa la carpeta que ese servicio tiene en tu ordenador.',
          'Ve a la carpeta donde deben estar y elige **Importar**.',
          'Elige **Una carpeta** o **Un archivo ZIP**, mira lo que se ha encontrado y elige **Iniciar importación**.',
        ],
        'Las carpetas de dentro quedan como están. Al final, un informe muestra cada archivo que no se pudo importar, y por qué. En el lugar antiguo no se elimina nada.',
      ],
      action: 'Ir a Archivos',
      keywords: ['google drive', 'dropbox', 'onedrive', 'mega', 'nextcloud', 'migrar', 'importar', 'zip'],
    },
    'file-versions': {
      title: 'Volver a una versión anterior de un archivo',
      summary: 'Cuando un archivo se reemplaza, se conserva el anterior.',
      blocks: [
        [
          'Abre el menú del archivo y elige **Detalles** y después **Versiones**.',
          'Descarga una versión anterior, o recupérala. La que tienes ahora pasa a ser una versión anterior.',
        ],
        'Normalmente se conservan las últimas 10 versiones; tu empresa puede poner otro número. Cuentan para el almacenamiento, y puedes eliminar definitivamente las que quieras.',
      ],
      action: 'Ir a Archivos',
      keywords: ['versión', 'versión anterior', 'historial', 'sobrescrito', 'reemplazado', 'deshacer'],
    },
    'team-folders': {
      title: 'Las carpetas de equipo',
      summary: 'Carpetas que pertenecen a la empresa, no a una sola persona.',
      blocks: [
        'Las tuyas están a la izquierda, en **Carpetas de equipo**. Lo que hay en ellas se queda cuando alguien se va, y tienen su propio límite de almacenamiento.',
        [
          '**Puede ver**: abrir y descargar.',
          '**Puede editar**: también subir, cambiar y mover a la papelera.',
          '**Puede gestionar**: también dar acceso, crear enlaces públicos y eliminar definitivamente.',
        ],
        'Una carpeta de equipo nueva la crea un administrador, que también nombra a quienes la gestionan. Ellos deciden después quién entra, con **Compartir**.',
        'Los administradores pueden abrir las carpetas de equipo con un motivo. Para salarios y otras cosas confidenciales, usa un espacio confidencial de la **Bóveda**.',
      ],
      action: 'Ir a Archivos',
      keywords: ['equipo', 'carpeta compartida', 'departamento', 'carpeta de empresa', 'roles', 'permisos'],
    },
    // ── Compartir ──
    'share-a-secure-link': {
      title: 'Enviar un enlace público a alguien de fuera',
      summary: 'Quien tiene el enlace puede abrir el archivo o la carpeta, sin cuenta.',
      blocks: [
        [
          'Abre el menú del archivo o la carpeta y elige **Compartir** y después **Enlaces públicos**.',
          'Elige **Nuevo enlace**. Puedes poner una contraseña, una fecha de fin y un número de descargas, o permitir solo ver.',
          'Elige **Crear enlace**, copia la dirección y envíala.',
        ],
        'Un enlace funciona para cualquiera a quien se lo pasen. Pon una contraseña y una fecha de fin, y envía la contraseña por otro camino que el enlace.',
        'Tu empresa puede exigir una contraseña o una fecha de fin, pedir antes la aprobación de un administrador o desactivar los enlaces públicos. Con colegas, comparte mejor directamente.',
      ],
      action: 'Ir a Archivos',
      keywords: ['enlace público', 'compartir enlace', 'externo', 'enviar archivo', 'contraseña', 'caducidad', 'cliente', 'invitado'],
    },
    'manage-shared-links': {
      title: 'Ver, cambiar o quitar tus enlaces públicos',
      summary: 'Todos los enlaces que creaste están en una sola lista.',
      blocks: [
        'Abre **Compartidos → Enlaces públicos** en Archivos. Allí puedes volver a copiar la dirección de un enlace cuando quieras.',
        [
          '**Cambiar los ajustes del enlace**: otra contraseña, fecha de fin o número de descargas.',
          '**Quién usó el enlace**: cuándo se abrió y qué se descargó.',
          '**Quitar enlace**: deja de funcionar enseguida y no se puede recuperar.',
        ],
        'Los administradores ven qué enlaces hay y pueden quitarlos.',
      ],
      action: 'Abrir los enlaces compartidos',
      keywords: ['revocar', 'eliminar enlace', 'dejar de compartir', 'estadísticas', 'descargas', 'caducidad'],
    },
    'share-link-not-working': {
      title: 'Un enlace público no se abre',
      summary: 'Qué dice la página y qué hacer.',
      blocks: [
        [
          '**Este enlace ha caducado**: pasó su fecha de fin.',
          '**Este enlace está agotado**: se usaron todas las descargas permitidas.',
          '**Este enlace aún no está abierto**: un administrador aún tiene que aprobarlo.',
          '**Este enlace no funciona**: falta parte de la dirección, el enlace se quitó o el archivo está en la papelera.',
        ],
        '¿Recibiste el enlace? Pide uno nuevo a quien te lo envió. ¿Lo creaste tú? Búscalo en **Compartidos → Enlaces públicos** y cambia su fecha de fin o su número de descargas, o crea uno nuevo.',
      ],
      action: 'Ayuda paso a paso',
      keywords: ['enlace roto', 'caducado', 'no encontrado', 'enlace no válido', 'contraseña del enlace'],
    },
    'share-with-colleagues': {
      title: 'Compartir con colegas',
      summary: 'Da acceso a un archivo o una carpeta a una persona, a un grupo o a toda la empresa.',
      blocks: [
        [
          'Abre el menú del archivo o la carpeta y elige **Compartir** y después **Personas**.',
          'Busca personas o grupos en **Añadir personas o grupos**.',
          'Elige qué pueden hacer: **Puede ver**, **Puede editar** o **Puede gestionar**.',
        ],
        'Reciben un mensaje y lo encuentran en **Compartidos**. Lo que compartes tú aparece allí en **Por mí**. En la misma ventana puedes cambiar el acceso o quitarlo cuando quieras.',
        'Quien tiene acceso a una carpeta lo tiene también a todo lo que hay dentro, incluido lo que se añada después.',
      ],
      action: 'Ir a Archivos',
      keywords: ['compartir', 'colega', 'acceso', 'permiso', 'grupo', 'dar acceso', 'dejar de compartir'],
    },
    // ── Almacenamiento ──
    'storage-quota': {
      title: 'Qué cuenta para tu almacenamiento',
      summary: 'La barra de la izquierda muestra cuánto almacenamiento has usado.',
      blocks: [
        [
          'Tus archivos, también los de la papelera, y sus versiones anteriores.',
          'Las copias de seguridad de carpetas de tu ordenador.',
          'Tus documentos del Espacio de trabajo y tus conversaciones con la IA.',
        ],
        'No cuentan: tu Bóveda, lo que otros comparten contigo y las carpetas de equipo. Las carpetas de equipo y los espacios confidenciales tienen límites propios.',
        'Si está lleno, las subidas se paran hasta que haya sitio otra vez. Un administrador puede darte más.',
      ],
      action: 'Abrir Space Lens',
      keywords: ['almacenamiento', 'cuota', 'límite', 'lleno', 'espacio usado', 'más espacio'],
    },
    'space-lens': {
      title: 'Ver qué ocupa tu almacenamiento',
      summary: 'Space Lens muestra adónde va el espacio.',
      blocks: [
        [
          '**Resumen**: tipos de archivos, a qué ritmo crece y cuándo estará lleno.',
          '**Mapa**: carpetas y archivos como mosaicos. Cuanto mayor el mosaico, más espacio ocupa.',
          '**Limpieza**: la papelera, los duplicados, los archivos grandes y los que nadie ha cambiado en mucho tiempo.',
        ],
        '**Exportar CSV** guarda las cifras como tabla.',
      ],
      action: 'Abrir Space Lens',
      keywords: ['space lens', 'análisis', 'mapa de almacenamiento', 'previsión', 'csv', 'archivos más grandes'],
    },
    'free-up-space': {
      title: 'Liberar espacio',
      summary: 'Encuentra lo que se puede quitar y recupera el espacio.',
      blocks: [
        [
          'Abre **Lens** y ve a **Limpieza**.',
          'Repasa **Duplicados**, **Archivos grandes** y **Archivos antiguos**. En los duplicados, **Seleccionar sugeridos** marca las copias que sobran.',
          'Elige **Mover a la papelera**. El espacio queda libre cuando los archivos salen de la papelera: elige **Vaciar la papelera** si lo necesitas ya.',
        ],
        'Space Lens nunca selecciona por ti archivos destacados o compartidos, y no elimina nada por sí mismo. Los archivos cuentan como duplicados cuando el nombre y el tamaño son iguales: mira antes de eliminar.',
      ],
      action: 'Abrir Space Lens',
      keywords: ['limpiar', 'eliminar archivos grandes', 'duplicados', 'almacenamiento lleno', 'vaciar papelera'],
    },
    // ── Bóveda ──
    'vault-getting-started': {
      title: 'Empezar con la Bóveda',
      summary: 'Un lugar cerrado para contraseñas, notas y códigos que solo tú puedes leer.',
      blocks: [
        [
          'Abre la **Bóveda** y elige un PIN de 6 a 12 dígitos.',
          'Elige **Añadir**: **Inicio de sesión**, **Nota segura**, **Clave API**, **Código OTP**, **Archivo seguro** con texto libre, o **Clave de recuperación**.',
          'Elige **Bloquear** cuando termines. La Bóveda también se bloquea sola tras un rato sin uso.',
        ],
        'Ordena las cosas en carpetas y marca como favorito lo que usas a menudo. La pestaña **Autenticador** muestra tus códigos de un solo uso; la pestaña **Espacios confidenciales**, los espacios que compartes con pocas personas.',
        'Todo se cifra en tu navegador, también los nombres. Si pierdes tu contraseña y tu clave de recuperación, nadie podrá volver a abrir la Bóveda.',
      ],
      action: 'Abrir la Bóveda',
      keywords: ['gestor de contraseñas', 'bóveda', 'nota segura', 'clave api', 'carpetas', 'favoritos'],
    },
    'vault-pin': {
      title: 'El PIN de la Bóveda, y cuándo se bloquea',
      summary: 'Qué pasa tras varios PIN erróneos, y cómo poner uno nuevo.',
      blocks: [
        'El servidor cuenta los PIN erróneos. Tras 5 seguidos tienes que esperar, cada vez un poco más. Tras 10, el PIN deja de servir hasta que pongas uno nuevo. No se elimina nada.',
        'Para poner un PIN nuevo, elige **¿Olvidaste el PIN?** y confirma con la contraseña de tu cuenta, y un código de tu aplicación si tienes los dos factores activados.',
        'En **Seguridad de la bóveda**, dentro de la Bóveda, hay más:',
        [
          '**Bloquear tras inactividad**: tras cuántos minutos se bloquea sola la Bóveda.',
          '**Pedir un código de autenticación**: abrir la Bóveda pide entonces un código de tu aplicación además del PIN.',
          '**Bloquear en todos los dispositivos**: cierra la Bóveda en todas partes, por ejemplo si perdiste un portátil.',
        ],
        'Un PIN más largo es mucho más difícil de adivinar. Se rechazan las fechas y las series como 123456.',
      ],
      action: 'Abrir la Bóveda',
      keywords: ['pin', 'pin olvidado', 'cambiar pin', 'bóveda bloqueada', 'bloqueo automático', 'restablecer PIN', 'cambiar PIN'],
    },
    'vault-health': {
      title: 'Salud de la bóveda y el Asistente de seguridad',
      summary: 'Encuentra contraseñas débiles, reutilizadas y antiguas, y corrígelas.',
      blocks: [
        '**Salud de la bóveda** da a tus inicios de sesión una puntuación sobre 100 y marca las contraseñas como **Débil**, **Reutilizada** o **Antigua**. Selecciona una marca para ver los elementos que hay detrás.',
        'El **Asistente de seguridad** convierte esto en una lista corta de lo que conviene corregir primero. Funciona por completo en tu dispositivo: nada de tu bóveda se envía a ningún sitio para calcularlo.',
        'Usa el **Generador** para crear contraseñas fuertes y únicas cuando las actualices.',
      ],
      action: 'Abrir la Bóveda',
      keywords: ['salud', 'puntuación', 'contraseña débil', 'contraseña reutilizada', 'contraseña antigua', 'generador', 'contraseña segura', 'auditoría'],
    },
    'vault-import-export': {
      title: 'Traer contraseñas, o llevárselas',
      summary: 'Importa desde otro gestor de contraseñas o guarda tu propia copia.',
      blocks: [
        'Elige **Importar / Exportar** en la Bóveda. Puedes importar un archivo CSV de Chrome, Bitwarden o 1Password, o un archivo exportado de AVIkeep. Se lee en tu dispositivo.',
        'Los archivos exportados son texto sin cifrar: quien abra uno puede leer todas las contraseñas. Elimínalo en cuanto ya no lo necesites.',
      ],
      action: 'Abrir la Bóveda',
      keywords: ['importar contraseñas', 'exportar', 'bitwarden', '1password', 'chrome', 'csv'],
    },
    'vault-copy-safely': {
      title: 'Copiar contraseñas y códigos de un solo uso de forma segura',
      summary: 'Los secretos copiados se borran del portapapeles automáticamente.',
      blocks: [
        'Cuando copias una contraseña o un código de la bóveda, AVIkeep vacía tu portapapeles 25 segundos después, para que no se quede donde otras apps pueden leerlo.',
        'En un elemento **Código OTP**, añade el secreto pegándolo o con **Importar imagen de código QR**, y la bóveda muestra el código actual, listo para copiar.',
      ],
      action: 'Abrir la Bóveda',
      keywords: ['copiar', 'portapapeles', 'pegar', 'otp', 'código totp', 'código de un solo uso', 'qr'],
    },
    'confidential-spaces': {
      title: 'Espacios confidenciales para salarios, contratos y expedientes',
      summary: 'Carpetas que solo pueden abrir las personas que tú nombres. Los administradores, no.',
      blocks: [
        [
          'Abre la **Bóveda**, desbloquéala y elige **Espacios confidenciales**.',
          'Elige **Nuevo espacio confidencial** y ponle un nombre. Solo los miembros pueden leerlo.',
          'Sube archivos allí y añade a las personas que pueden verlos.',
        ],
        'Los archivos, los nombres y las carpetas se cifran en el navegador. El servidor y sus administradores solo ven que el espacio existe, su tamaño y quiénes son sus miembros. El espacio tiene su propia papelera, sus versiones y un historial de quién abrió qué.',
        'Si todos los miembros pierden el acceso, nadie puede recuperar lo que hay en el espacio. Nombra al menos a dos personas que lo gestionen.',
        '¿Ya hay algo confidencial en tus archivos? Descárgalo, súbelo al espacio y elimina el original definitivamente. Las copias que hay en las copias de seguridad del servidor solo desaparecen cuando estas caducan.',
      ],
      action: 'Abrir la Bóveda',
      keywords: ['salarios', 'nóminas', 'rrhh', 'contratos', 'confidencial', 'archivos secretos', 'finanzas', 'personal'],
    },
    'confidential-space-members': {
      title: 'Dar acceso a un espacio confidencial',
      summary: 'Añade miembros, asegúrate de que son ellos y quítales el acceso.',
      blocks: [
        [
          'Abre el espacio, elige **Miembros** y después **Añadir persona**.',
          'Elige a la persona. Tiene que haber abierto su propia Bóveda alguna vez.',
          'Compara con ella el número de seguridad, en persona o por teléfono. Si los dos veis el mismo, no hay nadie en medio.',
          'Elige qué puede hacer: **Puede ver**, **Puede editar** o **Puede gestionar**.',
        ],
        'Los miembros nuevos pueden abrir todo lo que hay en el espacio, también las versiones anteriores. Si quitas a alguien, pierde el acceso enseguida y el espacio recibe una clave nueva. Lo que abrió o descargó antes puede seguir en su poder.',
        '¿Ha cambiado el número de alguien que conoces? Quizá empezó de nuevo tras perder su contraseña, o alguien intenta leer. Pregúntale antes de aceptarlo.',
      ],
      action: 'Abrir la Bóveda',
      keywords: ['miembro', 'añadir', 'quitar', 'número de seguridad', 'verificar', 'acceso'],
    },
    'vault-warnings': {
      title: 'Un aviso en la Bóveda o en un espacio confidencial',
      summary: 'AVIkeep comprueba que nadie haya cambiado nada a tus espaldas. Esto significan los mensajes.',
      blocks: [
        [
          '**Tu bóveda se modificó fuera de AVIkeep**, o **Lo que hay en este espacio no coincide con su firma**: se cambió, se quitó o se repuso algo que no firmó ningún dispositivo tuyo o de un miembro.',
          '**Tu bóveda volvió a una versión anterior**, o **Este espacio es más antiguo que la última vez que lo viste**: el servidor tiene un estado más antiguo que el que ya habías visto.',
        ],
        '¿Se acaba de restaurar tu servidor desde una copia de seguridad? Pregunta al administrador. Entonces esa es la razón habitual, y puedes aceptar el estado después de revisarlo. Falta lo que se añadió desde esa copia.',
        '¿Nadie ha restaurado nada? No lo aceptes. No te fíes de los elementos que nombra el mensaje, y avisa a tu administrador.',
      ],
      action: 'Abrir la Bóveda',
      keywords: ['aviso', 'manipulación', 'cambiado', 'versión antigua', 'firma', 'integridad', 'restaurado'],
    },
    // ── Espacio de trabajo ──
    'workspace-create': {
      title: 'Escribir documentos, hojas de cálculo y presentaciones',
      summary: 'Privados por defecto: solo tú puedes leerlos hasta que los compartas.',
      blocks: [
        [
          'Abre el **Espacio** y elige **Documento en blanco**, **Hoja de cálculo en blanco** o **Presentación en blanco**, o una plantilla.',
          'Ponle un nombre y empieza a escribir. Se guarda solo.',
        ],
        'Se conservan las versiones anteriores, y puedes volver a una. En las presentaciones, **Presentar** muestra las diapositivas a pantalla completa, y puedes descargarlas como archivo de PowerPoint.',
        'El Espacio de trabajo no tiene papelera: un documento eliminado desaparece para siempre, con todas sus versiones.',
      ],
      action: 'Abrir el Espacio de trabajo',
      keywords: ['documento', 'hoja de cálculo', 'presentación', 'diapositivas', 'escribir', 'crear', 'plantilla', 'powerpoint'],
    },
    'workspace-share': {
      title: 'Compartir un documento privado',
      summary: 'La persona recibe su propia clave, creada en tu navegador.',
      blocks: [
        [
          'Abre el menú del documento y elige **Compartir**.',
          'Escribe el nombre o la dirección de un compañero y elige **Puede ver** o **Puede editar**.',
          'La primera vez, comparad el número de seguridad por teléfono o en persona. Si los dos veis el mismo, no hay nadie en medio.',
        ],
        'Encontrará el documento en **Compartidos**. Sigue cifrado de extremo a extremo: el servidor tampoco puede leerlo ahora.',
      ],
      action: 'Abrir el Espacio de trabajo',
      keywords: ['compartir documento', 'colaborar', 'editor', 'lector', 'número de seguridad'],
    },
    'workspace-remove-access': {
      title: 'Quitar a alguien el acceso a un documento',
      summary: 'Elige entre quitar el acceso o, además, cambiar la clave.',
      blocks: [
        'En **Compartir**, quita a la persona y elige una de las dos opciones:',
        [
          '**Quitar y cambiar la clave**: no podrá leer este documento ni ningún cambio futuro. Todos los que siguen en la lista reciben la clave nueva automáticamente.',
          '**Solo quitar el acceso**: es más rápido, pero conserva la clave de lo que hay ahora en el documento.',
        ],
        'Si a esa persona le ha podido quedar una copia que te preocupa, usa **Quitar y cambiar la clave**.',
      ],
      action: 'Abrir el Espacio de trabajo',
      keywords: ['quitar acceso', 'dejar de compartir', 'revocar', 'rotación de clave', 'dejar de compartir documento'],
    },
    'workspace-invitations': {
      title: 'Compartir con alguien que aún no está listo',
      summary: 'Un enlace de invitación sirve para una persona, una vez, durante 7 días.',
      blocks: [
        'Quien nunca abrió el Espacio de trabajo, o aún no tiene cuenta, no tiene una clave con la que compartir. Entonces la ventana para compartir ofrece **Crear un enlace de invitación**.',
        [
          'Copia el enlace enseguida: solo se muestra esta vez. Contiene la clave del documento, así que envíalo solo a la persona a la que va dirigido.',
          'Funciona solo con una cuenta de esa dirección de correo exacta. Las cuentas las crea el administrador.',
          '**Cancelar invitación**, en la misma ventana, lo inutiliza.',
        ],
      ],
      action: 'Abrir el Espacio de trabajo',
      keywords: ['invitar', 'invitación', 'enlace', 'externo', 'nuevo compañero', 'sin cuenta', 'invitación caducada'],
    },
    'workspace-import-office': {
      title: 'Abrir archivos de Word, Excel y PowerPoint',
      summary: 'Elige el editor privado o una copia exacta en el editor de Office.',
      blocks: [
        'En el Espacio de trabajo, elige **Importar** y escoge un archivo de Word, Excel, PowerPoint, texto, Markdown o CSV. Para los archivos de Office eliges cómo se edita:',
        [
          '**Editor privado** (recomendado): cifrado de extremo a extremo. El archivo se lee en tu navegador y solo llegan datos cifrados al servidor. Se conservan el diseño, las imágenes, las formas, las tablas y las notas; las animaciones, los gráficos, los vídeos y las macros, no.',
          '**Editor de Office, copia exacta**: tu archivo original se abre exactamente como en Office, pero el servidor puede leer este documento. Más adelante puedes devolverlo al cifrado de extremo a extremo.',
        ],
        'Los formatos antiguos (.doc, .xls, .ppt) no se pueden importar: guárdalos antes como .docx, .xlsx o .pptx.',
      ],
      action: 'Abrir el Espacio de trabajo',
      keywords: ['importar', 'docx', 'xlsx', 'pptx', 'word', 'excel', 'powerpoint', 'office', 'onlyoffice', 'convertir'],
    },
    'workspace-conflicts': {
      title: '«Otra persona guardó primero»',
      summary: 'Qué hacer cuando dos personas cambian un documento a la vez.',
      blocks: [
        'Tus cambios siguen ahí: no se ha perdido nada. Elige **Conservar mis cambios** para que tu versión sea la actual, o **Cargar su versión**. En ambos casos, la otra versión se conserva en el historial del documento.',
      ],
      action: 'Abrir el Espacio de trabajo',
      keywords: ['conflicto', 'otra persona guardó primero', 'sobrescribir', 'cambios perdidos', 'versión'],
    },
    // ── Copias de seguridad ──
    'backup-create-plan': {
      title: 'Hacer copia de seguridad de una carpeta de tu ordenador',
      summary: 'Copias cifradas y con versiones que se ejecutan según una programación.',
      blocks: [
        [
          'Abre **Copias** en la barra lateral y elige **Crear un plan de copia**.',
          'Elige la carpeta que quieres copiar.',
          'Elige cuándo se ejecuta: manualmente, cada hora, a diario o cada semana.',
        ],
        'Cada versión se cifra en tu dispositivo antes de subirse. Después de cada ejecución, se restaura de prueba una muestra de archivos y se comprueba, así sabes que la copia funciona antes de necesitarla.',
        'Las copias programadas necesitan Chrome, Edge u Opera en un ordenador, con AVIkeep abierto en una pestaña. En otros navegadores, una copia solo se ejecuta cuando la inicias tú y eliges la carpeta.',
      ],
      action: 'Abrir Copias de seguridad',
      keywords: ['copia de seguridad', 'copias', 'backup', 'programar', 'copia de carpeta', 'copia automática', 'sincronizar'],
    },
    'backup-restore': {
      title: 'Restaurar archivos desde una copia',
      summary: 'Recupera un archivo, una carpeta entera o una versión anterior.',
      blocks: [
        'Abre el plan, elige una versión y restáurala **En una carpeta de este dispositivo**, **Como archivo ZIP** o archivo por archivo. Siempre se crea una carpeta nueva, así que una restauración nunca sobrescribe los archivos que tienes ahora.',
        'Desde otro ordenador puedes explorar y restaurar las versiones de un plan. Para trasladar allí el plan, elige **Copiar en su lugar una carpeta de este dispositivo**: entonces deja de ejecutarse en el primer ordenador.',
      ],
      action: 'Abrir Copias de seguridad',
      keywords: ['restaurar', 'recuperar archivos', 'versión anterior', 'versión antigua', 'zip', 'otro ordenador'],
    },
    'backup-protection': {
      title: 'Protección contra ransomware, bloqueos y versiones',
      summary: 'Cómo Copias de seguridad conserva una copia buena incluso cuando algo sale mal.',
      blocks: [
        [
          '**Protección contra ransomware**: si de repente los archivos parecen cifrados o desaparecen, la ejecución se detiene antes de guardar nada y tu última copia buena queda fijada. Si los cambios eran tuyos, elige **Estos cambios son míos: guardarlos**.',
          '**Bloqueo de copias**: cada versión nueva puede bloquearse durante un periodo. Nadie puede borrarla durante ese tiempo, ni siquiera con tu contraseña. Las versiones bloqueadas siguen ocupando almacenamiento hasta que termina el bloqueo.',
          '**Versiones que conservar**: las versiones antiguas se van espaciando con el tiempo; las más recientes y las bloqueadas se conservan siempre.',
        ],
      ],
      action: 'Abrir Copias de seguridad',
      keywords: ['ransomware', 'protección', 'bloqueo', 'retención', 'versiones que conservar', 'inmutable'],
    },
    // ── IA de AVIkeep ──
    'ai-getting-started': {
      title: 'Trabajar con el asistente',
      summary: 'Haz preguntas o deja que trabaje con tus archivos y documentos.',
      blocks: [
        [
          'Abre **IA**, elige un modelo y escribe lo que necesitas.',
          'Para preguntas, usa **Chat**. Con **Agente** también puede buscar, ordenar, escribir y cambiar cosas en tus archivos y documentos.',
          'Pregunta antes de ver tus archivos o documentos, y muestra cada cambio antes de que lo apruebes. Muchos se pueden deshacer después.',
        ],
        '**XWork** es un segundo agente para trabajos más grandes con documentos. Hace enseguida los cambios pequeños, cada uno con **Deshacer**, y pregunta antes de algo mayor.',
        'Un asistente puede equivocarse. Comprueba lo que importa.',
        '¿La lista de modelos está vacía? Entonces no hay ninguno configurado en este servidor, o tu empresa no permite la IA de otras compañías. Pregunta a tu administrador.',
      ],
      action: 'Abrir AVIkeep AI',
      keywords: ['ia', 'asistente', 'agente', 'xwork', 'chat', 'modelo', 'claude', 'gpt', 'gemini', 'ollama'],
    },
    'ai-privacy': {
      title: 'Qué ve el asistente, y adónde va',
      summary: 'Tú decides qué puede leer un modelo.',
      blocks: [
        [
          'Un modelo que funciona en este servidor lo deja todo en este servidor. Lo dice su nombre.',
          'Un modelo de otra compañía, como Claude, GPT o Gemini, recibe tus mensajes y lo que compartes en la conversación. Solo funciona si tu empresa lo permite; en un servidor nuevo está desactivado.',
          'Antes de leer tus archivos o documentos se te pregunta, en cada conversación.',
          'Nunca ve tu Bóveda ni un espacio confidencial.',
        ],
        'Las conversaciones guardadas están cifradas de extremo a extremo. Eliminar una la borra para siempre.',
      ],
      action: 'Abrir AVIkeep AI',
      keywords: ['privacidad ia', 'datos', 'terceros', 'anthropic', 'openai', 'google', 'modelo local'],
    },
    // ── administration ──
    'admin-people': {
      title: 'Añadir personas, y qué pasa cuando se van',
      summary: 'Las cuentas se crean aquí. Nadie puede registrarse por su cuenta.',
      blocks: [
        [
          'Abre **Administración → Personas** y elige **Añadir persona**.',
          'Escribe el nombre, el correo y el rol, y cuánto puede almacenar.',
          'Dale la primera contraseña en persona o por teléfono. Se muestra una vez y vale 7 días. La primera vez que entre, elegirá la suya.',
        ],
        'Los roles:',
        [
          '**Miembro**: sus propias cosas y lo que se comparte con él.',
          '**Auditor**: ve además las personas, las normas, las alertas y el registro de auditoría, pero no cambia nada.',
          '**Administrador**: gestiona además miembros, grupos, carpetas de equipo, enlaces y normas.',
          '**Propietario**: todo, incluidas las copias de seguridad, los ajustes del servidor y los demás administradores. Ten dos.',
        ],
        '¿Alguien se va? **Suspender cuenta** cierra su sesión y lo conserva todo. **Eliminar cuenta** pregunta si sus archivos quedan como carpeta de equipo. Su Bóveda, sus documentos privados y sus copias de carpetas se eliminan en cualquier caso: deja que antes saque lo que la empresa necesita.',
      ],
      action: 'Abrir Personas',
      keywords: ['añadir usuario', 'cuenta nueva', 'empleado', 'rol', 'auditor', 'propietario', 'suspender', 'baja'],
    },
    'admin-help-people': {
      title: 'Ayudar a alguien que no puede entrar',
      summary: 'Qué puedes hacer en la página de una persona y qué le cuesta.',
      blocks: [
        '**Contraseña olvidada.** Con su clave de recuperación lo hace la propia persona, con **¿Olvidaste tu contraseña?** en la página de inicio de sesión, y no pierde nada. Sin ella, elige **Restablecer contraseña**: recibe de ti una primera contraseña nueva. Sus archivos siguen ahí. Su Bóveda, sus documentos privados, sus conversaciones con la IA y sus copias de carpetas solo se abren con la contraseña antigua o la clave de recuperación; si no encuentra ninguna, se eliminan.',
        '**Teléfono perdido.** Primero un código de respaldo o una clave de acceso. Si no tiene ninguno, elige **Restablecer los dos factores**.',
        '**Portátil robado, o un inicio de sesión extraño.** Elige **Cerrar todas sus sesiones** y haz que ponga una contraseña nueva.',
        'Asegúrate de que es de verdad esa persona quien lo pide, mejor en persona o por teléfono. Quien te convenza de restablecer algo se queda con la cuenta. A la persona se le avisa de cada restablecimiento, y queda en el registro de auditoría.',
      ],
      action: 'Abrir Personas',
      keywords: ['restablecer contraseña', 'restablecer 2fa', 'empleado bloqueado', 'teléfono perdido', 'portátil robado'],
    },
    'admin-open-files': {
      title: 'Abrir los archivos de alguien como administrador',
      summary: 'Para emergencias: con un motivo, por tiempo limitado, y queda registrado.',
      blocks: [
        [
          'Abre a la persona en **Personas**, o la carpeta de equipo en **Carpetas de equipo**, y elige **Abrir archivos**.',
          'Da un motivo y di por cuánto tiempo, de 5 minutos a 8 horas.',
        ],
        'Puedes mirar y descargar, pero no cambiar ni eliminar. Todo lo que abres queda en el registro de auditoría. El acceso termina solo, cuando lo terminas tú y cuando cierras la sesión.',
        'Si son los archivos propios de alguien, se le avisa enseguida, con tu nombre y tu motivo. En una carpeta de equipo solo queda registrado.',
        'Un propietario puede impedirlo para los archivos personales, en **Normas**. La Bóveda, los espacios confidenciales, los documentos privados y las copias de carpetas nunca se pueden abrir así.',
      ],
      action: 'Ver los archivos abiertos',
      keywords: ['acceder a archivos', 'emergencia', 'motivo', 'investigación', 'compañero enfermo'],
    },
    'admin-rules': {
      title: 'Normas para todos',
      summary: 'Lo que todos deben cumplir en este servidor, reunido en un solo lugar.',
      blocks: [
        '**Administración → Normas** decide, entre otras cosas:',
        [
          'si todos necesitan los dos factores, y tras cuánto tiempo sin uso se cierra la sesión;',
          'desde qué redes se puede entrar;',
          'quién puede crear enlaces públicos, por cuánto tiempo y si necesitan contraseña;',
          'si se puede usar la IA de otras compañías, y si los administradores pueden abrir archivos personales;',
          'cuánto puede almacenar cada persona, y cuánto se guardan la papelera, las versiones antiguas y el registro de auditoría.',
        ],
        'Los enlaces que esperan aprobación están en **Administración → Enlaces públicos**.',
        'Piénsalo bien antes de limitar las redes: en casa o de viaje ya no entra nadie, tampoco tú.',
      ],
      action: 'Abrir las normas',
      keywords: ['política', 'ajustes', 'red', 'direcciones ip', 'exigir 2fa', 'aprobación', 'cuota', 'conservación'],
    },
    'admin-backups-and-log': {
      title: 'Copias de seguridad y registro de auditoría',
      summary: 'Dos cosas que conviene mirar antes de necesitarlas.',
      blocks: [
        '**Copias de seguridad.** El servidor hace una copia de sí mismo cada noche. Los propietarios las encuentran en **Administración → Copias de seguridad**.',
        [
          'Anota la clave de las copias con **Mostrar la clave** y guárdala en otro sitio que no sea este servidor. Sin ella no se puede abrir ninguna copia.',
          'Guarda las copias en otro disco, o en otro lugar. La página avisa si están en el mismo disco que los archivos.',
          'La restauración se hace con un comando en el servidor. La página lo muestra. Pruébalo una vez en otro ordenador antes de necesitarlo.',
        ],
        '**Registro de auditoría.** Anota quién entró y quién abrió, compartió, cambió o eliminó qué. Cada entrada está firmada y ligada a la anterior, así que los cambios se notan: **Comprobar ahora** lo comprueba todo. **Exportar** lo guarda, con firmas si quieres.',
        'Una copia contiene también las Bóvedas y los espacios confidenciales, pero solo cifrados. La clave de las copias no los abre.',
      ],
      action: 'Abrir las copias de seguridad',
      keywords: ['copia de seguridad', 'restaurar', 'clave', 'recuperación', 'auditoría', 'registro', 'exportar', 'cumplimiento'],
    },
    // ── Ajustes ──
    'language-and-region': {
      title: 'Cambiar el idioma, la zona horaria y el formato de fecha',
      summary: 'Usa AVIkeep en tu idioma, con las fechas y horas escritas a tu manera.',
      blocks: [
        '**Configuración → Idioma** cambia AVIkeep entre English, Français, Español, Deutsch, Italiano, Português, Türkçe y Русский.',
        '**Configuración → Región y hora** establece tu **Zona horaria** (automática o la que elijas), tu **Región**, el **Formato de fecha**, el **Formato de hora** y el **Primer día de la semana**. Una vista previa muestra el resultado antes de guardar.',
      ],
      action: 'Abrir la configuración de idioma',
      keywords: ['idioma', 'traducir', 'traducción', 'español', 'inglés', 'francés', 'alemán', 'italiano', 'portugués', 'turco', 'ruso', 'zona horaria', 'formato de fecha', '24 horas', 'semana', 'hora'],
    },
    'appearance': {
      title: 'Cambiar el aspecto de AVIkeep',
      summary: 'Modo claro u oscuro, color de acento, tamaño del texto y animaciones.',
      blocks: [
        'Abre **Configuración → Apariencia** para elegir:',
        [
          '**Display Mode** (modo de visualización): Light (claro), Dark (oscuro), Midnight (negro puro) o System, que sigue a tu dispositivo.',
          '**Accent Color** (color de acento) para botones, enlaces y selecciones, o un ajuste predefinido.',
          '**Font Size** (tamaño del texto): Small, Default o Large.',
          '**Border Radius** (redondeo de las esquinas): de Sharp a Pill.',
          '**Quitar animaciones**, si el movimiento te distrae o tu dispositivo va lento.',
        ],
      ],
      action: 'Abrir Apariencia',
      keywords: ['tema', 'modo oscuro', 'modo claro', 'color', 'tamaño de fuente', 'tamaño del texto', 'animaciones', 'accesibilidad', 'contraste'],
    },
    'notification-settings': {
      title: 'Elegir qué mensajes recibes',
      summary: 'Tres interruptores, y algunos mensajes que llegan siempre.',
      blocks: [
        '**Configuración → Notificaciones** tiene un interruptor para los inicios de sesión desde un dispositivo nuevo, para lo que otros comparten contigo y para el almacenamiento casi lleno.',
        'Los mensajes sobre tu contraseña, los dos factores, tus claves de acceso, tu clave de recuperación y tu Bóveda llegan siempre. También los de un administrador que abrió tus archivos. Así notas lo que no has hecho tú.',
        'Los correos solo llegan si este servidor puede enviarlos. En la aplicación, los mensajes están en la campana.',
      ],
      action: 'Abrir Notificaciones',
      keywords: ['notificaciones', 'correos', 'avisos', 'cancelar', 'silenciar', 'campana'],
    },
    // ── Solución de problemas ──
    'ask-your-administrator': {
      title: 'Pide ayuda a tu administrador',
      summary: 'Quién puede ayudarte con este servidor y qué enviarle.',
      blocks: [
        'AVIkeep funciona en un servidor privado, sin un servicio de soporte detrás. Quien administra el servidor, normalmente la persona que te dio tu cuenta, es quien puede ayudarte.',
        [
          'Al final de un artículo o de una solución guiada, elige **Copiar los detalles técnicos**.',
          'Pégalos en un mensaje para tu administrador y cuenta qué estabas haciendo y qué pasó en su lugar.',
          'Añade una captura de pantalla del error, si la hay.',
        ],
        'Los detalles indican la versión de la aplicación, tu navegador y tu dispositivo. Nunca contienen una contraseña, una clave ni un archivo. Elige **Ver qué se copia** para leerlos antes.',
        'No envíes contraseñas, claves de recuperación, códigos de respaldo ni elementos de la bóveda. Nadie los necesita para ayudarte.',
      ],
      action: 'Abrir la página de estado',
      keywords: ['contacto', 'soporte', 'ayuda', 'informar de un problema', 'error', 'administrador', 'quién administra este servidor', 'hablar con alguien', 'detalles técnicos'],
    },
    'service-status': {
      title: 'Comprueba si AVIkeep funciona con normalidad',
      summary: 'La página de estado muestra comprobaciones en directo y el historial de disponibilidad.',
      blocks: [
        'La página **Estado** del Centro de ayuda muestra si la base de datos, el almacenamiento de archivos y (cuando está activado) el editor de Office responden, y con qué rapidez.',
        [
          'El servidor se comprueba a sí mismo cada 5 minutos y guarda 90 días de historial.',
          'Un día gris significa que no se registró ninguna comprobación, por ejemplo mientras el propio servidor estaba desconectado o reiniciándose.',
          'El mantenimiento programado y los avisos del administrador se muestran arriba.',
        ],
      ],
      action: 'Abrir la página de estado',
      keywords: ['estado', 'caído', 'caída', 'no funciona', 'lento', 'disponibilidad', 'mantenimiento', 'incidencia'],
    },
    'cant-sign-in': {
      title: 'No puedo iniciar sesión',
      summary: 'Contraseña errónea, un código que falta o una puerta cerrada: qué hacer en cada caso.',
      blocks: [
        [
          '**Correo o contraseña erróneos**: mira si hay erratas o mayúsculas activadas. ¿Olvidaste la contraseña? Usa **¿Olvidaste tu contraseña?** con tu clave de recuperación.',
          '**Un código que no tienes**: usa un código de respaldo o una clave de acceso, o elige **¿Has perdido el teléfono y los códigos de respaldo?**.',
          '**Demasiados intentos**: espera 15 minutos y vuelve a intentarlo.',
          '**La primera contraseña ya no vale**: sirve 7 días. Pide una nueva al administrador.',
          '**No desde esta red, o cuenta suspendida**: solo tu administrador puede cambiarlo.',
        ],
      ],
      action: 'Iniciar la ayuda para entrar',
      keywords: ['iniciar sesión', 'no puedo entrar', 'bloqueado', 'contraseña errónea', 'suspendida', 'red', 'vpn'],
    },
    'upload-failed': {
      title: 'Un archivo no se sube',
      summary: 'Qué dice el mensaje y qué ayuda.',
      blocks: [
        [
          '**Demasiado grande**: un archivo puede tener hasta 10 GB, salvo que tu empresa haya puesto otro límite. Divídelo o pregunta a tu administrador.',
          '**No queda espacio suficiente aquí.**: libera espacio, o pide más a tu administrador.',
          '**El disco del servidor está lleno. Avisa a tu administrador.**: no puedes hacer nada por tu cuenta. Tus archivos están a salvo.',
          '**Se para a medio camino**: deja la pestaña abierta y comprueba la conexión. Sigue solo, o empieza otra vez: lo que ya llegó no se envía dos veces.',
        ],
      ],
      action: 'Iniciar la ayuda para subir',
      keywords: ['error al subir', 'subida parada', 'demasiado grande', 'almacenamiento lleno', 'red', 'reintentar'],
    },
    'page-didnt-load': {
      title: '«Esta parte de AVIkeep no se cargó»',
      summary: 'Normalmente llegó una actualización mientras tu pestaña estaba abierta. Recarga la página.',
      blocks: [
        'Cuando AVIkeep se actualiza con una pestaña abierta, esa pestaña ya no puede cargar las partes que aún no ha usado. Se recarga sola una vez; si el mensaje sigue, elige **Recargar la página**.',
        'El mismo mensaje aparece cuando se corta la conexión. Vuelve a conectarte y recarga. Tus datos no se ven afectados: un error en pantalla no cambia nada de lo guardado en tu cuenta.',
        'Si sigue pasando, abre **Detalles técnicos** en la pantalla de error, cópialos y envíalos a tu administrador.',
      ],
      action: 'Abrir la página de estado',
      keywords: ['página de error', 'algo salió mal', 'página en blanco', 'no se cargó', 'recargar', 'fallo', 'pantalla blanca', 'actualización'],
    },
    'vault-locked-screen': {
      title: 'Por qué AVIkeep vuelve a pedir tu contraseña o tu PIN',
      summary: 'Es la cerradura de lo que solo tú puedes leer.',
      blocks: [
        '**Escribe tu contraseña**: este navegador aún no tiene la clave de tus cosas cifradas, por ejemplo tras dos semanas, en un navegador nuevo o tras entrar con una clave de acceso que no puede abrirlas. Tu contraseña las abre aquí. No se ha perdido nada.',
        '**La Bóveda pide su PIN** cada vez que se ha bloqueado: tras un rato sin uso, tras cerrar la sesión y en cada pestaña nueva.',
        'Una clave de acceso marcada como **Sin contraseña** inicia la sesión y abre todo de una vez, salvo la Bóveda.',
      ],
      action: 'Abrir la Bóveda',
      keywords: ['desbloquear', 'bloqueado', 'pide la contraseña otra vez', 'pin', 'falta la clave', 'navegador nuevo'],
    },
    'email-code-not-arriving': {
      title: 'El código por correo no ha llegado',
      summary: 'Mira en spam, espera un momento y pide un código nuevo.',
      blocks: [
        [
          'Mira en la carpeta de spam o correo no deseado, y en las demás pestañas de tu buzón.',
          'Espera un minuto: algunos proveedores entregan con retraso.',
          'Elige **Reenviar código**. Solo sirve el código más reciente, durante 10 minutos.',
          '¿Es correcta la dirección? Si no, elige **Cancelar el cambio** y escribe la correcta. Tu dirección antigua sigue sirviendo hasta que confirmes la nueva.',
          '¿Sigue sin llegar? Pregunta a tu administrador. Si el servidor no puede enviar correos, el código está en su registro.',
        ],
      ],
      keywords: ['sin correo', 'código no recibido', 'correo de verificación', 'spam', 'reenviar'],
    },
  },
  guides: {
    'sign-in': {
      title: 'No puedo iniciar sesión',
      summary: 'Averigua por qué y vuelve a entrar en tu cuenta.',
      nodes: {
        what: {
          question: '¿Qué pasa cuando intentas entrar?',
          options: [
            'Dice que mi correo o mi contraseña son erróneos',
            'Pide un código que no puedo obtener',
            'Dice que hubo demasiados intentos',
            'Dice algo de la red, de una cuenta suspendida o de una contraseña caducada',
            'He entrado, pero dice «Escribe tu contraseña»',
          ],
        },
        password: {
          question: '¿Seguro que el correo y la contraseña son correctos?',
          hint: 'Mira si hay erratas, mayúsculas activadas u otra distribución del teclado.',
          options: [
            'Sí, he olvidado mi contraseña',
            'Era una errata, ya funciona',
          ],
        },
        recoveryKey: {
          question: '¿Tienes tu clave de recuperación?',
          hint: 'La guardaste la primera vez que entraste: en papel, en un archivo o en otro gestor de contraseñas.',
          options: [
            'Sí',
            'No',
          ],
        },
        recover: {
          title: 'Pon una contraseña nueva con tu clave de recuperación',
          body: [
            'En la página de inicio de sesión, elige **¿Olvidaste tu contraseña?** y escribe tu correo, tu clave de recuperación y una contraseña nueva.',
            'No se pierde nada. Se cierra la sesión en todos tus dispositivos, y tu clave de recuperación sigue sirviendo.',
          ],
        },
        noKey: {
          question: '¿Hay otra forma de entrar?',
          options: [
            'Una clave de acceso',
            'Tengo la sesión abierta en otro dispositivo',
            'Ninguna',
          ],
        },
        passkeyIn: {
          title: 'Entra con la clave de acceso',
          body: [
            'Si está marcada como **Sin contraseña**, lo abre todo. Crea enseguida una clave de recuperación nueva en **Configuración → Seguridad y autenticación** y úsala para poner una contraseña nueva.',
            'Si AVIkeep pide igualmente tu contraseña, esa clave de acceso no puede abrir tus cosas cifradas. Tus archivos sí están abiertos.',
          ],
        },
        otherDevice: {
          title: 'Primero pon allí tus cosas a salvo',
          body: [
            'No cierres la sesión en ese dispositivo. Exporta tu Bóveda con **Importar / Exportar** y descarga los documentos privados que necesites.',
            'Después pide a tu administrador que restablezca tu contraseña. Tus archivos y carpetas de equipo se quedan. Lo que estaba cifrado de extremo a extremo empieza vacío, y vuelves a importar tus contraseñas.',
          ],
        },
        lost: {
          title: 'Pide a tu administrador que restablezca tu contraseña',
          body: [
            'Tus archivos y tus carpetas de equipo siguen igual.',
            'Tu Bóveda, tus documentos privados, tus conversaciones con la IA y tus copias de carpetas no se pueden abrir sin tu contraseña antigua o tu clave de recuperación, tampoco por el administrador. Búscalas otra vez. Si encuentras una, escríbela la próxima vez que entres, y todo estará ahí de nuevo.',
          ],
        },
        totp: {
          question: '¿Conservas algo de esto?',
          options: [
            'Mi aplicación de autenticación, pero rechaza los códigos',
            'Un código de respaldo',
            'Una clave de acceso',
            'Nada de esto',
          ],
        },
        clock: {
          title: 'Ajusta el reloj del teléfono',
          body: [
            'Los códigos dependen de la hora. Pon la fecha y la hora del teléfono en automático y escribe el código más reciente de la entrada AVIkeep.',
            'Cada código sirve una sola vez. Si acabas de usar uno, espera al siguiente.',
          ],
        },
        useBackup: {
          title: 'Entra con un código de respaldo',
          body: [
            'Escríbelo donde la página de inicio de sesión pide el código. Cada uno sirve una vez.',
            'Después abre **Configuración → Seguridad y autenticación**, elige **Usar otra app de autenticación** y configura tu teléfono nuevo.',
          ],
        },
        usePasskey: {
          title: 'Entra con la clave de acceso',
          body: [
            'Elige **Iniciar sesión con una clave de acceso** en la página de inicio de sesión. No necesita código.',
          ],
        },
        noFactor: {
          title: 'Usa tu clave de recuperación',
          body: [
            'Elige **¿Has perdido el teléfono y los códigos de respaldo?** donde se pide el código. Tu contraseña y tu clave de recuperación juntas desactivan los dos factores, para que puedas configurarlos de nuevo.',
            '¿Tampoco tienes la clave de recuperación? Pide a tu administrador que restablezca los dos factores.',
          ],
        },
        locked: {
          title: 'Espera 15 minutos',
          body: [
            'Tras 10 intentos erróneos, el inicio de sesión se cierra 15 minutos. Después vuelve a funcionar solo.',
            'Si no eran tuyos, alguien está adivinando. Cambia tu contraseña cuando hayas entrado y activa la autenticación de dos factores.',
          ],
        },
        rules: {
          title: 'Pregunta a tu administrador',
          body: [
            'Tu empresa decide desde qué redes se puede entrar y quién tiene cuenta. Conéctate a su red o VPN, o pregunta a tu administrador.',
            'Una primera contraseña vale 7 días. Si la tuya ha caducado, te dan una nueva.',
          ],
        },
        unlock: {
          title: 'Escribe tu contraseña una vez',
          body: [
            'Este navegador aún no tiene la clave de tus cosas cifradas. Tu contraseña las abre, y no se ha perdido nada.',
          ],
        },
        solved: {
          title: 'Bien',
          body: [
            'Con una clave de acceso no tendrás que escribir ninguna contraseña la próxima vez.',
          ],
          action: 'Abrir la seguridad',
        },
      },
    },
    'two-factor': {
      title: 'Problemas con la autenticación de dos factores',
      summary: 'Códigos rechazados, un teléfono nuevo o pocos códigos de respaldo.',
      nodes: {
        what: {
          question: '¿Cuál es el problema?',
          options: [
            'Mi app de autenticación da códigos que se rechazan',
            'Voy a cambiar de teléfono',
            'He perdido mi teléfono',
            'He usado la mayoría de mis códigos de respaldo',
          ],
        },
        clock: {
          title: 'Corrige la hora de tu teléfono',
          body: [
            'Los códigos dependen de la hora. Configura la fecha y la hora de tu teléfono en automático y prueba con el código más reciente.',
            'Asegúrate de estar mirando la entrada de AVIkeep en tu app de autenticación.',
          ],
        },
        newPhone: {
          title: 'Traslada la autenticación de dos factores mientras aún tienes el teléfono antiguo',
          body: [
            'Abre **Configuración → Seguridad y autenticación** y elige **Usar otra app de autenticación**. Confirma con tu contraseña y un código del teléfono antiguo, y después escanea el código QR con el nuevo.',
            'Guarda los nuevos códigos de respaldo: los antiguos dejan de funcionar.',
          ],
          action: 'Abrir Seguridad y autenticación',
        },
        lost: {
          question: '¿Todavía puedes iniciar sesión con un código de respaldo o una clave de acceso?',
          options: [
            'Sí',
            'No',
          ],
        },
        secure: {
          title: 'Configura tu teléfono nuevo',
          body: [
            'Justo después de iniciar sesión, abre **Configuración → Seguridad y autenticación**, elige **Usar otra app de autenticación** y escanea el código QR con tu teléfono nuevo.',
            'Los códigos del teléfono perdido dejan de funcionar. Guarda los nuevos códigos de respaldo: los anteriores también dejan de funcionar.',
            'Plantéate añadir una clave de acceso en el mismo lugar: es otra forma de entrar que no necesita la app de autenticación.',
          ],
          action: 'Abrir Seguridad y autenticación',
        },
        stuck: {
          title: 'Usa tu clave de recuperación',
          body: [
            'Donde la página de inicio de sesión pide el código, elige **¿Has perdido el teléfono y los códigos de respaldo?** Tu contraseña y tu clave de recuperación, juntas, desactivan los dos factores, para que puedas iniciar sesión y volver a configurarlos.',
            '¿Tampoco tienes la clave de recuperación? Pide al administrador de este servidor que restablezca los dos factores por ti.',
          ],
        },
        codes: {
          title: 'Consigue una nueva serie de códigos de respaldo',
          body: [
            'Abre **Configuración → Seguridad y autenticación → Códigos de respaldo** y elige **Regenerar códigos de respaldo**. Confirmas con tu contraseña y un código de tu app de autenticación.',
            'Los códigos antiguos dejan de funcionar en cuanto se crean los nuevos.',
          ],
          action: 'Abrir Seguridad y autenticación',
        },
      },
    },
    'upload': {
      title: 'Problemas al subir archivos',
      summary: 'Arregla un archivo que no se sube.',
      nodes: {
        what: {
          question: '¿Qué dice el mensaje?',
          options: [
            'El archivo es demasiado grande',
            'No queda espacio suficiente aquí',
            'El disco del servidor está lleno. Avisa a tu administrador',
            'Falla, o se para a medio camino',
          ],
        },
        tooLarge: {
          title: 'El archivo supera el tamaño máximo',
          body: [
            'Un archivo puede tener hasta 10 GB, salvo que tu empresa haya puesto otro límite.',
            'Divide un archivo comprimido muy grande en varias partes, o pregunta a tu administrador.',
          ],
        },
        quota: {
          title: 'Libera espacio e inténtalo de nuevo',
          body: [
            'Vacía la **Papelera**: lo que hay ahí todavía cuenta, igual que las versiones anteriores de los archivos.',
            '**Lens → Limpieza** encuentra duplicados, archivos grandes y archivos antiguos.',
          ],
          action: 'Abrir Space Lens',
        },
        diskFull: {
          title: 'Avisa a tu administrador',
          body: [
            'El servidor ya no tiene sitio para nadie. Tus archivos están a salvo.',
            'Cuando vuelva a haber sitio, empieza la subida otra vez.',
          ],
        },
        network: {
          question: '¿Falla siempre, con cualquier archivo?',
          options: [
            'Solo a veces, o con un archivo grande',
            'Siempre, incluso con archivos pequeños',
          ],
        },
        retry: {
          title: 'Inténtalo de nuevo con una conexión estable',
          body: [
            'Deja la pestaña abierta hasta el final y no dejes que el ordenador entre en suspensión.',
            'Después elige otra vez el mismo archivo, si puedes sin VPN ni proxy. Un archivo grande sigue donde se paró.',
          ],
        },
        always: {
          title: 'Puede que el servidor tenga un problema',
          body: [
            'Mira primero la página de estado. Si allí todo está en verde, envía los detalles técnicos de abajo a tu administrador.',
          ],
          action: 'Abrir la página de estado',
        },
      },
    },
    'share-link': {
      title: 'Un enlace público no funciona',
      summary: 'Para quien creó el enlace y para quien lo recibió.',
      nodes: {
        who: {
          question: '¿Qué pasa?',
          options: [
            'Alguien no puede abrir un enlace que envié',
            'No puedo abrir un enlace que recibí',
            'No puedo crear un enlace',
          ],
        },
        state: {
          question: '¿Qué pone junto al enlace?',
          hint: 'Encuentras tus enlaces en Archivos, en Compartidos → Enlaces públicos.',
          options: [
            'Activo',
            'Caducado',
            'Agotado',
            'Pendiente de aprobación',
            'Otra cosa, o no está',
          ],
        },
        address: {
          title: 'Envía la dirección otra vez',
          body: [
            'Elige **Copiar enlace** y envíala de nuevo, mejor en un mensaje sencillo. Algunas aplicaciones cortan las direcciones largas o quitan lo que sigue al #, y entonces el enlace no se abre.',
            '¿La página pide una contraseña? Envíala también, por otro medio que el enlace.',
          ],
        },
        renew: {
          title: 'Dale más tiempo, o más descargas',
          body: [
            'Elige **Cambiar los ajustes del enlace** y pon una fecha de fin posterior o un número mayor de descargas. La dirección sigue siendo la misma.',
          ],
          action: 'Abrir los enlaces compartidos',
        },
        pending: {
          title: 'Un administrador tiene que aprobarlo',
          body: [
            'Tu empresa quiere ver los enlaces públicos antes de que se abran. Se te avisa en cuanto se decida.',
          ],
        },
        closed: {
          title: 'Haz lo que dice la lista',
          body: [
            'Dice por qué está cerrado un enlace: por ejemplo, necesita una contraseña o su archivo está en la papelera. Pon la contraseña o devuelve el archivo a su sitio.',
            'Un enlace eliminado no se puede recuperar. Crea uno nuevo.',
          ],
        },
        received: {
          title: 'Pregunta a quien lo envió',
          body: [
            'Copia otra vez la dirección entera, hasta el último carácter. A menudo falta una parte.',
            'Si la página dice que el enlace ha caducado o está agotado, solo puede cambiarlo quien lo creó.',
          ],
        },
        create: {
          title: 'Tu empresa decide sobre los enlaces públicos',
          body: [
            'Puede desactivarlos, pedir la aprobación de un administrador o exigir una contraseña y una fecha de fin. La ventana para compartir dice qué vale para ti.',
            'En una carpeta de equipo, solo las personas con el rol **Puede gestionar** pueden crear enlaces.',
          ],
        },
      },
    },
    'vault-access': {
      title: 'La Bóveda no se abre',
      summary: 'Un PIN olvidado, demasiados intentos erróneos o elementos que no encuentras.',
      nodes: {
        what: {
          question: '¿Cuál es el problema?',
          options: [
            'He olvidado mi PIN',
            'Demasiados PIN erróneos, o el PIN está desactivado',
            'Pide un código de mi aplicación de autenticación, y no lo tengo',
            'Se abre, pero faltan elementos',
          ],
        },
        pin: {
          title: 'Restablece el PIN',
          body: [
            'Elige **¿Olvidaste el PIN?** y confirma con la contraseña de tu cuenta, y con un código de tu aplicación de autenticación si usas los dos factores.',
            'Después eliges un PIN nuevo. Tus elementos siguen igual, y la Bóveda se bloquea en tus otros dispositivos.',
          ],
          action: 'Abrir la Bóveda',
        },
        cooldown: {
          title: 'Espera, o restablece el PIN',
          body: [
            'A partir del 5.º PIN erróneo hay que esperar: primero 1 minuto, después el doble cada vez. El mensaje dice cuándo puedes volver a intentarlo.',
            'Tras el 10.º, el PIN deja de funcionar. Elige **Restablecer con mi contraseña** para poner uno nuevo. Si esos intentos no eran tuyos, cambia también la contraseña de tu cuenta.',
          ],
        },
        code: {
          title: 'Configura otra vez tu aplicación de autenticación',
          body: [
            'La Bóveda no acepta códigos de respaldo. Usa uno para iniciar sesión y configura tu teléfono nuevo en **Configuración → Seguridad y autenticación**. A partir de entonces sus códigos abren la Bóveda.',
          ],
          action: 'Abrir la seguridad',
        },
        missing: {
          title: 'Mira en todas las carpetas',
          body: [
            'Elige **Todas las carpetas**, vacía el campo de búsqueda y quita los filtros.',
            'Los elementos eliminados no se pueden recuperar. Si exportaste tu Bóveda antes, puedes importar ese archivo.',
            '¿Avisa la propia Bóveda de que falta algo o de que se cambió? Entonces no lo aceptes hasta saber por qué.',
          ],
        },
      },
    },
  },
}

export default es
