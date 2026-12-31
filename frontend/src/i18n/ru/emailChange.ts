import type en from '../en/emailChange'

const emailChange: Record<keyof typeof en, string> = {
  'emailChange.title': 'Подтвердите новый адрес',
  'emailChange.sent': 'Введите 6-значный код, отправленный на {{email}}.',
  'emailChange.inLog': 'Этот сервер не отправляет письма. Код для {{email}} находится в журнале сервера: попросите его у администратора.',
  'emailChange.until': 'До этого ничего не меняется: вы по-прежнему входите с адресом {{email}}.',
  'emailChange.expiry': 'Код действует 10 минут. Без него изменение само отменится через 24 часа.',
  'emailChange.confirm': 'Подтвердить адрес',
  'emailChange.cancel': 'Отменить изменение',
  'emailChange.resentLog': 'Новый код — в журнале сервера.',
  'emailChange.done': 'Новый адрес подтверждён. Используйте его при следующем входе.',
  'emailChange.cancelled': 'Изменение отменено. Ваш адрес остаётся прежним.',
  'emailChange.over': 'Это изменение больше не ожидает подтверждения. Если оно всё ещё нужно, введите новый адрес ещё раз.',
  'emailChange.taken': 'Этот адрес уже используется.',
  'emailChange.invalid': 'Введите действительный адрес электронной почты.',
  'emailChange.limit': 'Слишком много кодов за один день. Попробуйте позже.',
  'emailChange.same': 'Это и есть ваш адрес.',
  'emailChange.noMail': 'Этот сервер не отправляет писем, поэтому новый адрес нельзя подтвердить. Его может изменить администратор.',
  'emailChange.start': 'Изменить адрес',
  'emailChange.newAddress': 'Новый адрес',
}

export default emailChange
