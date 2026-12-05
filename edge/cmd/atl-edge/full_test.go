package main

import (
	"strings"
	"testing"
)

func TestParseFullConfigRefusesWhatWouldNotProtect(t *testing.T) {
	good := `{"origin":"https://shop.example","upstream":"http://app:8080","trustAnchors":["did:key:a"],
	  "policy":{"book":{"minLevel":2},"search":{"minLevel":1}},
	  "routes":[{"method":"POST","path":"/reservations","intent":"book","amount":"amount","currency":"currency"},{"path":"/search","intent":"search"}]}`
	c, err := parseFullConfig([]byte(good))
	if err != nil || len(c.Routes) != 2 || c.Routes[0].Amount != "amount" {
		t.Fatalf("control: a good configuration: %v %+v", err, c)
	}
	for want, raw := range map[string]string{
		"upstream":              strings.Replace(good, `"http://app:8080"`, `"app:8080"`, 1),
		"origin is required":    strings.Replace(good, `"origin":"https://shop.example",`, ``, 1),
		"a policy is required":  strings.Replace(good, `"policy":{"book":{"minLevel":2},"search":{"minLevel":1}},`, ``, 1),
		"minLevel is required":  strings.Replace(good, `"search":{"minLevel":1}`, `"search":{"confirm":true}`, 1),
		"routes are required":   strings.Replace(good, `"routes":[`, `"x":[`, 1),
		"no rule in the policy": strings.Replace(good, `"intent":"search"`, `"intent":"browse"`, 1),
		"path and intent":       strings.Replace(good, `"path":"/search",`, ``, 1),
		"trustAnchors":          strings.Replace(good, `"trustAnchors":["did:key:a"],`, ``, 1),
	} {
		if raw == good {
			t.Fatalf("%s: the case did not change the configuration", want)
		}
		if _, err := parseFullConfig([]byte(raw)); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: got %v", want, err)
		}
	}
	// A fallback rule covers routes whose intent has no rule of its own.
	if _, err := parseFullConfig([]byte(strings.Replace(strings.Replace(good, `"intent":"search"`, `"intent":"browse"`, 1), `"search":{"minLevel":1}`, `"*":{"minLevel":1}`, 1))); err != nil {
		t.Fatalf("fallback rule: %v", err)
	}
}
