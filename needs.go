package main

// Needs-based work is activated explicitly. A responsibility is not a daily
// obligation: idle series create neither missed ticks nor synthetic chores.
import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/kw-aficionado/familiehub/internal/store"
)

type NeedConfig struct {
	Title         string   `json:"title"`
	TemplateID    string   `json:"template_id,omitempty"`
	Members       []string `json:"members"`
	Starter       string   `json:"starter"`
	StartDate     string   `json:"start_date"`
	WeekStart     int      `json:"week_start"`
	RotateWeeks   int      `json:"rotate_weeks"`
	DeadlineHours int      `json:"deadline_hours"`
	Points        int      `json:"points"`
	Minutes       int      `json:"minutes"`
	Active        bool     `json:"active"`
}
type NeedSeries struct {
	NeedConfig
	ID            string `json:"id"`
	Version       int    `json:"version"`
	Owner         string `json:"owner"`
	LastCheckedOn string `json:"last_checked_on"`
	Available     bool   `json:"available"`
}
type NeedOccurrence struct {
	ID            string `json:"id"`
	SeriesID      string `json:"series_id"`
	Title         string `json:"title"`
	OriginalOwner string `json:"original_owner"`
	AssignedTo    string `json:"assigned_to"`
	ActivatedAt   string `json:"activated_at"`
	DueAt         string `json:"due_at"`
	DeferredUntil string `json:"deferred_until"`
	Points        int    `json:"points"`
	Minutes       int    `json:"minutes"`
	Status        string `json:"status"`
	CompletedAt   string `json:"completed_at"`
	PerformedBy   string `json:"performed_by"`
	HelpRequested bool   `json:"help_requested"`
	Version       int    `json:"version"`
	Overdue       bool   `json:"overdue"`
}
type NeedBoard struct {
	Series      []NeedSeries     `json:"series"`
	Occurrences []NeedOccurrence `json:"occurrences"`
}
type needReplacement struct {
	ID       string `json:"id"`
	Snapshot string `json:"snapshot"`
}
type needSave struct {
	NeedConfig
	ID          string            `json:"id,omitempty"`
	Version     int               `json:"version,omitempty"`
	Replace     []needReplacement `json:"replace,omitempty"`
	RequestID   string            `json:"request_id,omitempty"`
	PreviewHash string            `json:"preview_hash,omitempty"`
	Confirm     bool              `json:"confirm,omitempty"`
}
type needPreview struct {
	Config   NeedConfig          `json:"config"`
	Hash     string              `json:"hash"`
	Rotation []map[string]string `json:"rotation"`
	Replaced []string            `json:"replaced"`
}
type needAction struct {
	SeriesID     string `json:"series_id"`
	OccurrenceID string `json:"occurrence_id,omitempty"`
	Version      int    `json:"version"`
	Action       string `json:"action"`
	RequestID    string `json:"request_id"`
	Note         string `json:"note,omitempty"`
	PersonID     string `json:"person_id,omitempty"`
	DueAt        string `json:"due_at,omitempty"`
}
type needResult struct {
	SeriesID    string          `json:"series_id"`
	Occurrence  *NeedOccurrence `json:"occurrence,omitempty"`
	AlreadyOpen bool            `json:"already_open,omitempty"`
}

