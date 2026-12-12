---
title: "Test HTTP Through Observable Behavior"
category: "Go"
tags: ["golang", "testing", "http", "api", "httptest"]
description: "Use httptest to verify an HTTP contract from request to side effect, distinguishing authentication, JSON, business-rule failures, and retries."
updated: 2026-11-27
translationKey: "go/testing-http-handlers-and-contracts"
---

A customer sends `POST /orders` to buy a book. If the JSON is malformed, the server should explain that the request is invalid and create no order. If credentials are missing, the server should reject the request before running the use case. A valid request creates an order. But if the first response is lost in transit and the customer retries the same request, we do not want two orders.

These cases form a contract between an API and its caller: given a request and system state, the response and state changes must follow the published agreement. An HTTP test is useful because it sends a request through the real handler, then checks both what the caller sees and the important change inside the system. Checking a status code alone is not enough if the handler calls the wrong use case, stores the wrong data, or creates another order on retry.

You should know [functions](/en/notes/go/functions/), [error handling](/en/notes/go/errors/), [interfaces](/en/notes/go/interfaces/), and [testing at the behavior-owning boundary](/en/notes/go/testing-behavior-boundaries-and-top-down/). In the example, requests and responses are data; the handler translates HTTP; order validation and duplicate prevention belong in the use case or service. Data structs do not perform those rules themselves.

## 1. Write the contract before the assertions

A requirement can be expressed in three sentences:

- **Given:** a signed-in customer wants one `book-7`.
- **When:** the customer sends `POST /orders` with quantity `1` and a retry key.
- **Then:** the API returns `201 Created` with a `Location` pointing to the new order, and the system stores exactly one order. Sending the same key and payload again returns the same order without storing a second copy.

This describes behavior, not a list of internal functions to call. In a test, we often organize the same reasoning as **Arrange–Act–Assert**: prepare the initial state, send the request, and compare the outcome. The three steps help readers see which condition leads to which result; we do not need to force three comment lines into every test.

Clean Code treats acceptance tests as executable criteria for deciding whether a requirement has been met. The chapter emphasizes collaboration: BA/QA describe the requirement and expected outcome, programmers automate the scenario, then show that the test really checks what its author specified. In the book's strict model, BA focuses on the happy path and QA explores failures; real organizations may assign these roles differently. FitNesse illustrates “widget should render” with wiki text as input, rendering as the action, and HTML as output; the same scenario can use Given–When–Then prose or a table if stakeholders can understand it. For an API, apply the same reasoning to `POST /orders`: who sends the request, what data it contains, and what response and side effect prove the requirement was met. An acceptance suite is a useful definition of done only while its scenarios fully describe the requirement and stay current as that requirement changes.

## 2. Separate HTTP boundary failures from business rules

An HTTP handler often performs a sequence of conversions that should be easy to follow:

1. Receive the method, path, headers, and body.
2. Authenticate the caller before allowing the operation.
3. Decode JSON and validate the request format.
4. Convert the data into use-case input.
5. Translate the business result or error into an HTTP status, headers, and body.

Different failures should leave different evidence:

| Condition | HTTP result in this example contract | Evidence to check |
| --- | --- | --- |
| JSON is malformed or missing a delimiter | `400 Bad Request` | A stable code such as `invalid_json`; the use case was not called; no new order exists. |
| Credentials are missing or invalid | `401 Unauthorized` | `WWW-Authenticate` is present; the use case was not called. |
| The caller is authenticated but lacks permission | `403 Forbidden` | The request is rejected; no order is created. |
| JSON is valid but quantity is invalid | This example chooses `422 Unprocessable Content` | A business error code; no order is stored. An API may document a different mapping. |
| An order is created | `201 Created` | A `Location`, an order representation, and exactly one stored record. |

`401` and `403` are not interchangeable: `401` means the required authentication information is missing or invalid; `403` means the caller is identified but cannot perform the action. HTTP requires a `401` response to include `WWW-Authenticate` to describe the requested authentication scheme. `400` fits malformed request syntax. `422` is one option when the content is understood but cannot be processed under the API's rules; the status used for a domain error remains part of the API's published contract, and not every application must choose `422`.

