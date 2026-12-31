package email

import (
	"fmt"
	"time"
)

// Device is where something was done from.
type Device struct {
	IP        string
	Location  string
	UserAgent string
}

func (d Device) lines(now time.Time) string {
	where := d.IP
	if d.Location != "" {
		where += " (" + d.Location + ")"
	}
	return fmt.Sprintf("    Time:     %s\n    Address:  %s\n    Browser:  %s\n", now.UTC().Format("2006-01-02 15:04 MST"), where, d.UserAgent)
}

func hello(name string) string {
	if name == "" {
		return "Hello,\n\n"
	}
	return "Hello " + name + ",\n\n"
}

const signature = "\n-- \nAVIkeep"

// AddressCode brings the code that confirms the new address of an account. The
// account keeps its old address until the code is entered.
func AddressCode(to, code string) Message {
	return Message{To: to, Subject: "Confirm your new email address", Text: "" +
		"This address was entered as the new address of an AVIkeep account.\n\n" +
		"Your confirmation code is:\n\n    " + code + "\n\n" +
		"Enter it in Settings, under Profile. It works for 10 minutes. Until it is\n" +
		"entered, nothing changes.\n\n" +
		"If you did not ask for this, ignore this message.\n" + signature}
}

// AddressChanged tells the previous address that the account no longer uses it.
// It does not name the new one: whoever reads the old inbox now may be the
// person the owner wanted to leave behind.
func AddressChanged(to string, now time.Time) Message {
	return Message{To: to, Subject: "Your email address was changed", Text: "" +
		"The email address of your AVIkeep account was changed.\n\n" +
		"    Time:  " + now.UTC().Format("2006-01-02 15:04 MST") + "\n\n" +
		"This address no longer signs in to the account.\n\n" +
		"If this was not you, tell the administrator of your AVIkeep server right away.\n" + signature}
}

// FailedSignIns warns about a run of wrong passwords.
func FailedSignIns(to, name string, failures int, from Device, now time.Time) Message {
	return Message{To: to, Subject: "Failed sign-ins on your account", Text: hello(name) +
		fmt.Sprintf("somebody entered a wrong password for your AVIkeep account %d times in a row.\n\n", failures) +
		from.lines(now) + "\n" +
		"If this was you, sign in with the right password and ignore this message.\n\n" +
		"If it was not you: your account is still safe, and after a few more attempts\n" +
		"sign-in pauses for 15 minutes. If your password is easy to guess or used\n" +
		"elsewhere, change it, and turn on two-factor authentication in Settings, under\n" +
		"Security.\n" + signature}
}

// AccountChange says that something protecting an account changed. change is
// the sentence that says what.
func AccountChange(to, name, change string, from Device, now time.Time) Message {
	return Message{To: to, Subject: "Your account's security changed", Text: hello(name) + change + "\n\n" +
		from.lines(now) + "\n" +
		"If this was you, or you asked for it, there is nothing to do.\n\n" +
		"If it was not you, change your password in Settings, under Security. If you can\n" +
		"no longer sign in, reset it with your recovery key, and tell the administrator\n" +
		"of your AVIkeep server right away.\n" + signature}
}

// NewDevice says that the account was opened in a browser it was not open in.
func NewDevice(to, name string, from Device, now time.Time) Message {
	return Message{To: to, Subject: "New sign-in to your account", Text: hello(name) +
		"your AVIkeep account was just opened in a browser we have not seen before.\n\n" +
		from.lines(now) + "\n" +
		"If this was you, there is nothing to do.\n\n" +
		"If it was not you, change your password now and sign the other devices out in\n" +
		"Settings, under Security.\n" + signature}
}

// FilesOpened tells a person that an administrator opened their files.
func FilesOpened(to, name, administrator, reason string, until time.Time) Message {
	return Message{To: to, Subject: "An administrator opened your files", Text: hello(name) +
		administrator + " opened your personal files in AVIkeep. This is their reason:\n\n    " + reason + "\n\n" +
		"They can see and change these files until " + until.UTC().Format("2006-01-02 15:04 MST") + ". Everything they do there is\n" +
		"recorded; you can read it in Settings, under Privacy.\n\n" +
		"Your Vault, private documents and confidential spaces stay closed to them.\n" + signature}
}

// Test shows that this server's mail settings work.
func Test(to, name string) Message {
	return Message{To: to, Subject: "Mail from this server works", Text: hello(name) +
		"you asked your AVIkeep server for a test message in Administration. This is it:\n" +
		"the mail settings work.\n" + signature}
}

// ServerAlert tells the owners about a problem with the server itself.
func ServerAlert(to, name, subject, text string) Message {
	return Message{To: to, Subject: subject, Text: hello(name) + text + "\n\n" +
		signature}
}
