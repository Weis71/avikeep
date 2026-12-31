package api_test

import (
	"strings"
	"testing"
	"time"

	"avikeep/internal/company"
	"avikeep/internal/dbtest"
)

func TestTheFirstPasswordOnlyOpensThePageToReplaceIt(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia := w.withFirstPassword(company.Member, "mia")
	if a := mia.signIn().good(); a.str("step") != "password" || a.str("wrapped_key") != "" || a.str("key_check") != "" {
		t.Fatalf("the first sign-in: %s", a.Raw)
	}
	// Nothing else is open yet.
	for _, path := range []string{"/api/auth/key", "/api/auth/sessions", "/api/auth/passkeys", "/api/notifications", "/api/ws", "/api/admin/alerts"} {
		mia.get(path).is(403, "OWN_PASSWORD_REQUIRED")
	}
	// Not without a proof that it is them: the session may have been left open.
	mia.stale()
	mia.ownPassword("own password", false).is(403, "REAUTH_REQUIRED")
	mia.reauth().good()

	// Not the one they were given, however it is stretched.
	mia.ownPassword(mia.password, false).is(409, "SAME_PASSWORD")
	// Not without the key.
	mia.post("/api/auth/first-password", obj{"password": passwordOf("own password"), "same_key": derive("x", "y")}).is(400, "KEY_REQUIRED")
	mia.ownPassword("own password", false).good()
	mia.ownPassword("another one", false).is(409, "PASSWORD_ALREADY_SET")
	mia.get("/api/notifications").is(403, "RECOVERY_KEY_REQUIRED")

	// A recovery key only with this account's key.
	proof := dbtest.Hex(32)
	mia.post("/api/auth/recovery-key", obj{"recovery_verifier": verifierOf(proof), "recovery_wrapped_key": sealed("r1."), "key_check": dbtest.Hex(32)}).is(409, "KEY_MISMATCH")
	mia.post("/api/auth/recovery-key", obj{"recovery_verifier": verifierOf(proof), "recovery_wrapped_key": sealed("k2."), "key_check": mia.keyCheck}).is(400, "KEY_REQUIRED")
	mia.post("/api/auth/recovery-key", obj{"recovery_verifier": "", "recovery_wrapped_key": sealed("r1."), "key_check": mia.keyCheck}).is(400, "KEY_REQUIRED")
	mia.saveRecoveryKey()
	mia.get("/api/notifications").good()

	// The first password opens nothing any more.
	other := w.browser()
	other.post("/api/auth/login", obj{"email": mia.email, "sign_in_key": other.key(mia.email, "first password of mia")}).is(401, "INVALID_CREDENTIALS")
}

func TestAFirstPasswordExpires(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia := w.withFirstPassword(company.Member, "mia")
	w.exec(`UPDATE users SET password_expires_at = now() - interval '1 minute' WHERE id = $1`, mia.id)
	mia.signIn().is(403, "FIRST_PASSWORD_EXPIRED")
	if mia.sessions() != 0 {
		t.Error("an expired password opened a session")
	}
}

