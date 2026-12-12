---
title: "Authentication, Authorization, and Tenant Isolation in Go APIs"
category: "Go"
tags: ["golang", "api-security", "authorization", "multi-tenant"]
description: "Follow identity from a token to operation and object permissions, then enforce tenant boundaries without relying on hard-to-guess IDs."
updated: 2026-11-27
translationKey: "go/api-authentication-authorization-and-tenants"
---

An employee from the North store signs in successfully and opens an order from the South store by changing an ID in the URL. Their token is valid and the API returns real data, but they have no reason to see that order. What check is missing?

Signing in answers **which identity is making the request**. It does not yet answer which operations that identity may call, which objects it may see, or how far it may change them. We will follow a request through these checks and keep the same rule when the caller switches from reading an order to canceling it or downloading its invoice.

## 1. Two different questions: who are you, and what may you do?

**Authentication** verifies the identity presented by a request. For an API that uses bearer tokens, the server must validate a token according to its issuer before trusting data such as the subject, client, or tenant. Merely decoding a JWT does not prove that its signature, issuer, audience, or lifetime is valid; a token can also be an opaque string that requires introspection instead of being a JWT.

**Authorization** decides whether that identity may perform a particular action on particular data in the current context. A request can pass authentication and still be forbidden from reading an order in another tenant.

So “the token is valid” answers only a small part of the access decision. It does not by itself prove ownership of an object, a relationship with a tenant, permission to use an operation, or a business condition such as “this order has not shipped.”

## 2. Follow one access decision

When processing an operation, the server usually needs to answer these questions in turn:

| Layer | Question | Example |
| --- | --- | --- |
| Channel | Did the credential arrive through a protected connection and at the intended endpoint? | Send a bearer token to the API only over HTTPS |
| Identity | Is the credential valid for this issuer and resource server? | The subject is user-42 and the client is mobile-app |
| Operation permission | May this client or principal call this action? | The token has the orders:read scope |
| Object permission | Does the principal have an allowed relationship with this record? | The order belongs to the active tenant |
| Action and data permission | Is the action allowed for this role, field, and current state? | An employee may read an order but may not issue a refund |

A gateway may block a request that lacks a scope, but that does not remove the implementation’s object and business checks. The diagram in *The Design of Web APIs* shows this boundary: the gateway checks application scopes; the implementation still checks the user’s permissions and the order data.

## 3. A request can have more than one acting identity

When an application calls an API on behalf of a user, a request may be associated with both a **consumer/client** and an **end user**. In service-to-service communication, there may be no end user; the principal may be a workload or service account. The system needs to know whose access it is deciding and on whose behalf the action is being taken.

An internal principal may hold the subject, client, active tenant, scopes, and other verified attributes. It is request-scoped data, not evidence that automatically grants permission. If a user can select a tenant, the server must verify membership or delegation before it creates a trusted tenant context.

## 4. Validating a token is not the same as checking permission

In OAuth, an authorization server issues a token to a client; a resource server receives that token to process a request. A token is commonly sent in the Authorization header using the Bearer scheme. Bearer means that whoever holds the token can use it, so the token must be protected in transit and at rest.

The resource server must validate the token according to its token type and issuer configuration: it is active, comes from a trusted issuer, is intended for this resource server, and contains the required attributes. With an opaque token, status may be checked through introspection. With a JWT, do not treat decoding as validation.

To protect tokens, do not put a bearer token in a URL query. URLs commonly appear in browser history, access logs, proxy logs, and telemetry. Details of the authorization-code flow, PKCE, refresh, sessions, token revocation, and the difference between access tokens and ID tokens belong in the separate note on sessions, tokens, and OAuth.

## 5. A scope commonly limits a client’s operations

A scope is a permission name defined by an authorization system. For example, orders:read may let an application read orders, while orders:cancel may let it call the cancellation operation. With OAuth, a user can grant a client a selected set of scopes and revoke that grant later without changing a password.

Scopes should have a clear meaning for the provider, developer, and user. If one write scope allows both marking a transaction as checked and transferring money, an application that needs the less sensitive action receives too much access. Operation-based scopes are precise but numerous; resource-, use-case-, consumer-, or read/write-based scopes are easier to group but can mix actions with different sensitivities. These approaches can be combined as long as each combination remains explainable.

A scope may also permit the API to return additional sensitive data. In that case, the scope changes behavior that the implementation must actually enforce; declaring a scope at a gateway or in OpenAPI does not filter a property from a response by itself.

