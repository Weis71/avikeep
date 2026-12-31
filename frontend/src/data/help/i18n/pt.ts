// ─── Help Center in Portuguese (Brazil) ───────────────────────────────────────────────────
// Text only, laid over the English articles and guides (see ../locale.ts): one
// entry per English article and guide, block by block and node by node, with
// the same numbers, limits and steps. Labels in **bold** are what this
// language's UI shows; screens that are still English-only keep the English
// label. `npm test` (tests/help-translations.test.ts) checks the shape.

import type { HelpTranslation } from '../locale'

const pt: HelpTranslation = {
  articles: {
    // ── Primeiros passos ──
    'tour-of-avikeep': {
      title: 'Um passeio rápido pelo AVIkeep',
      summary: 'Para que serve cada parte do AVIkeep e onde encontrá-la.',
      blocks: [
        'O AVIkeep funciona no servidor da sua própria empresa. As partes dele ficam na barra à esquerda ou, no celular, na parte de baixo da tela.',
        [
          '**Arquivos**: seus próprios arquivos, suas pastas de equipe e o que outras pessoas compartilham com você.',
          '**Espaço**: documentos, planilhas e apresentações privados, criptografados de ponta a ponta.',
          '**Cofre**: suas senhas, notas e códigos de uso único, e os espaços confidenciais de que você participa.',
          '**Lens**: o que ocupa seu armazenamento e o que pode sair.',
          '**IA**: um assistente que pode trabalhar com seus arquivos e documentos quando você permite.',
          '**Cópias**: backups criptografados de pastas do seu computador.',
        ],
        'Sua foto, no topo, abre um menu com **Configurações** e **Ajuda**. Quem cuida do servidor também encontra **Administração** ali.',
      ],
      action: 'Ir para Arquivos',
      keywords: ['visão geral', 'começar', 'novo', 'produtos', 'navegação', 'menu'],
    },
    'first-steps': {
      title: 'O que fazer primeiro',
      summary: 'Alguns minutos para nunca perder o acesso.',
      blocks: [
        [
          'Escolha sua própria senha no primeiro acesso. Ninguém mais deve conhecê-la, nem o administrador que criou sua conta.',
          'Guarde sua chave de recuperação no papel ou em outro gerenciador de senhas. Se você esquecer a senha, só essa chave abre seu Cofre e seus documentos privados.',
          'Ative a autenticação de dois fatores em **Configurações → Segurança e acesso** e guarde os 10 códigos de backup em um lugar seguro.',
          'Adicione uma passkey na mesma página. Assim você entra com a impressão digital, o rosto ou o PIN do aparelho.',
          'Escolha o idioma e o formato das datas em **Configurações → Idioma** e **Configurações → Região e hora**.',
          'Abra o **Cofre** uma vez e defina um PIN. É o lugar para o que só você, ou poucas pessoas, podem ler.',
        ],
      ],
      action: 'Abrir configurações de segurança',
      keywords: ['lista', 'configuração', 'proteger', 'primeiros passos', 'começar', 'primeiro acesso', 'conta nova'],
    },
    // ── Conta ──
    'update-your-profile': {
      title: 'Mudar seu nome, sua foto ou seu e-mail',
      summary: 'Tudo isso fica no seu perfil.',
      blocks: [
        [
          'Abra **Configurações → Perfil da conta**.',
          'Corrija seu **Nome completo** e salve.',
          'Escolha **Enviar foto** para uma imagem ou **Remover foto de perfil** para voltar às iniciais.',
          'Para um novo e-mail, escolha **Alterar endereço**. Você confirma com um código.',
        ],
        'A página também mostra sua função, o ID da sua conta e o que aconteceu com ela recentemente.',
      ],
      action: 'Abrir o perfil da conta',
      keywords: ['avatar', 'imagem', 'foto', 'nome', 'renomear', 'perfil', 'mudar e-mail'],
    },
    'change-your-password': {
      title: 'Mudar sua senha',
      summary: 'Definir uma nova enquanto você está conectado.',
      blocks: [
        [
          'Abra **Configurações → Segurança e acesso** e procure **Alterar senha**.',
          'Digite a senha atual, um código do aplicativo autenticador se os dois fatores estiverem ativos, e a nova senha.',
          'Escolha **Atualizar senha**. Seus outros aparelhos são desconectados. Tudo o que você guardou e sua chave de recuperação continuam como estão.',
        ],
        'Uma senha precisa de pelo menos 12 caracteres e deve ser difícil de adivinhar. Quatro ou cinco palavras sem relação são melhores que uma curta com caracteres especiais.',
        'Esqueceu a atual? Use **Esqueceu a senha?** na página de entrada, com sua chave de recuperação.',
      ],
      action: 'Abrir a segurança',
      keywords: ['mudar senha', 'nova senha', 'senha forte', 'regras'],
    },
    'forgot-password': {
      title: 'Esqueci minha senha',
      summary: 'Defina uma nova com sua chave de recuperação. Nada se perde.',
      blocks: [
        [
          'Na página de entrada, escolha **Esqueceu a senha?**.',
          'Digite seu e-mail, sua chave de recuperação e uma nova senha.',
          'Entre com a nova senha.',
        ],
        'Seus arquivos, seu Cofre e seus documentos continuam como estão. Todos os seus aparelhos são desconectados. A chave de recuperação continua valendo: guarde-a de novo no lugar seguro. A autenticação de dois fatores continua ativa.',
        'Não tem nenhuma das duas? Uma passkey marcada como **Sem senha** também ajuda: entre com ela e crie na hora uma nova chave de recuperação em **Configurações → Segurança e acesso**.',
        'Sem senha, sem chave de recuperação e sem uma passkey assim, peça a um administrador para redefinir sua senha. Seus arquivos e pastas de equipe continuarão lá. Mas ninguém mais poderá abrir seu Cofre, seus documentos privados, suas conversas com a IA e os backups das suas pastas, e você recomeçará com eles vazios.',
      ],
      action: 'Ajuda guiada para entrar',
      keywords: ['esqueci', 'senha perdida', 'redefinir', 'recuperar', 'bloqueado', 'senha redefinida pelo administrador'],
    },
    'verify-your-email': {
      title: 'Usar um novo e-mail',
      summary: 'O novo endereço vale assim que você digita o código enviado para ele.',
      blocks: [
        [
          'Abra **Configurações → Perfil da conta**, escolha **Alterar endereço** e digite o novo endereço.',
          'Digite na mesma página o código de 6 dígitos enviado para lá.',
        ],
        'Até lá nada muda: você entra com o endereço antigo. Um código vale 10 minutos, e **Reenviar código** envia outro. Uma mudança que ninguém confirma termina sozinha depois de 24 horas.',
        'Se este servidor não consegue enviar e-mails, o código fica apenas no registro dele. Peça ao administrador. Um administrador também pode mudar seu endereço para você.',
      ],
      action: 'Abrir o perfil da conta',
      keywords: ['verificação', 'verificar', 'código', 'confirmar e-mail', 'mudar e-mail', 'novo e-mail'],
    },
    'download-your-data': {
      title: 'Ver o que está guardado sobre você, ou sair',
      summary: 'Baixe o que o servidor sabe sobre você, e o que acontece quando sua conta é encerrada.',
      blocks: [
        '**Configurações → Dados e privacidade → Baixar meus dados** salva um arquivo com sua conta, seus acessos e sessões, seu armazenamento e quantos itens seu Cofre tem. Ele não contém arquivos nem segredos: baixe os arquivos em **Arquivos** e suas senhas com **Importar / Exportar** no Cofre.',
        'Você não pode excluir sua conta por conta própria, porque ela pertence à sua empresa. Peça a um administrador. Ele decide se seus arquivos são excluídos ou ficam como pasta de equipe. Seu Cofre, seus documentos privados, suas conversas com a IA e os backups das suas pastas são sempre excluídos com a conta: salve antes o que ainda precisar.',
      ],
      action: 'Abrir Dados e privacidade',
      keywords: ['exportar', 'lgpd', 'cópia dos dados', 'excluir conta', 'encerrar conta', 'sair da empresa'],
    },
    'login-history': {
      title: 'Ver onde sua conta foi usada',
      summary: 'Confira os logins e acessos recentes para identificar qualquer coisa que você não reconheça.',
      blocks: [
        '**Configurações → Dados e privacidade → Histórico de login e acesso** lista os logins e acessos à sua conta, com a última vez em que cada um foi visto.',
        'Se algo parecer errado: altere sua senha, encerre as sessões que você não reconhece em **Configurações → Segurança e acesso → Sessões ativas** e ative a autenticação de dois fatores.',
      ],
      action: 'Abrir Dados e privacidade',
      keywords: ['histórico', 'atividade', 'logins', 'registro de acesso', 'dispositivos', 'suspeito'],
    },
    // ── Segurança e login ──
    'how-encryption-works': {
      title: 'Dois tipos de armazenamento, e quem pode ler o quê',
      summary: 'Sua empresa pode gerenciar os arquivos comuns. O que é confidencial ninguém abre sem uma chave.',
      blocks: [
        [
          '**Arquivos e pastas de equipe**: são criptografados nos discos do servidor, com chaves que o servidor tem. Assim sua empresa pode gerenciá-los, recuperá-los e fazer cópias. Um administrador pode abri-los, mas só com um motivo, por tempo limitado, e isso fica registrado.',
          '**O Cofre, os espaços confidenciais, os documentos do Espaço de trabalho, as conversas com a IA e os backups de pastas** são trancados no seu navegador antes do envio (criptografia de ponta a ponta). O servidor os guarda, mas não consegue lê-los, e um administrador também não.',
        ],
        'O que só você ou poucas pessoas podem ler, como salários, contratos ou fichas de funcionários, vai para o Cofre ou para um espaço confidencial.',
        'Se você perder a senha, a chave de recuperação e todas as passkeys marcadas como **Sem senha**, ninguém mais poderá abrir o que está criptografado de ponta a ponta. Não há porta dos fundos, nem para o administrador.',
        'Resta um limite: o servidor também entrega este aplicativo. Quem controla o servidor poderia mudá-lo, então use só um servidor de pessoas em quem você confia.',
      ],
      action: 'Ver o que os administradores podem ver',
      keywords: ['criptografia', 'ponta a ponta', 'privacidade', 'segurança', 'chaves', 'quem pode ver meus arquivos'],
    },
    'turn-on-two-factor': {
      title: 'Ativar a autenticação de dois fatores',
      summary: 'Peça um código do seu celular além da senha ao entrar.',
      blocks: [
        [
          'Abra **Configurações → Segurança e acesso**.',
          'Em **Autenticação de dois fatores**, escolha **Configurar 2FA**. O AVIkeep pode pedir sua senha mais uma vez.',
          'Escaneie o código QR com um app autenticador ou digite nele a chave secreta.',
          'Para concluir, digite o código de 6 dígitos que o app mostra.',
          'Guarde seus 10 códigos de backup em um lugar seguro, longe do celular.',
        ],
        'Para desativá-la depois, você confirma com sua senha e um código do app ou de backup. Para um celular novo, escolha **Usar outro app autenticador** em vez disso.',
      ],
      action: 'Abrir Segurança e acesso',
      keywords: ['2fa', 'dois fatores', 'verificação em duas etapas', 'mfa', 'autenticador', 'totp', 'google authenticator', 'otp', 'código', 'configurar 2FA'],
    },
    'backup-codes': {
      title: 'Usar e renovar seus códigos de backup',
      summary: 'Códigos de uso único que permitem entrar quando seu app autenticador não está disponível.',
      blocks: [
        'Ao ativar a autenticação de dois fatores, você recebe 10 códigos de backup. Cada um funciona uma vez, no lugar de um código do app.',
        '**Configurações → Segurança e acesso → Códigos de backup** mostra quantos ainda restam. Escolha **Regenerar códigos de backup** para receber um novo conjunto: você confirma com sua senha e um código, e os códigos antigos param de funcionar na hora.',
      ],
      action: 'Abrir Segurança e acesso',
      keywords: ['códigos de backup', 'códigos de recuperação', 'celular perdido', 'códigos 2fa', 'uso único'],
    },
    'lost-two-factor-device': {
      title: 'Perdi o celular com meu aplicativo autenticador',
      summary: 'Volte a entrar com um código de backup, uma passkey ou sua chave de recuperação, e configure o novo celular.',
      blocks: [
        [
          'Na página de entrada, digite um código de backup no lugar do código do aplicativo. Cada um vale uma vez. Ou entre com uma passkey.',
          'Sem código de backup e sem passkey? Escolha **Perdeu o celular e os códigos de backup?** na página de entrada. Sua senha e sua chave de recuperação juntas desativam os dois fatores e removem suas passkeys.',
          'Depois de entrar, abra **Configurações → Segurança e acesso** e configure os dois fatores no novo celular, com **Usar outro app autenticador** se ainda estiverem ativos. Os códigos do celular antigo deixam de funcionar.',
        ],
        'A chave de recuperação substitui uma coisa perdida, não duas. Se você não a tem, ou acabou de usá-la para uma senha esquecida, peça a um administrador para redefinir os dois fatores. Isso não abre nada do que é criptografado de ponta a ponta.',
      ],
      action: 'Ajuda guiada',
      keywords: ['celular perdido', 'novo celular', 'celular roubado', 'sem código', 'redefinir'],
    },
    'passkeys': {
      title: 'Entrar com uma passkey',
      summary: 'Sua impressão digital, seu rosto ou uma chave de segurança no lugar da senha.',
      blocks: [
        [
          'Abra **Configurações → Segurança e acesso → Passkeys** e escolha **Adicionar uma passkey**.',
          'Confirme com sua senha se ela for pedida e siga o que o aparelho disser.',
          'Da próxima vez, escolha **Entrar com uma passkey** na página de entrada. Não é preciso e-mail nem código.',
        ],
        'Você pode ter até 10 passkeys, por exemplo uma por aparelho. Uma passkey marcada como **Sem senha** também abre seus documentos privados, sem sua senha.',
        'Remova uma passkey quando se desfizer de um aparelho. As sessões abertas com ela terminam na hora.',
      ],
      action: 'Abrir a segurança',
      keywords: ['passkey', 'impressão digital', 'rosto', 'chave de segurança', 'sem senha', 'windows hello', 'configurar passkey'],
    },
    'recovery-key': {
      title: 'Sua chave de recuperação',
      summary: 'Ela abre seu Cofre e seus documentos privados se você esquecer a senha.',
      blocks: [
        [
          'Ela é criada no seu navegador no primeiro acesso. O servidor nunca a vê, então ninguém pode enviá-la de novo.',
          'Guarde-a no papel ou em outro gerenciador de senhas, longe da sua senha.',
          'Ela substitui uma única coisa perdida: uma senha esquecida ou, junto com sua senha, um celular perdido. Depois continua valendo.',
        ],
        'Perdeu a chave, mas ainda sabe a senha? Escolha **Criar uma nova chave de recuperação** em **Configurações → Segurança e acesso**. A chave antiga vale até você guardar a nova.',
      ],
      action: 'Abrir a segurança',
      keywords: ['chave de recuperação', 'chave perdida', 'nova chave'],
    },
    'active-sessions': {
      title: 'Sair dos outros aparelhos',
      summary: 'Veja onde você está conectado e encerre o que não reconhecer.',
      blocks: [
        '**Configurações → Segurança e acesso → Sessões ativas** mostra os aparelhos conectados à sua conta, e onde estão se o servidor souber.',
        'Encerre uma com **Revogar sessão**, ou todas as outras de uma vez com **Sair de todos os outros**. Se não reconheceu alguma, mude também sua senha.',
      ],
      action: 'Abrir a segurança',
      keywords: ['sessões', 'aparelhos', 'sair de todos', 'revogar', 'notebook perdido'],
    },
    'suspicious-sign-in': {
      title: 'Senhas erradas e entrada bloqueada',
      summary: 'O que acontece após tentativas erradas, e o que fazer quando não foram suas.',
      blocks: [
        [
          'Após 5 tentativas erradas seguidas você recebe um e-mail, se este servidor puder enviar.',
          'Após 10, a entrada fica fechada por 15 minutos.',
          'Onde você entrou há pouco tempo, tentativas erradas de outras pessoas não bloqueiam você.',
        ],
        'Não foram suas? Então alguém conhece seu e-mail e está adivinhando. Mude sua senha, desconecte os outros aparelhos e ative a autenticação de dois fatores.',
      ],
      action: 'Abrir a segurança',
      keywords: ['bloqueado', 'muitas tentativas', 'e-mail de alerta', 'invadido', 'força bruta', 'atividade suspeita'],
    },
    'stay-safe-from-phishing': {
      title: 'Reconhecer golpes e mensagens falsas',
      summary: 'O que ninguém precisa saber para ajudar você.',
      blocks: [
        'Ninguém precisa da sua senha, da sua chave de recuperação, dos seus códigos de backup, dos seus códigos de dois fatores ou do PIN do cofre para ajudar você: nem o administrador deste servidor, nem alguém que diga trabalhar no AVIkeep. Nunca os compartilhe.',
        [
          'Entre apenas no endereço do AVIkeep que você costuma usar. Confira-o antes de digitar a senha.',
          'Desconfie de mensagens que pressionam você a agir rápido.',
          'Não sabe se uma mensagem é verdadeira? Pergunte ao administrador deste servidor pessoalmente ou por telefone, sem responder à mensagem.',
        ],
      ],
      action: 'Abrir Segurança e acesso',
      keywords: ['phishing', 'golpe', 'fraude', 'e-mail falso', 'falsificação', 'engenharia social'],
    },
    'what-administrators-can-see': {
      title: 'O que os administradores podem ver e o que não podem',
      summary: 'O que pode ler quem cuida deste servidor, e o que fica fechado para eles.',
      blocks: [
        'Fechado para eles:',
        [
          'Seu Cofre, e os nomes do que há nele.',
          'Espaços confidenciais de que não participam: nomes, arquivos e notas.',
          'Seus documentos privados do Espaço de trabalho, suas conversas com a IA e os backups das suas pastas.',
          'Sua senha, seu PIN e sua chave de recuperação. Eles nunca saem do seu navegador.',
        ],
        'Aberto para eles:',
        [
          'Os arquivos e pastas de equipe, depois de abertos com um motivo. Se forem seus próprios arquivos, você fica sabendo na hora quem foi e por quê. Sua empresa também pode impedir isso para arquivos pessoais.',
          'O registro de auditoria: quem entrou e de onde, e quem enviou, abriu, compartilhou ou excluiu o quê.',
          'Seu nome, endereço, função e grupos, quanto armazenamento você usa e quantos espaços confidenciais existem.',
          'Documentos que você abre no editor do Office: esses o próprio servidor pode ler.',
        ],
        'Um administrador pode redefinir sua senha e depois entrar como se fosse você. Você percebe: recebe uma mensagem, sua própria senha deixa de funcionar, e isso fica no registro de auditoria. Mesmo assim, o que é criptografado de ponta a ponta continua fechado.',
      ],
      keywords: ['privacidade', 'administrador', 'acesso', 'o administrador pode ver meus arquivos', 'nomes de arquivos', 'confiança', 'espionar'],
    },
    // ── Arquivos ──
    'upload-files': {
      title: 'Enviar arquivos e pastas',
      summary: 'Solte-os na página ou use o botão Enviar.',
      blocks: [
        [
          'Abra **Arquivos** e vá para a pasta onde eles devem ficar.',
          'Solte arquivos ou pastas na página, ou escolha **Enviar** e depois **Enviar arquivos** ou **Enviar uma pasta**.',
          'Se um nome já existir, escolha **Manter ambos**, **Substituir** ou **Pular**. Com **Substituir**, o arquivo antigo fica guardado como versão anterior.',
        ],
        'Se a conexão cair, o envio continua de onde parou. Um arquivo pode ter até 10 GB, a menos que sua empresa tenha definido outro limite.',
        'Salários, contratos e outras coisas confidenciais vão para um espaço confidencial no **Cofre**, não aqui.',
      ],
      action: 'Ir para Arquivos',
      keywords: ['enviar', 'adicionar arquivos', 'arrastar e soltar', 'pasta', 'arquivo grande', 'retomar'],
    },
    'organize-files': {
      title: 'Manter seus arquivos em ordem',
      summary: 'Pastas, mover, copiar, renomear e favoritos.',
      blocks: [
        [
          '**Nova pasta** cria uma pasta onde você está.',
          'O menu de um arquivo ou de uma pasta tem **Mover para**, **Copiar para** e **Renomear**. Para fazer isso com vários de uma vez, selecione-os antes.',
          '**Favoritar** coloca algo em **Favoritos**, para encontrar rápido.',
        ],
        'Mover algo para outro lugar, por exemplo dos seus arquivos para uma pasta de equipe, encerra o compartilhamento e os links públicos. A partir daí têm acesso as pessoas do novo lugar.',
      ],
      action: 'Ir para Arquivos',
      keywords: ['mover', 'copiar', 'renomear', 'pasta', 'favorito', 'organizar', 'selecionar vários'],
    },
    'find-files': {
      title: 'Encontrar um arquivo',
      summary: 'Pesquise pelo nome, ou veja um só tipo de arquivo.',
      blocks: [
        'Digite parte do nome no campo de busca no topo. Ele procura nos seus arquivos, nas suas pastas de equipe e no que é compartilhado com você.',
        'À esquerda você também pode listar todos os documentos, imagens, vídeos ou áudios. Em **Favoritos** fica o que você marcou.',
        'A busca olha só os nomes, não o que está escrito dentro de um arquivo.',
      ],
      action: 'Ir para Arquivos',
      keywords: ['buscar', 'encontrar', 'filtrar', 'tipo', 'documentos', 'fotos', 'vídeos', 'arquivo perdido'],
    },
    'preview-and-download': {
      title: 'Ver um arquivo ou baixá-lo',
      summary: 'Abra aqui ou salve no seu computador.',
      blocks: [
        'Clique em um arquivo para vê-lo. Imagens, vídeos, áudio, PDF e textos abrem aqui; os outros você pode baixar.',
        '**Baixar**, no menu de um arquivo ou de uma pasta, salva no seu computador. Uma pasta, ou vários arquivos selecionados, vem em um só arquivo ZIP.',
        '**Detalhes** mostra o tamanho, o lugar, quem mudou por último, as versões anteriores e o que aconteceu com ele.',
      ],
      action: 'Ir para Arquivos',
      keywords: ['visualizar', 'abrir', 'ver', 'baixar', 'salvar', 'zip', 'detalhes', 'vídeo', 'pdf'],
    },
    'delete-and-restore': {
      title: 'Excluir arquivos e recuperá-los',
      summary: 'Arquivos excluídos esperam na lixeira antes de sumir de vez.',
      blocks: [
        '**Mover para a lixeira** coloca um arquivo ou uma pasta na **Lixeira**. Lá ninguém pode abri-lo, e os links públicos dele deixam de funcionar.',
        'Para recuperar, abra a lixeira e escolha **Restaurar**. Ele volta ao lugar, com o compartilhamento e os links.',
        'As coisas ficam 30 dias na lixeira, a menos que sua empresa tenha escolhido outro prazo, e até lá ocupam armazenamento. **Excluir de vez** libera o espaço na hora.',
        'O que é excluído de vez não pode ser recuperado aqui. Só um backup do servidor inteiro ainda poderia ter.',
        'Uma pasta de equipe tem sua própria lixeira. Escolha-a no topo, em **Lixeira de**.',
      ],
      action: 'Abrir a lixeira',
      keywords: ['excluir', 'lixeira', 'restaurar', 'recuperar', 'esvaziar lixeira', 'excluído por engano'],
    },
    'import-from-another-cloud': {
      title: 'Trazer seus arquivos de outra nuvem',
      summary: 'Importe uma pasta inteira ou um arquivo ZIP, com tudo o que há dentro.',
      blocks: [
        [
          'Baixe seus arquivos do Google Drive, do Dropbox ou de outro serviço, ou use a pasta que esse serviço mantém no seu computador.',
          'Vá para a pasta onde eles devem ficar e escolha **Importar**.',
          'Escolha **Uma pasta** ou **Um arquivo ZIP**, veja o que foi encontrado e escolha **Iniciar importação**.',
        ],
        'As pastas de dentro ficam como estão. No fim, um relatório mostra cada arquivo que não pôde ser importado, e por quê. No lugar antigo nada é excluído.',
      ],
      action: 'Ir para Arquivos',
      keywords: ['google drive', 'dropbox', 'onedrive', 'mega', 'nextcloud', 'migrar', 'importar', 'zip'],
    },
    'file-versions': {
      title: 'Voltar a uma versão anterior de um arquivo',
      summary: 'Quando um arquivo é substituído, o anterior é guardado.',
      blocks: [
        [
          'Abra o menu do arquivo e escolha **Detalhes**, depois **Versões**.',
          'Baixe uma versão anterior, ou traga-a de volta. A atual passa então a ser uma versão anterior.',
        ],
        'Em geral as últimas 10 versões são guardadas; sua empresa pode definir outro número. Elas contam no armazenamento, e você pode excluir versões de vez.',
      ],
      action: 'Ir para Arquivos',
      keywords: ['versão', 'versão anterior', 'histórico', 'sobrescrito', 'substituído', 'desfazer'],
    },
    'team-folders': {
      title: 'Pastas de equipe',
      summary: 'Pastas que pertencem à empresa, não a uma só pessoa.',
      blocks: [
        'As suas ficam à esquerda, em **Pastas de equipe**. O conteúdo permanece quando alguém sai, e elas têm seu próprio limite de armazenamento.',
        [
          '**Pode ver**: abrir e baixar.',
          '**Pode editar**: também enviar, alterar e mover para a lixeira.',
          '**Pode gerenciar**: também dar acesso, criar links públicos e excluir de vez.',
        ],
        'Uma nova pasta de equipe é criada por um administrador, que também nomeia os gerentes. São eles que decidem depois quem entra, com **Compartilhar**.',
        'Os administradores podem abrir pastas de equipe com um motivo. Para salários e outras coisas confidenciais, use um espaço confidencial no **Cofre**.',
      ],
      action: 'Ir para Arquivos',
      keywords: ['equipe', 'pasta compartilhada', 'departamento', 'pasta da empresa', 'funções', 'permissões'],
    },
    // ── Compartilhamento ──
    'share-a-secure-link': {
      title: 'Enviar um link público a alguém de fora',
      summary: 'Quem tem o link pode abrir o arquivo ou a pasta, sem conta.',
      blocks: [
        [
          'Abra o menu do arquivo ou da pasta e escolha **Compartilhar**, depois **Links públicos**.',
          'Escolha **Novo link**. Você pode definir uma senha, uma data final e um número de downloads, ou permitir só a visualização.',
          'Escolha **Criar link**, copie o endereço e envie.',
        ],
        'Um link funciona para qualquer pessoa que o receba. Defina uma senha e uma data final, e envie a senha por outro caminho que não o do link.',
        'Sua empresa pode exigir uma senha ou uma data final, pedir antes a aprovação de um administrador ou desativar os links públicos. Com colegas, compartilhe diretamente.',
      ],
      action: 'Ir para Arquivos',
      keywords: ['link público', 'compartilhar link', 'externo', 'enviar arquivo', 'senha', 'validade', 'cliente', 'convidado'],
    },
    'manage-shared-links': {
      title: 'Ver, alterar ou remover seus links públicos',
      summary: 'Todos os links que você criou ficam em uma só lista.',
      blocks: [
        'Abra **Compartilhados → Links públicos** em Arquivos. Ali você pode copiar de novo o endereço de um link a qualquer momento.',
        [
          '**Alterar os ajustes do link**: outra senha, data final ou número de downloads.',
          '**Quem usou o link**: quando foi aberto e o que foi baixado.',
          '**Remover link**: ele deixa de funcionar na hora e não pode ser recuperado.',
        ],
        'Os administradores veem quais links existem e podem removê-los.',
      ],
      action: 'Abrir links compartilhados',
      keywords: ['revogar', 'excluir link', 'parar de compartilhar', 'estatísticas', 'downloads', 'validade'],
    },
    'share-link-not-working': {
      title: 'Um link público não abre',
      summary: 'O que a página diz e o que fazer.',
      blocks: [
        [
          '**Este link expirou**: a data final passou.',
          '**Este link está esgotado**: todos os downloads permitidos foram usados.',
          '**Este link ainda não está aberto**: um administrador ainda precisa aprová-lo.',
          '**Este link não funciona**: falta parte do endereço, o link foi removido, ou o arquivo está na lixeira.',
        ],
        'Você recebeu o link? Peça um novo a quem o enviou. Foi você que criou? Encontre-o em **Compartilhados → Links públicos** e mude a data final ou o número de downloads, ou crie um novo.',
      ],
      action: 'Ajuda guiada',
      keywords: ['link quebrado', 'expirado', 'não encontrado', 'link inválido', 'senha do link'],
    },
    'share-with-colleagues': {
      title: 'Compartilhar com colegas',
      summary: 'Dê a uma pessoa, a um grupo ou a toda a empresa acesso a um arquivo ou a uma pasta.',
      blocks: [
        [
          'Abra o menu do arquivo ou da pasta e escolha **Compartilhar**, depois **Pessoas**.',
          'Procure pessoas ou grupos em **Adicionar pessoas ou grupos**.',
          'Escolha o que podem fazer: **Pode ver**, **Pode editar** ou **Pode gerenciar**.',
        ],
        'Eles recebem uma mensagem e encontram o item em **Compartilhados**. O que você mesmo compartilha aparece ali em **Por mim**. Na mesma janela você pode mudar ou retirar o acesso a qualquer momento.',
        'Quem tem acesso a uma pasta também tem a tudo dentro dela, inclusive ao que for adicionado depois.',
      ],
      action: 'Ir para Arquivos',
      keywords: ['compartilhar', 'colega', 'acesso', 'permissão', 'grupo', 'dar acesso', 'parar de compartilhar'],
    },
    // ── Armazenamento ──
    'storage-quota': {
      title: 'O que conta no seu armazenamento',
      summary: 'A barra à esquerda mostra quanto do seu armazenamento está em uso.',
      blocks: [
        [
          'Seus arquivos, também os da lixeira, e as versões anteriores deles.',
          'Os backups de pastas do seu computador.',
          'Seus documentos do Espaço de trabalho e suas conversas com a IA.',
        ],
        'Não contam: seu Cofre, o que outras pessoas compartilham com você e as pastas de equipe. Pastas de equipe e espaços confidenciais têm limites próprios.',
        'Quando está cheio, os envios param até haver espaço de novo. Um administrador pode dar mais a você.',
      ],
      action: 'Abrir o Space Lens',
      keywords: ['armazenamento', 'cota', 'limite', 'cheio', 'espaço usado', 'mais espaço'],
    },
    'space-lens': {
      title: 'Ver o que usa seu armazenamento',
      summary: 'O Space Lens mostra para onde vai o espaço.',
      blocks: [
        [
          '**Visão geral**: tipos de arquivo, em que ritmo cresce e quando estará cheio.',
          '**Mapa**: pastas e arquivos como blocos. Quanto maior o bloco, mais espaço ele usa.',
          '**Limpeza**: a lixeira, os duplicados, os arquivos grandes e os que ninguém altera há muito tempo.',
        ],
        '**Exportar CSV** salva os números como tabela.',
      ],
      action: 'Abrir o Space Lens',
      keywords: ['space lens', 'análise', 'mapa do armazenamento', 'previsão', 'csv', 'maiores arquivos'],
    },
    'free-up-space': {
      title: 'Liberar espaço',
      summary: 'Encontre o que pode sair e recupere o espaço.',
      blocks: [
        [
          'Abra **Lens** e vá para **Limpeza**.',
          'Veja **Duplicados**, **Arquivos grandes** e **Arquivos antigos**. Nos duplicados, **Selecionar sugeridos** marca as cópias a mais.',
          'Escolha **Mover para a lixeira**. O espaço fica livre quando os arquivos saem da lixeira: escolha **Esvaziar a lixeira** se precisar dele agora.',
        ],
        'O Space Lens nunca seleciona por você arquivos com estrela ou compartilhados, e não remove nada sozinho. Arquivos contam como duplicados quando o nome e o tamanho são iguais: olhe antes de excluir.',
      ],
      action: 'Abrir o Space Lens',
      keywords: ['limpar', 'excluir arquivos grandes', 'duplicados', 'armazenamento cheio', 'esvaziar lixeira'],
    },
    // ── Cofre ──
    'vault-getting-started': {
      title: 'Começar com o Cofre',
      summary: 'Um lugar trancado para senhas, notas e códigos que só você pode ler.',
      blocks: [
        [
          'Abra o **Cofre** e escolha um PIN de 6 a 12 dígitos.',
          'Escolha **Adicionar**: **Credencial**, **Nota segura**, **Chave de API**, **Código OTP**, **Arquivo seguro** com texto livre, ou **Chave de recuperação**.',
          'Escolha **Bloquear** quando terminar. O Cofre também se bloqueia sozinho depois de um tempo sem uso.',
        ],
        'Organize os itens em pastas e marque como favorito o que usa com frequência. A aba **Autenticador** mostra seus códigos de uso único; a aba **Espaços confidenciais**, os espaços que você divide com poucas pessoas.',
        'Tudo é criptografado no seu navegador, até os nomes dos itens. Se você perder a senha e a chave de recuperação, ninguém mais poderá abrir o Cofre.',
      ],
      action: 'Abrir o Cofre',
      keywords: ['gerenciador de senhas', 'cofre', 'nota segura', 'chave de api', 'pastas', 'favoritos'],
    },
    'vault-pin': {
      title: 'O PIN do Cofre, e quando ele se bloqueia',
      summary: 'O que acontece após PINs errados, e como definir um novo.',
      blocks: [
        'O servidor conta os PINs errados. Após 5 seguidos você precisa esperar, um pouco mais a cada vez. Após 10, o PIN deixa de funcionar até você definir um novo. Nada é excluído.',
        'Para definir um novo PIN, escolha **Esqueceu o PIN?** e confirme com a senha da sua conta, e um código do aplicativo se os dois fatores estiverem ativos.',
        '**Segurança do cofre**, no Cofre, tem mais:',
        [
          '**Bloquear após inatividade**: depois de quantos minutos o Cofre se bloqueia sozinho.',
          '**Pedir um código de autenticação**: abrir o Cofre passa a pedir também um código do aplicativo, além do PIN.',
          '**Bloquear em todos os dispositivos**: fecha o Cofre em todos os lugares, por exemplo após perder um notebook.',
        ],
        'Um PIN mais longo é muito mais difícil de adivinhar. Datas e sequências como 123456 são recusadas.',
      ],
      action: 'Abrir o Cofre',
      keywords: ['pin', 'esqueci o pin', 'mudar pin', 'cofre bloqueado', 'bloqueio automático', 'redefinir PIN', 'mudar PIN'],
    },
    'vault-health': {
      title: 'Saúde do cofre e o Assistente de segurança',
      summary: 'Encontre senhas fracas, reutilizadas e antigas, e corrija-as.',
      blocks: [
        '**Saúde do cofre** dá aos seus logins uma nota de até 100 e marca as senhas como **Fraca**, **Reutilizada** ou **Antiga**. Selecione uma marcação para ver os itens por trás dela.',
        'O **Assistente de segurança** transforma isso em uma lista curta do que corrigir primeiro. Ele roda inteiramente no seu dispositivo: nada do seu cofre é enviado para lugar nenhum para calculá-lo.',
        'Use o **Gerador** para criar senhas fortes e únicas ao atualizá-las.',
      ],
      action: 'Abrir o Cofre',
      keywords: ['saúde', 'nota', 'pontuação', 'senha fraca', 'senha reutilizada', 'senha antiga', 'gerador', 'senha forte', 'auditoria'],
    },
    'vault-import-export': {
      title: 'Trazer senhas, ou levá-las',
      summary: 'Importe de outro gerenciador de senhas, ou salve sua própria cópia.',
      blocks: [
        'Escolha **Importar / Exportar** no Cofre. Você pode importar um arquivo CSV do Chrome, do Bitwarden ou do 1Password, ou um arquivo exportado do AVIkeep. Ele é lido no seu aparelho.',
        'Os arquivos exportados são texto sem criptografia: quem abrir um pode ler todas as senhas. Exclua-o assim que não precisar mais.',
      ],
      action: 'Abrir o Cofre',
      keywords: ['importar senhas', 'exportar', 'bitwarden', '1password', 'chrome', 'csv'],
    },
    'vault-copy-safely': {
      title: 'Copiar senhas e códigos de uso único com segurança',
      summary: 'Segredos copiados são apagados da área de transferência automaticamente.',
      blocks: [
        'Quando você copia uma senha ou um código do cofre, o AVIkeep limpa sua área de transferência 25 segundos depois, para que ela não fique onde outros apps podem lê-la.',
        'Em um item **Código OTP**, adicione o segredo colando-o ou com **Importar imagem de código QR**, e o cofre mostra o código atual, pronto para copiar.',
      ],
      action: 'Abrir o Cofre',
      keywords: ['copiar', 'área de transferência', 'colar', 'otp', 'código totp', 'código de uso único', 'qr'],
    },
    'confidential-spaces': {
      title: 'Espaços confidenciais para salários, contratos e fichas de funcionários',
      summary: 'Pastas que só as pessoas que você nomear podem abrir. Administradores não podem.',
      blocks: [
        [
          'Abra o **Cofre**, desbloqueie-o e escolha **Espaços confidenciais**.',
          'Escolha **Novo espaço confidencial** e dê um nome. Só os membros podem lê-lo.',
          'Envie arquivos para lá e adicione as pessoas que podem vê-los.',
        ],
        'Arquivos, nomes e pastas são criptografados no navegador. O servidor e seus administradores veem apenas que o espaço existe, o tamanho dele e quem são os membros. O espaço tem sua própria lixeira, versões e um histórico de quem abriu o quê.',
        'Se todos os membros perderem o acesso, ninguém poderá recuperar o que está no espaço. Nomeie pelo menos dois gerentes.',
        'Já existe algo confidencial nos seus arquivos? Baixe, envie para o espaço e exclua o original de vez. As cópias nos backups do servidor só somem quando esses backups expiram.',
      ],
      action: 'Abrir o Cofre',
      keywords: ['salários', 'folha de pagamento', 'rh', 'contratos', 'confidencial', 'arquivos secretos', 'finanças', 'funcionários'],
    },
    'confidential-space-members': {
      title: 'Dar acesso a um espaço confidencial',
      summary: 'Adicione membros, tenha certeza de que são eles, e retire o acesso.',
      blocks: [
        [
          'Abra o espaço, escolha **Membros** e depois **Adicionar pessoa**.',
          'Escolha a pessoa. Ela precisa ter aberto o próprio Cofre uma vez.',
          'Compare com ela o número de segurança, pessoalmente ou por telefone. Se os dois veem o mesmo, não há ninguém no meio.',
          'Escolha o que ela pode fazer: **Pode ver**, **Pode editar** ou **Pode gerenciar**.',
        ],
        'Novos membros podem abrir tudo o que está no espaço, inclusive versões anteriores. Se você remover alguém, a pessoa perde o acesso na hora e o espaço ganha uma nova chave. O que ela abriu ou baixou antes ainda pode estar com ela.',
        'O número de alguém que você conhece mudou? Talvez a pessoa tenha recomeçado depois de perder a senha, ou alguém está tentando ler. Pergunte a ela antes de aceitar.',
      ],
      action: 'Abrir o Cofre',
      keywords: ['membro', 'adicionar', 'remover', 'número de segurança', 'verificar', 'gerente', 'acesso'],
    },
    'vault-warnings': {
      title: 'Um aviso no Cofre ou em um espaço confidencial',
      summary: 'O AVIkeep verifica se ninguém mudou nada pelas suas costas. É isto que as mensagens significam.',
      blocks: [
        [
          '**Seu cofre foi alterado fora do AVIkeep**, ou **O que está neste espaço não corresponde à assinatura**: algo foi alterado, removido ou recolocado sem a assinatura de um aparelho seu ou de um membro.',
          '**Seu cofre voltou para uma versão anterior**, ou **Este espaço está mais antigo do que quando você o viu pela última vez**: o servidor tem um estado mais antigo do que o que você já viu.',
        ],
        'O servidor acabou de ser restaurado de um backup? Pergunte ao administrador. Nesse caso, essa é a razão comum, e você pode aceitar o estado depois de conferi-lo. O que foi adicionado desde aquele backup está faltando.',
        'Ninguém restaurou nada? Não aceite. Não confie nos itens citados na mensagem e avise seu administrador.',
      ],
      action: 'Abrir o Cofre',
      keywords: ['aviso', 'adulteração', 'alterado', 'versão antiga', 'assinatura', 'integridade', 'restaurado'],
    },
    // ── Workspace ──
    'workspace-create': {
      title: 'Escrever documentos, planilhas e apresentações',
      summary: 'Privados por padrão: só você pode lê-los até compartilhar.',
      blocks: [
        [
          'Abra o **Espaço** e escolha **Documento em branco**, **Planilha em branco** ou **Apresentação em branco**, ou um modelo.',
          'Dê um nome e comece a escrever. Ele salva sozinho.',
        ],
        'As versões anteriores são guardadas, e você pode voltar a uma delas. Nas apresentações, **Apresentar** mostra os slides em tela cheia, e você pode baixá-los como arquivo do PowerPoint.',
        'O Espaço de trabalho não tem lixeira: um documento excluído some de vez, com todas as versões.',
      ],
      action: 'Abrir o Espaço de trabalho',
      keywords: ['documento', 'planilha', 'apresentação', 'slides', 'escrever', 'criar', 'modelo', 'powerpoint'],
    },
    'workspace-share': {
      title: 'Compartilhar um documento privado',
      summary: 'A pessoa recebe uma chave própria, criada no seu navegador.',
      blocks: [
        [
          'Abra o menu do documento e escolha **Compartilhar**.',
          'Digite o nome ou o endereço de um colega e escolha **Pode ver** ou **Pode editar**.',
          'Na primeira vez, comparem o número de segurança, por telefone ou pessoalmente. Se os dois veem o mesmo, não há ninguém no meio.',
        ],
        'Ela encontra o documento em **Compartilhados**. Ele continua criptografado de ponta a ponta: o servidor também não consegue lê-lo agora.',
      ],
      action: 'Abrir o Espaço de trabalho',
      keywords: ['compartilhar documento', 'colaborar', 'editor', 'leitor', 'número de segurança'],
    },
    'workspace-remove-access': {
      title: 'Remover o acesso de alguém a um documento',
      summary: 'Escolha entre remover o acesso e também mudar a chave.',
      blocks: [
        'Em **Partilhar**, remova a pessoa e escolha uma das duas opções:',
        [
          '**Remover e mudar a chave**: ela não consegue ler este documento nem nenhuma mudança futura nele. Todos que continuam na lista recebem a nova chave automaticamente.',
          '**Apenas remover o acesso**: mais rápido, mas ela continua com a chave do que está no documento agora.',
        ],
        'Se a pessoa pode ter guardado uma cópia que preocupa você, use **Remover e mudar a chave**.',
      ],
      action: 'Abrir o Workspace',
      keywords: ['remover acesso', 'parar de compartilhar', 'revogar', 'rotação de chave', 'deixar de compartilhar documento'],
    },
    'workspace-invitations': {
      title: 'Compartilhar com quem ainda não está pronto',
      summary: 'Um link de convite vale para uma pessoa, uma única vez, por 7 dias.',
      blocks: [
        'Quem nunca abriu o Espaço de trabalho, ou ainda não tem conta, não tem uma chave com a qual compartilhar. Nesse caso, a janela de compartilhamento oferece **Criar um link de convite**.',
        [
          'Copie o link na hora: ele só aparece desta vez. A chave do documento está nele, então envie só à pessoa a quem se destina.',
          'Ele só funciona com uma conta para exatamente aquele e-mail. As contas são criadas pelo administrador.',
          '**Cancelar convite**, na mesma janela, o torna inútil.',
        ],
      ],
      action: 'Abrir o Espaço de trabalho',
      keywords: ['convidar', 'convite', 'link', 'externo', 'novo colega', 'sem conta', 'convite expirado'],
    },
    'workspace-import-office': {
      title: 'Abrir arquivos do Word, Excel e PowerPoint',
      summary: 'Escolha o editor privado ou uma cópia exata no editor do Office.',
      blocks: [
        'No Workspace, escolha **Importar** e selecione um arquivo do Word, Excel, PowerPoint, de texto, Markdown ou CSV. Para arquivos do Office, você escolhe como editar:',
        [
          '**Editor privado** (recomendado): criptografia de ponta a ponta. O arquivo é lido no seu navegador e só dados criptografados chegam ao servidor. Layout, imagens, formas, tabelas e notas são mantidos; animações, gráficos, vídeos e macros, não.',
          '**Editor do Office, cópia exata**: seu arquivo original abre exatamente como no Office, mas o servidor pode ler este documento. Depois você pode voltá-lo para a criptografia de ponta a ponta.',
        ],
        'Formatos antigos (.doc, .xls, .ppt) não podem ser importados: salve-os antes como .docx, .xlsx ou .pptx.',
      ],
      action: 'Abrir o Workspace',
      keywords: ['importar', 'docx', 'xlsx', 'pptx', 'word', 'excel', 'powerpoint', 'office', 'onlyoffice', 'converter'],
    },
    'workspace-conflicts': {
      title: '“Outra pessoa guardou primeiro”',
      summary: 'O que fazer quando duas pessoas mudam um documento ao mesmo tempo.',
      blocks: [
        'Suas alterações continuam lá: nada se perdeu. Escolha **Manter as minhas alterações** para tornar a sua versão a atual, ou **Carregar a versão dela**. Em ambos os casos, a outra versão fica guardada no histórico do documento.',
      ],
      action: 'Abrir o Workspace',
      keywords: ['conflito', 'outra pessoa guardou primeiro', 'sobrescrever', 'alterações perdidas', 'versão'],
    },
    // ── Backup ──
    'backup-create-plan': {
      title: 'Fazer backup de uma pasta do seu computador',
      summary: 'Cópias criptografadas e com versões, executadas em um agendamento.',
      blocks: [
        [
          'Abra **Cópias** na barra lateral e escolha **Criar um plano de cópia**.',
          'Escolha a pasta para fazer backup.',
          'Escolha quando ele é executado: manualmente, de hora em hora, diariamente ou semanalmente.',
        ],
        'Cada versão é criptografada no seu dispositivo antes de ser enviada. Depois de cada execução, uma amostra de arquivos é restaurada como teste e verificada, para você saber que o backup funciona antes de precisar dele.',
        'Backups agendados precisam do Chrome, Edge ou Opera em um computador, com o AVIkeep aberto em uma aba. Em outros navegadores, um backup só é executado quando você o inicia e escolhe a pasta.',
      ],
      action: 'Abrir Cópias de segurança',
      keywords: ['backup', 'cópia de segurança', 'cópias', 'agendamento', 'backup de pasta', 'backup automático', 'sincronizar'],
    },
    'backup-restore': {
      title: 'Restaurar arquivos de um backup',
      summary: 'Recupere um arquivo, uma pasta inteira ou uma versão mais antiga.',
      blocks: [
        'Abra o plano, escolha uma versão e restaure-a **Para uma pasta deste dispositivo**, **Como ficheiro ZIP** ou um arquivo de cada vez. Uma nova pasta é sempre criada, então uma restauração nunca sobrescreve os arquivos que você tem agora.',
        'De outro computador, você pode navegar pelas versões de um plano e restaurá-las. Para levar o plano para lá, escolha **Copiar antes uma pasta deste dispositivo**: ele então para de ser executado no primeiro computador.',
      ],
      action: 'Abrir Cópias de segurança',
      keywords: ['restaurar', 'recuperar arquivos', 'versão anterior', 'versão antiga', 'zip', 'outro computador'],
    },
    'backup-protection': {
      title: 'Proteção contra ransomware, bloqueios e versões',
      summary: 'Como as Cópias de segurança mantêm uma cópia boa mesmo quando algo dá errado.',
      blocks: [
        [
          '**Proteção contra ransomware**: se os arquivos de repente parecerem criptografados ou sumirem, a execução para antes de salvar qualquer coisa e seu último backup bom fica fixado. Se as mudanças foram suas, escolha **Estas alterações são minhas: guardar**.',
          '**Bloqueio de cópias**: cada nova versão pode ser bloqueada por um período. Ninguém pode apagá-la durante esse tempo, nem mesmo com a sua senha. Versões bloqueadas continuam usando armazenamento até o fim do bloqueio.',
          '**Versões a manter**: versões mais antigas são espaçadas com o tempo; as mais recentes e as bloqueadas são sempre mantidas.',
        ],
      ],
      action: 'Abrir Cópias de segurança',
      keywords: ['ransomware', 'proteção', 'bloqueio', 'retenção', 'versões a manter', 'imutável'],
    },
    // ── IA da AVIkeep ──
    'ai-getting-started': {
      title: 'Trabalhar com o assistente',
      summary: 'Faça perguntas ou deixe-o trabalhar nos seus arquivos e documentos.',
      blocks: [
        [
          'Abra **IA**, escolha um modelo e escreva o que você precisa.',
          'Para perguntas, use **Chat**. Com **Agente**, ele também pode procurar, organizar, escrever e mudar coisas nos seus arquivos e documentos.',
          'Ele pergunta antes de ver seus arquivos ou documentos, e mostra cada mudança antes de você aprovar. Muitas podem ser desfeitas depois.',
        ],
        '**XWork** é um segundo agente, para trabalhos maiores com documentos. Ele faz na hora as mudanças pequenas, cada uma com **Anular**, e pergunta antes de algo maior.',
        'Um assistente pode errar. Confira o que importa.',
        'A lista de modelos está vazia? Então nenhum está configurado neste servidor, ou sua empresa não permite IA de outras companhias. Pergunte ao administrador.',
      ],
      action: 'Abrir o AVIkeep AI',
      keywords: ['ia', 'assistente', 'agente', 'xwork', 'chat', 'modelo', 'claude', 'gpt', 'gemini', 'ollama'],
    },
    'ai-privacy': {
      title: 'O que o assistente vê, e para onde vai',
      summary: 'Você decide o que um modelo pode ler.',
      blocks: [
        [
          'Um modelo neste servidor mantém tudo neste servidor. O nome do modelo diz isso.',
          'Um modelo de outra companhia, como Claude, GPT ou Gemini, recebe suas mensagens e o que você compartilha na conversa. Isso só funciona se sua empresa permitir; em um servidor novo está desativado.',
          'Antes que seus arquivos ou documentos sejam lidos, você é perguntado, em cada conversa.',
          'Ele nunca vê seu Cofre nem um espaço confidencial.',
        ],
        'As conversas salvas são criptografadas de ponta a ponta. Excluir uma a apaga de vez.',
      ],
      action: 'Abrir o AVIkeep AI',
      keywords: ['privacidade ia', 'dados', 'terceiros', 'anthropic', 'openai', 'google', 'modelo local'],
    },
    // ── administration ──
    'admin-people': {
      title: 'Adicionar pessoas, e o que acontece quando saem',
      summary: 'As contas são criadas aqui. Ninguém pode se cadastrar por conta própria.',
      blocks: [
        [
          'Abra **Administração → Pessoas** e escolha **Adicionar pessoa**.',
          'Digite o nome, o e-mail e a função, e quanto a pessoa pode armazenar.',
          'Dê a ela a primeira senha pessoalmente ou por telefone. Ela é mostrada uma vez e vale 7 dias. No primeiro acesso, a pessoa escolhe a própria.',
        ],
        'As funções:',
        [
          '**Membro**: as próprias coisas e o que é compartilhado com ele.',
          '**Auditor**: também vê pessoas, regras, alertas e o registro de auditoria, mas não muda nada.',
          '**Administrador**: também gerencia membros, grupos, pastas de equipe, links e regras.',
          '**Proprietário**: tudo, inclusive backups, as configurações do servidor e outros administradores. Tenha dois.',
        ],
        'Alguém vai sair? **Suspender conta** desconecta a pessoa e mantém tudo. **Excluir conta** pergunta se os arquivos ficam como pasta de equipe. O Cofre, os documentos privados e os backups de pastas dela são excluídos de qualquer forma: deixe que ela tire antes o que a empresa precisa.',
      ],
      action: 'Abrir Pessoas',
      keywords: ['adicionar usuário', 'nova conta', 'funcionário', 'função', 'auditor', 'proprietário', 'suspender', 'desligamento'],
    },
    'admin-help-people': {
      title: 'Ajudar alguém que não consegue entrar',
      summary: 'O que você pode fazer na página de uma pessoa, e o que isso custa a ela.',
      blocks: [
        '**Senha esquecida.** Com a chave de recuperação a própria pessoa resolve, com **Esqueceu a senha?** na página de entrada, e não perde nada. Sem ela, escolha **Redefinir senha**: ela recebe de você uma nova primeira senha. Os arquivos continuam todos lá. O Cofre, os documentos privados, as conversas com a IA e os backups de pastas só abrem com a senha antiga ou a chave de recuperação; se ela não encontrar nenhuma das duas, eles são excluídos.',
        '**Celular perdido.** Primeiro um código de backup ou uma passkey. Se ela não tiver nenhum, escolha **Redefinir os dois fatores**.',
        '**Notebook roubado, ou um acesso estranho.** Escolha **Desconectar de tudo** e peça que ela defina uma nova senha.',
        'Tenha certeza de que é mesmo essa pessoa quem pede, de preferência pessoalmente ou por telefone. Quem convence você a redefinir algo fica com a conta. A pessoa é avisada de cada redefinição, e isso fica no registro de auditoria.',
      ],
      action: 'Abrir Pessoas',
      keywords: ['redefinir senha', 'redefinir 2fa', 'funcionário bloqueado', 'celular perdido', 'notebook roubado'],
    },
    'admin-open-files': {
      title: 'Abrir os arquivos de alguém como administrador',
      summary: 'Para emergências: com um motivo, por tempo limitado, e fica registrado.',
      blocks: [
        [
          'Abra a pessoa em **Pessoas**, ou a pasta de equipe em **Pastas de equipe**, e escolha **Abrir arquivos**.',
          'Dê um motivo e diga por quanto tempo, de 5 minutos a 8 horas.',
        ],
        'Você pode olhar e baixar, mas não alterar nem excluir. Tudo o que você abre fica no registro de auditoria. O acesso termina sozinho, quando você o encerra e quando você sai.',
        'Se forem os arquivos pessoais de alguém, a pessoa é avisada na hora, com seu nome e seu motivo. Em uma pasta de equipe, isso só fica registrado.',
        'Um proprietário pode impedir isso para arquivos pessoais, em **Regras**. O Cofre, os espaços confidenciais, os documentos privados e os backups de pastas nunca podem ser abertos assim.',
      ],
      action: 'Ver arquivos abertos',
      keywords: ['acessar arquivos', 'emergência', 'motivo', 'investigação', 'colega doente'],
    },
    'admin-rules': {
      title: 'Regras para todos',
      summary: 'O que todos precisam seguir neste servidor, em um só lugar.',
      blocks: [
        '**Administração → Regras** decide, entre outras coisas:',
        [
          'se todos precisam dos dois fatores, e depois de quanto tempo sem uso as pessoas são desconectadas;',
          'de quais redes se pode entrar;',
          'quem pode criar links públicos, por quanto tempo, e se precisam de senha;',
          'se a IA de outras companhias pode ser usada, e se administradores podem abrir arquivos pessoais;',
          'quanto cada pessoa pode armazenar, e por quanto tempo ficam a lixeira, as versões antigas e o registro de auditoria.',
        ],
        'Os links que esperam aprovação ficam em **Administração → Links públicos**.',
        'Pense bem antes de limitar as redes: de casa ou em viagem ninguém mais entra, nem você.',
      ],
      action: 'Abrir as regras',
      keywords: ['política', 'configurações', 'rede', 'endereços ip', 'exigir 2fa', 'aprovação', 'cota', 'retenção'],
    },
    'admin-backups-and-log': {
      title: 'Backups e registro de auditoria',
      summary: 'Duas coisas para ver antes de precisar delas.',
      blocks: [
        '**Backups.** O servidor faz um backup de si mesmo toda noite. Os proprietários encontram os backups em **Administração → Backups**.',
        [
          'Anote a chave dos backups com **Mostrar a chave** e guarde-a fora deste servidor. Sem ela, nenhum backup pode ser aberto.',
          'Mantenha os backups em outro disco, ou em outro lugar. A página avisa se eles estão no mesmo disco que os arquivos.',
          'A restauração é feita com um comando no servidor. A página o mostra. Teste uma vez em outro computador antes de precisar.',
        ],
        '**Registro de auditoria.** Ele anota quem entrou e quem abriu, compartilhou, alterou ou excluiu o quê. Cada registro é assinado e ligado ao anterior, então mudanças aparecem: **Verificar agora** verifica tudo. **Exportar** salva o registro, com assinaturas se você quiser.',
        'Um backup também contém os Cofres e os espaços confidenciais, mas só criptografados. A chave dos backups não os abre.',
      ],
      action: 'Abrir os backups',
      keywords: ['backup', 'restaurar', 'chave', 'desastre', 'auditoria', 'registro', 'exportar', 'conformidade'],
    },
    // ── Configurações ──
    'language-and-region': {
      title: 'Mudar o idioma, o fuso horário e o formato de data',
      summary: 'Use o AVIkeep no seu idioma, com datas e horas escritas do seu jeito.',
      blocks: [
        '**Configurações → Idioma** alterna o AVIkeep entre English, Français, Español, Deutsch, Italiano, Português, Türkçe e Русский.',
        '**Configurações → Região e hora** define seu **Fuso horário** (automático ou escolhido por você), sua **Região**, o **Formato de data**, o **Formato de hora** e o **Primeiro dia da semana**. Uma prévia mostra o resultado antes de salvar.',
      ],
      action: 'Abrir as configurações de idioma',
      keywords: ['idioma', 'língua', 'traduzir', 'tradução', 'português', 'inglês', 'francês', 'espanhol', 'alemão', 'italiano', 'turco', 'russo', 'fuso horário', 'formato de data', '24 horas', 'semana', 'hora'],
    },
    'appearance': {
      title: 'Mudar a aparência do AVIkeep',
      summary: 'Modo claro ou escuro, cor de destaque, tamanho do texto e animações.',
      blocks: [
        'Abra **Configurações → Aparência** para escolher:',
        [
          '**Display Mode** (modo de exibição): Light (claro), Dark (escuro), Midnight (preto puro) ou System, que segue seu dispositivo.',
          '**Accent Color** (cor de destaque) para botões, links e seleções, ou uma predefinição pronta.',
          '**Font Size** (tamanho do texto): Small, Default ou Large.',
          '**Border Radius** (arredondamento dos cantos): de Sharp a Pill.',
          '**Remover animações**, se o movimento distrai você ou se o seu dispositivo é lento.',
        ],
      ],
      action: 'Abrir Aparência',
      keywords: ['tema', 'modo escuro', 'modo claro', 'cor', 'tamanho da fonte', 'tamanho do texto', 'animações', 'acessibilidade', 'contraste'],
    },
    'notification-settings': {
      title: 'Escolher quais mensagens você recebe',
      summary: 'Três interruptores, e algumas mensagens que sempre chegam.',
      blocks: [
        '**Configurações → Notificações** tem um interruptor para acessos de um novo aparelho, para o que outras pessoas compartilham com você e para armazenamento quase cheio.',
        'Mensagens sobre senha, dois fatores, passkeys, chave de recuperação e Cofre sempre chegam. Também as de um administrador que abriu seus arquivos. É assim que você percebe o que não fez.',
        'Os e-mails só chegam se este servidor puder enviá-los. No aplicativo, as mensagens ficam no sino.',
      ],
      action: 'Abrir Notificações',
      keywords: ['notificações', 'e-mails', 'alertas', 'cancelar', 'silenciar', 'sino'],
    },
    // ── Solução de problemas ──
    'ask-your-administrator': {
      title: 'Peça ajuda ao seu administrador',
      summary: 'Quem pode ajudar com este servidor e o que enviar.',
      blocks: [
        'O AVIkeep roda em um servidor privado, sem uma equipe de suporte por trás. Quem administra o servidor, normalmente a pessoa que deu a conta a você, é quem pode ajudar.',
        [
          'No fim de um artigo ou de uma solução guiada, escolha **Copiar os detalhes técnicos**.',
          'Cole-os em uma mensagem para o seu administrador e diga o que você estava fazendo e o que aconteceu em vez disso.',
          'Adicione uma captura de tela do erro, se houver.',
        ],
        'Os detalhes mostram a versão do aplicativo, seu navegador e seu dispositivo. Eles nunca contêm uma senha, uma chave ou um arquivo. Escolha **Ver o que é copiado** para lê-los antes.',
        'Não envie senhas, chaves de recuperação, códigos de backup nem itens do cofre. Ninguém precisa deles para ajudar você.',
      ],
      action: 'Abrir a página de status',
      keywords: ['contato', 'suporte', 'ajuda', 'relatar um problema', 'erro', 'administrador', 'quem administra este servidor', 'falar com alguém', 'detalhes técnicos'],
    },
    'service-status': {
      title: 'Verificar se o AVIkeep está funcionando normalmente',
      summary: 'A página de status mostra verificações ao vivo e o histórico de disponibilidade.',
      blocks: [
        'A página **Status** da Central de ajuda mostra se o banco de dados, o armazenamento de arquivos e (quando ativado) o editor do Office estão respondendo, e com que rapidez.',
        [
          'O servidor verifica a si mesmo a cada 5 minutos e guarda 90 dias de histórico.',
          'Um dia cinza significa que nenhuma verificação foi registrada, por exemplo enquanto o próprio servidor estava fora do ar ou reiniciando.',
          'Manutenções programadas e avisos do administrador aparecem no topo.',
        ],
      ],
      action: 'Abrir a página de status',
      keywords: ['status', 'fora do ar', 'queda', 'não funciona', 'lento', 'disponibilidade', 'uptime', 'manutenção', 'incidente'],
    },
    'cant-sign-in': {
      title: 'Não consigo entrar',
      summary: 'Senha errada, um código que falta ou uma porta fechada: o que fazer em cada caso.',
      blocks: [
        [
          '**E-mail ou senha errados**: veja se há erros de digitação ou Caps Lock ligado. Esqueceu a senha? Use **Esqueceu a senha?** com sua chave de recuperação.',
          '**Um código que você não tem**: use um código de backup ou uma passkey, ou escolha **Perdeu o celular e os códigos de backup?**.',
          '**Tentativas demais**: espere 15 minutos e tente de novo.',
          '**A primeira senha não vale mais**: ela vale 7 dias. Peça uma nova ao administrador.',
          '**Não desta rede, ou conta suspensa**: só seu administrador pode mudar isso.',
        ],
      ],
      action: 'Iniciar a ajuda para entrar',
      keywords: ['entrar', 'não consigo entrar', 'bloqueado', 'senha errada', 'suspensa', 'rede', 'vpn'],
    },
    'upload-failed': {
      title: 'Um arquivo não é enviado',
      summary: 'O que a mensagem diz e o que ajuda.',
      blocks: [
        [
          '**Grande demais**: um arquivo pode ter até 10 GB, a menos que sua empresa tenha definido outro limite. Divida-o ou pergunte ao administrador.',
          '**Não há mais espaço suficiente aqui.**: libere espaço, ou peça mais ao administrador.',
          '**O disco do servidor está cheio. Avise o administrador.**: não há nada que você possa fazer. Seus arquivos estão seguros.',
          '**Ele para no meio**: deixe a aba aberta e verifique a conexão. Ele continua sozinho, ou comece de novo: o que já chegou não é enviado duas vezes.',
        ],
      ],
      action: 'Iniciar a ajuda de envio',
      keywords: ['erro no envio', 'envio parado', 'grande demais', 'armazenamento cheio', 'rede', 'tentar de novo'],
    },
    'page-didnt-load': {
      title: '“Esta parte do AVIkeep não carregou”',
      summary: 'Geralmente chegou uma atualização enquanto sua aba estava aberta. Recarregue a página.',
      blocks: [
        'Quando o AVIkeep é atualizado com uma aba aberta, essa aba não consegue mais carregar as partes que ainda não usou. Ela se recarrega sozinha uma vez; se a mensagem continuar, escolha **Recarregar página**.',
        'A mesma mensagem aparece quando a conexão cai. Reconecte-se e recarregue. Seus dados não são afetados: um erro na tela não muda nada do que está guardado na sua conta.',
        'Se continuar acontecendo, abra **Detalhes técnicos** na tela de erro, copie-os e envie-os ao seu administrador.',
      ],
      action: 'Abrir a página de status',
      keywords: ['página de erro', 'algo deu errado', 'página em branco', 'não carregou', 'recarregar', 'travou', 'tela branca', 'atualização'],
    },
    'vault-locked-screen': {
      title: 'Por que o AVIkeep pede sua senha ou seu PIN de novo',
      summary: 'É a fechadura diante do que só você pode ler.',
      blocks: [
        '**Digite sua senha**: este navegador ainda não tem a chave das suas coisas criptografadas, por exemplo depois de duas semanas, em um navegador novo ou depois de entrar com uma passkey que não pode abri-las. Sua senha as abre aqui. Nada se perdeu.',
        '**O Cofre pede o PIN dele** toda vez que foi bloqueado: depois de um tempo sem uso, depois de sair, e em cada nova aba.',
        'Uma passkey marcada como **Sem senha** faz você entrar e abre tudo de uma vez, menos o Cofre.',
      ],
      action: 'Abrir o Cofre',
      keywords: ['desbloquear', 'bloqueado', 'pede a senha de novo', 'pin', 'falta a chave', 'navegador novo'],
    },
    'email-code-not-arriving': {
      title: 'O código por e-mail não chegou',
      summary: 'Veja no spam, espere um momento e peça um novo código.',
      blocks: [
        [
          'Veja na pasta de spam ou lixo eletrônico, e nas outras abas da sua caixa de entrada.',
          'Espere um minuto: alguns provedores entregam com atraso.',
          'Escolha **Reenviar código**. Só o código mais novo vale, por 10 minutos.',
          'O endereço está certo? Se não, escolha **Cancelar a alteração** e digite o certo. Seu endereço antigo continua valendo até que o novo seja confirmado.',
          'Ainda nada? Pergunte ao administrador. Se o servidor não consegue enviar e-mails, o código está no registro dele.',
        ],
      ],
      keywords: ['sem e-mail', 'código não recebido', 'e-mail de verificação', 'spam', 'reenviar'],
    },
  },
  guides: {
    'sign-in': {
      title: 'Não consigo entrar',
      summary: 'Descubra por quê, e volte à sua conta.',
      nodes: {
        what: {
          question: 'O que acontece quando você tenta entrar?',
          options: [
            'Diz que meu e-mail ou minha senha está errada',
            'Pede um código que não consigo obter',
            'Diz que houve tentativas demais',
            'Fala da rede, de uma conta suspensa ou de uma senha expirada',
            'Entrei, mas aparece “Digite sua senha”',
          ],
        },
        password: {
          question: 'Tem certeza de que o e-mail e a senha estão certos?',
          hint: 'Veja se há erros de digitação, Caps Lock ligado ou outro layout de teclado.',
          options: [
            'Sim, esqueci minha senha',
            'Era um erro de digitação, agora funciona',
          ],
        },
        recoveryKey: {
          question: 'Você tem sua chave de recuperação?',
          hint: 'Você a guardou no primeiro acesso: no papel, em um arquivo ou em outro gerenciador de senhas.',
          options: [
            'Sim',
            'Não',
          ],
        },
        recover: {
          title: 'Defina uma nova senha com sua chave de recuperação',
          body: [
            'Na página de entrada, escolha **Esqueceu a senha?** e digite seu e-mail, sua chave de recuperação e uma nova senha.',
            'Nada se perde. Todos os seus aparelhos são desconectados, e sua chave de recuperação continua valendo.',
          ],
        },
        noKey: {
          question: 'Existe outra forma de entrar?',
          options: [
            'Uma passkey',
            'Ainda estou conectado em outro aparelho',
            'Nenhuma',
          ],
        },
        passkeyIn: {
          title: 'Entre com a passkey',
          body: [
            'Se ela estiver marcada como **Sem senha**, abre tudo. Crie na hora uma nova chave de recuperação em **Configurações → Segurança e acesso** e use-a para definir uma nova senha.',
            'Se mesmo assim o AVIkeep pedir sua senha, essa passkey não consegue abrir suas coisas criptografadas. Seus arquivos abrem do mesmo jeito.',
          ],
        },
        otherDevice: {
          title: 'Primeiro salve suas coisas lá',
          body: [
            'Não saia da conta naquele aparelho. Exporte seu Cofre com **Importar / Exportar** e baixe os documentos privados de que precisa.',
            'Depois peça ao administrador para redefinir sua senha. Seus arquivos e pastas de equipe ficam. O que era criptografado de ponta a ponta recomeça vazio, e você importa suas senhas de novo.',
          ],
        },
        lost: {
          title: 'Peça ao administrador para redefinir sua senha',
          body: [
            'Seus arquivos e suas pastas de equipe continuam como estão.',
            'Seu Cofre, seus documentos privados, suas conversas com a IA e os backups das suas pastas não abrem sem sua senha antiga ou sua chave de recuperação, nem pelo administrador. Procure mais uma vez. Se encontrar uma delas, digite-a no próximo acesso, e tudo estará lá de novo.',
          ],
        },
        totp: {
          question: 'Você ainda tem algo disto?',
          options: [
            'Meu aplicativo autenticador, mas os códigos são recusados',
            'Um código de backup',
            'Uma passkey',
            'Nada disso',
          ],
        },
        clock: {
          title: 'Acerte o relógio do celular',
          body: [
            'Os códigos dependem da hora. Deixe a data e a hora do celular no automático e digite o código mais novo da entrada AVIkeep.',
            'Cada código vale uma única vez. Se acabou de usar um, espere o próximo.',
          ],
        },
        useBackup: {
          title: 'Entre com um código de backup',
          body: [
            'Digite-o onde a página de entrada pede o código. Cada um vale uma vez.',
            'Depois abra **Configurações → Segurança e acesso**, escolha **Usar outro app autenticador** e configure o novo celular.',
          ],
        },
        usePasskey: {
          title: 'Entre com a passkey',
          body: [
            'Escolha **Entrar com uma passkey** na página de entrada. Não precisa de código.',
          ],
        },
        noFactor: {
          title: 'Use sua chave de recuperação',
          body: [
            'Escolha **Perdeu o celular e os códigos de backup?** onde o código é pedido. Sua senha e sua chave de recuperação juntas desativam os dois fatores, para você configurá-los de novo.',
            'Também não tem a chave de recuperação? Peça ao administrador para redefinir os dois fatores.',
          ],
        },
        locked: {
          title: 'Espere 15 minutos',
          body: [
            'Após 10 tentativas erradas, a entrada fica fechada por 15 minutos. Depois volta a funcionar sozinha.',
            'Se não foram suas, alguém está adivinhando. Mude sua senha quando entrar e ative a autenticação de dois fatores.',
          ],
        },
        rules: {
          title: 'Pergunte ao administrador',
          body: [
            'Sua empresa decide de quais redes se pode entrar e quem tem conta. Conecte-se à rede ou à VPN dela, ou pergunte ao administrador.',
            'Uma primeira senha vale 7 dias. Se a sua expirou, você recebe uma nova.',
          ],
        },
        unlock: {
          title: 'Digite sua senha uma vez',
          body: [
            'Este navegador ainda não tem a chave das suas coisas criptografadas. Sua senha as abre, e nada se perdeu.',
          ],
        },
        solved: {
          title: 'Ótimo',
          body: [
            'Com uma passkey você nem precisa digitar senha da próxima vez.',
          ],
          action: 'Abrir a segurança',
        },
      },
    },
    'two-factor': {
      title: 'Problemas com a autenticação de dois fatores',
      summary: 'Códigos recusados, um celular novo ou códigos de backup acabando.',
      nodes: {
        what: {
          question: 'Qual é o problema?',
          options: [
            'Os códigos do meu autenticador são recusados',
            'Vou trocar de celular',
            'Perdi meu celular',
            'Já usei a maioria dos meus códigos de backup',
          ],
        },
        clock: {
          title: 'Acerte o relógio do seu celular',
          body: [
            'Os códigos dependem da hora. Deixe a data e a hora do celular no automático e tente o código mais recente.',
            'Confira se você está lendo a entrada do AVIkeep no seu app autenticador.',
          ],
        },
        newPhone: {
          title: 'Transfira os dois fatores enquanto ainda tem o celular antigo',
          body: [
            'Abra **Configurações → Segurança e acesso** e escolha **Usar outro app autenticador**. Confirme com sua senha e um código do celular antigo e depois escaneie o código QR com o novo.',
            'Guarde os novos códigos de backup: os antigos param de funcionar.',
          ],
          action: 'Abrir Segurança e acesso',
        },
        lost: {
          question: 'Você ainda consegue entrar com um código de backup ou uma passkey?',
          options: [
            'Sim',
            'Não',
          ],
        },
        secure: {
          title: 'Configure o celular novo',
          body: [
            'Logo depois de entrar, abra **Configurações → Segurança e acesso**, escolha **Usar outro app autenticador** e escaneie o código QR com o celular novo.',
            'Os códigos do celular perdido param de funcionar. Guarde os novos códigos de backup: os antigos também param de funcionar.',
            'Considere adicionar uma passkey no mesmo lugar: é outra forma de entrar que não precisa do app autenticador.',
          ],
          action: 'Abrir Segurança e acesso',
        },
        stuck: {
          title: 'Use sua chave de recuperação',
          body: [
            'Onde a página de login pede o código, escolha **Perdeu o celular e os códigos de backup?** Sua senha e sua chave de recuperação, juntas, desativam os dois fatores, para você poder entrar e configurá-los de novo.',
            'Também não tem a chave de recuperação? Peça ao administrador deste servidor que redefina os dois fatores para você.',
          ],
        },
        codes: {
          title: 'Gere um novo conjunto de códigos de backup',
          body: [
            'Abra **Configurações → Segurança e acesso → Códigos de backup** e escolha **Regenerar códigos de backup**. Você confirma com sua senha e um código do seu app autenticador.',
            'Os códigos antigos param de funcionar assim que os novos são criados.',
          ],
          action: 'Abrir Segurança e acesso',
        },
      },
    },
    'upload': {
      title: 'Problemas de envio',
      summary: 'Resolva o caso de um arquivo que não é enviado.',
      nodes: {
        what: {
          question: 'O que diz a mensagem?',
          options: [
            'O arquivo é grande demais',
            'Não há mais espaço suficiente aqui',
            'O disco do servidor está cheio. Avise o administrador',
            'Falha, ou para no meio',
          ],
        },
        tooLarge: {
          title: 'O arquivo passa do tamanho máximo',
          body: [
            'Um arquivo pode ter até 10 GB, a menos que sua empresa tenha definido outro limite.',
            'Divida um arquivo compactado muito grande em várias partes, ou pergunte ao administrador.',
          ],
        },
        quota: {
          title: 'Libere espaço e tente de novo',
          body: [
            'Esvazie a **Lixeira**: o que está lá ainda conta, assim como as versões anteriores dos arquivos.',
            '**Lens → Limpeza** encontra duplicados, arquivos grandes e arquivos antigos.',
          ],
          action: 'Abrir o Space Lens',
        },
        diskFull: {
          title: 'Avise o administrador',
          body: [
            'O servidor não tem mais espaço para ninguém. Seus arquivos estão seguros.',
            'Quando houver espaço de novo, comece o envio outra vez.',
          ],
        },
        network: {
          question: 'Falha sempre, com qualquer arquivo?',
          options: [
            'Só às vezes, ou com um arquivo grande',
            'Sempre, mesmo com arquivos pequenos',
          ],
        },
        retry: {
          title: 'Tente de novo com uma conexão estável',
          body: [
            'Deixe a aba aberta até o fim, e não deixe o computador entrar em suspensão.',
            'Depois escolha o mesmo arquivo de novo, sem VPN nem proxy, se puder. Um arquivo grande continua de onde parou.',
          ],
        },
        always: {
          title: 'O servidor pode estar com problema',
          body: [
            'Veja primeiro a página de status. Se tudo estiver verde lá, envie os detalhes técnicos abaixo ao administrador.',
          ],
          action: 'Abrir a página de status',
        },
      },
    },
    'share-link': {
      title: 'Um link público não funciona',
      summary: 'Para quem criou o link e para quem o recebeu.',
      nodes: {
        who: {
          question: 'O que está acontecendo?',
          options: [
            'Alguém não consegue abrir um link que enviei',
            'Não consigo abrir um link que recebi',
            'Não consigo criar um link',
          ],
        },
        state: {
          question: 'O que aparece ao lado do link?',
          hint: 'Você encontra seus links em Arquivos, em Compartilhados → Links públicos.',
          options: [
            'Ativo',
            'Expirado',
            'Esgotado',
            'Aguardando aprovação',
            'Outra coisa, ou ele não está lá',
          ],
        },
        address: {
          title: 'Envie o endereço de novo',
          body: [
            'Escolha **Copiar link** e envie de novo, de preferência em uma mensagem simples. Alguns aplicativos cortam endereços longos ou tiram o que vem depois do #, e aí o link não abre.',
            'A página pede uma senha? Envie-a também, por outro caminho que não o do link.',
          ],
        },
        renew: {
          title: 'Dê mais tempo, ou mais downloads',
          body: [
            'Escolha **Alterar os ajustes do link** e defina uma data final mais distante ou um número maior de downloads. O endereço continua o mesmo.',
          ],
          action: 'Abrir os links compartilhados',
        },
        pending: {
          title: 'Um administrador precisa aprovar',
          body: [
            'Sua empresa quer ver os links públicos antes que eles abram. Você é avisado assim que for decidido.',
          ],
        },
        closed: {
          title: 'Faça o que a lista diz',
          body: [
            'Ela diz por que um link está fechado: por exemplo, ele precisa de uma senha, ou o arquivo está na lixeira. Defina a senha, ou coloque o arquivo de volta.',
            'Um link removido não pode ser recuperado. Crie um novo.',
          ],
        },
        received: {
          title: 'Pergunte a quem o enviou',
          body: [
            'Copie o endereço inteiro mais uma vez, até o último caractere. Muitas vezes falta uma parte.',
            'Se a página diz que o link expirou ou se esgotou, só quem o criou pode mudar isso.',
          ],
        },
        create: {
          title: 'Sua empresa decide sobre os links públicos',
          body: [
            'Ela pode desativá-los, pedir a aprovação de um administrador ou exigir uma senha e uma data final. A janela de compartilhamento diz o que vale para você.',
            'Em uma pasta de equipe, só pessoas com a função **Pode gerenciar** podem criar links.',
          ],
        },
      },
    },
    'vault-access': {
      title: 'O Cofre não abre',
      summary: 'Um PIN esquecido, tentativas erradas demais, ou itens que você não encontra.',
      nodes: {
        what: {
          question: 'Qual é o problema?',
          options: [
            'Esqueci meu PIN',
            'PINs errados demais, ou o PIN está desativado',
            'Ele quer um código do meu aplicativo autenticador, e não o tenho',
            'Ele abre, mas faltam itens',
          ],
        },
        pin: {
          title: 'Redefina o PIN',
          body: [
            'Escolha **Esqueceu o PIN?** e confirme com a senha da sua conta, e com um código do seu aplicativo autenticador se você usa os dois fatores.',
            'Depois você escolhe um novo PIN. Seus itens ficam como estão, e o Cofre é bloqueado nos seus outros aparelhos.',
          ],
          action: 'Abrir o Cofre',
        },
        cooldown: {
          title: 'Espere, ou redefina o PIN',
          body: [
            'A partir do 5º PIN errado é preciso esperar: primeiro 1 minuto, depois o dobro a cada vez. A mensagem diz quando você pode tentar de novo.',
            'Depois do 10º, o PIN deixa de funcionar. Escolha **Redefinir com minha senha** para definir um novo. Se essas tentativas não foram suas, mude também a senha da sua conta.',
          ],
        },
        code: {
          title: 'Configure de novo seu aplicativo autenticador',
          body: [
            'O Cofre não aceita códigos de backup. Use um para entrar e depois configure o novo celular em **Configurações → Segurança e acesso**. A partir daí, os códigos dele abrem o Cofre.',
          ],
          action: 'Abrir a segurança',
        },
        missing: {
          title: 'Procure em todas as pastas',
          body: [
            'Escolha **Todas as pastas**, esvazie o campo de busca e limpe os filtros.',
            'Itens excluídos não podem ser recuperados. Se você exportou seu Cofre antes, pode importar esse arquivo.',
            'O próprio Cofre avisa que falta algo ou que algo foi alterado? Então não aceite antes de saber por quê.',
          ],
        },
      },
    },
  },
}

export default pt
