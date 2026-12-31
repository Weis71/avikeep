import type en from '../en/errors'

const errors: Record<keyof typeof en, string> = {
  'crash.pageTitle': 'Algo deu errado nesta página',
  'crash.pageBody': 'O AVIkeep encontrou um problema inesperado ao mostrar esta página. Tentar de novo costuma resolver.',
  'crash.panelTitle': 'Não foi possível mostrar esta seção',
  'crash.panelBody': 'Algo deu errado nesta parte da página. O resto do AVIkeep continua funcionando.',
  'crash.failedAgain': 'Aconteceu de novo. Recarregar a página costuma resolver.',
  'crash.safe': 'Seus arquivos, senhas e configurações estão seguros. Um erro na tela não altera nada do que está salvo na sua conta.',
  'crash.updatingTitle': 'Recarregando o AVIkeep',
  'crash.updatingBody': 'Esta aba está recarregando para obter a versão mais recente do AVIkeep. Leva só um instante.',
  'crash.staleTitle': 'Esta parte do AVIkeep não carregou',
  'crash.staleBody': 'O AVIkeep pode ter sido atualizado enquanto esta aba estava aberta, ou a conexão caiu por um momento. Recarregue a página para continuar.',
  'crash.offlineTitle': 'Você está offline',
  'crash.offlineBody': 'Esta parte do AVIkeep precisa de conexão para carregar. Conecte-se de novo e recarregue a página.',
  'crash.tryAgain': 'Tentar de novo',
  'crash.reload': 'Recarregar página',
  'crash.home': 'Voltar ao AVIkeep',
  'crash.details': 'Detalhes técnicos',
  'crash.detailsHint': 'Se isso continuar acontecendo, envie estes detalhes ao administrador deste servidor.',
  'crash.copy': 'Copiar detalhes',
  'crash.copied': 'Copiado',
}

export default errors