For a `POST` that creates a resource, `201 Created` commonly comes with a `Location` and a representation of the new resource. A test should check the parts the client relies on: status, required headers, `Content-Type`, and stable JSON fields. It does not need to compare the entire body verbatim when the explanatory prose is not part of the promise. An error code such as `invalid_json` can be stable while a human-readable message can be revised or translated.

## 3. Choose `httptest` for the question you need to answer

If the question is “what does this handler return for this request?”, `httptest.NewRequest` and `httptest.NewRecorder` let you call the handler directly. This is concise and fast, and works well for testing header branches, body decoding, status, and response. It does not pass through a listener, HTTP client, or transport, so it does not prove those layers work.

If the question involves how a client sends a request or reads a response, start an `httptest` server and use a real client to send a request to its URL. `httptest.NewTestServer(t, handler)`, added in Go 1.27, is a concise choice for new tests: it uses an in-memory network, registers cleanup automatically, and fails the test if the handler panics. This exercises the HTTP client and test server but not the operating system's TCP loopback path. Use `NewServer` or `NewTLSServer` when loopback or TLS behavior matters; use `NewUnstartedServer` and then `Start` or `StartTLS` when the server must be configured before starting. Register `t.Cleanup(server.Close)` or use `defer` for those loopback servers; `NewTestServer` already registers cleanup. `server.Client()` trusts the test certificate when the server uses TLS. When reading a response, always close its `Body`; a 4xx or 5xx status is still an HTTP response, not a transport error. `Client.Do` returns errors for send/receive problems such as a failed connection; inspect the status yourself to see what the server returned.

With a recorder, call the handler and then obtain the response through `ResponseRecorder.Result()`. This response is a snapshot; do not depend on the deprecated internal `HeaderMap`. `Code` can also be `0` if the handler wrote no response, so use `Result().StatusCode` to inspect the final response.

The order of writing the status and body is part of the contract. The first `Write` implicitly sends `200 OK` if the handler has not called `WriteHeader`; a later `WriteHeader(201)` cannot change a status that has already been sent. The example on p.281 of the book writes the body first and then sets `201`, so that ordering does not produce the intended `201` response. Set headers and status before writing the body:

~~~go
w.Header().Set("Content-Type", "application/json")
w.WriteHeader(http.StatusCreated)
_, _ = w.Write(body)
~~~

