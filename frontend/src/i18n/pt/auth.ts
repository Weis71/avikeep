import type en from '../en/auth'

const auth: Record<keyof typeof en, string> = {
  'login.showPassword': 'Mostrar senha',
  'login.hidePassword': 'Ocultar senha',
  'login.capsLock': 'O Caps Lock está ativado',
  'login.ruleMet': 'Atendida',
  'login.ruleNotMet': 'Não atendida',
  'login.changeLanguage': 'Mudar idioma',
  'lang.failed': 'Não foi possível carregar este idioma. Verifique sua conexão e tente de novo.',
  'login.signedOut.idle': 'Sua sessão foi encerrada porque esta página ficou um tempo sem uso. Entre novamente para continuar.',
  'login.signedOut.suspended': 'Sua conta foi suspensa. Fale com seu administrador.',
  'login.signedOut.ended': 'Sua sessão terminou. Isso acontece quando você a encerra em outro dispositivo ou troca a senha, quando um administrador a encerra ou depois de muito tempo.',
  'login.suspended': 'Esta conta está suspensa. Fale com seu administrador.',
  'login.suspendedReason': 'Esta conta está suspensa: {{reason}}',
  'login.networkBlocked': 'Você não pode entrar a partir desta rede. Conecte-se pela rede ou VPN da sua empresa, ou fale com seu administrador.',
  'login.passkeyNeeded': 'A senha está certa, mas esta conta também precisa da passkey. Use “Entrar com uma passkey”.',
  'login.passkeyLost': 'Perdeu sua passkey?',
  'login.subtitle.company': 'Entre em {{company}}.',
  'login.side.headline': 'Os arquivos da sua empresa, no seu próprio servidor.',
  'login.side.lead': 'Compartilhe e trabalhe em equipe como sempre. O que é confidencial recebe uma tranca que só as pessoas escolhidas podem abrir.',
  'login.side.point1': 'Sua senha nunca sai do seu navegador. O servidor só recebe uma prova feita a partir dela.',
  'login.side.point2': 'O Cofre e os espaços confidenciais são trancados no seu navegador. Nem um administrador consegue abri-los.',
  'login.side.point3': 'Todos os outros arquivos são criptografados no servidor, e os administradores podem gerenciá-los. Cada abertura de arquivo fica registrada.',
  'error.pwWeak': 'É fácil demais de adivinhar. Nomes, datas e palavras comuns contam pouco: quatro palavras sem relação funcionam bem.',
  'pwRule.hard': 'Difícil de adivinhar',
  'login.sealedAlt': 'Exemplo: o arquivo «Salaries-2026.xlsx» em um espaço confidencial e o que o servidor guarda dele: nome e conteúdo, ambos selados.',
  'login.sealedDevice': 'Em um espaço confidencial',
  'login.sealedServer': 'O que o servidor guarda',
  'login.sealedNote': 'Nome e conteúdo selados no seu navegador',
  'login.sealedExample': 'Exemplo',
}

export default auth
