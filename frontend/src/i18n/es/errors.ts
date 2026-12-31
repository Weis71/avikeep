import type en from '../en/errors'

const errors: Record<keyof typeof en, string> = {
  'crash.pageTitle': 'Algo salió mal en esta página',
  'crash.pageBody': 'AVIkeep encontró un problema inesperado al mostrar esta página. Volver a intentarlo suele solucionarlo.',
  'crash.panelTitle': 'No se pudo mostrar esta sección',
  'crash.panelBody': 'Algo salió mal en esta parte de la página. Todo lo demás en AVIkeep sigue funcionando.',
  'crash.failedAgain': 'Volvió a ocurrir. Recargar la página suele solucionarlo.',
  'crash.safe': 'Tus archivos, contraseñas y ajustes están a salvo. Un error en pantalla no cambia nada de lo que está guardado en tu cuenta.',
  'crash.updatingTitle': 'Recargando AVIkeep',
  'crash.updatingBody': 'Esta pestaña se está recargando para obtener la última versión de AVIkeep. Solo tarda un momento.',
  'crash.staleTitle': 'Esta parte de AVIkeep no se cargó',
  'crash.staleBody': 'Puede que AVIkeep se haya actualizado mientras esta pestaña estaba abierta, o que la conexión se cortara un momento. Recarga la página para continuar.',
  'crash.offlineTitle': 'Estás sin conexión',
  'crash.offlineBody': 'Esta parte de AVIkeep necesita conexión para cargarse. Vuelve a conectarte y recarga la página.',
  'crash.tryAgain': 'Reintentar',
  'crash.reload': 'Recargar la página',
  'crash.home': 'Volver a AVIkeep',
  'crash.details': 'Detalles técnicos',
  'crash.detailsHint': 'Si vuelve a ocurrir, envía estos detalles al administrador de este servidor.',
  'crash.copy': 'Copiar detalles',
  'crash.copied': 'Copiado',
}

export default errors
