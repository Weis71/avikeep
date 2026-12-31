import type en from '../en/auth'

const auth: Record<keyof typeof en, string> = {
  'login.showPassword': 'Mostrar contraseña',
  'login.hidePassword': 'Ocultar contraseña',
  'login.capsLock': 'Las mayúsculas están activadas',
  'login.ruleMet': 'Cumplida',
  'login.ruleNotMet': 'No cumplida',
  'login.changeLanguage': 'Cambiar de idioma',
  'lang.failed': 'No se pudo cargar este idioma. Comprueba tu conexión e inténtalo de nuevo.',
  'login.signedOut.idle': 'Se cerró tu sesión porque esta página no se usó durante un rato. Inicia sesión de nuevo para continuar.',
  'login.signedOut.suspended': 'Tu cuenta se ha suspendido. Pregunta a tu administrador.',
  'login.signedOut.ended': 'Tu sesión ha terminado. Ocurre cuando la cierras desde otro dispositivo o cambias tu contraseña, cuando la termina un administrador o después de mucho tiempo.',
  'login.suspended': 'Esta cuenta está suspendida. Pregunta a tu administrador.',
  'login.suspendedReason': 'Esta cuenta está suspendida: {{reason}}',
  'login.networkBlocked': 'No puedes iniciar sesión desde esta red. Conéctate a través de la red o la VPN de tu empresa, o pregunta a tu administrador.',
  'login.passkeyNeeded': 'La contraseña es correcta, pero esta cuenta también necesita su clave de acceso. Usa «Iniciar sesión con una clave de acceso».',
  'login.passkeyLost': '¿Has perdido tu clave de acceso?',
  'login.subtitle.company': 'Inicia sesión en {{company}}.',
  'login.side.headline': 'Los archivos de tu empresa, en tu propio servidor.',
  'login.side.lead': 'Comparte y trabaja en equipo como siempre. Lo confidencial lleva un cierre que solo pueden abrir las personas que elijas.',
  'login.side.point1': 'Tu contraseña nunca sale de tu navegador. El servidor solo recibe una prueba hecha con ella.',
  'login.side.point2': 'La Bóveda y los espacios confidenciales se cierran en tu navegador. Ni siquiera un administrador puede abrirlos.',
  'login.side.point3': 'Los demás archivos están cifrados en el servidor y los administradores pueden gestionarlos. Cada vez que se abre un archivo queda registrada.',
  'error.pwWeak': 'Es demasiado fácil de adivinar. Los nombres, las fechas y las palabras comunes cuentan poco: cuatro palabras sin relación funcionan bien.',
  'pwRule.hard': 'Difícil de adivinar',
  'login.sealedAlt': 'Ejemplo: el archivo «Salaries-2026.xlsx» en un espacio confidencial y lo que el servidor guarda de él: su nombre y su contenido, ambos sellados.',
  'login.sealedDevice': 'En un espacio confidencial',
  'login.sealedServer': 'Lo que guarda el servidor',
  'login.sealedNote': 'Nombre y contenido sellados en tu navegador',
  'login.sealedExample': 'Ejemplo',
}

export default auth
