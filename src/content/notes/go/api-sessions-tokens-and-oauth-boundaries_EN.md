---
title: "Sessions, tokens, OAuth, and caller identity"
category: "Go"
tags: ["golang", "api", "oauth", "oidc", "session", "security"]
description: "Trace a sign-in from the browser through OAuth/OIDC to an API request; distinguish sessions, access tokens, ID tokens, claims, refresh, and actual authorization."
updated: 2026-11-06
translationKey: "go/api-sessions-tokens-and-oauth-boundaries"
---

An employee opens an order-management site, signs in with a company account, and clicks to view `ord-482`. The site calls an API and receives the order. A few minutes later, the employee switches tenants, an access token expires, and an old refresh token appears again after it was already used. Every request still has to answer the same question: **what evidence lets the server know who this request represents, whether the credential is still accepted, and whether this action is allowed?**

The answer is not captured by the word “token.” A browser cookie, an application session, an OAuth access token, an OIDC ID token, and a refresh token have different purposes. We will trace one sign-in, an order-read request, and a token lifecycle, then change one condition to see why these layers must stay distinct.

The note on [authentication, authorization, and tenant isolation](/en/notes/go/api-authentication-authorization-and-tenants/) focuses on the decision for an operation and object after an API has a principal. This note focuses on how an application creates, carries, checks, refreshes, and revokes identity evidence. The two concerns connect, but they do not replace each other.

## 1. Start with one concrete request

Suppose Linh signs in to `store.example`, selects tenant `north`, and opens order `ord-482`. The application uses a company identity provider for sign-in. The `orders.internal` API needs to know who Linh is, which application is calling, whether the token was issued for this API, and whether Linh may read this particular order.

We will use fixed values so the request can be followed:

| Data | Example value | Intended meaning |
| --- | --- | --- |
| User | `user-17` | Subject identified by the identity provider |
| Web application | `store-console` | OAuth client that signs in on the user’s behalf |
| Receiving API | `orders.internal` | Resource server to protect |
| Selected tenant | `north` | Application context; membership must still be checked |
| Granted permission | `orders:read` | Scope that permits a class of order-read operation |
| Requested order | `ord-482` | Object named by the request; ownership is not yet proven |

The flow is safe only when each value comes from a trustworthy source and is used for the right purpose. For example, `tenant=north` sent by the browser is a request to select a tenant, not evidence that the user belongs to it. That remains true whether the system uses cookies, JWTs, or OAuth.

## 2. A session keeps sign-in state; a token carries a credential

A **session** is an authenticated relationship that an application can use across multiple requests. A common design has the server generate a random session ID, store session state on the server, and return the ID to the browser in a cookie. Later requests carry the cookie so the server can look up the session again.

A **token** is a credential or a container for claims issued by an issuer. An opaque token has meaning only when looked up or checked with its issuer; a self-contained token such as a JWT can carry claims. OAuth defines roles and a protocol for granting access; it does not require every access token to be a JWT.

These words describe different aspects. A session describes an application’s sign-in state; a token describes a credential or its representation. A session cookie is also a bearer credential: anyone who obtains its value can try to use it. Conversely, a token can be stored server-side and used as a session handle. So do not choose an architecture by asking only “sessions or tokens?” Ask where state lives, who sends the credential, which API accepts it, and how it can be revoked.

## 3. Session cookies and bearer tokens travel differently

A browser attaches cookies that match the domain, path, SameSite attribute, and its own policies. This is convenient for a website: JavaScript does not need to add a session ID to every request. But because the browser sends cookies automatically, another site may be able to cause the browser to make a request to the application; that is part of the CSRF problem.

A bearer access token is usually sent explicitly in an `Authorization: Bearer ...` header. “Bearer” means the server accepts a credential because the request presents a valid token; whoever possesses the token can use it within the token’s grants. A browser does not attach an Authorization token to every site request the way it does a cookie, but the application still needs to protect token storage and defend against XSS or token theft.

