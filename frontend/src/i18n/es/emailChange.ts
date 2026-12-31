import type en from '../en/emailChange'

const emailChange: Record<keyof typeof en, string> = {
  'emailChange.title': 'Confirma tu nueva dirección',
  'emailChange.sent': 'Introduce el código de 6 dígitos enviado a {{email}}.',
  'emailChange.inLog': 'Este servidor no envía correos. El código para {{email}} está en el registro del servidor: pídeselo al administrador.',
  'emailChange.until': 'Hasta entonces no cambia nada: sigues iniciando sesión con {{email}}.',
  'emailChange.expiry': 'Un código sirve durante 10 minutos. Sin él, el cambio termina solo a las 24 horas.',
  'emailChange.confirm': 'Confirmar dirección',
  'emailChange.cancel': 'Cancelar el cambio',
  'emailChange.resentLog': 'Hay un código nuevo en el registro del servidor.',
  'emailChange.done': 'Tu nueva dirección está confirmada. Úsala la próxima vez que inicies sesión.',
  'emailChange.cancelled': 'El cambio se ha cancelado. Tu dirección sigue siendo la misma.',
  'emailChange.over': 'Este cambio ya no está pendiente. Si todavía lo quieres, vuelve a introducir la nueva dirección.',
  'emailChange.taken': 'Ese correo electrónico ya está en uso.',
  'emailChange.invalid': 'Introduce una dirección de correo válida.',
  'emailChange.limit': 'Has pedido demasiados códigos hoy. Inténtalo más tarde.',
  'emailChange.same': 'Esa ya es tu dirección.',
  'emailChange.noMail': 'Este servidor no puede enviar correos, así que no se puede confirmar una dirección nueva. Un administrador puede cambiarla por ti.',
  'emailChange.start': 'Cambiar dirección',
  'emailChange.newAddress': 'Nueva dirección',
}

export default emailChange