func needSeriesRow(r map[string]string, now time.Time) NeedSeries {
	s := NeedSeries{ID: r["id"], Version: parseNumber(r["version"], 1), LastCheckedOn: r["last_checked_on"]}
	s.Title = r["title"]
	s.TemplateID = r["template_id"]
	s.Starter = r["starter"]
	s.StartDate = r["start_date"]
	s.WeekStart = parseNumber(r["week_start"], 1)
	s.RotateWeeks = parseNumber(r["rotate_weeks"], 0)
	s.DeadlineHours = parseNumber(r["deadline_hours"], 12)
	s.Points = parseNumber(r["points"], 3)
	s.Minutes = parseNumber(r["minutes"], 15)
	s.Active = r["active"] == "1"
	_ = json.Unmarshal([]byte(r["members"]), &s.Members)
	s.Owner = rotatedOwnerOn(s.Starter, r["members"], s.StartDate, s.RotateWeeks, followupDay(now), s.WeekStart)
	s.Available = s.Active && s.StartDate <= followupDay(now)
	return s
}
func needOccurrenceRow(r map[string]string, now time.Time) NeedOccurrence {
	o := NeedOccurrence{ID: r["id"], SeriesID: r["series_id"], Title: r["title"], OriginalOwner: r["original_owner"], AssignedTo: r["assigned_to"], ActivatedAt: r["activated_at"], DueAt: r["due_at"], DeferredUntil: r["deferred_until"], Points: parseNumber(r["points"], 3), Minutes: parseNumber(r["minutes"], 15), Status: r["status"], CompletedAt: r["completed_at"], PerformedBy: r["performed_by"], HelpRequested: r["help_requested"] == "1", Version: parseNumber(r["version"], 1)}
	dueText := o.DueAt
	if o.DeferredUntil > dueText {
		dueText = o.DeferredUntil
	}
	due, e := time.Parse(time.RFC3339, dueText)
	o.Overdue = e == nil && o.Status == "open" && !now.Before(due)
	return o
}
func needsBoard(q scheduleReader, now time.Time, admin bool) (NeedBoard, error) {
	b := NeedBoard{Series: []NeedSeries{}, Occurrences: []NeedOccurrence{}}
	where := " WHERE active=1 OR EXISTS(SELECT 1 FROM need_occurrences o WHERE o.series_id=need_series.id AND o.status='open')"
	if admin {
		where = ""
	}
	rows, e := q.Query("SELECT * FROM need_series" + where + " ORDER BY title,id")
	if e != nil {
		return b, e
	}
	for _, r := range rows {
		b.Series = append(b.Series, needSeriesRow(r, now))
	}
	loc, _ := time.LoadLocation("Europe/Copenhagen")
	n := now.In(loc)
	start := time.Date(n.Year(), n.Month(), n.Day(), 0, 0, 0, 0, loc)
	rows, e = q.Query("SELECT * FROM need_occurrences WHERE status='open' OR (completed_at>=? AND completed_at<?) ORDER BY due_at,id", start.UTC().Format(time.RFC3339), start.AddDate(0, 0, 1).UTC().Format(time.RFC3339))
	if e != nil {
		return b, e
	}
	for _, r := range rows {
		b.Occurrences = append(b.Occurrences, needOccurrenceRow(r, now))
	}
	return b, nil
}
func compileNeed(q scheduleReader, v needSave, now time.Time) (needPreview, error) {
	c := v.NeedConfig
	c.Title = strings.TrimSpace(c.Title)
	out := needPreview{Config: c, Rotation: []map[string]string{}, Replaced: []string{}}
	if !bounded(c.Title, 150) || !validDay(c.StartDate) || c.WeekStart < 0 || c.WeekStart > 6 || c.DeadlineHours < 1 || c.DeadlineHours > 168 || c.Points < 1 || c.Points > 20 || c.Minutes < 1 || c.Minutes > 240 || len(c.Members) < 1 || len(c.Members) > 10 {
		return out, badPlan(400, "Kontroll\u00e9r navn, dato, deltagere, frist (1-168 timer), point og minutter")
	}
	if c.RotateWeeks != 0 && c.RotateWeeks != 1 && c.RotateWeeks != 2 && c.RotateWeeks != 4 {
		return out, badPlan(400, "V\u00e6lg bytte hver 1., 2. eller 4. uge")
	}
	if len(c.Members) > 1 && c.RotateWeeks == 0 {
		return out, badPlan(400, "V\u00e6lg et bytteinterval, eller kun \u00e9n fast ansvarlig")
	}
	if len(c.Members) == 1 {
		c.RotateWeeks = 0
	}
	people, e := q.Query("SELECT id FROM people")
	if e != nil {
		return out, e
	}
	valid := map[string]bool{}
	for _, p := range people {
		valid[p["id"]] = true
	}
	seen := map[string]bool{}
	for _, id := range c.Members {
		if !valid[id] || seen[id] {
			return out, badPlan(400, "V\u00e6lg forskellige, eksisterende familiemedlemmer")
		}
		seen[id] = true
	}
	if !seen[c.Starter] {
		return out, badPlan(400, "Startpersonen skal v\u00e6re en af deltagerne")
	}
	if c.TemplateID != "" {
		r, e := q.Query("SELECT id FROM task_templates WHERE id=?", c.TemplateID)
		if e != nil {
			return out, e
		}
		if len(r) != 1 {
			return out, badPlan(400, "Arkivskabelonen findes ikke l\u00e6ngere")
		}
	}
	if v.ID != "" {
		r, e := q.Query("SELECT id,version FROM need_series WHERE id=?", v.ID)
		if e != nil {
			return out, e
		}
		if len(r) != 1 {
			return out, badPlan(404, "Behovsopgaven findes ikke")
		}
		if parseNumber(r[0]["version"], 0) != v.Version {
			return out, badPlan(409, "Behovsopgaven er \u00e6ndret. Gen\u00e5bn indstillingerne.")
		}
		if len(v.Replace) > 0 {
			return out, badPlan(400, "Gamle serier kan kun erstattes, n\u00e5r behovsopgaven oprettes")
		}
	} else if c.StartDate < followupDay(now) {
		return out, badPlan(400, "En ny behovsopgave skal starte i dag eller senere")
	}
	if len(v.Replace) > 200 {
		return out, badPlan(400, "V\u00e6lg h\u00f8jst 200 serier")
	}
	seen = map[string]bool{}
	for _, x := range v.Replace {
		if !validID(x.ID) || seen[x.ID] {
			return out, badPlan(400, "Ugyldig eller gentagen serie")
		}
		seen[x.ID] = true
		r, e := q.Query("SELECT "+taskColumns+" FROM tasks WHERE id=?", x.ID)
		if e != nil {
			return out, e
		}
		if len(r) != 1 || x.Snapshot == "" || x.Snapshot != jsonHash(taskFromRow(r[0])) {
			return out, badPlan(409, "En valgt serie er \u00e6ndret. Hent et nyt forslag.")
		}
		if e = canRetire(q, x.ID, c.StartDate); e != nil {
			return out, e
		}
		out.Replaced = append(out.Replaced, r[0]["title"])
	}
	out.Config = c
	members, _ := json.Marshal(c.Members)
	start := followupDate(c.StartDate)
	if followupDay(now) > c.StartDate {
		start = followupDate(followupDay(now))
	}
	for i := 0; i < 4; i++ {
		d := weekStartOn(start, c.WeekStart).AddDate(0, 0, 7*i)
		day := d.Format("2006-01-02")
		if day < c.StartDate {
			day = c.StartDate
		}
		owner := rotatedOwnerOn(c.Starter, string(members), c.StartDate, c.RotateWeeks, day, c.WeekStart)
		out.Rotation = append(out.Rotation, map[string]string{"from": day, "until": d.AddDate(0, 0, 6).Format("2006-01-02"), "owner": owner})
	}
	out.Hash = jsonHash(struct {
		C       NeedConfig
		ID      string
		Version int
		Replace []needReplacement
	}{c, v.ID, v.Version, v.Replace})
	return out, nil
}
func needRequestID(s string) bool {
	if len(s) < 16 || len(s) > 100 {
		return false
	}
	for _, c := range s {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-' || c == '_') {
			return false
		}
	}
	return true
}
func needReceipt(q scheduleReader, id, hash string, out any) (bool, error) {
	rows, e := q.Query("SELECT request_hash,response FROM need_receipts WHERE request_id=?", id)
	if e != nil || len(rows) == 0 {
		return false, e
	}
	if rows[0]["request_hash"] != hash {
		return false, badPlan(409, "Gemmekvitteringen tilh\u00f8rer en anden handling")
	}
	return true, json.Unmarshal([]byte(rows[0]["response"]), out)
}
func saveNeedReceipt(tx *store.Tx, id, hash string, result any) error {
	b, e := json.Marshal(result)
	if e != nil {
		return e
	}
	return tx.Exec("INSERT INTO need_receipts(request_id,request_hash,response) VALUES(?,?,?)", id, hash, string(b))
}
func auditNeed(tx *store.Tx, series, occurrence, action, actor string, detail any, now time.Time) error {
	b, e := json.Marshal(detail)
	if e != nil {
		return e
	}
	return tx.Exec("INSERT INTO need_audit(series_id,occurrence_id,action,actor,recorded_at,detail) VALUES(?,?,?,?,?,?)", series, occurrence, action, actor, now.UTC().Format(time.RFC3339), string(b))
}
func applyNeedSave(tx *store.Tx, v needSave, actor string, now time.Time) (needResult, error) {
	out := needResult{}
	if !v.Confirm || !needRequestID(v.RequestID) || v.PreviewHash == "" {
		return out, badPlan(400, "Gennemg\u00e5 fordelingen og godkend f\u00f8r gemning")
	}
	hash := jsonHash(struct {
		V     needSave
		Actor string
	}{v, actor})
	found, e := needReceipt(tx, v.RequestID, hash, &out)
	if e != nil || found {
		return out, e
	}
	p, e := compileNeed(tx, v, now)
	if e != nil {
		return out, e
	}
	if p.Hash != v.PreviewHash {
		return out, badPlan(409, "Forslaget er \u00e6ndret. Beregn og godkend igen.")
	}
	c := p.Config
	id := v.ID
	if id == "" {
		r, e := tx.Query("SELECT COUNT(*) AS n FROM need_series")
		if e != nil {
			return out, e
		}
		if parseNumber(r[0]["n"], 0) >= 200 {
			return out, badPlan(400, "H\u00f8jst 200 behovsopgaver")
		}
		id = newID()
	}
	members, _ := json.Marshal(c.Members)
	// The complete definition, not the title alone, is checked for accidental
	// double approval. Separate physical responsibilities may share a title.
	same, e := tx.Query("SELECT id FROM need_series WHERE active=1 AND title=? AND template_id=? AND members=? AND starter=? AND start_date=? AND week_start=? AND rotate_weeks=? AND deadline_hours=? AND points=? AND minutes=? AND id<>?", c.Title, c.TemplateID, string(members), c.Starter, c.StartDate, fmt.Sprint(c.WeekStart), fmt.Sprint(c.RotateWeeks), fmt.Sprint(c.DeadlineHours), fmt.Sprint(c.Points), fmt.Sprint(c.Minutes), id)
	if e != nil {
		return out, e
	}
	if c.Active && len(same) > 0 {
		return out, badPlan(409, "Der findes allerede en aktiv behovsopgave med pr\u00e6cis denne ops\u00e6tning")
	}
	if len(v.Replace) > 0 {
		if _, e = syncFollowup(tx, now); e != nil {
			return out, e
		}
	}
	for _, x := range v.Replace {
		if e = tx.Exec("UPDATE tasks SET inactive_from=? WHERE id=?", c.StartDate, x.ID); e != nil {
			return out, e
		}
	}
	if v.ID == "" {
		e = tx.Exec("INSERT INTO need_series(id,title,template_id,members,starter,start_date,week_start,rotate_weeks,deadline_hours,points,minutes,active,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", id, c.Title, c.TemplateID, string(members), c.Starter, c.StartDate, fmt.Sprint(c.WeekStart), fmt.Sprint(c.RotateWeeks), fmt.Sprint(c.DeadlineHours), fmt.Sprint(c.Points), fmt.Sprint(c.Minutes), boolText(c.Active), now.UTC().Format(time.RFC3339))
	} else {
		e = tx.Exec("UPDATE need_series SET title=?,template_id=?,members=?,starter=?,start_date=?,week_start=?,rotate_weeks=?,deadline_hours=?,points=?,minutes=?,active=?,version=version+1 WHERE id=?", c.Title, c.TemplateID, string(members), c.Starter, c.StartDate, fmt.Sprint(c.WeekStart), fmt.Sprint(c.RotateWeeks), fmt.Sprint(c.DeadlineHours), fmt.Sprint(c.Points), fmt.Sprint(c.Minutes), boolText(c.Active), id)
	}
	if e != nil {
		return out, e
	}
	out.SeriesID = id
	if e = auditNeed(tx, id, "", "configure", actor, struct {
		Config   NeedConfig
		Replaced []needReplacement
	}{c, v.Replace}, now); e != nil {
		return out, e
	}
	return out, saveNeedReceipt(tx, v.RequestID, hash, out)
}
func applyNeedAction(tx *store.Tx, v needAction, actor string, admin bool, person string, tablet bool, now time.Time) (needResult, error) {
	out := needResult{SeriesID: v.SeriesID}
	if !validID(v.SeriesID) || !needRequestID(v.RequestID) || v.Version < 1 || len([]rune(v.Note)) > 300 {
		return out, badPlan(400, "Ugyldig behovshandling")
	}
	if !admin && (v.Note != "" || v.PersonID != "" || v.DueAt != "" || v.Action == "cancel" || v.Action == "reassign" || v.Action == "defer") {
		return out, badPlan(403, "Denne handling kr\u00e6ver administrator")
	}
	rows, e := tx.Query("SELECT * FROM need_series WHERE id=?", v.SeriesID)
	if e != nil {
		return out, e
	}
	if len(rows) != 1 {
		return out, badPlan(404, "Behovsopgaven findes ikke")
	}
	s := needSeriesRow(rows[0], now)
	hash := jsonHash(struct {
		V     needAction
		Actor string
	}{v, actor})
	// Recheck the caller's authority before returning an old receipt.
	if v.Action != "activate" && v.Action != "check" {
		if !validID(v.OccurrenceID) {
			return out, badPlan(400, "V\u00e6lg den konkrete forekomst")
		}
		rows, e = tx.Query("SELECT * FROM need_occurrences WHERE id=? AND series_id=?", v.OccurrenceID, s.ID)
		if e != nil {
			return out, e
		}
		if len(rows) != 1 {
			return out, badPlan(404, "Forekomsten findes ikke")
		}
		o := needOccurrenceRow(rows[0], now)
		if !admin && !tablet && (person == "" || person != o.AssignedTo) {
			return out, badPlan(403, "Kun den ansvarlige eller en voksen kan afslutte opgaven")
		}
	}
	found, e := needReceipt(tx, v.RequestID, hash, &out)
	if e != nil || found {
		return out, e
	}
	nowText := now.UTC().Format(time.RFC3339)
	if v.Action == "activate" || v.Action == "check" {
		if v.OccurrenceID != "" || !s.Available {
			return out, badPlan(400, "Behovsopgaven er ikke aktiv endnu eller er sat p\u00e5 pause")
		}
		opened, e := tx.Query("SELECT * FROM need_occurrences WHERE series_id=? AND status='open'", s.ID)
		if e != nil {
			return out, e
		}
		if len(opened) > 0 {
			if v.Action == "check" {
				return out, badPlan(409, "Der er allerede en \u00e5ben opgave. Den skal afsluttes eller vurderes af en voksen.")
			}
			o := needOccurrenceRow(opened[0], now)
			out.Occurrence = &o
			out.AlreadyOpen = true
			return out, saveNeedReceipt(tx, v.RequestID, hash, out)
		}
		if s.Version != v.Version {
			return out, badPlan(409, "Behovsopgaven er \u00e6ndret. Opdat\u00e9r f\u00f8r du pr\u00f8ver igen.")
		}
		if v.Action == "activate" {
			o := NeedOccurrence{ID: newID(), SeriesID: s.ID, Title: s.Title, OriginalOwner: s.Owner, AssignedTo: s.Owner, ActivatedAt: nowText, DueAt: now.Add(time.Duration(s.DeadlineHours) * time.Hour).UTC().Format(time.RFC3339), Points: s.Points, Minutes: s.Minutes, Status: "open", Version: 1}
			if e = tx.Exec("INSERT INTO need_occurrences(id,series_id,title,original_owner,assigned_to,activated_at,due_at,points,minutes) VALUES(?,?,?,?,?,?,?,?,?)", o.ID, o.SeriesID, o.Title, o.OriginalOwner, o.AssignedTo, o.ActivatedAt, o.DueAt, fmt.Sprint(o.Points), fmt.Sprint(o.Minutes)); e != nil {
				return out, e
			}
			out.Occurrence = &o
		} else if s.LastCheckedOn == followupDay(now) {
			return out, saveNeedReceipt(tx, v.RequestID, hash, out)
		}
		if e = tx.Exec("UPDATE need_series SET version=version+1,last_checked_on=? WHERE id=?", followupDay(now), s.ID); e != nil {
			return out, e
		}
	} else {
		o := needOccurrenceRow(rows[0], now)
		if o.Status != "open" || o.Version != v.Version {
			return out, badPlan(409, "Opgaven er allerede afsluttet eller \u00e6ndret. Opdat\u00e9r overblikket.")
		}
		switch v.Action {
		case "complete":
			if v.PersonID != "" {
				p, e := tx.Query("SELECT id FROM people WHERE id=?", v.PersonID)
				if e != nil {
					return out, e
				}
				if len(p) != 1 {
					return out, badPlan(400, "Personen findes ikke")
				}
				person = v.PersonID
			}
			o.Status = "completed"
			o.CompletedAt = nowText
			o.PerformedBy = person
			if tablet {
				o.PerformedBy = ""
			}
			o.HelpRequested = false
		case "help":
			o.HelpRequested = true
		case "cancel":
			if strings.TrimSpace(v.Note) == "" {
				return out, badPlan(400, "Skriv hvorfor opgaven ikke l\u00e6ngere er n\u00f8dvendig")
			}
			o.Status = "cancelled"
			o.HelpRequested = false
		case "reassign":
			p, e := tx.Query("SELECT id FROM people WHERE id=?", v.PersonID)
			if e != nil {
				return out, e
			}
			if len(p) != 1 {
				return out, badPlan(400, "V\u00e6lg en eksisterende person")
			}
			o.AssignedTo = v.PersonID
		case "defer":
			d, e := time.Parse(time.RFC3339, v.DueAt)
			currentDeadline := o.DueAt
			if o.DeferredUntil > currentDeadline {
				currentDeadline = o.DeferredUntil
			}
			if e != nil || !d.After(now) || !d.After(mustTime(currentDeadline)) || d.After(now.Add(30*24*time.Hour)) {
				return out, badPlan(400, "V\u00e6lg en senere frist i fremtiden, h\u00f8jst 30 dage frem")
			}
			o.DeferredUntil = d.UTC().Format(time.RFC3339)
		default:
			return out, badPlan(400, "Ukendt behovshandling")
		}
		o.Version++
		effective := o.DueAt
		if o.DeferredUntil > effective {
			effective = o.DeferredUntil
		}
		o.Overdue = o.Status == "open" && !now.Before(mustTime(effective))
		if e = tx.Exec("UPDATE need_occurrences SET status=?,completed_at=?,performed_by=?,assigned_to=?,deferred_until=?,help_requested=?,version=? WHERE id=?", o.Status, o.CompletedAt, o.PerformedBy, o.AssignedTo, o.DeferredUntil, boolText(o.HelpRequested), fmt.Sprint(o.Version), o.ID); e != nil {
			return out, e
		}
		if e = tx.Exec("UPDATE need_series SET version=version+1 WHERE id=?", s.ID); e != nil {
			return out, e
		}
		out.Occurrence = &o
	}
	auditOccurrence := v.OccurrenceID
	if out.Occurrence != nil {
		auditOccurrence = out.Occurrence.ID
	}
	if e = auditNeed(tx, s.ID, auditOccurrence, v.Action, actor, struct {
		Request needAction
		Result  needResult
	}{v, out}, now); e != nil {
		return out, e
	}
	return out, saveNeedReceipt(tx, v.RequestID, hash, out)
}
func (a *App) needsRoutes() {
	a.mux.HandleFunc("GET /api/tablet/status", a.tabletStatus)
	a.mux.HandleFunc("POST /api/needs/preview", a.withAdmin(a.needsPreview))
	a.mux.HandleFunc("POST /api/needs/save", a.withAdmin(a.needsSave))
	a.mux.HandleFunc("POST /api/needs/action", a.withAuth(a.needsAction))
	a.mux.HandleFunc("GET /api/needs/history", a.withAdmin(a.needsHistory))
	a.mux.HandleFunc("POST /api/tablet/needs/action", a.tabletNeedsAction)
}
func (a *App) needsPreview(w http.ResponseWriter, r *http.Request) {
	var v needSave
	if !readJSON(w, r, &v) {
		return
	}
	var out needPreview
	e := a.db.Transaction(func(tx *store.Tx) error { var e error; out, e = compileNeed(tx, v, a.timeNow()); return e })
	if e != nil {
		planResponseError(w, e)
		return
	}
	writeJSON(w, 200, out)
}
func (a *App) needsSave(w http.ResponseWriter, r *http.Request) {
	var v needSave
	if !readJSON(w, r, &v) {
		return
	}
	var out needResult
	actor := "account:" + a.followupActor(r)
	e := a.db.Transaction(func(tx *store.Tx) error { var e error; out, e = applyNeedSave(tx, v, actor, a.timeNow()); return e })
	if e != nil {
		planResponseError(w, e)
		return
	}
	a.broadcast()
	writeJSON(w, 200, out)
}
func (a *App) needsAction(w http.ResponseWriter, r *http.Request) {
	var v needAction
	if !readJSON(w, r, &v) {
		return
	}
	u, _ := a.accountIdentity(r)
	var out needResult
	actor := "account:" + a.followupActor(r)
	e := a.db.Transaction(func(tx *store.Tx) error {
		var e error
		out, e = applyNeedAction(tx, v, actor, u.Admin, u.PersonID, false, a.timeNow())
		return e
	})
	if e != nil {
		planResponseError(w, e)
		return
	}
	a.broadcast()
	writeJSON(w, 200, out)
}
func (a *App) tabletNeedsAction(w http.ResponseWriter, r *http.Request) {
	token := tabletToken(r)
	if !a.tabletCSRF(r, token) {
		apiError(w, 403, "Ugyldigt sikkerhedstoken")
		return
	}
	var v needAction
	if !readJSON(w, r, &v) {
		return
	}
	var out needResult
	e := a.db.Transaction(func(tx *store.Tx) error {
		now := a.timeNow()
		d, e := a.tabletInTx(tx, token, now)
		if e != nil {
			return e
		}
		if !d.CanNeeds {
			return badPlan(403, "Tabletten har ikke tilladelse til behovsopgaver")
		}
		out, e = applyNeedAction(tx, v, "tablet:"+d.ID, false, "", true, now)
		return e
	})
	if e != nil {
		tabletError(w, e)
		return
	}
	a.broadcast()
	writeJSON(w, 200, out)
}
func (a *App) needsHistory(w http.ResponseWriter, r *http.Request) {
	id := r.URL.Query().Get("id")
	if !validID(id) {
		apiError(w, 400, "Ugyldigt ID")
		return
	}
	before := r.URL.Query().Get("before")
	if before == "" {
		before = "9223372036854775807"
	}
	if parseNumber(before, 0) < 1 {
		apiError(w, 400, "Ugyldig historikside")
		return
	}
	rows, e := a.db.Query("SELECT id,action,actor,recorded_at,detail FROM need_audit WHERE series_id=? AND id<? ORDER BY id DESC LIMIT 51", id, before)
	if e != nil {
		apiError(w, 500, "Historikken kunne ikke hentes")
		return
	}
	next := ""
	if len(rows) > 50 {
		rows = rows[:50]
		next = rows[49]["id"]
	}
	if rows == nil {
		rows = store.Rows{}
	}
	writeJSON(w, 200, map[string]any{"entries": rows, "next_before": next})
}

// A task-only refresh for a paired tablet; no calendar or AI fetch is involved.
func (a *App) tabletStatus(w http.ResponseWriter, r *http.Request) {
	s, ok := a.tabletAuthenticate(w, r)
	if !ok {
		return
	}
	var b FollowupBoard
	e := a.db.Transaction(func(tx *store.Tx) error {
		now := a.timeNow()
		var e error
		s.Device, e = a.tabletInTx(tx, s.Token, now)
		if e != nil {
			return e
		}
		b, e = statusFollowupTx(tx, now, false)
		return e
	})
	if e != nil {
		tabletError(w, e)
		return
	}
	writeJSON(w, 200, map[string]any{"followup": b, "device": s.Device, "today": b.Today})
}