func TestAnOpenSessionCannotTakeTheAccount(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia := w.person(company.Member, "mia")
	mia.addTwoFactor()
	id := addPasskey(mia, verified).id
	mia.stale()

	// Everything that could lock the owner out, or let somebody else in, asks
	// for the password again.
	for _, r := range []struct{ method, path string }{
		{"POST", "/api/auth/recovery-key"}, {"POST", "/api/auth/two-factor/setup"}, {"POST", "/api/auth/two-factor/enable"},
		{"POST", "/api/auth/two-factor/disable"}, {"POST", "/api/auth/two-factor/backup-codes"}, {"POST", "/api/auth/email-change"},
		{"POST", "/api/auth/passkeys/register/begin"}, {"DELETE", "/api/auth/passkeys/" + id},
	} {
		if a := mia.do(r.method, r.path, obj{}).is(403, "REAUTH_REQUIRED"); a.at("code_required") != true {
			t.Errorf("%s %s does not say that a code is needed: %s", r.method, r.path, a.Raw)
		}
	}
	// Changing the password asks in the same request.
	change := func(key, code string) *answer {
		return mia.post("/api/auth/password", obj{"current_key": key, "code": code, "password": passwordOf("new password"),
			"wrapped_key": sealed("k2."), "key_check": mia.keyCheck})
	}
	change("", mia.totpCode()).is(400, "PASSWORD_REQUIRED")
	change(mia.key(mia.email, mia.password), "").is(400, "CODE_REQUIRED")
	change(derive("a guess", "x"), mia.totpCode()).is(403, "WRONG_CREDENTIALS")
	change(mia.key(mia.email, mia.password), "000000").is(403, "WRONG_CREDENTIALS")

	// The reauth check is counted; from the fifth wrong answer it rests, also
	// for the right one, and the owner hears about it once.
	mia.post("/api/auth/reauth", obj{"sign_in_key": derive("a guess", "x"), "code": mia.totpCode()}).is(403, "WRONG_CREDENTIALS")
	mia.post("/api/auth/reauth", obj{"sign_in_key": derive("a guess", "x"), "code": mia.totpCode()}).is(403, "WRONG_CREDENTIALS")
	if a := mia.post("/api/auth/reauth", obj{"sign_in_key": derive("a guess", "x"), "code": mia.totpCode()}).is(403, "WRONG_CREDENTIALS"); a.num("retry_after_seconds") < 1 {
		t.Errorf("the fifth wrong answer: %s", a.Raw)
	}
	mia.reauth().is(429, "REAUTH_RESTING")
	if mia.notices("account.confirm_failures") != 1 {
		t.Error("the owner was not told")
	}
	w.got(mia.email, "changed") // the mail about the account
	if n := one[int](w, `SELECT count(*) FROM security_alerts WHERE category = 'confirm_guessing' AND severity = 'high'`); n != 1 {
		t.Errorf("%d alerts", n)
	}
	mia.get("/api/auth/me").good() // still signed in
}

func TestChangingThePassword(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia := w.person(company.Member, "mia")
	phone := mia.elsewhere()
	phone.signIn().good()
	change := func(password obj, wrapped, check string) *answer {
		return mia.post("/api/auth/password", obj{"current_key": mia.key(mia.email, mia.password), "password": password, "wrapped_key": wrapped, "key_check": check})
	}
	good := passwordOf("new password")
	weak := passwordOf("new password")
	weak["iterations"] = 599999
	change(good, "", mia.keyCheck).is(400, "KEY_REQUIRED")
	change(good, sealed("r1."), mia.keyCheck).is(400, "KEY_REQUIRED")
	change(good, sealed("k2.")+"\n", mia.keyCheck).is(400, "KEY_REQUIRED")
	change(weak, sealed("k2."), mia.keyCheck).is(400, "PASSWORD_FORMAT")
	change(good, sealed("k2."), dbtest.Hex(32)).is(409, "KEY_MISMATCH")
	phone.get("/api/auth/me").good() // nothing happened yet

	wrapped := sealed("k2.")
	change(good, wrapped, mia.keyCheck).good()
	mia.password = "new password"
	phone.get("/api/auth/me").is(401, "SIGNED_OUT")
	mia.get("/api/auth/me").good()
	if a := mia.get("/api/auth/key").good(); a.str("wrapped_key") != wrapped || a.str("salt") != good["salt"] {
		t.Errorf("the key: %s", a.Raw)
	}
	phone.password = "own password of mia"
	phone.signIn().is(401, "INVALID_CREDENTIALS")
	phone.password = "new password"
	phone.signIn().good()
	if mia.notices("account.password_changed") != 1 {
		t.Error("the owner was not told")
	}
}

