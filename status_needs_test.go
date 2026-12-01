package main

import (
	"fmt"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/kw-aficionado/familiehub/internal/store"
)

func needFixture(t *testing.T) (*App, NeedConfig, time.Time) {
	t.Helper()
	a, _ := testApp(t)
	now := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	a.now = func() time.Time { return now }
	ids := []string{strings.Repeat("a", 24), strings.Repeat("b", 24)}
	for i, id := range ids {
		if e := a.db.Exec("INSERT INTO people(id,name,color,position) VALUES(?,?,?,?)", id, fmt.Sprintf("Demo %d", i), "#287a75", fmt.Sprint(i)); e != nil {
			t.Fatal(e)
		}
	}
	return a, NeedConfig{Title: "Tomme opvaskemaskinen", Members: ids, Starter: ids[0], StartDate: "2026-12-01", WeekStart: 1, RotateWeeks: 1, DeadlineHours: 12, Points: 4, Minutes: 10, Active: true}, now
}
func needSaved(t *testing.T, a *App, c NeedConfig) NeedSeries {
	t.Helper()
	var out needResult
	e := a.db.Transaction(func(tx *store.Tx) error {
		v := needSave{NeedConfig: c}
		p, e := compileNeed(tx, v, a.timeNow())
		if e != nil {
			return e
		}
		v.PreviewHash = p.Hash
		v.RequestID = newID()
		v.Confirm = true
		out, e = applyNeedSave(tx, v, "admin", a.timeNow())
		return e
	})
	if e != nil {
		t.Fatal(e)
	}
	rows, e := a.db.Query("SELECT * FROM need_series WHERE id=?", out.SeriesID)
	if e != nil || len(rows) != 1 {
		t.Fatal(e, rows)
	}
	return needSeriesRow(rows[0], a.timeNow())
}
func needRun(t *testing.T, a *App, v needAction, now time.Time) needResult {
	t.Helper()
	var out needResult
	e := a.db.Transaction(func(tx *store.Tx) error {
		var e error
		out, e = applyNeedAction(tx, v, "admin", true, "", false, now)
		return e
	})
	if e != nil {
		t.Fatal(e)
	}
	return out
}
func statusRead(t *testing.T, a *App, now time.Time) TaskStatusBoard {
	t.Helper()
	var b FollowupBoard
	e := a.db.Transaction(func(tx *store.Tx) error { var e error; b, e = statusFollowupTx(tx, now, true); return e })
	if e != nil {
		t.Fatal(e)
	}
	return *b.Status
}
func TestNeedsIdleCheckActivationAndWeeklyOwnership(t *testing.T) {
	a, c, now := needFixture(t)
	s := needSaved(t, a, c)
	b := statusRead(t, a, now)
	if b.Totals.Open != 0 || len(b.Items) != 0 || len(b.Needs.Series) != 1 {
		t.Fatalf("idle manufactured work: %+v", b)
	}
	needRun(t, a, needAction{SeriesID: s.ID, Version: s.Version, Action: "check", RequestID: newID()}, now)
	b = statusRead(t, a, now)
	if b.Totals.Done != 0 || b.Needs.Series[0].LastCheckedOn != "2026-12-01" {
		t.Fatal("check is not work", b)
	}
	s = b.Needs.Series[0]
	r := needRun(t, a, needAction{SeriesID: s.ID, Version: s.Version, Action: "activate", RequestID: newID()}, now)
	if r.Occurrence.AssignedTo != c.Starter || r.Occurrence.DueAt != now.Add(12*time.Hour).Format(time.RFC3339) {
		t.Fatal(r)
	}
	b = statusRead(t, a, now)
	if b.Totals.Open != 1 || b.Totals.Points != 4 || b.Totals.Overdue != 0 {
		t.Fatal(b.Totals)
	}
	next := now.AddDate(0, 0, 7)
	b = statusRead(t, a, next)
	if b.Needs.Series[0].Owner != c.Members[1] || b.Items[0].AssignedTo != c.Starter || b.Totals.Overdue != 1 || b.Totals.Points != 4 {
		t.Fatalf("rotation transferred old work: %+v", b)
	}
	o := r.Occurrence
	needRun(t, a, needAction{SeriesID: s.ID, OccurrenceID: o.ID, Version: o.Version, Action: "complete", RequestID: newID()}, next)
	b = statusRead(t, a, next)
	if b.Totals.Open != 0 || b.Totals.Done != 1 {
		t.Fatal(b.Totals)
	}
	r = needRun(t, a, needAction{SeriesID: s.ID, Version: b.Needs.Series[0].Version, Action: "activate", RequestID: newID()}, next)
	if r.Occurrence.AssignedTo != c.Members[1] {
		t.Fatal("new need failed to rotate")
	}
	rows, _ := a.db.Query("SELECT id FROM tasks")
	if len(rows) != 0 {
		t.Fatal("needs created scheduled task copies")
	}
}
func TestNeedsConcurrentActivationIdempotenceAndStaleReplay(t *testing.T) {
	a, c, now := needFixture(t)
	s := needSaved(t, a, c)
	v := needAction{SeriesID: s.ID, Version: s.Version, Action: "activate", RequestID: newID()}
	var wg sync.WaitGroup
	errs := make(chan error, 10)
	for i := 0; i < 10; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			errs <- a.db.Transaction(func(tx *store.Tx) error { _, e := applyNeedAction(tx, v, "admin", true, "", false, now); return e })
		}()
	}
	wg.Wait()
	close(errs)
	for e := range errs {
		if e != nil {
			t.Fatal(e)
		}
	}
	b := statusRead(t, a, now)
	if b.Totals.Open != 1 {
		t.Fatal(b.Totals)
	}
	o := b.Needs.Occurrences[0]
	needRun(t, a, needAction{SeriesID: s.ID, OccurrenceID: o.ID, Version: o.Version, Action: "complete", RequestID: newID()}, now)
	needRun(t, a, v, now) // An old approval remains the same receipt, not a new job.
	v.RequestID = newID()
	e := a.db.Transaction(func(tx *store.Tx) error { _, e := applyNeedAction(tx, v, "admin", true, "", false, now); return e })
	if e == nil {
		t.Fatal("stale activation created another job")
	}
	rows, _ := a.db.Query("SELECT id FROM need_occurrences")
	if len(rows) != 1 {
		t.Fatal(rows)
	}
	// The independent SQLite uniqueness constraint protects the invariant too.
	e = a.db.Exec("UPDATE need_occurrences SET status='open' WHERE id=?", o.ID)
	if e != nil {
		t.Fatal(e)
	}
	e = a.db.Exec("INSERT INTO need_occurrences(id,series_id,title,original_owner,assigned_to,activated_at,due_at,points,minutes) VALUES(?,?,?,?,?,?,?,?,?)", newID(), s.ID, "copy", c.Starter, c.Starter, now.Format(time.RFC3339), now.Format(time.RFC3339), "1", "1")
	if e == nil {
		t.Fatal("unique open constraint missing")
	}
}
func TestNeedAdultDecisionsKeepOriginalDeadlineAndCancelledIsNotDone(t *testing.T) {
	a, c, now := needFixture(t)
	s := needSaved(t, a, c)
	o := needRun(t, a, needAction{SeriesID: s.ID, Version: 1, Action: "activate", RequestID: newID()}, now).Occurrence
	original := o.DueAt
	o = needRun(t, a, needAction{SeriesID: s.ID, OccurrenceID: o.ID, Version: o.Version, Action: "defer", DueAt: now.Add(48 * time.Hour).Format(time.RFC3339), RequestID: newID()}, now).Occurrence
	if o.DueAt != original || o.DeferredUntil == "" {
		t.Fatal("original deadline lost", o)
	}
	o = needRun(t, a, needAction{SeriesID: s.ID, OccurrenceID: o.ID, Version: o.Version, Action: "reassign", PersonID: c.Members[1], RequestID: newID()}, now).Occurrence
	if o.OriginalOwner != c.Starter || o.AssignedTo != c.Members[1] {
		t.Fatal(o)
	}
	o = needRun(t, a, needAction{SeriesID: s.ID, OccurrenceID: o.ID, Version: o.Version, Action: "cancel", Note: "Not needed", RequestID: newID()}, now).Occurrence
	b := statusRead(t, a, now)
	if o.Status != "cancelled" || b.Totals.Open != 0 || b.Totals.Done != 0 {
		t.Fatal("cancellation counted as work", b)
	}
}
func TestNeedDeferralMustExtendTheEffectiveDeadline(t *testing.T) {
	a, c, now := needFixture(t)
	s := needSaved(t, a, c)
	o := needRun(t, a, needAction{SeriesID: s.ID, Version: 1, Action: "activate", RequestID: newID()}, now).Occurrence
	reject := func(d time.Time) {
		t.Helper()
		err := a.db.Transaction(func(tx *store.Tx) error {
			_, err := applyNeedAction(tx, needAction{SeriesID: s.ID, OccurrenceID: o.ID, Version: o.Version, Action: "defer", DueAt: d.Format(time.RFC3339), RequestID: newID()}, "admin", true, "", false, now)
			return err
		})
		if err == nil {
			t.Fatal("deferral shortened or did not extend the agreed deadline")
		}
	}
	reject(now.Add(time.Hour))
	reject(mustTime(o.DueAt))
	o = needRun(t, a, needAction{SeriesID: s.ID, OccurrenceID: o.ID, Version: o.Version, Action: "defer", DueAt: now.Add(48 * time.Hour).Format(time.RFC3339), RequestID: newID()}, now).Occurrence
	reject(now.Add(24 * time.Hour))
	b := statusRead(t, a, now)
	if b.Needs.Occurrences[0].DeferredUntil != o.DeferredUntil || b.Needs.Occurrences[0].Version != o.Version {
		t.Fatal("rejected deferral modified occurrence")
	}
}
func TestStatusMixedScheduleAndFollowupWithoutDoubleCounting(t *testing.T) {
	a, c, now := needFixture(t)
	day := followupDay(now)
	if e := a.db.Exec("INSERT INTO planner_meta(key,value) VALUES('followup_from','2026-11-29')"); e != nil {
		t.Fatal(e)
	}
	insert := func(title, due, rule, policy string) string {
		id := newID()
		if e := a.db.Exec("INSERT INTO tasks(id,title,assigned_to,due_date,repeat_rule,followup_policy) VALUES(?,?,?,?,?,?)", id, title, c.Starter, due, rule, policy); e != nil {
			t.Fatal(e)
		}
		return id
	}
	insert("Daily", "2026-11-29", "daily", "routine")
	insert("Weekly", "2026-11-30", "weekly_window", "carry")
	carry := insert("Old work", "2026-11-29", "none", "carry")
	excuse := insert("Excused", "2026-11-29", "none", "carry")
	insert("Future", "2026-12-10", "daily", "carry")
	b := statusRead(t, a, now)
	if b.Totals.Open != 4 || b.Totals.Overdue != 2 {
		t.Fatalf("routine history or future miscounted: %+v", b.Totals)
	}
	e := a.db.Transaction(func(tx *store.Tx) error {
		_, e := applyFollowupAction(tx, followupAction{TaskID: excuse, Key: "2026-11-29", Version: 1, Action: "excuse", Note: "Ill", RequestID: newID()}, "admin", true, "", false, now)
		if e != nil {
			return e
		}
		_, e = applyFollowupAction(tx, followupAction{TaskID: carry, Key: "2026-11-29", Version: 1, Action: "defer", Date: "2026-12-03", RequestID: newID()}, "admin", true, "", false, now)
		return e
	})
	if e != nil {
		t.Fatal(e)
	}
	b = statusRead(t, a, now)
	if b.Totals.Open != 2 || b.Totals.Later != 1 || b.Totals.Overdue != 0 {
		t.Fatal(b.Totals)
	}
	weekly := []Task{}
	for i := 0; i < 7; i++ {
		tasks, e := a.tasks(followupDate(day).AddDate(0, 0, i).Format("2006-01-02"))
		if e != nil {
			t.Fatal(e)
		}
		weekly = append(weekly, tasks...)
	}
	if len(weekly) == 0 {
		t.Fatal("missing weekly data")
	}
	if b.People[1].Open != 0 {
		t.Fatal("zero-person counts missing", b.People)
	}
}
func TestNeedFutureStartSundayRotationAndDSTDeadline(t *testing.T) {
	a, c, now := needFixture(t)
	c.StartDate = "2026-12-06"
	c.WeekStart = 0
	s := needSaved(t, a, c)
	e := a.db.Transaction(func(tx *store.Tx) error {
		_, e := applyNeedAction(tx, needAction{SeriesID: s.ID, Version: 1, Action: "activate", RequestID: newID()}, "admin", true, "", false, now)
		return e
	})
	if e == nil {
		t.Fatal("activated before start")
	}
	next := now.AddDate(0, 0, 12)
	b := statusRead(t, a, next)
	if b.Needs.Series[0].Owner != c.Members[1] {
		t.Fatal("Sunday rotation incorrect")
	}
	// Twelve elapsed hours remain twelve hours through a DST transition.
	dst := time.Date(2027, 3, 27, 22, 0, 0, 0, time.UTC)
	s = statusRead(t, a, dst).Needs.Series[0]
	o := needRun(t, a, needAction{SeriesID: s.ID, Version: s.Version, Action: "activate", RequestID: newID()}, dst).Occurrence
	if mustTime(o.DueAt).Sub(mustTime(o.ActivatedAt)) != 12*time.Hour {
		t.Fatal(o)
	}
}
func TestNeedPreviewReplacementAtomicAndPreservesHistory(t *testing.T) {
	a, c, now := needFixture(t)
	id := newID()
	if e := a.db.Exec("INSERT INTO tasks(id,title,assigned_to,due_date,repeat_rule) VALUES(?,?,?,?,?)", id, c.Title, c.Starter, "2026-11-29", "daily"); e != nil {
		t.Fatal(e)
	}
	_ = a.db.Exec("INSERT INTO completions(task_id,day) VALUES(?,?)", id, "2026-11-30")
	rows, _ := a.db.Query("SELECT "+taskColumns+" FROM tasks WHERE id=?", id)
	v := needSave{NeedConfig: c, Replace: []needReplacement{{ID: id, Snapshot: jsonHash(taskFromRow(rows[0]))}}, Confirm: true, RequestID: newID()}
	p, e := compileNeed(a.db, v, now)
	if e != nil {
		t.Fatal(e)
	}
	v.PreviewHash = p.Hash
	// A later completion invalidates replacement and rolls back the new series.
	_ = a.db.Exec("INSERT INTO completions(task_id,day) VALUES(?,?)", id, "2026-12-01")
	e = a.db.Transaction(func(tx *store.Tx) error { _, e := applyNeedSave(tx, v, "admin", now); return e })
	if e == nil {
		t.Fatal("replaced completed period")
	}
	r, _ := a.db.Query("SELECT id FROM need_series")
	if len(r) != 0 {
		t.Fatal("failed approval partly wrote series")
	}
	_ = a.db.Exec("DELETE FROM completions WHERE task_id=? AND day=?", id, "2026-12-01")
	e = a.db.Transaction(func(tx *store.Tx) error { _, e := applyNeedSave(tx, v, "admin", now); return e })
	if e != nil {
		t.Fatal(e)
	}
	rows, _ = a.db.Query("SELECT inactive_from FROM tasks WHERE id=?", id)
	if rows[0]["inactive_from"] != c.StartDate {
		t.Fatal(rows)
	}
	rows, _ = a.db.Query("SELECT day FROM completions WHERE task_id=?", id)
	if len(rows) != 1 || rows[0]["day"] != "2026-11-30" {
		t.Fatal("lost history")
	}
}
func TestNeedAPIAuthCSRFTabletScopesAndRevocation(t *testing.T) {
	a, c, now := needFixture(t)
	admin, csrf := tabletAdmin(t, a)
	tabletExpect(t, tabletCall(a, "POST", "/api/needs/preview", needSave{NeedConfig: c}, "", "", nil), 401)
	tabletExpect(t, tabletCall(a, "POST", "/api/needs/preview", needSave{NeedConfig: c}, admin, "", nil), 403)
	p := tabletCall(a, "POST", "/api/needs/preview", needSave{NeedConfig: c}, admin, csrf, nil)
	tabletExpect(t, p, 200)
	v := needSave{NeedConfig: c, Confirm: true, PreviewHash: p.data["hash"].(string), RequestID: newID()}
	r := tabletCall(a, "POST", "/api/needs/save", v, admin, csrf, nil)
	tabletExpect(t, r, 200)
	id := r.data["series_id"].(string)
	tabletExpect(t, tabletCall(a, "POST", "/api/needs/save", v, admin, csrf, nil), 200)
	device, code := createTestTablet(t, a, admin, csrf, true)
	cookie, token := pairTestTablet(t, a, code)
	action := needAction{SeriesID: id, Version: 1, Action: "activate", RequestID: newID()}
	tabletExpect(t, tabletCall(a, "POST", "/api/tablet/needs/action", action, cookie, token, nil), 403)
	tabletExpect(t, tabletCall(a, "POST", "/api/tablet/needs/action", action, admin, csrf, nil), 403)
	_ = a.db.Exec("UPDATE tablet_devices SET can_needs=1 WHERE id=?", device)
	tabletExpect(t, tabletCall(a, "POST", "/api/tablet/needs/action", action, cookie, "", nil), 403)
	r = tabletCall(a, "POST", "/api/tablet/needs/action", action, cookie, token, nil)
	tabletExpect(t, r, 200)
	b := statusRead(t, a, now)
	o := b.Needs.Occurrences[0]
	tabletExpect(t, tabletCall(a, "POST", "/api/tablet/needs/action", needAction{SeriesID: id, OccurrenceID: o.ID, Version: o.Version, Action: "cancel", Note: "not allowed", RequestID: newID()}, cookie, token, nil), 403)
	tabletExpect(t, tabletCall(a, "GET", "/api/needs/history?id="+id, nil, cookie, "", nil), 401)
	// There is no calendar I/O in the task-only endpoint.
	a.cfg.HAURL = "http://127.0.0.1:1"
	a.cfg.HAToken = "must-not-be-sent"
	a.cfg.HACalendars = []string{"calendar.test"}
	state := tabletCall(a, "GET", "/api/tablet/status", nil, cookie, "", nil)
	tabletExpect(t, state, 200)
	if strings.Contains(state.recorder.Body.String(), "must-not-be-sent") || strings.Contains(state.recorder.Body.String(), "notify_service") {
		t.Fatal("unsafe projection")
	}
	_ = a.db.Exec("UPDATE tablet_devices SET revoked_at=? WHERE id=?", now.Format(time.RFC3339), device)
	tabletExpect(t, tabletCall(a, "POST", "/api/tablet/needs/action", action, cookie, token, nil), 401)
}
func TestNeedMemberCannotCompleteAnotherPersonsWork(t *testing.T) {
	a, c, now := needFixture(t)
	s := needSaved(t, a, c)
	o := needRun(t, a, needAction{SeriesID: s.ID, Version: 1, Action: "activate", RequestID: newID()}, now).Occurrence
	v := needAction{SeriesID: s.ID, OccurrenceID: o.ID, Version: 1, Action: "complete", RequestID: newID()}
	e := a.db.Transaction(func(tx *store.Tx) error {
		_, e := applyNeedAction(tx, v, "member", false, c.Members[1], false, now)
		return e
	})
	if e == nil {
		t.Fatal("member completed another person's work")
	}
	e = a.db.Transaction(func(tx *store.Tx) error {
		_, e := applyNeedAction(tx, v, "member", false, c.Members[0], false, now)
		return e
	})
	if e != nil {
		t.Fatal(e)
	}
}