Some APIs also return metadata to help developers see which permissions a token has and which permissions an operation requires. In the book’s 2018 example, GitHub uses `X-OAuth-Scopes` for granted scopes and `X-Accepted-OAuth-Scopes` for the scopes accepted by an endpoint; Slack may return a `missing_scope` error with `needed` and `provided` fields. These are provider-specific conventions, not standard OAuth headers or guarantees that apply to every API version. Metadata helps diagnose configuration, but the server must still check scopes on each request; it does not replace tenant, object, or business-state checks.

Figure 12.7 separates two decisions. The API gateway checks the calling application’s scope: SpendAdvize lacks the `transfer` scope and cannot call the money-transfer operation. Even if the application has that scope, the implementation still checks the end user’s permission and business state: Bob cannot transfer an amount above his limit, while Alice has the required administrative permission; the account must also have sufficient funds. A client scope opens a class of operation; it does not make the end user eligible for every transaction.

## 6. A scope does not prove ownership of an object

Suppose a token contains orders:read. That scope may permit calling an order-reading operation, but it does not say whether the order with ID ord-918 belongs to the caller or the caller’s tenant.

Separate these two questions:

1. **May this identity call the operation?** Check an appropriate scope, role, or function permission.
2. **May it perform this action on this object?** Check the relationship between the principal and the object, such as tenant, owner, assignment, or delegation.

OWASP calls a missing check on this second question Broken Object Level Authorization (BOLA). Every endpoint that uses a client-provided ID to read or modify a record needs to check permission on that record. A random UUID makes an ID harder to guess, but does not replace authorization: an ID can leak through a link, log, another response, or a legitimate user who has access.

## 7. The active tenant must come from verified context

In a multi-tenant system, a client often sends a tenant ID in a path, query, or header. That value only says which tenant the client **wants** to use; it does not prove that the user belongs to it.

A safe flow can accept the requested tenant, verify that the subject has valid membership or delegation, and then create a principal with a confirmed active tenant. Later operations use the tenant from that principal. If the API allows tenant switching, that switch is itself an authorization decision, not an arbitrary header assignment.

For cross-tenant administration, define a separate permission, limit who has it, record an audit trail, and make clear when it can be used. Do not create an implicit shortcut such as “the admin role bypasses every tenant check.”

## 8. Apply the tenant boundary when finding data

Suppose a verified principal has tenant t-north and the client sends order ID ord-918. The read query should carry both conditions:

~~~sql
SELECT id, tenant_id, owner_id, status, total_cents
FROM orders
WHERE tenant_id = $1
  AND id = $2;
~~~

Value $1 comes from the verified principal; $2 comes from the request and remains untrusted input. If the record belongs to another tenant, the query does not return it for the handler to serialize accidentally.

For a model with owner-level or assignment-level permissions, a tenant filter is not enough. The use case must also check whether the principal is authorized for that owner or record. The query can include the relationship condition to avoid loading out-of-scope data; either way, the decision must happen before returning data or performing a side effect.

## 9. Lists, searches, and batches must keep the same boundary

Checking only GET /orders/{id} is not enough. GET /orders must restrict results to tenants the caller may access, including filters, sorting, counts, and exports. A list operation that returns IDs from another tenant can help an attacker target a detail endpoint.

For POST /orders/bulk-export or PATCH /orders/bulk-status, check every input ID against the same principal and tenant. Do not accept the whole request merely because one ID belongs to the caller’s tenant. The contract should say whether the entire batch is rejected or only invalid items are excluded; [the note on bulk operations and asynchronous jobs](/en/notes/go/api-bulk-operations-and-async-jobs/) explains per-item outcomes.

### The same list can return different results in different caller contexts

An account list does not have to contain the same records for every caller. In the book’s example, an account owner sees their own accounts; a bank advisor sees only accounts of owners assigned to them; and a partner sees only accounts related to its agreement. The API contract should say who can see which data instead of merely promising “a list of accounts.”

The server derives the boundary from the verified principal and relationship. A client-supplied filter such as `ownerId` may narrow an already permitted set, but it must not widen the caller’s access. The same rule applies to pagination, totals, exports, and search variants: changing how records are selected must not expose objects outside the caller’s boundary.

## 10. The same object can require different permissions for different operations

Reading an order, canceling it, changing its shipping address, and downloading its invoice do not necessarily require the same permission. A scope may limit the kind of operation the application can call; a use-case policy also considers the actor, relationship to the object, returned properties, and business state.