In a recorder test, call `Result()` after the handler has completed; do not deeply compare the entire `http.Response`, because the library may add fields in the future. See [`ResponseRecorder.Result`](https://pkg.go.dev/net/http/httptest@go1.27.4#ResponseRecorder.Result) and the [`http.ResponseWriter`](https://pkg.go.dev/net/http@go1.27.4#ResponseWriter) contract.

## 4. A test should cover the response and the side effect

Suppose the application has a `newOrderFixture` that wires the real handler, the real use case, and an in-memory test store. The fixture lets us inspect how many times the use case was called and how many orders were stored. The in-memory store is a setup and observation tool; it does not replace checking a real database's constraints, transactions, or atomicity.

The example contract says: malformed JSON returns `400`; a missing bearer token returns `401`; quantity `0` returns `422`; a new order returns `201`; a retry with the same key and body returns the same order and does not create another record. The test sends requests through `httptest.NewTestServer`, so it checks the handler and HTTP client together:

~~~go
package orders_test

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type orderResponse struct {
	Code     string `json:"code"`
	ID       string `json:"id"`
	SKU      string `json:"sku"`
	Quantity int    `json:"quantity"`
}

func TestCreateOrderHTTPContract(t *testing.T) {
	app := newOrderFixture(t) // Real handler and use case; the in-memory store is for observation.
	server := httptest.NewTestServer(t, app.Handler)
	client := server.Client()

	status, _, body := postOrder(t, client, server.URL, "valid-token", `"bad-json"`, `{"sku":`)
	if status != http.StatusBadRequest || body.Code != "invalid_json" {
		t.Fatalf("malformed request = (%d, %q), want (400, invalid_json)", status, body.Code)
	}
	if app.CreateCalls() != 0 || app.OrderCount() != 0 {
		t.Fatal("malformed JSON reached the use case or created an order")
	}

	status, headers, body := postOrder(t, client, server.URL, "", `"missing-auth"`, `{"sku":"book-7","quantity":1}`)
	if status != http.StatusUnauthorized || body.Code != "authentication_required" {
		t.Fatalf("unauthenticated request = (%d, %q), want (401, authentication_required)", status, body.Code)
	}
	if headers.Get("WWW-Authenticate") == "" || app.CreateCalls() != 0 || app.OrderCount() != 0 {
		t.Fatal("missing credentials were not rejected before the use case")
	}

	status, _, body = postOrder(t, client, server.URL, "valid-token", `"quantity-zero"`, `{"sku":"book-7","quantity":0}`)
	if status != http.StatusUnprocessableEntity || body.Code != "invalid_quantity" {
		t.Fatalf("invalid quantity = (%d, %q), want (422, invalid_quantity)", status, body.Code)
	}
	if app.OrderCount() != 0 {
		t.Fatal("invalid quantity created an order")
	}

	const payload = `{"sku":"book-7","quantity":1}`
	const key = `"req-17"` // A fixed value used only by this test.
	status, headers, first := postOrder(t, client, server.URL, "valid-token", key, payload)
	if status != http.StatusCreated || first.ID == "" || first.SKU != "book-7" || first.Quantity != 1 {
		t.Fatalf("create response = (%d, %+v), want a representation of the new order", status, first)
	}
	if headers.Get("Location") != "/orders/"+first.ID || app.OrderCount() != 1 {
		t.Fatal("created response did not identify exactly one stored order")
	}

	status, headers, retry := postOrder(t, client, server.URL, "valid-token", key, payload)
	if status != http.StatusCreated || retry.ID != first.ID || headers.Get("Location") != "/orders/"+first.ID {
		t.Fatalf("retry response = (%d, %+v), want the original order", status, retry)
	}
	if app.OrderCount() != 1 {
		t.Fatalf("retry stored %d orders, want exactly one", app.OrderCount())
	}
}

func postOrder(t *testing.T, client *http.Client, baseURL, token, key, payload string) (int, http.Header, orderResponse) {
	t.Helper()
	request, err := http.NewRequest(http.MethodPost, baseURL+"/orders", strings.NewReader(payload))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Idempotency-Key", key)
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}

	response, err := client.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()

	data, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	var body orderResponse
	if err := json.Unmarshal(data, &body); err != nil {
		t.Fatalf("decode response body: %v", err)
	}
	return response.StatusCode, response.Header, body
}
~~~

`newOrderFixture` is application-specific wiring, not a function supplied by Go. It must construct the real handler and use case; if we replace the use case with a fake that implements duplicate prevention itself, the test only proves the fake works. A test store can keep records so we can observe side effects, but a real database test is still needed to verify that a unique key and transaction protect concurrent retries.

Each assertion answers a separate question. Invalid JSON and missing credentials must not reach the use case. An invalid quantity reaches the use case but does not create an order. A valid request returns a representation with an ID and `Location`. A retry keeps the same ID and leaves one stored record. If authentication is removed or the handler calls the wrong use case, the test observes a change at the relevant boundary instead of merely reporting “wrong status.”

## 5. A retry does not make `POST` idempotent by itself

Under HTTP, `POST` is not idempotent by default: sending the same request again may create another resource. A client therefore usually cannot safely retry a `POST` automatically after a timeout if it does not know how far the server got. An **idempotency key** is an additional agreement between the client and API: the client generates a key for an operation; the server stores the relationship between the key, request, and result; a retry of the same operation receives the corresponding result without repeating the side effect.

