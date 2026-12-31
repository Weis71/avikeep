package api

import (
	"errors"
	"log"
	"net/http"

	"github.com/gin-gonic/gin"

	"avikeep/internal/company"
	"avikeep/internal/db"
)

// ─── Setting up a new server in the browser ─────────────────────────────────
//
// A fresh server has no accounts. Until it has one, these two public routes let
// the person who installed it make the first: the owner. They prove with the
// one-time setup code (internal/setup) that they can read the server's log.
// Once there is an account both routes answer what a route that does not exist
// answers, and the code is forgotten.
//
// Nobody is signed in here: the owner goes on to the normal sign-in page. Their
// password and account key are made in their browser like everybody else's.

const maxCompanyName = 80

// setupClosed answers like a route that does not exist.
func setupClosed(c *gin.Context) { h404(c) }

// setupStatus — GET /api/setup/status.
func (h *Handler) setupStatus(c *gin.Context) {
	if !h.Setup.IsOpen() {
		setupClosed(c)
		return
	}
	c.JSON(http.StatusOK, gin.H{"open": true})
}

// setUp — POST /api/setup/owner. Makes the first account and closes setup, in
// one transaction.
func (h *Handler) setUp(c *gin.Context) {
	if !h.Setup.IsOpen() {
		setupClosed(c)
		return
	}
	var req struct {
		Code        string        `json:"code"`
		CompanyName string        `json:"company_name"`
		FullName    string        `json:"full_name"`
		Email       string        `json:"email"`
		Password    passwordInput `json:"password"`
		keyInput
	}
	if !read(c, &req) {
		return
	}
	// The code first: without it nothing else about the request matters.
	if !h.Setup.Check(req.Code) {
		log.Printf("[setup] refused an attempt from %s: wrong setup code", c.ClientIP())
		h.record(c, h.access.Actor(c), db.Event{Action: "server.setup_refused", Result: db.Failure})
		refuse(c, http.StatusForbidden, "SETUP_CODE_INVALID", "the setup code is not right")
		return
	}
	companyName, err := company.CleanName(req.CompanyName, maxCompanyName)
	if err != nil {
		refuse(c, http.StatusBadRequest, "SETUP_INVALID_COMPANY", "the company's name "+err.Error())
		return
	}
	fullName, err := company.CleanName(req.FullName, maxName)
	if err != nil {
		refuse(c, http.StatusBadRequest, "SETUP_INVALID_NAME", "the name "+err.Error())
		return
	}
	address := db.NormalizeEmail(req.Email)
	if !db.ValidEmail(address) {
		refuse(c, http.StatusBadRequest, "SETUP_INVALID_EMAIL", "that is not an email address")
		return
	}
	key, ok := sealedKey(c, req.keyInput)
	if !ok {
		return
	}
	p, ok := h.newPassword(c, req.Password)
	if !ok {
		return
	}
	u, err := h.DB.CreateFirstOwner(c, h.access.Actor(c), db.FirstOwner{CompanyName: companyName, Email: address, FullName: fullName, Password: p, Key: &key})
	if errors.Is(err, db.ErrAlreadySetUp) {
		h.Setup.Close()
		setupClosed(c)
		return
	}
	if err != nil {
		h.fail(c, "making the first account", err)
		return
	}
	h.Setup.Close()
	log.Printf("[setup] the first owner (%s) was created; setup is closed", u.Email)
	c.JSON(http.StatusCreated, gin.H{"email": u.Email})
}
