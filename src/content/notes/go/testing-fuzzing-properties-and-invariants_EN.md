---
title: "Fuzzing and Business-Rule Properties"
category: "Go"
tags: ["golang", "testing", "fuzzing", "property-testing", "validation"]
description: "Use Go fuzzing to explore unusual inputs, check business invariants with an explicit oracle, and turn minimized failures into regression tests."
updated: 2026-11-27
translationKey: "go/testing-fuzzing-properties-and-invariants"
---

An endpoint that creates a charge accepts JSON with an `amount_cents` field. Example-based tests might try `100`, `0`, and malformed syntax. They answer the questions we already thought to ask. But the parser must also handle decimals, an integer that overflows `int64`, an object with an extra field, two JSON objects concatenated together, and a very large body.

Fuzzing lets Go generate and mutate inputs to find cases that make a program panic, hang, or violate a condition we stated. It is useful when we know what must always remain true but do not know every input that can reach that boundary. This note uses a JSON decoder and a charge limit from 1 to 1,000,000 cents to build a property we can check.

If you need a refresher on where logic belongs, read [functions and results](/en/notes/go/functions/), [error handling](/en/notes/go/errors/), and [interfaces](/en/notes/go/interfaces/) first. Those ideas help keep the decoder, request data, and business rule at their proper boundaries.

## 1. Fuzzing does not replace the question with random input

A fuzz target accepts input and runs assertions like an ordinary test. The difference is that instead of listing every input ourselves, we give the engine a few seeds, let it mutate them, and use coverage feedback to prioritize inputs that reach new code paths.

For example, a regular test might say, “For `amount_cents = 100`, the decoder reads 100.” Fuzzing needs a broader question: “For every request the decoder accepts, does business validation accept the amount if and only if it falls within the allowed range?” The second statement is a **property** or **invariant**: a claim that must hold for every generated input in that fuzz run.

Fuzzing does not know the correct result by itself. If a target only calls the decoder and returns, a program that always returns the wrong data could still pass. Its value comes from the assertion we write; the fuzz engine finds more inputs to exercise that assertion.

## 2. Where fuzzing fits in the test suite

Go has supported fuzzing in its standard toolchain since Go 1.18. Each `FuzzXxx` function declares a target with `f.Fuzz`; its arguments must use one of the primitive types supported by Go. This example accepts `[]byte` because the boundary under test is the HTTP body before JSON decoding. The decoder example uses `encoding/json/v2`, which was added to the standard library in Go 1.27; use Go 1.27 or later for that part of the note.

When we run `go test` normally, the declared seeds still run through the target. When we use `-fuzz`, Go continues generating inputs and prioritizes those that expand coverage. This connects deterministic examples with automated exploration: seeds protect cases we already know, while fuzzing looks for cases we have not considered.

In *100 Go Mistakes*, chapter 11 recommends code coverage as a way to see which code was executed and warns that 100% coverage does not mean an application is bug-free. The book does not describe Go's native fuzzing API. The target, corpus, and commands in this note come from current Go documentation; coverage feedback helps the engine choose inputs, but it does not replace the business oracle.

## 3. Write the invariant before starting the fuzz engine

We set a contract for a charge request: the body must be one JSON object with exactly one integer field, `amount_cents`; the field must be present and not `null`; the request body is limited to 1 MiB; and the valid amount ranges from 1 to 1,000,000 cents, inclusive. The decoder owns syntax and size. The use case owns the amount rule. V2 matches field names case-sensitively and rejects duplicate names by default; we also enable its option for rejecting unknown fields.

The property to check is:

> If the decoder accepts a request, business validation accepts the amount if and only if it is within 1–1,000,000 cents.

The “if and only if” matters. Checking only that “accepted values must be in range” can miss a function that rejects every request. We also need seeds at valid values and boundaries to verify that the decoder does not reject known inputs by mistake.

| Known input | Decoder | Amount validation |
| --- | --- | --- |
| `1` cent | Decodes | Accepts |
| `1,000,000` cents | Decodes | Accepts |
| `0` cents | Decodes | Rejects as a business rule |
| `1,000,001` cents | Decodes | Rejects as a business rule |
| `1.5`, overflow, missing/null field, unknown field, wrong casing, duplicate name, or trailing JSON | Rejects | Does not continue to business validation |

The test uses an independent oracle, written directly from the contract (`amount >= 1 && amount <= 1_000_000`). Do not call production logic to calculate the expected result. If both sides use the same logic, the same bug can make the implementation and test agree with each other.

## 4. Keep decoding separate from the use-case rule