func TestTheRecoveryKey(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia := w.person(company.Member, "mia")
	lost := mia.elsewhere() // the password is forgotten
	reset := func(b *browser, proof, check string) *answer {
		return b.post("/api/auth/recover/password", obj{"email": mia.email, "recovery_proof": proof, "password": passwordOf("after recovery"),
			"wrapped_key": sealed("k2."), "key_check": check})
	}

	// Every refusal reads the same.
	var bodies []string
	for _, req := range []obj{
		{"email": mia.email, "recovery_proof": dbtest.Hex(32)},
		{"email": mia.email, "recovery_proof": "no hex"},
		{"email": "nobody@example.com", "recovery_proof": mia.proof},
		{"email": mia.email},
	} {
		bodies = append(bodies, string(w.browser().post("/api/auth/recover/key", req).is(403, "RECOVERY_REFUSED").Raw))
	}
	for _, body := range bodies {
		if body != bodies[0] {
			t.Errorf("refusals differ: %q", bodies)
		}
	}
	if n := w.audited("recovery.refused"); n != 4 {
		t.Errorf("%d refusals in the log", n)
	}
	reset(lost.browser, dbtest.Hex(32), mia.keyCheck).is(403, "RECOVERY_REFUSED")

	if a := lost.post("/api/auth/recover/key", obj{"email": mia.email, "recovery_proof": mia.proof}).good(); !strings.HasPrefix(a.str("recovery_wrapped_key"), "r1.") || len(a.JSON) != 1 {
		t.Errorf("the sealed key: %s", a.Raw)
	}
	// The password never without the same key.
	reset(lost.browser, mia.proof, dbtest.Hex(32)).is(409, "KEY_MISMATCH")
	lost.post("/api/auth/recover/password", obj{"email": mia.email, "recovery_proof": mia.proof, "password": passwordOf("after recovery")}).is(400, "KEY_REQUIRED")
	mia.get("/api/auth/me").good()
	reset(lost.browser, mia.proof, mia.keyCheck).good()
	mia.get("/api/auth/me").is(401, "SIGNED_OUT")
	mia.signIn().is(401, "INVALID_CREDENTIALS")
	mia.password = "after recovery"
	mia.signIn().good()
	w.got(mia.email, "changed")

	// It keeps working, until there is a new one.
	old := mia.proof
	reset(w.browser(), old, mia.keyCheck).good()
	mia.signIn().good()
	mia.saveRecoveryKey()
	reset(w.browser(), old, mia.keyCheck).is(403, "RECOVERY_REFUSED")
	if mia.notices("account.recovery_key_changed") != 1 {
		t.Error("nobody heard about the new recovery key")
	}
}

func TestALostPhone(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia := w.person(company.Member, "mia")
	mia.addTwoFactor()
	lost := mia.elsewhere()
	ask := func(password, proof string) *answer {
		return lost.post("/api/auth/recover/two-factor", obj{"email": mia.email, "sign_in_key": lost.key(mia.email, password), "recovery_proof": proof})
	}
	ask("not the password", mia.proof).is(403, "RECOVERY_REFUSED")
	ask(mia.password, dbtest.Hex(32)).is(403, "RECOVERY_REFUSED")

	// After a password reset with it, the recovery key is what stands behind
	// the password: it cannot stand for the phone as well.
	lost.post("/api/auth/recover/password", obj{"email": mia.email, "recovery_proof": mia.proof, "password": passwordOf("after recovery"),
		"wrapped_key": sealed("k2."), "key_check": mia.keyCheck}).good()
	mia.password = "after recovery"
	ask(mia.password, mia.proof).is(403, "RECOVERY_KEY_SPENT")
	if one[bool](w, `SELECT totp_enabled FROM users WHERE id = $1`, mia.id) != true {
		t.Fatal("two-factor is off")
	}
	// Signing in with the phone once more settles that.
	mia.signIn().good()
	mia.get("/api/auth/me").good()
	ask(mia.password, mia.proof).good()
	mia.get("/api/auth/me").is(401, "SIGNED_OUT")
	mia.totp = ""
	mia.signIn().good()
	ask(mia.password, mia.proof).is(409, "TWO_FACTOR_NOT_ON")
	if mia.notices("account.two_factor_reset") != 1 {
		t.Error("nobody was told")
	}
}