| Request | Question beyond whether the token is valid |
| --- | --- |
| GET /orders/ord-918 | Is the order in an allowed tenant and relationship for this caller to read? |
| PATCH /orders/ord-918/cancel | Is cancellation permitted, and is the order still in a cancellable state? |
| GET /orders/ord-918/invoice | May this caller view the invoice and its sensitive data? |

Checking one endpoint and assuming the other routes are safe creates function-level gaps. Apply policy to every place that can read, update, delete, export, or trigger a side effect on the object.

Context may also determine which fields are returned and which business limits apply. In the book’s banking example, an account owner may see a transaction’s merchant while an advisor does not; a transfer above the advisor’s assigned limit may require a different approval step. Describe these differences in the API contract and enforce them using verified actor data. A shared scope or role label must not bypass checks on the object, field, or business threshold.

Resource selection can make relationships easier to constrain, for example by placing a funding source under `/owners/{ownerId}/sources` instead of accepting an arbitrary `sourceAccountId`. A nested path ties the request to a particular owner, but it does not prove that the caller may act for that owner; the server still checks the relationship before reading or transferring funds.

The book’s hospital exercise sets a stricter requirement for two apps, PatientFolder and Treatment: only a doctor currently treating a patient may open that patient’s file. A scope can limit each app to the operations it needs; it cannot replace checking the relationship between the authenticated doctor and that specific patient. For both `/patients/{patientId}` and patient-list routes, the use case must take the verified principal, check the treatment relationship against trusted data, and only then read the record. A `doctorId` or `patientId` supplied by the client does not prove that relationship.

## 11. Keep policy in the use case, not in DTOs or models

In Go, the handler receives HTTP, obtains the principal created by authentication middleware, calls a use case, and maps errors to responses. The use case decides business authorization. A repository should expose the required data operation, such as finding an order within a tenant; a DTO or entity should not call services, decide roles, or change business state.

A principal is plain data. It can be passed explicitly to a use case; if it needs to cross the HTTP boundary, it can be attached to the request context with a private key and retrieved through a typed accessor. Context values are for request-scoped data that crosses API boundaries, not for hiding optional parameters or placing entire services in the context.

~~~go
type Principal struct {
    SubjectID string
    ClientID  string
    TenantID  string
    Scopes    []string
}

func (s *OrderService) GetOrder(
    ctx context.Context,
    principal Principal,
    orderID string,
) (Order, error) {
    if !hasScope(principal.Scopes, "orders:read") {
        return Order{}, ErrForbidden
    }

    order, err := s.orders.FindInTenant(ctx, principal.TenantID, orderID)
    if err != nil {
        return Order{}, err
    }
    if !s.policy.CanReadOrder(principal, order) {
        return Order{}, ErrNotFound
    }
    return order, nil
}
~~~

This code only illustrates where the decision belongs; it is not a complete authentication library. The principal is created after the token is validated, and FindInTenant must not accept a tenant supplied by the client. The service/use-case policy checks the business relationship. Principal, Order, and DTO types remain data only.

## 12. Check permission close to the side effect

If a use case reads a membership relation, checks permission, and updates data much later, the membership might be revoked between the check and the update. This is a form of race between checking a condition and using its result.

When a permission depends on data that can change concurrently, perform the authorization check and update in an appropriate transaction or put the authorization condition into the update query itself. For example, canceling an order may require the tenant to match, the principal to be authorized, and the current state to be pending. If a condition no longer holds, the update changes no rows and the use case returns the appropriate result.

Not every permission needs a long transaction. Choose the boundary based on what may change between the check and the write, and keep transactions short to avoid holding locks. [The note on idempotency and concurrent updates](/en/notes/go/api-idempotency-and-concurrent-updates/) goes deeper into racing updates; access permission still needs its own check in that flow.

## 13. Design scopes to be understandable without grouping too much

Scopes can be grouped in several ways:

| Grouping | Benefit | Risk to consider |
| --- | --- | --- |
| By operation | Precise and clear about which operation is available | Many scopes can be difficult to maintain |
| By resource or concept | Easier to configure for related actions | May combine reading with cancellation, editing, or sensitive operations |
| By use case | Covers several operations needed for a complete task | The use case and every included operation must be defined precisely |
| By read/write | Easy to separate viewing from changes | A broad write scope may grant excessive access |
| By consumer or user type | Reflects differences between internal apps, partners, and users | A large scope can hide the permissions it grants |
| By sensitive data or behavior | Separates access to sensitive fields | The implementation must actually filter or transform the response |