`ChargeRequest` holds data only. `DecodeChargeRequest` handles body size and JSON syntax. A wire struct uses a pointer to distinguish a missing or `null` field from zero; v2 rejects duplicate fields, and `RejectUnknownMembers` rejects fields outside the contract. `ValidateChargeAmount` keeps the business condition in the use-case package; it is not hidden in the model.

~~~go
package billing

import (
	"encoding/json/v2"
	"errors"
	"fmt"
)

const maxRequestBytes = 1 << 20

type ChargeRequest struct {
	AmountCents int64 `json:"amount_cents"`
}

type chargeRequestJSON struct {
	AmountCents *int64 `json:"amount_cents"`
}

var (
	ErrInvalidJSON     = errors.New("invalid JSON request")
	ErrRequestTooLarge = errors.New("request body is too large")
	ErrInvalidAmount   = errors.New("charge amount is outside the allowed range")
)

// DecodeChargeRequest parses one bounded JSON object into a plain request value.
func DecodeChargeRequest(body []byte) (ChargeRequest, error) {
	if len(body) > maxRequestBytes {
		return ChargeRequest{}, ErrRequestTooLarge
	}

	var wire chargeRequestJSON
	if err := json.Unmarshal(body, &wire, json.RejectUnknownMembers(true)); err != nil {
		return ChargeRequest{}, fmt.Errorf("%w: %v", ErrInvalidJSON, err)
	}
	if wire.AmountCents == nil {
		return ChargeRequest{}, ErrInvalidJSON
	}
	return ChargeRequest{AmountCents: *wire.AmountCents}, nil
}

// ValidateChargeAmount applies the use-case limit after decoding.
func ValidateChargeAmount(amountCents int64) error {
	if amountCents < 1 || amountCents > 1_000_000 {
		return ErrInvalidAmount
	}
	return nil
}
~~~

A body exactly 1 MiB passes the size limit; only a larger body is rejected. `json.Unmarshal` accepts one JSON value, so it rejects two concatenated objects; v2 rejects duplicate names by default and matches field names case-sensitively. The enabled option rejects unknown fields. The pointer causes a missing or `null` field to be rejected instead of silently becoming zero. Checking `len(body)` limits what the decoder accepts after a `[]byte` already exists; the HTTP handler must also wrap `r.Body` with `http.MaxBytesReader` before reading to limit how much data is loaded into memory.

## 5. Give the fuzz target an explainable oracle

The target below lives in an external test package so it uses only the public API. Its seeds preserve examples at the boundaries, just outside the range, and common syntax failures. The `expectations` map is read-only after setup; the target does not write shared state between calls.

~~~go
package billing_test

import (
	"errors"
	"testing"

	billing "example.com/your-module/billing" // Replace with the application's module path.
)

func FuzzDecodeChargeRequestKeepsAmountInRange(f *testing.F) {
	type seedExpectation struct {
		decoded bool
		amount  int64
	}

	seeds := []struct {
		body string
		want seedExpectation
	}{
		{`{"amount_cents":1}`, seedExpectation{decoded: true, amount: 1}},
		{`{"amount_cents":1000000}`, seedExpectation{decoded: true, amount: 1_000_000}},
		{`{"amount_cents":0}`, seedExpectation{decoded: true, amount: 0}},
		{`{"amount_cents":1000001}`, seedExpectation{decoded: true, amount: 1_000_001}},
		{`{"amount_cents":1.5}`, seedExpectation{}},
		{`{"amount_cents":9223372036854775808}`, seedExpectation{}},
		{`{}`, seedExpectation{}},
		{`{"amount_cents":null}`, seedExpectation{}},
		{`{"Amount_Cents":1}`, seedExpectation{}},
		{`{"amount_cents":1,"amount_cents":2}`, seedExpectation{}},
		{`{"amount_cents":1,"debug":true}`, seedExpectation{}},
		{`{"amount_cents":1} {"amount_cents":2}`, seedExpectation{}},
	}

	expectations := make(map[string]seedExpectation, len(seeds))
	for _, seed := range seeds {
		f.Add([]byte(seed.body))
		expectations[seed.body] = seed.want
	}

	f.Fuzz(func(t *testing.T, body []byte) {
		request, err := billing.DecodeChargeRequest(body)
		want, isKnownSeed := expectations[string(body)]
		if isKnownSeed && (err == nil) != want.decoded {
			t.Fatalf("DecodeChargeRequest(%q) success = %t, want %t", body, err == nil, want.decoded)
		}
		if err != nil {
			return
		}
		if isKnownSeed && request.AmountCents != want.amount {
			t.Fatalf("decoded amount = %d, want %d", request.AmountCents, want.amount)
		}

		validationErr := billing.ValidateChargeAmount(request.AmountCents)
		gotValid := validationErr == nil
		wantValid := request.AmountCents >= 1 && request.AmountCents <= 1_000_000
		if gotValid != wantValid {
			t.Fatalf("amount %d validity = %t, want %t", request.AmountCents, gotValid, wantValid)
		}
		if !wantValid && !errors.Is(validationErr, billing.ErrInvalidAmount) {
			t.Fatalf("amount %d error = %v, want ErrInvalidAmount", request.AmountCents, validationErr)
		}
	})
}
~~~