func TestAPasskeyAsTheOnlySecondFactor(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia := w.person(company.Member, "mia")
	d := addPasskey(mia, verified)
	mia.signIn().good() // nobody asks for more than the password
	w.policy(func(p *company.Policy) { p.Require2FA = true })

	// The password alone would let a thief in, to set up a second factor of
	// their own.
	mia.signIn().is(403, "PASSKEY_NEEDED")
	mia.get("/api/notifications").is(403, "TWO_FACTOR_REQUIRED") // from before
	b := w.browser()
	b.with(d, verified, 0).good()
	b.get("/api/notifications").good()

	// The recovery key alone is not enough: it replaces the password or the
	// device, not both.
	lost := mia.elsewhere()
	lose := func() *answer {
		return lost.post("/api/auth/recover/two-factor", obj{"email": mia.email, "sign_in_key": lost.key(mia.email, mia.password), "recovery_proof": mia.proof})
	}
	lost.post("/api/auth/recover/password", obj{"email": mia.email, "recovery_proof": mia.proof, "password": passwordOf("after recovery"),
		"wrapped_key": sealed("k2."), "key_check": mia.keyCheck}).good()
	mia.password = "after recovery"
	mia.signIn().is(403, "PASSKEY_NEEDED")
	lose().is(403, "RECOVERY_KEY_SPENT")
	b = w.browser()
	b.with(d, verified, 0).good()

	// The device is lost: the password and the recovery key together.
	lose().good()
	b.get("/api/auth/me").is(401, "SIGNED_OUT")
	w.browser().with(d, verified, 0).is(401, "PASSKEY_REFUSED")
	if a := mia.signIn().good(); a.str("step") != "two_factor" {
		t.Errorf("the step: %s", a.Raw)
	}
}

func TestTwoFactor(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	mia := w.person(company.Member, "mia")

	// A secret counts only once a code from it came back, in time.
	first := mia.post("/api/auth/two-factor/setup", nil).good().str("secret")
	mia.post("/api/auth/two-factor/enable", obj{"code": "000000"}).is(403, "WRONG_CODE")
	second := mia.post("/api/auth/two-factor/setup", nil).good().str("secret")
	mia.post("/api/auth/two-factor/enable", obj{"code": w.codeOf(first, 0)}).is(403, "WRONG_CODE")
	w.exec(`UPDATE users SET totp_pending_at = now() - interval '11 minutes' WHERE id = $1`, mia.id)
	mia.post("/api/auth/two-factor/enable", obj{"code": w.codeOf(second, 0)}).is(409, "TOTP_SETUP_EXPIRED")
	mia.post("/api/auth/two-factor/backup-codes", nil).is(409, "TWO_FACTOR_NOT_ON")
	mia.addTwoFactor()
	if len(mia.codes) != 10 {
		t.Fatalf("backup codes: %v", mia.codes)
	}

	// The secret is sealed in the database.
	if s := one[string](w, `SELECT totp_secret FROM users WHERE id = $1`, mia.id); strings.Contains(s, mia.totp) || !strings.HasPrefix(s, "s1.") {
		t.Error("the secret is readable in the database")
	}

	// Signing in: a code each time, and each code once.
	b := mia.elsewhere()
	key := b.key(mia.email, mia.password)
	b.post("/api/auth/login", obj{"email": mia.email, "sign_in_key": key}).is(401, "TOTP_REQUIRED")
	code := mia.totpCode()
	b.post("/api/auth/login", obj{"email": mia.email, "sign_in_key": key, "code": code}).good()
	b.post("/api/auth/login", obj{"email": mia.email, "sign_in_key": key, "code": code}).is(401, "TOTP_ALREADY_USED")
	b.post("/api/auth/login", obj{"email": mia.email, "sign_in_key": key, "code": "000000"}).is(401, "INVALID_CREDENTIALS")

	// A backup code instead, once, however it is typed.
	typed := " " + strings.ToLower(strings.ReplaceAll(mia.codes[0], "-", " ")) + " "
	b = mia.elsewhere()
	b.post("/api/auth/login", obj{"email": mia.email, "sign_in_key": key, "code": typed}).good()
	if a := b.get("/api/auth/two-factor/backup-codes").good(); a.num("left") != 9 {
		t.Errorf("left: %s", a.Raw)
	}
	b.post("/api/auth/login", obj{"email": mia.email, "sign_in_key": key, "code": mia.codes[0]}).is(401, "INVALID_CREDENTIALS")
	if mia.notices("account.backup_code_used") != 1 {
		t.Error("nobody heard about the backup code")
	}

	// Inside a session a backup code is used up only with the right password.
	mia.post("/api/auth/reauth", obj{"sign_in_key": derive("a guess", "x"), "code": mia.codes[1]}).is(403, "WRONG_CREDENTIALS")
	mia.post("/api/auth/reauth", obj{"sign_in_key": key, "code": mia.codes[1]}).good()
	mia.post("/api/auth/reauth", obj{"sign_in_key": key, "code": mia.codes[1]}).is(403, "WRONG_CREDENTIALS")

	// Another authenticator app replaces the old one, and the backup codes.
	oldSecret, oldCodes := mia.totp, mia.codes
	mia.addTwoFactor()
	b.post("/api/auth/login", obj{"email": mia.email, "sign_in_key": key, "code": w.codeOf(oldSecret, 0)}).is(401, "INVALID_CREDENTIALS")
	b.post("/api/auth/login", obj{"email": mia.email, "sign_in_key": key, "code": oldCodes[5]}).is(401, "INVALID_CREDENTIALS")
	if mia.notices("account.two_factor_changed") != 1 {
		t.Error("nobody heard about the new authenticator")
	}
	if a := mia.post("/api/auth/two-factor/backup-codes", nil).good(); a.len("backup_codes") != 10 || a.str("backup_codes", 0) == mia.codes[0] {
		t.Errorf("new backup codes: %s", a.Raw)
	}
	mia.post("/api/auth/two-factor/disable", nil).good()
	mia.totp = ""
	mia = mia.elsewhere() // this address has used up its tries by now
	mia.post("/api/auth/login", obj{"email": mia.email, "sign_in_key": key}).good()

	// Whoever must have it can change it, but not go without.
	owner.post("/api/auth/two-factor/disable", nil).is(409, "TWO_FACTOR_MANDATORY")
	owner.addTwoFactor()

	// Once the company asks for it, a session that came in with a code which is
	// switched off since then does not count.
	mia.addTwoFactor()
	mia.signIn().good()
	mia.post("/api/auth/two-factor/disable", nil).good()
	mia.totp = ""
	mia.get("/api/notifications").good()
	w.policy(func(p *company.Policy) { p.Require2FA = true })
	mia.get("/api/notifications").is(403, "TWO_FACTOR_REQUIRED")
}

