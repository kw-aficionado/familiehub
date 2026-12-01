package main

import (
	"sort"
	"time"

	"github.com/kw-aficionado/familiehub/internal/store"
)

// Status is read from existing occurrences; the counters never write tasks or
// infer non-completion from an unactivated responsibility.
type StatusItem struct {
	Kind          string `json:"kind"`
	ID            string `json:"id"`
	Key           string `json:"key,omitempty"`
	Title         string `json:"title"`
	AssignedTo    string `json:"assigned_to"`
	OriginalOwner string `json:"original_owner,omitempty"`
	Day           string `json:"day,omitempty"`
	DueOn         string `json:"due_on,omitempty"`
	DueAt         string `json:"due_at,omitempty"`
	DeferredUntil string `json:"deferred_until,omitempty"`
	Done          bool   `json:"done"`
	Overdue       bool   `json:"overdue"`
	Later         bool   `json:"later"`
	Points        int    `json:"points"`
	Minutes       int    `json:"minutes"`
	Version       int    `json:"version,omitempty"`
	SeriesID      string `json:"series_id,omitempty"`
	HelpRequested bool   `json:"help_requested,omitempty"`
}
type StatusCount struct {
	PersonID string `json:"person_id"`
	Open     int    `json:"open"`
	Overdue  int    `json:"overdue"`
	Done     int    `json:"done"`
	Later    int    `json:"later"`
	Points   int    `json:"points"`
}
type TaskStatusBoard struct {
	Today           string        `json:"today"`
	GeneratedAt     string        `json:"generated_at"`
	WeekStart       int           `json:"week_start"`
	Totals          StatusCount   `json:"totals"`
	People          []StatusCount `json:"people"`
	Items           []StatusItem  `json:"items"`
	Needs           NeedBoard     `json:"needs"`
	FollowupEnabled bool          `json:"followup_enabled"`
	Warning         string        `json:"warning,omitempty"`
}

func statusFollowupTx(tx *store.Tx, now time.Time, admin bool) (FollowupBoard, error) {
	b, e := followupBoardTx(tx, now, admin)
	if e != nil {
		return b, e
	}
	status, e := taskStatusTx(tx, now, b, admin)
	if e != nil {
		return b, e
	}
	b.Status = &status
	return b, nil
}
func taskStatusTx(q scheduleReader, now time.Time, b FollowupBoard, admin bool) (TaskStatusBoard, error) {
	today := followupDay(now)
	out := TaskStatusBoard{Today: today, GeneratedAt: now.UTC().Format(time.RFC3339), Items: []StatusItem{}, People: []StatusCount{}, FollowupEnabled: b.Settings.From != "", Warning: b.Warning}
	settings, e := scheduleSettings(q)
	if e != nil {
		return out, e
	}
	out.WeekStart = settings.WeekStart
	tasks, e := tasksForDay(q, today)
	if e != nil {
		return out, e
	}
	seen := map[string]bool{}
	for _, t := range tasks {
		if t.FollowupStatus == "excused" || t.FollowupStatus == "superseded" {
			continue
		}
		item := StatusItem{Kind: "task", ID: t.ID, Key: t.OccurrenceKey, Title: t.Title, AssignedTo: t.AssignedTo, Day: today, DueOn: t.Deadline, DeferredUntil: t.DeferredUntil, Done: t.Done, Points: t.Points, Minutes: t.Minutes, Later: t.DeferredUntil > today && !t.Done}
		out.Items = append(out.Items, item)
		seen[t.ID+":"+t.OccurrenceKey] = true
	}
	for _, o := range b.Rest {
		if seen[o.TaskID+":"+o.Key] {
			continue
		}
		seen[o.TaskID+":"+o.Key] = true
		out.Items = append(out.Items, StatusItem{Kind: "followup", ID: o.TaskID, Key: o.Key, Title: o.Title, AssignedTo: o.AssignedTo, OriginalOwner: o.OriginalOwner, DueOn: o.DueOn, DeferredUntil: o.DeferredUntil, Overdue: o.DelayDays > 0, Later: o.DeferredUntil > today, Points: o.Points, Minutes: o.Minutes, Version: o.Version, HelpRequested: o.HelpRequested})
	}
	out.Needs, e = needsBoard(q, now, admin)
	if e != nil {
		return out, e
	}
	for _, o := range out.Needs.Occurrences {
		if o.Status != "open" && o.Status != "completed" {
			continue
		}
		out.Items = append(out.Items, StatusItem{Kind: "need", ID: o.ID, SeriesID: o.SeriesID, Title: o.Title, AssignedTo: o.AssignedTo, OriginalOwner: o.OriginalOwner, DueAt: o.DueAt, DeferredUntil: o.DeferredUntil, Done: o.Status == "completed", Overdue: o.Overdue, Points: o.Points, Minutes: o.Minutes, Version: o.Version, HelpRequested: o.HelpRequested})
	}
	people, e := q.Query("SELECT id FROM people ORDER BY position,id")
	if e != nil {
		return out, e
	}
	counts := map[string]*StatusCount{}
	order := []string{}
	for _, p := range people {
		id := p["id"]
		counts[id] = &StatusCount{PersonID: id}
		order = append(order, id)
	}
	add := func(t *StatusCount, i StatusItem) {
		if i.Done {
			t.Done++
			return
		}
		if i.Later {
			t.Later++
			return
		}
		t.Open++
		t.Points += i.Points
		if i.Overdue {
			t.Overdue++
		}
	}
	for _, item := range out.Items {
		c := counts[item.AssignedTo]
		if c == nil {
			c = &StatusCount{PersonID: item.AssignedTo}
			counts[item.AssignedTo] = c
			order = append(order, item.AssignedTo)
		}
		add(c, item)
		add(&out.Totals, item)
	}
	for _, id := range order {
		out.People = append(out.People, *counts[id])
	}
	sort.SliceStable(out.Items, func(i, j int) bool {
		a, b := out.Items[i], out.Items[j]
		if a.Done != b.Done {
			return !a.Done
		}
		if a.Later != b.Later {
			return !a.Later
		}
		if a.Overdue != b.Overdue {
			return a.Overdue
		}
		if a.HelpRequested != b.HelpRequested {
			return a.HelpRequested
		}
		return a.Title < b.Title
	})
	return out, nil
}