The key is not magic at the handler layer. To make a retry safe after a lost response or process restart, the system needs durable request identity and enough outcome data, coordinated with order creation. Two concurrent requests with the same key must also be coordinated. With a database, a unique constraint and transaction are often part of that design; an in-memory map is only suitable as a single-process fixture and does not protect multiple instances or restarts. The API contract also needs to publish how long a key is retained: after it expires and is deleted, the same key may be treated as a new operation.

In the test, changing one condition shows the contract's effect: the first request and retry have the same key and payload; this example API chooses to return the same ID and representation while the stored-order count stays at `1`. That is the example API's contract, not a requirement that every API replay the exact same status and body.

IETF Internet-Draft version `-09` (November 21, 2026) defines `Idempotency-Key` as a Structured Field string, so its on-the-wire example uses a quoted string; it recommends a random key such as a UUID. The draft says a key must not be reused with a different payload. A server **may** calculate a fingerprint to detect differences; without one, it cannot recognize that the payload changed and treats the request as a duplicate. Under the draft's recommendations, a missing key on an operation that documents it as required can receive `400`; reusing a key with a different payload can receive `422`; and a duplicate that arrives while the first request is still running can receive `409`. After the first request completes, the server should return a result consistent with the completed intent. An API should publish its key-retention period and retry behavior. This is still an **Internet-Draft**, not an RFC; its MUST/SHOULD/MAY terms apply to that draft, and its rules can change before standardization.

## 6. Know what the test proves

`httptest.NewRecorder` provides evidence about a handler. `httptest.NewTestServer` adds evidence about requests and responses through an HTTP client and server on an in-memory network; `NewServer` and `NewTLSServer` also use the operating system's loopback interface. None proves that a reverse proxy, production TLS configuration, real database, or third-party service is operating correctly. Add an integration test where that evidence matters; there is no need to turn every handler test into a fully deployed system.

`http.Client.Do` can return `err == nil` with status `500`: the server returned a valid HTTP response even though the API operation failed. Conversely, a connection failure can return an error without a response. The test must distinguish a **transport error** from an **HTTP result**. If a test helper only checks `err == nil`, it misses the entire 4xx/5xx contract.

Keep assertions tied to what the client needs: status, essential headers, content type, stable response fields, and important side effects. Avoid comparing the entire JSON text verbatim, depending on object-field order, or checking every helper call. Unstable wording makes a test fail after a copy edit; overly broad assertions hide the behavior that must actually hold.

## 7. Check your understanding

**Is returning the right status enough if the service is still called incorrectly?** No. Status is only part of the response. For malformed JSON or missing credentials, we also need to prove the use case did not run. For a valid request, check that the response identifies the right order and that the system has one side effect. For a retry, preserve the same business result without repeating order creation.

If every assertion checks only the status, a handler could return `201` while storing the wrong product, omitting `Location`, or creating two orders. Choose the response fields and side effects that the client or business process relies on; those are the promises worth protecting.

**Sources read:** *Clean Code, Second Edition*, chapter 16 “Acceptance Testing,” PDF pp.350–354; *100 Go Mistakes and How to Avoid Them*, chapter 11, item #88 “Not using testing utility packages” and the `httptest` section, PDF pp.301–303. Current references rechecked November 27, 2026: [`net/http/httptest` in Go 1.27.4](https://pkg.go.dev/net/http/httptest@go1.27.4), [the `NewTestServer` implementation](https://go.googlesource.com/go.git/+/42d178985de65fbaa31be70dec5b53cda834933e/src/net/http/httptest/server.go), [`net/http.ResponseWriter` in Go 1.27.4](https://pkg.go.dev/net/http@go1.27.4#ResponseWriter), [`net/http` in Go 1.27.4](https://pkg.go.dev/net/http@go1.27.4), [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html), and [IETF Internet-Draft Idempotency-Key version -09](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-idempotency-key-09) (updated November 21, 2026; still a draft, not an RFC).