The known seeds assert more than “no panic”: valid JSON must decode to the expected amount, malformed examples must be rejected, and the use case must agree with the explicit range oracle. An out-of-range amount must specifically produce `ErrInvalidAmount`, not just any error. For any other input, a decoding error is acceptable; if decoding succeeds, the invariant is checked. In a production suite, keep ordinary table tests for the named boundary contract as well. Fuzzing broadens those tests; it does not make examples unnecessary.

## 6. From seeds to a minimized failure

Go runs the seed corpus when a fuzz test is called like a regular test. In fuzzing mode, the engine mutates seeds, calls the target across multiple workers, and uses coverage to save inputs that reach new code paths. Because calls can run in parallel and in an unpredictable order, a target should be fast and deterministic, should not depend on global state, and should not carry state from one call to the next.

A failure can be a panic, a failed assertion, or a target that takes too long. Go tries to reduce the failing input to a smaller one that still reproduces the failure. It saves a failing input under `testdata/fuzz/<FuzzTestName>`; after fixing the bug, keep that file in the source tree so `go test` replays it as a regression seed.

~~~sh
go test ./...
go test -fuzz='^FuzzDecodeChargeRequestKeepsAmountInRange$' -fuzztime=30s .
~~~

The first command runs ordinary tests and the saved corpus. The second selects one fuzz target; by default, the package’s ordinary tests also run before fuzzing starts. `-fuzztime=30s` bounds the exploration session. Without that flag, fuzzing continues until it finds a failure or the user stops it. Go currently supports coverage instrumentation for meaningful corpus growth on amd64 and arm64; check the target platform before relying on coverage-guided exploration in CI. When fuzzing finds a failure, keep the minimized input as a regression instead of only increasing the duration.

## 7. Coverage explores paths; it does not decide correctness

Fuzz coverage and code coverage answer, “Which parts of the code did these inputs reach?” They do not answer, “Was the result correct under the contract?” An input may execute every branch and still accept an amount over the limit if the target never checks the invariant. Conversely, a clear property can find a bug even when a coverage report is below 100%.

The target should not call a database, send an email, or create a real charge. Fuzzing runs the same target many times on different workers; side effects would both dirty data and make results depend on order. Fuzz pure decoding and deterministic rules. To test transactions or side effects, use the use-case and database tests in the [previous note](/en/notes/go/testing-database-and-external-boundaries/).

Go can run fuzz tests as regular tests starting with Go 1.18. If a project uses an older toolchain, it must upgrade or choose another tool; this native-fuzzing example is not evidence that the fuzz command exists in every Go version.

## 8. Check your understanding: does no panic prove the result is correct?

**No.** “No panic” says only that the inputs we ran did not panic. The decoder could still accept `1,000,001` cents, return the wrong amount, or ignore trailing data without panicking. We need an independent business oracle and assertions about returned values; the fuzz engine only finds more inputs to exercise those assertions.

Change the input from `1,000,000` to `1,000,001` cents. The request is still valid JSON, so the decoder should accept it; the use-case result must change from success to `ErrInvalidAmount`. A one-cent change at the boundary flips the expected result. The seed and oracle make that condition an explicit regression, while fuzzing explores other representations and unusual parser inputs.

**Sources:** *100 Go Mistakes and How to Avoid Them*, chapter 11, item #90, code coverage, printed pp.294–295 (PDF pp.314–315). It warns that high coverage does not mean no bugs and introduces more testing features, but does not describe native Go fuzzing. Fuzz targets, argument types, seed corpus, coverage guidance, determinism, execution, and failing-input persistence were checked against the official [Go Fuzzing](https://go.dev/doc/security/fuzz/) guide, [`testing` in Go 1.27.4](https://pkg.go.dev/testing@go1.27.4), the [Go 1.27 Release Notes](https://go.dev/doc/go1.27), [`net/http.MaxBytesReader`](https://pkg.go.dev/net/http@go1.27.4#MaxBytesReader), [Go command testing flags](https://pkg.go.dev/cmd/go@go1.27.4#hdr-Testing_flags), and [`encoding/json/v2`](https://pkg.go.dev/encoding/json/v2@go1.27.4). [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) and the [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) are writing guidance, not fuzzing semantics.
