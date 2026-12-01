package main

import (
	"crypto/sha256"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestFontChoicesPersistWithoutChangingTabletGrants(t *testing.T) {
	a, _ := testApp(t)
	admin, csrf := tabletAdmin(t, a)
	for _, font := range []string{"system", "inter", "arial", "verdana"} {
		display := defaultTabletDisplay()
		display.Font = font
		display.SaverDelay = 0
		reply := tabletCall(a, "POST", "/api/tablets", tabletConfig{Name: "Font test", CanComplete: true, Display: display}, admin, csrf, nil)
		tabletExpect(t, reply, 201)
		cookie, _ := pairTestTablet(t, a, reply.data["pair_code"].(string))
		session := tabletCall(a, "GET", "/api/tablet/session", nil, cookie, "", nil)
		tabletExpect(t, session, 200)
		device := session.data["device"].(map[string]any)
		prefs := device["display"].(map[string]any)
		if prefs["font"] != font || prefs["saverDelay"] != float64(0) || device["can_complete"] != true || device["can_followup"] != false {
			t.Fatalf("bad persisted preference: %+v", device)
		}
		// Font choice never grants administration or calendar mutation on a paired tablet.
		tabletExpect(t, tabletCall(a, "PUT", "/api/tablets/"+reply.data["id"].(string), tabletConfig{Name: "No"}, cookie, "", nil), 401)
	}
}
func TestFontDefaultsAndInvalidChoices(t *testing.T) {
	a, _ := testApp(t)
	admin, csrf := tabletAdmin(t, a)
	id, code := createTestTablet(t, a, admin, csrf, false)
	cookie, _ := pairTestTablet(t, a, code)
	if e := a.db.Exec("UPDATE tablet_devices SET display_json=? WHERE id=?", `{"theme":"dark","saverDelay":0,"nightFrom":"22:00","nightTo":"07:00","saverMode":"scheduled","saverFrom":"20:00","saverTo":"07:00"}`, id); e != nil {
		t.Fatal(e)
	}
	s := tabletCall(a, "GET", "/api/tablet/session", nil, cookie, "", nil)
	tabletExpect(t, s, 200)
	d := s.data["device"].(map[string]any)["display"].(map[string]any)
	if d["font"] != "system" || d["theme"] != "dark" || d["saverDelay"] != float64(0) {
		t.Fatalf("legacy changed: %+v", d)
	}
	for _, bad := range []string{"Inter", "external", "url(https://other.invalid/font)", "inter;color:red"} {
		pref := defaultTabletDisplay()
		pref.Font = bad
		tabletExpect(t, tabletCall(a, "PUT", "/api/tablets/"+id, tabletConfig{Name: "bad", Display: pref}, admin, csrf, nil), 400)
	}
	pref := defaultTabletDisplay()
	pref.Font = ""
	if e := a.validateTablet(&tabletConfig{Name: "Older client", Display: pref}); e != nil || pref.Font != "system" {
		t.Fatalf("older client rejected: %v", e)
	}
}
func TestOnlyPinnedPublicFontIsCached(t *testing.T) {
	a, _ := testApp(t)
	for _, path := range []string{"/fonts/inter-v4.1-693b77d4.woff2", "/", "/tablet", "/app.js", "/api/version", "/fonts/not-a-font.woff2"} {
		w := httptest.NewRecorder()
		securityHeaders(a.mux).ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		cached := strings.Contains(w.Header().Get("Cache-Control"), "immutable")
		if path == "/fonts/inter-v4.1-693b77d4.woff2" {
			if w.Code != 200 || !cached || w.Header().Get("Content-Type") != "font/woff2" {
				t.Fatalf("font response: %d %v", w.Code, w.Header())
			}
			if got := fmt.Sprintf("%x", sha256.Sum256(w.Body.Bytes())); got != "693b77d4f32ee9b8bfc995589b5fad5e99adf2832738661f5402f9978429a8e3" {
				t.Fatalf("font hash %s", got)
			}
		} else if cached {
			t.Fatalf("private or mutable content cached: %s", path)
		}
	}
}
