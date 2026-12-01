package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestAIBaseSharedAddressRange(t *testing.T) {
	for _, tc := range []struct {
		name string
		url  string
		want bool
	}{
		{"unset unchanged", "", true},
		{"https unchanged", "https://ai.example.invalid/v1", true},
		{"localhost unchanged", "http://localhost:11434/v1", true},
		{"loopback unchanged", "http://127.0.0.1:11434/v1", true},
		{"private LAN unchanged", "http://192.168.10.20:11434/v1", true},
		{"private 10 unchanged", "http://10.1.2.3:11434/v1", true},
		{"private 172 unchanged", "http://172.16.0.10:11434/v1", true},
		{"IPv6 loopback unchanged", "http://[::1]:11434/v1", true},
		{"IPv6 private unchanged", "http://[fd7a:115c:a1e0::1234]:11434/v1", true},
		{"shared address fixture", "http://100.99.20.30:11434/v1", true},
		{"shared lower boundary", "http://100.64.0.0:11434/v1", true},
		{"shared upper boundary", "http://100.127.255.255:11434/v1", true},
		{"mapped shared address", "http://[::ffff:100.99.20.30]:11434/v1", true},
		{"below shared range", "http://100.63.255.255:11434/v1", false},
		{"above shared range", "http://100.128.0.0:11434/v1", false},
		{"not all 100 addresses", "http://100.1.2.3:11434/v1", false},
		{"public IP", "http://8.8.8.8/v1", false},
		{"public hostname", "http://ai.example.invalid/v1", false},
		{"local hostname not trusted by suffix", "http://ollama.local:11434/v1", false},
		{"numeric prefix is not an IP", "http://100.99.20.30.example.invalid/v1", false},
		{"credentials remain forbidden", "http://user:secret@100.99.20.30:11434/v1", false},
		{"query remains forbidden", "http://100.99.20.30:11434/v1?key=x", false},
		{"fragment remains forbidden", "http://100.99.20.30:11434/v1#key", false},
		{"other schemes forbidden", "ftp://100.99.20.30/v1", false},
		{"link local unchanged", "http://169.254.169.254/v1", false},
		{"unspecified address unchanged", "http://0.0.0.0:11434/v1", false},
		{"invalid port", "http://100.99.20.30:notaport/v1", false},
		{"length cap unchanged", "http://100.99.20.30/" + strings.Repeat("a", 301), false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := validAIBase(tc.url); got != tc.want {
				t.Errorf("validAIBase(%q) = %v, want %v", tc.url, got, tc.want)
			}
		})
	}
}

func TestAISharedAddressSaveReadAndProviderTest(t *testing.T) {
	a, _ := testApp(t)
	var calls atomic.Int32
	a.client = &http.Client{Transport: roundTripTestFunc(func(r *http.Request) (*http.Response, error) {
		calls.Add(1)
		// The transport is simulated: no connection to a real VPN or AI server.
		if r.Method != "POST" || r.URL.String() != "http://100.99.20.30:11434/v1/chat/completions" {
			t.Errorf("unexpected provider endpoint: %s %s", r.Method, r.URL)
		}
		if r.Header.Get("Authorization") != "Bearer fixture-key-not-real" {
			t.Error("saved provider key was not retained")
		}
		var payload map[string]any
		if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
			t.Error(err)
		}
		if payload["model"] != "fixture-model:27b" || payload["stream"] != false {
			t.Errorf("provider payload changed: %v", payload)
		}
		return &http.Response{StatusCode: http.StatusOK, Header: http.Header{"Content-Type": {"application/json"}}, Body: io.NopCloser(strings.NewReader(`{"choices":[{"message":{"content":"Forbindelsen virker."}}]}`))}, nil
	})}
	s := httptest.NewServer(securityHeaders(a.mux))
	defer s.Close()
	cookie, csrf := authenticated(t, s)
	body := `{"provider":"compatible","model":"fixture-model:27b","base_url":"http://100.99.20.30:11434/v1","api_key":"fixture-key-not-real","reminders_enabled":false,"reminder_time":"16:00"}`
	status, _, _ := req(t, s, "PUT", "/api/ai/config", body, "", "")
	if status != 401 {
		t.Fatalf("unauthenticated save accepted: %d", status)
	}
	status, _, _ = req(t, s, "PUT", "/api/ai/config", body, cookie, "")
	if status != 403 {
		t.Fatalf("save without CSRF accepted: %d", status)
	}
	status, data, _ := req(t, s, "PUT", "/api/ai/config", body, cookie, csrf)
	if status != 200 {
		t.Fatalf("shared-address save rejected: %d %v", status, data)
	}
	if calls.Load() != 0 {
		t.Fatal("saving must not make any AI or network request")
	}
	stored, err := a.loadAIConfig()
	if err != nil || !stored.KeySet || stored.RemindersEnabled || strings.Contains(stored.Ciphertext, "fixture-key") {
		t.Fatalf("saved configuration or encryption incorrect: %v", err)
	}
	status, data, _ = req(t, s, "GET", "/api/ai/config", "", cookie, "")
	if status != 200 || data["base_url"] != "http://100.99.20.30:11434/v1" || data["key_set"] != true {
		t.Fatalf("saved URL was not returned: %d %v", status, data)
	}
	if _, present := data["api_key"]; present {
		t.Fatal("AI key leaked in configuration response")
	}
	blankKey := strings.Replace(body, `"fixture-key-not-real"`, `""`, 1)
	status, data, _ = req(t, s, "PUT", "/api/ai/config", blankKey, cookie, csrf)
	if status != 200 {
		t.Fatalf("resave with blank key failed: %d %v", status, data)
	}
	after, err := a.loadAIConfig()
	if err != nil || after.Ciphertext != stored.Ciphertext {
		t.Fatal("resave changed the existing encrypted key")
	}
	status, data, _ = req(t, s, "POST", "/api/ai/test", `{}`, cookie, csrf)
	if status != 200 || data["text"] != "Forbindelsen virker." || calls.Load() != 1 {
		t.Fatalf("saved AI connection test failed: %d %v, calls=%d", status, data, calls.Load())
	}
	invalid := strings.Replace(blankKey, "100.99.20.30", "100.128.0.1", 1)
	status, data, _ = req(t, s, "PUT", "/api/ai/config", invalid, cookie, csrf)
	if status != 400 {
		t.Fatalf("public HTTP accepted: %d %v", status, data)
	}
	after, err = a.loadAIConfig()
	if err != nil || after.BaseURL != stored.BaseURL || after.Ciphertext != stored.Ciphertext || calls.Load() != 1 {
		t.Fatal("rejected save changed config, secret, or contacted provider")
	}
}