type countedReader struct {
	scheduleReader
	Calls int
}

func (q *countedReader) Query(sql string, args ...string) (store.Rows, error) {
	q.Calls++
	return q.scheduleReader.Query(sql, args...)
}
func TestDayReadUsesConstantThreeQueries(t *testing.T) {
	a, c, _ := needFixture(t)
	for i := 0; i < 250; i++ {
		_ = a.db.Exec("INSERT INTO tasks(id,title,assigned_to,due_date,repeat_rule) VALUES(?,?,?,?,?)", newID(), fmt.Sprint("Task ", i), c.Starter, "2026-12-01", "daily")
	}
	q := &countedReader{scheduleReader: a.db}
	tasks, e := tasksForDay(q, "2026-12-01")
	if e != nil || len(tasks) != 250 || q.Calls != 3 {
		t.Fatal(len(tasks), q.Calls, e)
	}
}
func TestNeedMigrationAndPausePreserveAllExistingData(t *testing.T) {
	a, c, now := needFixture(t)
	admin, csrf := tabletAdmin(t, a)
	id, _ := createTestTablet(t, a, admin, csrf, true)
	if e := a.db.Init(); e != nil {
		t.Fatal(e)
	}
	r, _ := a.db.Query("SELECT can_complete,can_needs FROM tablet_devices WHERE id=?", id)
	if r[0]["can_complete"] != "1" || r[0]["can_needs"] != "0" {
		t.Fatal("migration broadened scope")
	}
	s := needSaved(t, a, c)
	needRun(t, a, needAction{SeriesID: s.ID, Version: 1, Action: "activate", RequestID: newID()}, now)
	s = statusRead(t, a, now).Needs.Series[0]
	s.Active = false
	v := needSave{NeedConfig: s.NeedConfig, ID: s.ID, Version: s.Version, Confirm: true, RequestID: newID()}
	p, e := compileNeed(a.db, v, now)
	if e != nil {
		t.Fatal(e)
	}
	v.PreviewHash = p.Hash
	e = a.db.Transaction(func(tx *store.Tx) error { _, e := applyNeedSave(tx, v, "admin", now); return e })
	if e != nil {
		t.Fatal(e)
	}
	b := statusRead(t, a, now)
	if b.Totals.Open != 1 || b.Needs.Series[0].Active {
		t.Fatal("pause hid open occurrence", b)
	}
}

