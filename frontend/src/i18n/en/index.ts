import common from './common'
import account from './account'
import ai from './ai'
import appearance from './appearance'
import auth from './auth'
import backup from './backup'
import emailChange from './emailChange'
import errors from './errors'
import files from './files'
import help from './help'
import home from './home'
import setup from './setup'
import slides from './slides'
import spaceLens from './spaceLens'
import vault from './vault'
import workspace from './workspace'
import xwork from './xwork'
import audit from './audit'
import sharing from './sharing'
import notices from './notices'
import admin from './admin'

/** Every text of the app. The other languages have exactly these keys. */
const en = {
  ...common,
  ...account,
  ...ai,
  ...appearance,
  ...auth,
  ...backup,
  ...emailChange,
  ...errors,
  ...files,
  ...help,
  ...home,
  ...setup,
  ...slides,
  ...spaceLens,
  ...vault,
  ...workspace,
  ...xwork,
  ...audit,
  ...sharing,
  ...notices,
  ...admin,
}

export default en