These approaches can be combined, for example partner:order:read and internal:order:cancel. Scope names should be short, consistent, and described in terms the person granting access understands. Before adding a scope, identify which operations it opens and what data those operations return.

Figure 12.8 shows that scopes are viewed from several sides: the provider decides which grants an API offers, developers choose the subset their application needs, and users need to understand what they approve. Name and describe scopes by their visible effect, not only with internal terminology. If no scope is defined to constrain access, an application already authorized to use the API may be able to call every operation; do not treat the absence of scopes as least privilege by default.

Check a grant against a complete use case. A `transfer` scope that opens only `POST /transfers` may be insufficient: a user may also need to list funding sources and destinations to prepare the request. A use-case scope could include `GET /sources`, `GET /sources/{sourceId}/destinations`, and `POST /transfers`. But do not include an unusual-transfer validation operation reserved for bank advisers merely because it belongs to the same transfer workflow. Check every operation and data field a grant exposes; a scope should complete the use case without crossing a different sensitivity boundary.

Examples in *Designing Web APIs* show that scope granularity should follow the impact of a permission: sign-in may need only a name and profile image, while configuration containing secrets, private repositories, or direct messages should be separated from ordinary read access. The book gives Twitter's three permission levels as read, read/write, and read/write with direct messages. Slack illustrates scopes grouped by action or resource, such as messages, pins, reactions, channels, and users; the GitHub examples separate repositories, organizations, gists, and notifications. The book says Slack moved to 27 granular scopes in late 2015 and reports improved user trust and app-install conversion. Treat those counts and results as a provider example reported in the 2018 book, not as a current scope count or a universal causal rule. The transferable lesson is to separate permissions when their data or impact has different sensitivity, while keeping each grant understandable enough that a user knows what they are approving.

## 14. Scopes, roles, permissions, and object rules are not interchangeable

Systems use these terms differently, so read them by **what they control**, not only by their names:

In OAuth and OpenID Connect, scopes commonly describe which parts of an API a client is granted access to. Scopes can be compared with RBAC roles or SAML attributes because all can participate in access decisions, but they are not automatically the same kind of grant or checked at the same layer.

- A scope commonly limits the permissions granted to a client to call an API or group of operations.
- A role groups permissions according to a subject’s responsibility, such as store staff or store manager.
- A permission represents a specific action a principal may perform.
- An object policy decides whether that action applies to a particular record in a specific tenant or relationship.

A principal may have orders:read and a support role but still be unable to read a record in a tenant they do not manage. Conversely, a principal may have access to the right tenant, but the request should not run if the client lacks the scope to call the operation.

### Two exercises on scopes and object-level access

Exercise 12.4 ends with two library API operations: `DELETE /members/{memberId}` uses the `member` scope, while `POST /members/{memberId}/borrowed-books` uses `borrowed books`. A scope name says that a client may call a group of operations; it does not say which **member** the caller may delete or for whom the caller may create a borrowing record. If a scope is too broad or its name is unclear, grantors and maintainers can misunderstand its actual reach.

Keep two policy questions separate: does the client have a scope for this operation, and does the principal have a relationship or permission for the object in `{memberId}`? For example, `members:delete` still needs a role check showing that the actor can manage members; `borrowed-books:create` still needs to verify that the actor can create a borrowing record for this particular member. Clearer scope names help apply least privilege, but the object-level check is what limits the specific record.

Exercise 12.5 applies the same rule to an event API. A and B both organize events, but A organizes event `1234`; B calls `GET /events/1234/attendees`. Being an organizer of **some event** does not grant access to attendee lists for every event. Before returning this sensitive data, the server must check B’s relationship to event `1234`.

The status depends on the disclosure policy. If callers may know that the event exists but lack permission to read its attendees, `403 Forbidden` expresses the missing object permission. If confirming that the ID belongs to a private event would itself reveal information, `404 Not Found` can conceal its existence. Choose the policy deliberately and apply it consistently; a scope cannot replace the relationship check, and inconsistent status choices can leak information about objects.

## 15. Describe the security context in the API contract

An operation’s documentation should state which actor a list is filtered for, which tenant or owner a path ID is checked against, which scope permits the call, and which fields are visible only to certain permissions. This helps implementers avoid guessing whether “GET /orders” means every order or only the orders visible to the caller.

OpenAPI declares security schemes under `components.securitySchemes`; an operation references a scheme and its required scopes through `security`. In an OAuth scheme, `scopes` is an object: scope names are keys and readable descriptions are values. Quote names containing `:` in YAML. Scopes can be organized by operation or by resource/use case; an operation can accept those groups as alternatives:

