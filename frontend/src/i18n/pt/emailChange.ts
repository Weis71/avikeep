import type en from '../en/emailChange'

const emailChange: Record<keyof typeof en, string> = {
  'emailChange.title': 'Confirme seu novo endereço',
  'emailChange.sent': 'Digite o código de 6 dígitos enviado para {{email}}.',
  'emailChange.inLog': 'Este servidor não envia e-mails. O código para {{email}} está no log do servidor: peça ao administrador.',
  'emailChange.until': 'Até lá nada muda: você continua entrando com {{email}}.',
  'emailChange.expiry': 'Um código vale por 10 minutos. Sem ele, a alteração termina sozinha após 24 horas.',
  'emailChange.confirm': 'Confirmar endereço',
  'emailChange.cancel': 'Cancelar a alteração',
  'emailChange.resentLog': 'Há um novo código no log do servidor.',
  'emailChange.done': 'Seu novo endereço está confirmado. Use-o na próxima vez que entrar.',
  'emailChange.cancelled': 'A alteração foi cancelada. Seu endereço continua o mesmo.',
  'emailChange.over': 'Esta alteração não está mais pendente. Se ainda quiser fazê-la, digite o novo endereço outra vez.',
  'emailChange.taken': 'Este e-mail já está em uso.',
  'emailChange.invalid': 'Digite um endereço de e-mail válido.',
  'emailChange.limit': 'Foram códigos demais para um dia. Tente novamente mais tarde.',
  'emailChange.same': 'Esse já é o seu endereço.',
  'emailChange.noMail': 'Este servidor não envia e-mails, então um novo endereço não pode ser confirmado. Um administrador pode alterá-lo para você.',
  'emailChange.start': 'Alterar endereço',
  'emailChange.newAddress': 'Novo endereço',
}

export default emailChange
