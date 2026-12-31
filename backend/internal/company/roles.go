// Package company holds the rules of the company a server belongs to: who
// may administer what, and the policy that applies to everybody. The rules
// are plain Go data, so they can be read in one place and no change in the
// database can widen them.
package company

// Role is what a person is in the company.
type Role string

const (
	// Owner runs the server: everything, including other owners.
	Owner Role = "owner"
	// Admin looks after people, team folders, files and policies.
	Admin Role = "admin"
	// Auditor may look at the records, but changes nothing and opens no file.
	Auditor Role = "auditor"
	// Member uses the server and administers nothing.
	Member Role = "member"

	// Operator is whoever runs the server, using one of its commands
	// (avikeep add-owner, …). No account can have this role, and it opens no
	// page: it exists so that the commands go through the same checks and
	// appear in the audit log as what they are.
	Operator Role = "operator"
)

// Permission is one thing the Administration area lets somebody do. Routes
// ask for a permission, never for a role.
type Permission string

const (
	ViewOverview        Permission = "overview.view"
	ViewPeople          Permission = "people.view"
	ManagePeople        Permission = "people.manage"
	ManageGroups        Permission = "groups.manage"
	ViewSpaces          Permission = "spaces.view"
	ManageSpaces        Permission = "spaces.manage"
	OpenFiles           Permission = "files.open"
	ViewLinks           Permission = "links.view"
	ManageLinks         Permission = "links.manage"
	ViewPolicies        Permission = "policies.view"
	ManagePolicies      Permission = "policies.manage"
	ViewAudit           Permission = "audit.view"
	ViewAlerts          Permission = "alerts.view"
	ManageAlerts        Permission = "alerts.manage"
	ManageAnnouncements Permission = "announcements.manage"
	ViewSystem          Permission = "system.view"
	ManageSettings      Permission = "settings.manage"
	ManageBackups       Permission = "backups.manage"
)

// all is every permission in a fixed order.
var all = []Permission{
	ViewOverview, ViewPeople, ManagePeople, ManageGroups, ViewSpaces, ManageSpaces, OpenFiles, ViewLinks, ManageLinks,
	ViewPolicies, ManagePolicies, ViewAudit, ViewAlerts, ManageAlerts, ManageAnnouncements, ViewSystem, ManageSettings, ManageBackups,
}

// matrix is the complete list. A role or permission that is not here has no
// rights: nothing is inherited or assumed.
var matrix = map[Role]map[Permission]bool{
	Owner: {
		ViewOverview: true, ViewPeople: true, ManagePeople: true, ManageGroups: true, ViewSpaces: true, ManageSpaces: true,
		OpenFiles: true, ViewLinks: true, ManageLinks: true, ViewPolicies: true, ManagePolicies: true, ViewAudit: true,
		ViewAlerts: true, ManageAlerts: true, ManageAnnouncements: true, ViewSystem: true, ManageSettings: true, ManageBackups: true,
	},
	Admin: {
		ViewOverview: true, ViewPeople: true, ManagePeople: true, ManageGroups: true, ViewSpaces: true, ManageSpaces: true,
		OpenFiles: true, ViewLinks: true, ManageLinks: true, ViewPolicies: true, ManagePolicies: true, ViewAudit: true,
		ViewAlerts: true, ManageAlerts: true, ManageAnnouncements: true, ViewSystem: true,
	},
	Auditor: {
		ViewOverview: true, ViewPeople: true, ViewSpaces: true, ViewLinks: true, ViewPolicies: true, ViewAudit: true, ViewAlerts: true,
	},
	Member: {},
}

// Can reports whether a role has a permission.
func (r Role) Can(p Permission) bool { return matrix[r][p] }

// Permissions lists what a role may do, for the browser to show the right
// pages. The server checks every request again.
func (r Role) Permissions() []Permission {
	out := []Permission{}
	for _, p := range all {
		if r.Can(p) {
			out = append(out, p)
		}
	}
	return out
}

// Elevated reports whether a role may enter the Administration area, which
// takes a second factor.
func (r Role) Elevated() bool { return len(matrix[r]) > 0 }

// Valid reports whether r is one of the four roles.
func (r Role) Valid() bool { _, ok := matrix[r]; return ok }

// CanManage reports whether somebody may change, suspend or delete a person
// with the target role. Administrators look after members. Only an owner
// touches administrators and owners, and auditors: those who are looked at do
// not choose who looks.
func (r Role) CanManage(target Role) bool {
	switch r {
	case Owner, Operator:
		return target.Valid()
	case Admin:
		return target == Member
	}
	return false
}

// CanGive reports whether somebody may give a person the role next.
func (r Role) CanGive(next Role) bool { return next.Valid() && r.CanManage(next) }