| Question | Common browser session cookie | Common bearer access token |
| --- | --- | --- |
| Who attaches the credential? | The browser sends the cookie according to cookie rules | The client usually adds an Authorization header |
| Where does state live? | Often in a server-side session record; signed-cookie variants also exist | May be checked through introspection/a store or verified as a self-contained token |
| How can one session be revoked? | The server can delete or revoke its session record | Depends on the issuer, resource server, and token type; an offline JWT may remain accepted until `exp` |
| Distinctive risk | Automatic cookie sending creates a CSRF surface; session fixation must be addressed | Anyone who gets the bearer token can use it; protect storage, logs, and URLs |

These are common designs, not mandatory definitions for every system. A browser frontend can use a backend-for-frontend (BFF): the browser holds a session cookie while the BFF keeps access and refresh tokens server-side. This reduces the need to expose OAuth credentials to JavaScript, but adds a component that must be operated and checked.

## 4. A session has a lifecycle and its ID must change at sensitive boundaries

When a user signs in, the server should not keep a session ID that the user might already know and merely attach a new identity to it. If an attacker can make the victim use a known ID, the victim’s sign-in can turn that ID into an authenticated session. This is **session fixation**. A defense is to issue a new ID after sign-in and after important privilege changes.

A session record might contain a subject, creation time, last activity, expiry, device, or authentication level. Store only fields the application actually needs. An idle timeout and an absolute lifetime answer different questions: “How long can an unused session stay alive?” and “How long can the session live even if it is active?” A sensitive action may require signing in again or stronger authentication.

A cookie can set `Secure`, `HttpOnly`, and `SameSite`; the `__Host-` prefix additionally requires Secure, `Path=/`, and no `Domain` attribute. These attributes reduce some theft or forgery paths, but do not replace XSS, CSRF, expiry, session rotation, or authorization controls. `HttpOnly` prevents JavaScript from reading a cookie through the DOM; XSS code can still make requests from the signed-in browser. `SameSite` is one layer of CSRF defense; it does not by itself prove that every state-changing request was intended by the user.

The appropriate configuration depends on redirects, domains, and which operations need cross-site behavior. For example, `SameSite=Lax` and `Strict` do not behave identically; modern browsers require `Secure` with `SameSite=None`. If a flow needs cross-site cookies, design a CSRF token or an equivalent request-binding mechanism instead of merely widening cookie access. The [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) explains these attributes and limitations in detail.

## 5. OAuth answers an access-grant question; OIDC adds sign-in

**OAuth 2.0** is an authorization framework: a client requests access to a resource from a resource owner, often a user, through an authorization server. After a grant, the client uses an access token to call a resource server. OAuth itself is not a protocol for authenticating a user to an application.

The difference matters when a third-party application wants to call an API for a user. If the application receives the user's primary account password, it may need to retain a reusable credential to make later calls; its access can then approach the full account, and revoking only that application becomes difficult. If it needs to make calls later, it must keep or ask again for a usable password; a one-way hash cannot replace the credential it must send to the provider. HTTP Basic combines a user ID and password, then encodes them with Base64. Base64 changes the representation; it does not encrypt the secret. RFC 7617 requires a secure channel such as TLS to avoid sending the credential in cleartext over the network. TLS protects the connection, but it does not turn the primary password into a permission that can be limited per application.

OAuth changes the credential the application receives: the user authenticates directly with the authorization server, reviews the requested permissions, and grants access to the client. The access token represents that grant and can be limited by scope; the authorization server or provider may also let the user revoke an individual grant without changing the account password. The book illustrates this with a TripAdvisor-to-Facebook connection: the user consents on Facebook, TripAdvisor receives a token instead of the password, and the user can remove the grant in the provider's settings. This is the book's 2018 example, not a description of a provider's current interface. A token remains a credential to protect; a narrower grant does not perform per-object authorization by itself.

**OpenID Connect (OIDC)** adds an identity layer on OAuth. A client requests the `openid` scope; the OpenID Provider issues an ID token with claims that let the client establish the authentication result according to OIDC.

Two tokens are easy to confuse:

| Credential | Issuer / intended recipient | Purpose |
| --- | --- | --- |
| ID token | OpenID Provider → OIDC client | Tells the client the authentication result and identity claims validated under OIDC |
| Access token | Authorization server → client, presented to resource server | Requests API/resource access within the granted scope |
| Refresh token | Authorization server → client | Requests a new access token; normally sent only to the authorization server’s token endpoint |
| Application session cookie | Application → browser → same application | Maintains the application’s local sign-in session |