func TestChangingTheAddress(t *testing.T) {
	w := newWorld(t)
	w.owner()
	mia := w.person(company.Member, "mia")
	tom := w.person(company.Member, "tom")
	code := func(to string) string {
		text := w.got(to, "Confirm your new").Text
		for _, word := range strings.Fields(text) {
			if len(word) == 6 && strings.Trim(word, "0123456789") == "" {
				return word
			}
		}
		t.Fatalf("no code in %q", text)
		return ""
	}
	again := func() { // the minute between two codes is over
		w.exec(`DELETE FROM rate_limit_buckets WHERE namespace LIKE 'email_change%'`)
	}

	mia.post("/api/auth/email-change", obj{"email": "no address"}).is(400, "EMAIL_INVALID")
	mia.post("/api/auth/email-change", obj{"email": "Mia <mia2@example.com>"}).is(400, "EMAIL_INVALID")
	mia.post("/api/auth/email-change", obj{"email": "MIA@example.com"}).is(409, "EMAIL_SAME")
	mia.post("/api/auth/email-change", obj{"email": tom.email}).is(409, "EMAIL_TAKEN")
	mia.post("/api/auth/email-change/confirm", obj{"code": "123456"}).is(404, "EMAIL_CHANGE_NONE")

	a := mia.post("/api/auth/email-change", obj{"email": "Mia.New@example.com"}).good()
	if a.str("email_change", "new_email") != "mia.new@example.com" || a.at("email_change", "code_in_log") != false {
		t.Errorf("the change: %s", a.Raw)
	}
	// Until then everything goes on with the old address.
	mia.signIn().good()
	w.browser().post("/api/auth/login", obj{"email": "mia.new@example.com", "sign_in_key": derive("x", "y")}).is(401, "INVALID_CREDENTIALS")
	mia.post("/api/auth/email-change/resend", nil).is(429, "EMAIL_CHANGE_WAIT")
	first := code("mia.new@example.com")
	again()
	w.mail.mu.Lock()
	w.mail.all = nil
	w.mail.mu.Unlock()
	mia.post("/api/auth/email-change/resend", nil).good()
	second := code("mia.new@example.com")
	if first != second {
		mia.post("/api/auth/email-change/confirm", obj{"code": first}).is(400, "EMAIL_CODE_WRONG")
	}
	if a := mia.post("/api/auth/email-change/confirm", obj{"code": " " + second + " "}).good(); a.str("email") != "mia.new@example.com" {
		t.Errorf("confirmed: %s", a.Raw)
	}
	w.got("mia@example.com", "address was changed") // the old address hears it
	mia.signIn().is(401, "INVALID_CREDENTIALS")
	mia.email = "mia.new@example.com"
	mia.signIn().good()

	// A waiting address keeps nobody out: whoever confirms first has it.
	again()
	tom.post("/api/auth/email-change", obj{"email": "both@example.com"}).good()
	toms := code("both@example.com")
	w.exec(`UPDATE users SET email = 'both@example.com' WHERE id = $1`, mia.id)
	tom.post("/api/auth/email-change/confirm", obj{"code": toms}).is(409, "EMAIL_TAKEN")
	if a := tom.get("/api/auth/email-change").good(); a.at("email_change") != nil {
		t.Errorf("a change that cannot succeed still waits: %s", a.Raw)
	}
	again()
	tom.post("/api/auth/email-change", obj{"email": "tom2@example.com"}).good()
	tom.delete("/api/auth/email-change").good()
	tom.post("/api/auth/email-change/confirm", obj{"code": code("tom2@example.com")}).is(404, "EMAIL_CHANGE_NONE")
	// Ten codes a day for one account.
	for i := range 12 {
		a := tom.post("/api/auth/email-change", obj{"email": strings.Repeat("a", i+1) + "@example.com"})
		if a.Status == 429 {
			a.is(429, "EMAIL_CHANGE_LIMIT")
			return
		}
		a.good()
	}
	t.Error("no limit for codes")
}

