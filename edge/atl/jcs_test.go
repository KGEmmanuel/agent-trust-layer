package atl

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

// The published canonical-JSON vectors, which the JavaScript reference and the Python library also pass.
func TestJCSVectors(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "test-vectors", "jcs-vectors.json"))
	if err != nil {
		t.Fatal(err)
	}
	var f struct {
		Vectors []struct {
			Input     string `json:"input"`
			Canonical string `json:"canonical"`
		} `json:"vectors"`
	}
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	if len(f.Vectors) < 10 {
		t.Fatalf("control: only %d vectors", len(f.Vectors))
	}
	for _, v := range f.Vectors {
		val, err := DecodeJSON([]byte(v.Input))
		if err != nil {
			t.Fatalf("%s: %v", v.Input, err)
		}
		got, err := Canonicalize(val)
		if err != nil {
			t.Fatalf("%s: %v", v.Input, err)
		}
		if string(got) != v.Canonical {
			t.Errorf("input %s\n got  %s\n want %s", v.Input, got, v.Canonical)
		}
	}
}

// Numbers as ECMAScript writes them: the cases that differ from Go's own formatting.
func TestESNumber(t *testing.T) {
	for in, want := range map[float64]string{
		1: "1", -1: "-1", 0.5: "0.5", 1e21: "1e+21", 1e20: "100000000000000000000", 1e-7: "1e-7", 0.000001: "0.000001",
		123456789012345680000: "123456789012345680000", 1.5e-10: "1.5e-10", 4.35: "4.35", 9007199254740993: "9007199254740992",
		1152921504606846976: "1152921504606847000",
	} {
		if got := esNumber(in); got != want {
			t.Errorf("%v: got %s, want %s", in, got, want)
		}
	}
}