An application should not take an ID token and send it to an API as an access token just because both might be JWTs. They have different audiences and purposes. Likewise, an identity provider’s ID token does not prove that the application granted access to `orders.internal`.

## 6. OAuth/OIDC actors have separate responsibilities

Tie each name to a concrete action:

- **Resource owner:** a person or system with authority to grant access to a resource.
- **Client:** an application acting for a resource owner or using its own grant. `store-console` is the client in our example.
- **Authorization server:** authenticates the user, obtains a consent or policy decision, and issues tokens under the grant.
- **OpenID Provider:** an authorization server that provides identity functions under OIDC.
- **Resource server:** the API that receives an access token and serves a resource; `orders.internal` is an example.
- **Redirect URI:** the registered callback where the authorization server sends a result to the client.

A **confidential** client can keep a secret in a protected server environment; a **public** client such as a SPA or mobile app cannot safely keep a fixed secret inside a binary or browser. A client ID identifies the application but is not a secret. If a public client is forced to embed a client secret, users can extract it.

For service-to-service access without a signed-in user, OAuth client credentials may fit. But that represents a workload/client identity; do not pretend there is an end user. The note on [authentication, authorization, and tenant isolation](/en/notes/go/api-authentication-authorization-and-tenants/) explains how to distinguish a client, end user, and request principal.

## 7. Authorization Code and PKCE: follow a safer redirect flow

A web app needs to sign in a user through a provider. A modern flow commonly uses Authorization Code with PKCE. Each step addresses a specific risk:

1. The application creates a random `state` bound to the pending browser sign-in; it creates a random PKCE `code_verifier` and derives a `code_challenge` from it.
2. The browser is redirected to the HTTPS authorization endpoint with `client_id`, the registered redirect URI, `response_type=code`, the scope including `openid` when OIDC is needed, `state`, `code_challenge`, and its method. PKCE is required for public clients under RFC 9700; that RFC recommends it for confidential clients.
3. The provider authenticates the user, displays consent if needed, and redirects to the registered callback with an authorization code and `state`.
4. The client verifies that the state matches the pending transaction, then sends the code and `code_verifier` to the token endpoint over a back-channel HTTPS request.
5. The authorization server checks that the code is unexpired and unused, that it matches the client/redirect, and that the verifier matches the challenge; only then does it issue an access token, possibly a refresh token and an ID token as well.
6. The client validates the ID token if using OIDC, creates a suitable local session, and calls the API with the access token intended for that resource.

`state` must be random, single-use, short-lived, and securely bound to the browser transaction; it helps the client detect a callback that did not originate from the flow it just initiated. PKCE binds code redemption to the client that initiated the transaction, so an interceptor who captures the authorization code cannot redeem it without the verifier. In OIDC, `nonce` is a separate value used to bind the ID token to the sign-in request when used as defined by OIDC. Do not collapse these three values into one generic “security code.”

An authorization code is short-lived and single-use. The redirect URI must match the registered value exactly under the provider’s rules; a broad wildcard can let an attacker redirect the code elsewhere. Minimize how long a code stays in the front channel, avoid recording callback URLs in logs or analytics, and do not forward codes/access tokens through uncontrolled redirects.

## 8. OAuth consent does not create unlimited permission

A user may consent to `store-console` reading basic information and orders, but not to issuing refunds. The authorization server grants a token according to the approved permission set; the application and API must restrict operations to that grant.

A scope is a named permission whose meaning is defined by the system. For example, `orders:read` may enable a read operation, and `orders:cancel` may enable cancellation. Scopes help narrow what a client is granted, but do not replace checks on a specific record, tenant, relationship, or business state. A user with `orders:read` still has not proved membership in tenant `north` or permission to view `ord-482`.

Overly broad scopes increase the damage possible if a token is stolen. Splitting permissions too finely can make consent, configuration, and operations hard to understand. Design grants around behavior and data sensitivity, then check that the implementation actually applies them. W077 explains how scopes connect to authorization on an operation and object.

