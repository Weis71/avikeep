import type en from '../en/setup'

const setup: Record<keyof typeof en, string> = {
  'setup.checking': 'Verificando este servidor…',
  'setup.title': 'Configure seu servidor',
  'setup.subtitle': 'Crie a primeira conta deste servidor AVIkeep. Ninguém pode se cadastrar aqui por conta própria: depois, você decide quem recebe uma conta.',
  'setup.companySection': 'Sua empresa',
  'setup.company': 'Nome da empresa',
  'setup.companyHint': 'Todos o veem na página de entrada. Você pode mudá-lo depois.',
  'setup.adminSection': 'Sua conta',
  'setup.adminHint': 'Você será o proprietário: gerencia o servidor e todas as contas. Sua senha nunca sai deste navegador.',
  'setup.fullName': 'Nome completo',
  'setup.email': 'E-mail',
  'setup.codeSection': 'Código de configuração',
  'setup.code': 'Código de configuração de uso único',
  'setup.codeHint': 'O instalador mostrou o código ao terminar. Perdeu? Execute-o de novo (ele não altera nada) ou procure “Setup code” no registro do servidor.',
  'setup.submit': 'Configurar o servidor',
  'setup.submitting': 'Configurando o servidor…',

  'setup.closedTitle': 'Este servidor já está configurado',
  'setup.closedBody': 'Ele já tem um proprietário, então esta página está fechada. Entre, ou peça uma conta ao seu administrador.',
  'setup.closedMeanwhile': 'Este servidor acabou de ser configurado, então esta página agora está fechada.',
  'setup.goSignIn': 'Ir para o login',

  'setup.doneTitle': 'Seu servidor está pronto',
  'setup.doneBody': 'Entre com a conta que você acabou de criar. A primeira coisa que você recebe é uma chave de recuperação: anote-a e guarde-a em um lugar seguro.',
  'setup.done2fa': 'Para proprietários, a autenticação de dois fatores é obrigatória: logo depois da sua chave de recuperação, você a configura com um aplicativo autenticador.',
  'setup.signIn': 'Entrar',

  'setup.err.code': 'Este código de configuração não está correto. O servidor cria um novo a cada reinício: use o mais recente.',
  'setup.err.codeFormat': 'Um código de configuração tem 20 letras e números, em quatro grupos de cinco.',
  'setup.err.company': 'Digite um nome de empresa de até 80 caracteres.',
  'setup.err.name': 'Digite seu nome (até 100 caracteres).',
  'setup.err.email': 'Digite um endereço de e-mail válido.',
  'setup.err.rateLimited': 'Tentativas demais. Aguarde um minuto e tente novamente.',
  'setup.err.generic': 'Algo deu errado. Tente novamente.',
}

export default setup