func TestTheKeyAfterAnAdministratorsReset(t *testing.T) {
	w := newWorld(t)
	owner := w.owner()
	mia := w.person(company.Member, "mia")
	oldPassword := mia.password
	reset := func() {
		w.ok(w.d.ResetPassword(w.ctx, w.actor(owner), mia.id, w.stored("given password"), time.Hour))
		mia.password = "given password"
		mia.signIn().good()
	}
	reset()

	// The account key waits, sealed under the old password.
	info := mia.get("/api/auth/locked-key").good()
	if info.str("key_check") != mia.keyCheck {
		t.Errorf("the locked key: %s", info.Raw)
	}
	mia.post("/api/auth/locked-key", obj{"old_key": derive("a guess", info.str("salt"))}).is(403, "WRONG_CREDENTIALS")
	mia.post("/api/auth/locked-key", obj{"recovery_proof": dbtest.Hex(32)}).is(403, "RECOVERY_REFUSED")
	if a := mia.post("/api/auth/locked-key", obj{"recovery_proof": mia.proof}).good(); !strings.HasPrefix(a.str("recovery_wrapped_key"), "r1.") {
		t.Errorf("with the recovery key: %s", a.Raw)
	}
	if a := mia.post("/api/auth/locked-key", obj{"old_key": derive(oldPassword, info.str("salt"))}).good(); !strings.HasPrefix(a.str("wrapped_key"), "k2.") {
		t.Errorf("with the old password: %s", a.Raw)
	}
	// Another key only when the person gives up what the old one opened.
	keep := mia.keyCheck
	mia.keyCheck = dbtest.Hex(32)
	mia.ownPassword("own again", false).is(409, "KEY_MISMATCH")
	mia.keyCheck = keep
	mia.ownPassword("own again", false).good()
	mia.get("/api/notifications").good() // the recovery key still fits

	reset()
	mia.keyCheck = dbtest.Hex(32)
	mia.ownPassword("starting over", true).good()
	mia.get("/api/notifications").is(403, "RECOVERY_KEY_REQUIRED") // the old one opened the old key
	mia.saveRecoveryKey()
	mia.get("/api/notifications").good()
}
