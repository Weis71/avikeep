import type en from '../en/setup'

const setup: Record<keyof typeof en, string> = {
  'setup.checking': 'Comprobando este servidor…',
  'setup.title': 'Configura tu servidor',
  'setup.subtitle': 'Crea la primera cuenta de este servidor de AVIkeep. Aquí nadie puede registrarse por su cuenta: después, tú decides quién tiene una cuenta.',
  'setup.companySection': 'Tu empresa',
  'setup.company': 'Nombre de la empresa',
  'setup.companyHint': 'Todos lo ven en la página de inicio de sesión. Puedes cambiarlo más tarde.',
  'setup.adminSection': 'Tu cuenta',
  'setup.adminHint': 'Serás la persona propietaria: gestionas el servidor y todas las cuentas. Tu contraseña nunca sale de este navegador.',
  'setup.fullName': 'Nombre completo',
  'setup.email': 'Correo electrónico',
  'setup.codeSection': 'Código de configuración',
  'setup.code': 'Código de configuración de un solo uso',
  'setup.codeHint': 'El instalador lo mostró al terminar. ¿Lo perdiste? Vuelve a ejecutarlo (no cambia nada) o busca «Setup code» en el registro del servidor.',
  'setup.submit': 'Configurar el servidor',
  'setup.submitting': 'Configurando el servidor…',

  'setup.closedTitle': 'Este servidor ya está configurado',
  'setup.closedBody': 'Ya tiene propietario, así que esta página está cerrada. Inicia sesión o pide una cuenta a tu administrador.',
  'setup.closedMeanwhile': 'Este servidor se acaba de configurar, así que esta página ya está cerrada.',
  'setup.goSignIn': 'Ir a iniciar sesión',

  'setup.doneTitle': 'Tu servidor está listo',
  'setup.doneBody': 'Inicia sesión con la cuenta que acabas de crear. Lo primero que recibes es una clave de recuperación: anótala y guárdala en un lugar seguro.',
  'setup.done2fa': 'La autenticación de dos factores es obligatoria para los propietarios: justo después de tu clave de recuperación, la configuras con una aplicación de autenticación.',
  'setup.signIn': 'Iniciar sesión',

  'setup.err.code': 'Este código de configuración no es correcto. El servidor crea uno nuevo cada vez que se reinicia: usa el último.',
  'setup.err.codeFormat': 'Un código de configuración tiene 20 letras y números, en cuatro grupos de cinco.',
  'setup.err.company': 'Escribe un nombre de empresa de hasta 80 caracteres.',
  'setup.err.name': 'Escribe tu nombre (hasta 100 caracteres).',
  'setup.err.email': 'Escribe una dirección de correo electrónico válida.',
  'setup.err.rateLimited': 'Demasiados intentos. Espera un minuto y vuelve a intentarlo.',
  'setup.err.generic': 'Algo salió mal. Vuelve a intentarlo.',
}

export default setup