~~~yaml
components:
  securitySchemes:
    OperationBased:
      type: oauth2
      flows:
        authorizationCode:
          authorizationUrl: https://auth.example.com/authorize
          tokenUrl: https://auth.example.com/token
          scopes:
            "beneficiary:create": Add a beneficiary
    ResourceOrUseCaseBased:
      type: oauth2
      flows:
        authorizationCode:
          authorizationUrl: https://auth.example.com/authorize
          tokenUrl: https://auth.example.com/token
          scopes:
            "beneficiary:all": Manage beneficiaries
paths:
  /beneficiaries:
    post:
      security:
        - OperationBased:
            - "beneficiary:create"
        - ResourceOrUseCaseBased:
            - "beneficiary:all"
~~~

The book uses the `implicit` flow in its figure to illustrate scope organization; this example uses `authorizationCode`, which better fits current OAuth guidance. Within one Security Requirement Object, multiple schemes must all be satisfied. Multiple objects in the `security` list are alternatives: a consumer needs to satisfy only one object. This is a contract for people and tools, not running middleware or policy; it does not install tenant filters, verify ownership, or stop an implementation from omitting authorization.

For details about describing schemes, schemas, and errors in OpenAPI, see the separate note on OpenAPI and reusable schemas. The implementation still has to enforce the same security contract on every route.

## 16. Choose 401, 403, or 404 based on what should be disclosed

When a token is missing, malformed, expired, or invalid, a resource server can return 401; RFC 6750 uses invalid_token for invalid credentials and insufficient_scope for a missing scope. If a server generates a 401 response, RFC 9110 requires a WWW-Authenticate header with at least one applicable challenge. For Bearer, the challenge can include an error code that helps the client understand why the credential was rejected.

The book separates situations that a single status can blur. A missing or invalid token receives 401 with a generic message. A valid token whose client lacks `account:read` may receive 403 so the consumer can request the right scope. If the account exists and policy permits disclosure, an advisor who is not assigned to manage it may receive 403; if the caller is not the owner and the API should not confirm that the account exists, it can return 404.

| Situation | Example response | Decision to make |
| --- | --- | --- |
| Token missing, expired, or invalid | `401`, such as “Missing, invalid, or expired token” | The `WWW-Authenticate` challenge must identify the applicable authentication scheme; the body need not reveal token-validation details. |
| Valid token but missing client scope | `403`, perhaps naming `account:read` or `account:all` | If requesting the scope can fix the problem and scope names are not sensitive, a specific description helps the consumer correct its configuration. |
| Authenticated user lacks the required relationship to an object | `403` if the object can be disclosed and requesting permission is meaningful | Example: a bank advisor is not responsible for account 12345. |
| Caller must not learn whether the object exists | `404` | Example: an account owner requests another person’s account ID; the response says it does not exist “for you.” |

Use 403 when the caller may know that the object exists but lacks permission that could be granted. Use 404 when revealing existence is a risk or the caller has no legitimate way to request a permission change. This is a policy decision; apply it consistently across reads, updates, deletes, lists, and searches. If the body, result count, or timing still confirms that an object exists, the 404 has not hidden that information.

For a 500 response, return generic content and, if useful, a hard-to-guess reference for investigation; do not return hostnames, internal IPs, database error codes, stack traces, or secrets. The Problem Details `instance` field can be a relative URI such as `/unexpected-errors/12345`; it identifies one occurrence and can connect to internal logs without having to resolve to a public page. An OpenAPI response description can contain more detail than the public error because it guides implementers rather than being sent verbatim to the caller. See [API error models](/en/notes/go/api-errors-and-problem-details/).

## 17. Complete example: a valid token, an order outside the tenant

Suppose the system has two tenants, North and South. Employee **u-42** belongs to North. The access token has been validated and produced this principal:

~~~text
subject: u-42
client: shop-console
active tenant: t-north
scopes: orders:read orders:cancel
~~~

The database contains order **ord-918**, which belongs to **t-south**, was created by **u-91**, and is in the **paid** state. The policy lets a tenant’s employees read orders in that tenant and permits cancellation subject to business conditions.