The consent page is part of the security boundary: users need to recognize which application is requesting access, what data or actions it will receive, and how to revoke that access later. An application’s name and identity must not lead users to mistake a third-party client for the provider’s own product; the book mentions a 2017 app impersonating “Google Docs” to illustrate this risk. Notifying users when a new grant is issued helps them notice an unexpected connection. A click on “Allow” still does not prove that a third-party application is trustworthy. The book’s Facebook section recounts the platform’s scrutiny during 2016–2018: even when users granted permissions, the platform still had to monitor applications and could disable or limit those that violated policy. The examples and interfaces in the book reflect its 2018 context.

The authorization endpoint also needs clickjacking protection. The book recommends `X-Frame-Options` to stop an unfamiliar page from embedding the authorization screen in an iframe; [RFC 9700 §4.16](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.16) now requires Content Security Policy on the authorization endpoint and related sign-in pages to block unauthorized origins. CSP’s `frame-ancestors` directive controls which pages may embed a resource. This is provider-side configuration; a client cannot fix it by adding a header to its request.

## 9. A claim is trustworthy only in a validated issuer and context

A **claim** is an assertion about a subject or token, such as who issued it (`iss`), which subject it names (`sub`), who the token is for (`aud`), its scopes, when it was issued (`iat`), and when it expires (`exp`). A claim does not prove by itself who verified it or whether it was issued for the current API; that comes from validating the credential under the right issuer and token type.

In OIDC, the issuer and subject pair is a more stable basis for identity than a displayed email address. An email can change, may be unverified, or may be reassigned by a provider. `sub` generally has meaning inside an issuer’s namespace; do not merge two users from different issuers just because their email strings match.

A `tenant=north` claim is usable only if the issuer is authorized to attest that membership, the claim was issued for the right audience, and the application treats that issuer as authoritative. If the tenant is selected within the application, the server must verify permission for the selection before building a principal with that tenant.

## 10. Decoding a JWT does not validate it

For the common signed JWT form, JWS, the header and payload are represented with Base64URL, so being able to read them does not mean they have been verified. An attacker can create a JWT whose payload says `sub=user-17`, `scope=admin`, and an `exp` in the future. Only after the server verifies the signature with a trusted key and checks the conditions for this API can the allowed claims become trusted input.

For a JWT access token, a validator needs trusted issuer/key configuration, an allowlist of accepted algorithms, signature verification, issuer, audience, lifetime, and the required claims in the selected token profile. Under the RFC 9068 profile, the token must be signed, `typ` declares `at+jwt`, and the profile specifies claims such as `iss`, `exp`, `aud`, `sub`, `client_id`, `iat`, and `jti`. It must distinguish token types; an ID token has a client audience, while an access token is meant for the resource server. Do not let an untrusted header choose an algorithm and then trust any configuration the token suggests.

Not every access token is a JWT. An opaque token can be checked through **introspection** at the authorization server, which returns an active status and permitted metadata. This supports centralized state but adds a network dependency and latency; caching reduces load but can delay the effect of revocation. JWTs allow local resource-server verification but are usually harder to revoke immediately unless the API checks central state or uses a denylist.

Either way, validate the token at the resource-server boundary before creating a principal. The [authentication and authorization note](/en/notes/go/api-authentication-authorization-and-tenants/) covers the detailed API boundary and errors; this note focuses on the issuer lifecycle and token distinctions.

## 11. Access, ID, and refresh tokens have different audiences

Suppose a provider signs a JWT. The three tokens may share a format but are not the same kind of credential:

| Token | Example audience | Where it is used | Important check on receipt |
| --- | --- | --- | --- |
| ID token | `store-console` | OIDC client completes sign-in | Verify issuer, signature, client audience, lifetime, and nonce when present |
| Access token | `orders.internal` | Resource server API | Verify this API is the intended audience, plus scope/claims and lifetime under the issuer’s policy |
| Refresh token | Authorization server/token endpoint | Client exchanges it for a new access token | Protect it and send it only to the correct token endpoint; never give it to a resource server |

If an API accepts an ID token merely because the provider’s signature is valid, it may accept a credential issued to a different client or for a different purpose. If a client treats an access token as proof of login without checking OIDC semantics, it can confuse API permission with user identity. Every token receiver needs to know which token type it accepts.