func benchmarkStatusDB(b *testing.B) *store.DB {
	b.Helper()
	db, e := store.Open(filepath.Join(b.TempDir(), "benchmark.sqlite"))
	if e != nil {
		b.Fatal(e)
	}
	b.Cleanup(db.Close)
	if e = db.Init(); e != nil {
		b.Fatal(e)
	}
	for i := 0; i < 200; i++ {
		e = db.Exec("INSERT INTO tasks(id,title,assigned_to,due_date,repeat_rule) VALUES(?,?,?,?,?)", fmt.Sprintf("%024x", i+1), fmt.Sprint("Task ", i), "", "2026-12-01", "daily")
		if e != nil {
			b.Fatal(e)
		}
	}
	return db
}
func BenchmarkStatusBoard200Tasks(b *testing.B) {
	db := benchmarkStatusDB(b)
	now := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	b.ResetTimer()
	b.ReportAllocs()
	for i := 0; i < b.N; i++ {
		e := db.Transaction(func(tx *store.Tx) error { _, e := statusFollowupTx(tx, now, false); return e })
		if e != nil {
			b.Fatal(e)
		}
	}
}
func BenchmarkPreviousDayQueries200Tasks(b *testing.B) {
	db := benchmarkStatusDB(b)
	b.ResetTimer()
	b.ReportAllocs()
	for i := 0; i < b.N; i++ {
		r, e := db.Query("SELECT " + taskColumns + " FROM tasks ORDER BY title,id")
		if e != nil {
			b.Fatal(e)
		}
		for _, row := range r {
			if _, e = db.Query("SELECT day FROM completions WHERE task_id=? AND day=?", row["id"], "2026-12-01"); e != nil {
				b.Fatal(e)
			}
			if _, e = db.Query("SELECT status,assigned_to FROM followup_occurrences WHERE task_id=? AND occurrence_key=?", row["id"], "2026-12-01"); e != nil {
				b.Fatal(e)
			}
		}
	}
}

// Keep the compiler checking API payload shape independently of JSON maps.