1. **GET /v1/orders/ord-918** passes authentication. The orders:read scope also permits this kind of operation. The repository searches with tenant=t-north and id=ord-918; no row matches. The API returns 404 under a policy that hides out-of-tenant existence.
2. **PATCH /v1/orders/ord-918/cancel** has orders:cancel, but the object still cannot be found in North. The use case stops before the side effect. A scope does not turn a South order into a North order.
3. **GET /v1/orders** must not query every order and let the client filter. The SQL query includes tenant t-north, so the response does not mix in South’s orders.

Change one condition: the read request targets ord-742, an order in t-north. The scope, tenant, and object policy allow the read, so the response is 200. If the employee tries to cancel ord-742 after it has shipped, the state check still rejects the action. A valid token and tenant do not bypass business conditions for an action.

## 18. Check the decision before letting the request run

Before a handler returns data or writes a side effect, trace:

1. Which credential was validated, by which issuer, and for which API?
2. Which verified client, subject, and active tenant does the principal contain?
3. Which scope or role opens this operation?
4. Has each object ID from a path, query, header, or body been checked against the tenant and principal’s relationship?
5. Do the action and each returned property need their own permission?
6. If a relationship can change concurrently, are the check and write close enough or guarded by the same condition?
7. Does the response reveal object existence, sensitive data, or internal details beyond the policy?

If the only answer is “the JWT is valid,” the request has only partially established identity; it has not established permission on the operation, object, or tenant.

## 19. Transfer question: what rule is still missing for a valid token?

An employee has a non-expired token, the orders:read scope, and the store-staff role. They call GET /orders/ord-918. The token came from the correct issuer. What else must the API check?

**Answer:** The API must verify that the scope actually permits this operation, then identify the active tenant from a principal the server has verified. It must find ord-918 inside that tenant and check the actor’s relationship or permission for the record. If the object exists but is out of scope, the API chooses 403 or 404 according to its disclosure policy. A valid token verifies the credential and trusted claims; it does not verify ownership or membership for an object ID supplied in the request.

## 20. Sources and scope

The discussion of identity, scopes, token validation, object context, and operation permissions draws on *Designing Web APIs*, Chapter 3, PDF pp. 41–60; its scope-header example on p.49 reflects provider APIs as they existed when the book was published in 2018. It also draws on *The Design of Web APIs, Second Edition*, Chapter 12, PDF pp. 307–339; scope design and granularity choices were checked in §§12.7–12.9, PDF pp. 325–331, including Figures 12.7–12.11 on pp. 326–332. The choice of 401/403/404, 500 errors, and error descriptions was checked in §§12.10.1–12.10.4, PDF pp. 332–335, especially Figures 12.12–12.14. Exercises 12.4–12.5 on pp. 338–339 distinguish client scopes from member/event-level authorization and explain when a denial should be 403 or a concealed resource should be 404. OAuth flows and token lifecycle are covered in the separate note on sessions, tokens, and OAuth; webhook protection has its own note. Sensitive data and operation design, protocol-based exposure, resource limits, and SSRF are developed in the validation and resource-budget note. Replay and conditional updates belong to the idempotency and concurrent-update notes; OpenAPI error schemas have a separate note.

The book pages are paraphrased with Go examples; the code has not been executed.

The official specifications and guidance below were rechecked on 2026-11-27 at the sections cited by this note; this is not a full audit of each document.

- [RFC 6750: OAuth 2.0 Bearer Token Usage](https://www.rfc-editor.org/rfc/rfc6750.html)
- [RFC 9700: OAuth 2.0 Security Best Current Practice](https://www.rfc-editor.org/rfc/rfc9700.html): rechecked on 2026-11-27; updates RFC 6749/6750 and advises against the implicit grant unless its risks are mitigated.
- [OWASP API1:2023 — Broken Object Level Authorization](https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/)
- [RFC 9110: HTTP Semantics — §§11.6.1, 15.5.2, 15.5.4–15.5.5](https://www.rfc-editor.org/rfc/rfc9110.html)
- [RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457.html): `detail` should help the client correct the problem, and error information must be reviewed for disclosure risk.
- [OpenAPI Specification 3.2.1 — Security Requirement Object](https://spec.openapis.org/oas/v3.2.1.html#security-requirement-object): rechecked on 2026-11-27.
- [Go 1.27.4 context package](https://pkg.go.dev/context@go1.27.4): rechecked on 2026-11-27.
- [Go Code Review Comments — Contexts](https://go.dev/wiki/CodeReviewComments#contexts)

- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.544–545 (printed pp.506–507), Exercises 12.3–12.5: a scope does not establish the doctor–patient relationship; scope breadth should fit consumer needs; use `403` or `404` according to whether policy allows revealing that an object exists.