## 12. Expiration limits acceptance; it does not erase every state

An access token commonly has an `exp`. After that time, the resource server rejects the token under its policy. `exp` limits when that token can be accepted; it does not automatically delete the browser session, revoke the authorization grant, end the identity provider’s session, or revoke the refresh token.

Distinguish at least four clocks:

1. The access-token lifetime at the resource server.
2. The refresh-token or authorization-grant lifetime at the authorization server.
3. The application/browser’s local session lifetime.
4. The identity provider’s sign-in session lifetime.

A user clicking “log out” in one application may end only the local session. If the product also needs to sign out from the provider or revoke a grant, it must invoke the right mechanism and handle its result; do not infer that every system logged out because one cookie was removed.

With JWTs, a validator compares time under an appropriate clock policy; clock skew can make a token appear not yet valid or expired. Allow only small, justified, consistent clock skew. Do not stretch token lifetimes indefinitely to hide a refresh problem.

## 13. A refresh token is a credential more powerful than one API call

When an access token expires, a client should not have to ask the user to enter a password every few minutes. A refresh token lets the client request a new access token within the grant’s limits. Because it can obtain another credential, a refresh token often has a longer lifetime and must be protected more carefully than a short-lived access token.

A refresh token is sent only to the authorization server over TLS at the token endpoint. A resource server does not need it to read an order. If an access token is stolen, the holder is generally constrained by its audience, scope, and expiry; if a refresh token is stolen, an attacker may request new tokens repeatedly until detection or revocation.

The client must coordinate refresh. If two requests both see an expired access token and concurrently use a one-time refresh token, the first may rotate it while the second presents a stale token and is treated as a replay. A per-session mutex/singleflight or refresh queue can make concurrent requests wait for the same result instead of racing with the credential.

## 14. Rotation helps detect a reused refresh token

With refresh-token rotation, the client exchanges `R1` for a new access token and `R2`; the authorization server marks `R1` as used. Next time, the client must use `R2`. If an attacker copied `R1` and presents it after rotation, the server sees an old refresh token reused. Because the server cannot know for certain which party is legitimate, the provider may invalidate active tokens within the same grant or require the user to sign in again.

Rotation helps detect some replay situations; it does not make a credential impossible to steal or guarantee that an attacker is always stopped before using it. Some providers support binding a token to a client/key (*sender-constrained token*) instead of relying only on rotation. RFC 9700 requires a public client to have a replay-detection mechanism for refresh tokens, such as sender-constraining or rotation; the exact implementation still depends on the provider.

| Event | Prior state | Change | Result to handle |
| --- | --- | --- | --- |
| First exchange | `R1` is active | Provider issues a new access token and `R2`, and marks `R1` used | Client durably replaces `R1` with `R2` |
| `R1` is reused | `R1` is used; `R2` is active | Provider detects replay under its token-family/grant policy | It may revoke the family, record a security event, and require sign-in again |
| Exchange response is lost | Client does not know whether the provider rotated | A retry may send `R1` after it was consumed | Do not blindly retry; follow the provider’s recovery contract or authenticate again |

The client must persist a rotated token securely and in a sensible order. If rotation succeeds but the client crashes before storing `R2`, the session may need to sign in again. If it stores `R2` before confirming a successful response, it may keep a credential that is not valid. This is distributed state between the client and authorization server, not just a variable assignment.

## 15. Revoking a token, grant, and session are different operations

**Revocation** sends a request to the authorization server to invalidate a token/credential under the provider’s mechanism. RFC 7009 defines an OAuth token revocation endpoint. The server commonly returns success even when the submitted token is unknown or already revoked, so it does not disclose token state.

However, a resource server that verifies JWTs offline may keep accepting an old token until expiry if it has not received revocation state. An API using introspection or a denylist may see the change sooner, but has to manage consistency and cache behavior. Revoking a refresh token does not necessarily remove the application’s session cookie; deleting the local cookie does not prove that the authorization server revoked the grant.

A logout operation should state which layer it ends:

- Delete/revoke the application’s local session and remove the browser cookie.
- Revoke the refresh token or authorization grant at the provider when required.
- Handle still-valid access tokens according to risk, token lifetime, and whether resource servers can check state.
- If users must sign out of the identity provider, use its supported logout flow; this is separate behavior and may affect other applications using the same provider.

A connection-management page can list each application, its identity, the permissions granted, and when the grant was made, then let the user revoke an individual grant. This is the idea in the book’s Twitter screenshot; provider names, permissions, and interfaces have since changed. An API may also offer a revocation operation for a client to call when the user disconnects it. [RFC 7009](https://www.rfc-editor.org/rfc/rfc7009.html) defines the revocation request and returns `200` even when the submitted token is invalid; the revoked state may take time to reach other servers. A UI should therefore not promise that every issued access token will be rejected immediately by every resource server.

A “sign out of all devices” interface usually needs a list of sessions/authorizations and a revoke operation for each one. Ending the local session, removing an OAuth grant, and ending the identity provider’s session remain separate operations.

## 16. Where to store a credential depends on the client, not the token’s name

A token in a URL can leak through browser history, referrers, access logs, proxy logs, and analytics. Do not put bearer tokens in query strings. Do not log access/refresh tokens, session cookies, or authorization codes; if correlation is needed, log a separately designed non-secret identifier.

In a browser, `localStorage` and `sessionStorage` are accessible to same-origin JavaScript; an XSS flaw can read tokens stored there. An `HttpOnly` cookie reduces script extraction of the cookie, but does not stop XSS from making requests with the existing session. A BFF keeps OAuth tokens on the server and gives the browser a session cookie; this changes the risk and adds a service, but does not remove the need for CSRF/XSS defenses.

A mobile app or CLI public client should use authorization code with PKCE, secure OS storage if it keeps a refresh token, and no extractable client secret. A confidential service stores credentials in a secret manager or equivalent, restricts who can read them, and has a rotation procedure. HTTPS protects credentials in transit; it does not fix weak storage or leaked logs.

## 17. Do not invent a protocol or a “simple JWT”

A custom `/login` endpoint that returns JWTs and uses home-grown refresh rules can look concise in a demo. But it also has to solve cryptography, key rotation, replay, audience, client types, redirects, consent, revocation, password reset, recovery, session federation, clocks, abuse, monitoring, and interoperability. A mistake in token semantics can be difficult to change after many clients depend on it.

Use maintained libraries and providers that implement suitable standards; do not invent an algorithm, claim format, or redirect flow. Verify that the library currently supports PKCE/OIDC, checks issuer/audience/nonce under the right profile, handles key caching and rotation correctly, and has a security-update process. A managed identity provider does not make the integration secure by itself: redirect URIs, scopes, token recipients, storage, and authorization remain application responsibilities.

Implicit grant and Resource Owner Password Credentials (ROPC) are historical flows and should not be chosen for new applications. RFC 9700 says not to use ROPC and updates OAuth security guidance. Choose Authorization Code with PKCE for interactive clients as supported by the provider; choose client credentials for appropriate workloads; do not use an old flow just because a book example once presented it as a normal option.

## 18. Processing boundaries in a Go backend

A Go backend can separate protocol adapters from business logic:

1. Middleware/session adapter reads a cookie or bearer credential according to the endpoint.
2. The adapter validates the session/token using configured issuer and audience rules.
3. From validated claims, the adapter creates plain request-scoped principal data.
4. The handler passes the principal and request parameters to the use case.
5. The use case checks operation permission, tenant, object, data, and state before a side effect.
6. The HTTP adapter maps the result to a status/body; logs contain no secrets.

```go
type Principal struct {
    SubjectID string
    ClientID  string
    TenantID  string
    Scopes    []string
}
```

`Principal` contains verified data; it has no method that calls an issuer or grants permissions by itself. Token validation/session storage belong to their adapters or services; business authorization belongs to the use case. Middleware should not decode a JWT and immediately build a principal, and an entity/DTO should not call an authorization service. When a use case needs to call a database or another service, pass `context.Context` explicitly as the first parameter; do not store it in a service struct or use it to hide optional parameters. The note on [authentication, authorization, and tenant isolation](/en/notes/go/api-authentication-authorization-and-tenants/) covers object-level policy; the [API error-contract note](/en/notes/go/api-errors-and-problem-details/) covers errors and HTTP responses.

The HTTP boundary must also distinguish an invalid credential from an authenticated principal that lacks permission. RFC 9110 requires a `401 Unauthorized` response to include a `WWW-Authenticate` challenge; RFC 6750 defines bearer errors such as `invalid_token` and `insufficient_scope`. Detailed status mapping, including when to use `403` or conceal an object with `404`, belongs to the two linked notes rather than this OAuth token-lifecycle note.

Credential type must be explicit per endpoint. A browser route may accept an application session cookie; a service API may accept an access token for `orders.internal`. If one endpoint accepts both, specify how it chooses the principal, how the cookie path is protected against CSRF, and which audience/client policy applies. “Valid token” is too vague to be a middleware contract.

## 19. Trace one request from sign-in to API

Suppose Linh opens the site at 10:00 UTC. The app uses OIDC Authorization Code with PKCE. This hypothetical trace shows which actor holds which state:

| Time | Actor | State/action | Result |
| --- | --- | --- | --- |
| 10:00:00 | `store-console` | Creates `state=S9`, `nonce=N4`, verifier `V7`, and a challenge derived from `V7`; stores the pending transaction in temporary sign-in state | Browser is redirected to the provider |
| 10:00:03 | Identity provider | Authenticates Linh and returns code `C2`, `state=S9` to the registered redirect URI | Browser returns to the callback |
| 10:00:04 | `store-console` | Compares `S9` with the pending transaction; exchanges `C2` + `V7` at the token endpoint | Provider checks code, challenge, and client, then issues tokens |
| 10:00:05 | OIDC client | Validates the ID token: issuer, signature, `aud=store-console`, `exp`, and `nonce=N4` | Client knows OIDC subject `user-17` |
| 10:00:06 | Application | Creates a new session ID associated with Linh and an expiry; sets a protected cookie | Browser receives a new session cookie |
| 10:02:10 | Browser → API/BFF | Request opens `ord-482`, carrying a session cookie or an access token for the right API | API validates the credential and builds a principal |
| 10:02:11 | Use case | Checks `orders:read`, tenant membership, and permission to read `ord-482` | Returns the order only if every relevant policy allows it |

**Assumptions:** the provider is a trusted issuer, TLS and callback are configured correctly, requested scopes were granted, clocks differ only slightly, and the application checks tenant membership against an authoritative source. The token values are illustrative, not real provider-issued data; this trace is reasoned from the protocol and was not run against a provider.

If the API receives an access token directly, its audience must be `orders.internal`; an ID token whose audience is `store-console` does not replace it. If a BFF receives a session cookie, it looks up the session and then uses the access token server-side. Both paths can deliver the same product outcome but use different credentials on each hop.

## 20. Change the condition: a refresh token is reused

At 10:30 the access token expires. The client sends refresh token `R1`; the provider returns a new access token and `R2`, and marks `R1` consumed. At 10:31, an attacker uses a copy of `R1` taken from the device. The provider detects replay within the token family.

The safe result is not for the client to keep trying `R1` until it works. The provider may revoke active refresh tokens in that grant. The application receives a refresh failure, clears its local session/token according to policy, requires the user to authenticate again, and records a security event without the token. If the client has several concurrent requests refreshing, it should coalesce them to avoid creating a false replay. If the response to a valid refresh was lost over the network, the client cannot know whether the provider rotated successfully; it must follow the provider’s recovery contract and cannot assume retry is safe.

**Example output:** an old access token may remain acceptable until `exp` if the API only checks a JWT offline and has no denylist/introspection. Therefore detecting refresh-token replay and blocking every access token already issued are different guarantees. Choose a shorter access-token lifetime, introspection with a short cache, or another revocation mechanism according to data sensitivity; each option has its own latency, dependency, and revocation cost.

## 21. Self-check: what has a decodable JWT proved?

A request presents a JWT whose payload can be read:

```json
{
  "iss": "https://id.example",
  "sub": "user-17",
  "aud": "store-console",
  "scope": "orders:read",
  "exp": 1793527500
}
```

Should `orders.internal` return `ord-482` immediately?

**No.** Decoding shows only that some bytes represent those claims; it has not proved a valid signature, a trusted issuer, an unexpired token under the clock policy, or a token intended for this API. The `aud` here is `store-console`, so it appears to be a client credential rather than an access token for `orders.internal`. `scope` also only constrains an operation; it does not prove that Linh belongs to the order’s tenant or may read the object.

The API must receive the right kind of access token and verify signature, issuer, audience, and lifetime under configuration before building a principal. Then the use case checks scope, tenant, relationship to the object, and state. If the request uses a session cookie, the server looks up an authenticated session and still performs the same authorization. Each layer contributes evidence; none replaces the next.

## 22. A model to reuse when designing a flow

For an authenticated request, answer these questions in order:

1. Which client sends the request, and does its credential travel in a cookie, bearer header, or another protocol?
2. Is the credential a session handle, access token, ID token, or refresh token? Who issued it and to whom is it sent?
3. How does the server validate it against state/issuer/key/audience/lifetime and which profile?
4. Which claims have meaning in this context; which are only display data or supplied by the client?
5. How do the session, access token, refresh token, grant, and identity-provider session expire or get revoked independently?
6. After building a principal, how does the use case check permission, tenant, object, and business state?
7. If a token is stolen, a refresh response is lost, or logout is partial, what does the system know and which requests might still be accepted?

OAuth/OIDC standardize exchanges among clients, providers, and APIs; they do not replace an application’s design decisions. A session cookie helps a browser stay signed in; it does not prove permission on every object. A JWT can carry verifiable claims; it does not say by itself which audience should trust those claims. Keeping these boundaries clear lets a backend explain why it accepted a request and how it withdraws access when conditions change.

## Sources and reading scope

OAuth lifecycle material is drawn from *Designing Web APIs* (first edition, 2018), Chapter 3, PDF pp.42–55 on delegated authorization, scopes, expiry, refresh, grant listings, revocation, and security practices, and *The Design of Web APIs, Second Edition*, Chapter 3, PDF pp.42–55 on OAuth, token generation, scopes, validation, expiry, refresh, revocation, and security practices. Session/cookie guidance is supplemented by OWASP session guidance; flows and validation are cross-checked against RFC 6749, RFC 6750, RFC 7009, RFC 7636, RFC 7662, RFC 9068, RFC 9700, and OpenID Connect Core. The recommendation to prevent authorization-page embedding is also checked against [CSP Level 3](https://www.w3.org/TR/CSP/#frame-ancestors). These are targeted checks for the topics named here, not a full audit of every standard or library.

- [RFC 6749 — OAuth 2.0 Authorization Framework](https://www.rfc-editor.org/rfc/rfc6749.html)
- [RFC 7617 — The “Basic” HTTP Authentication Scheme](https://www.rfc-editor.org/rfc/rfc7617.html)
- [RFC 6750 — OAuth 2.0 Bearer Token Usage](https://www.rfc-editor.org/rfc/rfc6750.html)
- [RFC 7009 — OAuth 2.0 Token Revocation](https://www.rfc-editor.org/rfc/rfc7009.html)
- [RFC 7636 — Proof Key for Code Exchange (PKCE)](https://www.rfc-editor.org/rfc/rfc7636.html)
- [RFC 7662 — OAuth 2.0 Token Introspection](https://www.rfc-editor.org/rfc/rfc7662.html)
- [RFC 9068 — JWT Profile for OAuth 2.0 Access Tokens](https://www.rfc-editor.org/rfc/rfc9068.html)
- [RFC 9700 — Best Current Practice for OAuth 2.0 Security](https://www.rfc-editor.org/rfc/rfc9700.html)
- [OpenID Connect Core 1.0](https://openid.net/specs/openid-connect-core-1_0.html)
- [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- [OWASP API2:2023 — Broken Authentication](https://owasp.org/API-Security/editions/2023/en/0xa2-broken-authentication/)
- [Go Code Review Comments — Contexts](https://go.dev/wiki/CodeReviewComments#contexts)
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html)
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html)

Token issuance and browser-session mechanics are separated here from per-object authorization in W077. Webhook signature/replay verification remains W089. Do not infer that reading this article alone configures a secure provider or validates a particular Go library.
