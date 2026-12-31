# Security

## Report a problem

Please don't open a public issue for a security problem. Use the private form instead: on this repository's
page choose **Security**, then **Report a vulnerability**
([directly](https://github.com/Weis71/avikeep/security/advisories/new)). Only the maintainers can read it.

Tell us:

- what somebody could do with it,
- the steps that show it,
- the version (Settings → About) and how the server was installed.

This is a small project, so an answer can take some days. When a fix is out we publish what was wrong,
and name you if you want.

Try things only on a server of your own, never on somebody else's.

## Which version gets fixes

The latest one. During the beta there are no fixes for older versions.

## Known limits

These are known and written down in [docs/threat-model.md](docs/threat-model.md), so they need no report.
Ideas for solving them are welcome. The important ones:

- The web page comes from the server. Whoever controls the server can deliver a changed page that sends away
  what people type or open.
- Files in standard storage can be read by the server and, with a reason and a trace, by administrators. That
  is how it is meant. The Vault, confidential spaces, private documents and folder backups can't.
- Names of files and folders in standard storage are readable in the database.
- Somebody with both the database and `.env` could guess a short Vault PIN.
- The Office editor and the AI assistant see what is opened in them.
- Nobody outside the project has audited the code yet.
