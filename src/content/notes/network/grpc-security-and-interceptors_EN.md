---
title: "TLS, Service Identity, and Interceptors in gRPC"
category: "Network"
tags: ["grpc", "tls", "mtls", "authentication", "authorization", "interceptor", "security"]
description: "Trace two-way certificate verification, distinguish identity from access rights, and order interceptors without trusting arbitrary metadata."
updated: 2026-11-28
translationKey: "network/grpc-security-and-interceptors"
sources:
  - title: "gRPC Microservices in Go, Chapter 6, physical PDF pp.112–119"
    url: "https://www.manning.com/books/grpc-microservices-in-go"
  - title: "gRPC Authentication"
    url: "https://grpc.io/docs/guides/auth/"
  - title: "gRPC Interceptors"
    url: "https://grpc.io/docs/guides/interceptors/"
  - title: "gRPC-Go API"
    url: "https://pkg.go.dev/google.golang.org/grpc"
  - title: "gRPC-Go credentials package"
    url: "https://pkg.go.dev/google.golang.org/grpc/credentials"
  - title: "gRPC-Go peer package"
    url: "https://pkg.go.dev/google.golang.org/grpc/peer"
  - title: "gRPC-Go API: NewClient"
    url: "https://pkg.go.dev/google.golang.org/grpc#NewClient"
  - title: "Go crypto/tls"
    url: "https://pkg.go.dev/crypto/tls"
  - title: "Go crypto/x509"
    url: "https://pkg.go.dev/crypto/x509"
  - title: "Go io/ioutil"
    url: "https://pkg.go.dev/io/ioutil"
  - title: "Go os.ReadFile"
    url: "https://pkg.go.dev/os#ReadFile"
  - title: "OpenSSL req"
    url: "https://docs.openssl.org/master/man1/openssl-req/"
  - title: "OpenSSL x509"
    url: "https://docs.openssl.org/master/man1/openssl-x509/"
  - title: "gRPC-Go HTTP/2 binding"
    url: "https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md"
  - title: "gRPC Metadata"
    url: "https://grpc.io/docs/guides/metadata/"
---

Order should let a signed-in user see only their own orders. A request travels over a gRPC connection that may be encrypted, the server may authenticate the client, and an interceptor may read metadata. None of those facts alone proves that the caller may see a particular order.

We follow the boundaries in order: TLS verifies the other endpoint and protects data in transit; authentication establishes identity; authorization checks access to a method and resource; interceptors place shared steps around an RPC. The previous note explains [gRPC targets and connections](/en/notes/network/grpc-channels-resolution-and-load-balancing/); this one focuses on TLS, certificates, metadata, and access control.

## TLS protects a connection; it does not grant business access

With one-way TLS, the client verifies the server certificate and both sides encrypt data on the connection. The server does not have to verify a client certificate; the application may authenticate a user with a bearer token at the RPC layer.

With mutual TLS (mTLS), the client also sends a certificate and the server verifies it against configured trust roots. After mTLS succeeds, the server has evidence that the peer holds the private key corresponding to a certificate issued by a trusted CA. The certificate does not say which methods the client may call or which tenant's orders it may read.

~~~text
One-way TLS
client ── verifies server certificate ──► server
client ◄════ encrypted data both ways ═══► server

mTLS
client ◄── both sides present and verify certificates ──► server
client ◄════ encrypted data both ways ═════════════════► server
           server has a verified peer identity
~~~

TLS applies to a connection; one HTTP/2 connection can carry many RPCs. If TLS terminates at a proxy and the proxy calls the service over an unencrypted connection, the segment after the proxy is not protected by the first segment's TLS. Map each hop and choose authentication/encryption for each. An internal DNS name such as `payment.internal` does not replace those controls.

## The handshake establishes keys and identity before the handler

When a client opens a TLS connection, it begins a handshake and indicates the server name it wants, usually through SNI. The server selects a suitable certificate. The client checks whether the certificate chain reaches a trusted root CA, whether the certificate is valid in time and for its purpose, and whether the destination name matches a SAN in the certificate. Only after the handshake succeeds does HTTP/2/gRPC exchange RPCs over the secured connection.

~~~text
Client                         Server
  |--- ClientHello, SNI=order.internal --->|
  |<-- ServerHello + certificate chain -----|
  |    verify chain, validity, SAN           |
  |--- finish handshake ------------------->|
  |<========== HTTP/2 and gRPC =============>|
~~~

With mTLS, the server asks the client for a certificate and checks its chain against trusted client CA roots, validity, and verification conditions. The identity verified by the TLS runtime can then be used in authentication/authorization. An expired certificate, untrusted CA, mismatching SAN, or failed TLS/ALPN negotiation means the RPC does not reach the handler.

TLS secures the transport; it does not create a transaction, fix a bad request, or prove that a caller has access to an object. A valid certificate also does not stop a trusted client from sending bad data or too many requests.

## SAN connects certificate identity to the target hostname

A certificate can contain Subject Alternative Name (SAN) entries for DNS names or IP addresses. A client calling `order.internal` needs a matching DNS SAN; if it calls by IP, the certificate needs the corresponding IP SAN. A Common Name should not replace SAN in modern hostname verification.

The hostname must match the destination the client actually called. An overly broad wildcard can make a certificate valid for unintended hostnames; a wildcard does not replace namespace design. Overriding the server name in a test can be useful, but production needs the right authority/SNI/hostname for the service being authenticated.

Go `crypto/tls` uses `ServerName` to verify the hostname and send SNI. In gRPC-Go, authority is generally derived from the target; override it only for a clear deployment reason while preserving name verification. `InsecureSkipVerify` skips default chain and hostname checks; without fully replacing verification, the client may accept an impersonated server. Do not use `InsecureSkipVerify: true` to “fix” a certificate error.

## CAs and trust roots answer “whose signature do we trust?”

A CA signs certificates; a trust root is a CA certificate configured as the starting point for verification. A server may send its leaf along with intermediate certificates. The client builds a chain from the leaf through intermediates to a trusted root. A missing intermediate, wrong CA bundle, or root not yet deployed can make the handshake fail even when the leaf has the right name.

~~~text
client trust store                           server presents
  trusted root CA  ◄── signs ── intermediate CA ◄── signs ── server leaf
                                                                      │
                                                              SAN=order.internal
~~~

For a public CA, clients usually use the operating system trust store. For an internal CA, distribute the bundle to the right workloads. Rotate a CA with an overlap: deliver the new CA to clients before servers switch leaf certificates; during transition, clients may trust both roots; remove the old root only after workloads update their certificates. Keep private keys in a secret manager or suitable key system, not in a repository or logs.

An internal CA gives an organization control over identities and also responsibility for issuance, rotation, revocation, expiry, and bundle validation. “Self-signed” is not synonymous with safe or unsafe; the key question is whether the verifier deliberately trusts the right root and checks the right identity.

## mTLS authenticates a peer; authorization is separate

A server can require a client certificate through TLS configuration. This example uses a dedicated client CA and requires chain verification:

~~~go
clientRoots := x509.NewCertPool()
if ok := clientRoots.AppendCertsFromPEM(clientCAPEM); !ok {
    return errors.New("client CA bundle is empty or invalid")
}

serverTLS := &tls.Config{
    Certificates: []tls.Certificate{serverCertificate},
    ClientAuth:   tls.RequireAndVerifyClientCert,
    ClientCAs:    clientRoots,
    MinVersion:   tls.VersionTLS12,
}

server := grpc.NewServer(
    grpc.Creds(credentials.NewTLS(serverTLS)),
    grpc.ChainUnaryInterceptor(
        requestIDInterceptor,
        metricsInterceptor,
        authenticationInterceptor,
        authorizationInterceptor,
    ),
)
~~~

`RequireAndVerifyClientCert` requires the client certificate and verifies its chain against the client CA roots. Merely asking for a certificate without checking its chain is not enough to trust identity. The book's `RequireAnyClientCert` example should not be treated as secure mTLS: it asks the client to send a certificate but does not require the server to verify the chain under this policy.

Authentication maps the verified peer to a principal, such as `payments-worker` in production. Authorization uses the principal and request context to decide access. The server needs to check both method and resource: may this service identity call `GetOrder`, and may it read `ord-741` for this tenant? Certificate verification does not answer that.

If a workload uses OAuth/JWT per request, TLS still protects the token in transit. The server must verify signature, issuer, audience, expiry, and scope/claim before using it as identity. Never send a bearer token over an unencrypted channel.

## Certificate issuance must preserve identity and key boundaries

Each workload keeps its own private key and sends a certificate signing request (CSR) containing the public key and requested identity. A CA signs the CSR and returns a leaf certificate; the CA private key does not travel with that certificate, and a CA certificate does not “contain” the server/client certificates. A peer keeps the CA certificate as a trust root for checking leaf signatures. If an intermediate CA is used, the certificate chain must let the verifier connect the leaf to a trusted root.

The server identity must match the address the client actually uses. For example, if the target is `payments.internal`, the server certificate SAN needs that DNS name and the client must verify that name. `0.0.0.0` means listening on every interface; it is not a service identity for clients to verify. A wildcard SAN can be intentional, but a client should not set `ServerName` to a wildcard string.

Treat the book's commands as an illustration, not a script that can run unchanged: the SAN repeats `DNS:*.microservices.dev`; CA creation uses `ca-key.pem`/`ca-cert.pem`, while the client-signing command calls `ca.key`/`ca.crt`; the command writes `client.crt` but the verification step looks for `client-cert.pem`; later snippets also use `server.crt`/`server.key`. Keep one filename manifest consistent through every step. The prose also calls the client certificate “self-signed” even though the next step has a CA sign its CSR; a CA-signed certificate is not self-signed.

OpenSSL's `-nodes` option creates an unencrypted private key. OpenSSL 3 marks that option as deprecated and uses `-noenc` for the same meaning; renaming the option does not protect the key. Do not put a CA private key in a repository or image; keep it in a suitable key-management system and restrict signing access. Only the workload that needs a leaf key should be able to read it. After generating a certificate, inspect its SAN and issuer instead of checking only the Common Name:

~~~sh
openssl x509 -in server-cert.pem -noout -subject -issuer -ext subjectAltName
~~~

## The client uses transport credentials to verify the server and present its certificate

The client has two separate jobs: `RootCAs` verifies the server certificate, while `Certificates` sends the client certificate for the server to verify. The example assumes `serverCAPEM` is a trusted, internally distributed CA bundle. With a public CA, clients usually use the operating system trust store by leaving `RootCAs` nil. `ServerName` must be the concrete service DNS name that matches the SAN. This example uses the current gRPC-Go API. `grpc.NewClient` creates a lazy channel, so the TLS handshake happens when an RPC is actually made, not on the line that creates the client.

~~~go
func newPaymentsClient(serverCAPEM []byte) (*grpc.ClientConn, error) {
    clientCertificate, err := tls.LoadX509KeyPair("client-cert.pem", "client-key.pem")
    if err != nil {
        return nil, fmt.Errorf("load client certificate: %w", err)
    }

    serverRoots := x509.NewCertPool()
    if ok := serverRoots.AppendCertsFromPEM(serverCAPEM); !ok {
        return nil, errors.New("server CA bundle is empty or invalid")
    }

    conn, err := grpc.NewClient(
        "dns:///payments.internal:443",
        grpc.WithTransportCredentials(credentials.NewTLS(&tls.Config{
            MinVersion:   tls.VersionTLS12,
            RootCAs:      serverRoots,
            ServerName:   "payments.internal",
            Certificates: []tls.Certificate{clientCertificate},
        })),
    )
    if err != nil {
        return nil, fmt.Errorf("create gRPC client: %w", err)
    }
    return conn, nil
}
~~~

On the server, `ClientCAs` is the set of CAs used to verify client certificates; `RootCAs` on the client is the set used to verify the server. The field names describe the direction of verification, so do not swap the bundles. The book sets `ServerName: "*.microservices.dev"`, which makes the client verify a wildcard string instead of a concrete service name. File-reading examples that use `ioutil.ReadFile` can move to `os.ReadFile`; current gRPC-Go documentation recommends `grpc.NewClient` instead of `grpc.Dial`.

TLS is a channel/connection-level credential; a bearer token is usually a per-RPC credential. gRPC-Go provides `credentials.PerRPCCredentials` to supply metadata such as `authorization` for a call and to declare whether the credential requires secure transport. For tokens, require transport security; gRPC recommends the dedicated call-credentials API over attaching tokens with a client interceptor. A server interceptor still has to verify the token before creating a principal. Channel credentials and call credentials can be combined, but a token should not travel over an unencrypted channel.

## Server authentication with TLS differs from mTLS

| Configuration | Client verifies server | Server verifies client certificate | Result |
| --- | --- | --- | --- |
| One-way TLS | Yes | Not necessarily | The client knows it reached the right server; the server may authenticate callers with a token. |
| mTLS with verified chain | Yes | Yes | Both sides verify peer certificates against their respective trust roots. |
| Request a client certificate without verification | The client may verify the server | Not enough | The server should not treat any certificate as verified identity. |
| Skip chain/hostname checks | Not reliably | Depends on server | A middle party may impersonate the server or obtain data/tokens. |

mTLS is useful for workload identity and service-to-service calls when the organization manages its CA and certificate lifecycle. A workload certificate does not replace an end user's token/session identity; the server often combines them under a policy. Combine them in authorization instead of collapsing them into “TLS is enabled, so it is safe.”

## An interceptor wraps behavior shared across methods

Interceptors handle logging, metrics, tracing, token authentication, permission checks, or error normalization across methods. A unary server interceptor receives context, method information, a request, and the next handler; it can reject before the handler or call it and observe the result. It is for shared policy, not a replacement for business logic specific to each kind of order.

~~~text
HTTP/2 + gRPC
  → request ID / tracing
  → metrics / logging
  → authentication: obtain verified principal
  → authorization: check method and resource
  → RPC handler
  ← status and response return through the interceptor
~~~

In gRPC-Go, `grpc.ChainUnaryInterceptor` runs the first interceptor as the outermost wrapper; later ones nest inside it, with the handler at the center. The response/error returns through wrappers in reverse. Order determines what is logged/counts and whether access is checked before business logic.

If metrics are outside authentication, rejected requests can still be counted. If authentication wraps authorization, authorization receives an authenticated principal. A cache before authorization that does not separate principal/tenant can leak data. There is no universal order; define the invariant and inspect both request and response paths.

## Authentication derives identity from a verified source

With mTLS, the handshake creates peer information. A server interceptor can read the peer from context and obtain the certificate verified by TLS; without a TLS peer or if it fails policy, return `UNAUTHENTICATED`. Do not treat a Subject or `x-user-id` sent by the client as verified evidence.

~~~go
func authenticationInterceptor(
    ctx context.Context,
    req any,
    info *grpc.UnaryServerInfo,
    handler grpc.UnaryHandler,
) (any, error) {
    p, ok := peer.FromContext(ctx)
    if !ok || p.AuthInfo == nil {
        return nil, status.Error(codes.Unauthenticated, "authenticated peer required")
    }

    tlsInfo, ok := p.AuthInfo.(credentials.TLSInfo)
    if !ok || len(tlsInfo.State.PeerCertificates) == 0 {
        return nil, status.Error(codes.Unauthenticated, "verified client certificate required")
    }

    principal, err := principalFromVerifiedCertificate(tlsInfo.State.PeerCertificates[0])
    if err != nil {
        return nil, status.Error(codes.Unauthenticated, "client identity is not accepted")
    }
    ctx = contextWithPrincipal(ctx, principal)
    return handler(ctx, req)
}
~~~

This is a flow skeleton, not middleware to use unchanged. `principalFromVerifiedCertificate` must map the certificate under organizational rules, not accept any Subject string. TLS verifies the trust chain; mapping it to application identity is a separate policy. With a token, the interceptor verifies it and creates a principal from trusted claims.

## Metadata is input until it has been authenticated

gRPC metadata travels with headers/trailers. A client can send `authorization`, `x-request-id`, or `x-user-id`; this only proves the caller sent that string. Metadata carries credentials, trace context, and transport information, but a header named `authenticated-user` does not become identity by itself.

The server verifies credentials and then attaches a principal to internal context. If a request passes through a gateway, trust identity metadata only when the service authenticates the gateway, the gateway removes/overwrites matching incoming headers, and policy prevents clients from bypassing the gateway. An internal network does not automatically protect a header from spoofing.

A non-secret trace ID can travel through metadata after length/character limits. A token is sensitive: send it over TLS, avoid logging the full token, choose suitable audience/expiry, and do not forward it to a dependency that does not need it. The gRPC guide suggests an 8 KiB default limit for Request-Headers; this is guidance, not a universal server limit. Proxies and servers may enforce different budgets. Keep tokens and metadata compact, and do not use headers as a large-payload channel.

## Authorization checks methods and object access

After authentication, authorization applies policy to the principal. A broad role such as `orders:read` may be a first step; many systems also compare an order's tenant/owner with the principal. If a handler queries by `orderID`, enforce object access before returning data. Permission to call a method does not imply permission to read every object.

~~~text
principal = payments-worker
method    = OrderService.GetOrder
resource  = order ord-741, tenant=acme
policy    = may this service identity read an order in tenant acme?
decision  = allow or PERMISSION_DENIED
~~~

Use `UNAUTHENTICATED` when identity is missing or cannot be verified. Use `PERMISSION_DENIED` when identity is known but policy rejects the action. A status helps the client classify the result; it should not reveal whether an order exists when the caller cannot view it.

Authorization runs at the server/resource owner; a client-side interceptor is a convenience, not a trust boundary. If there is a proxy, define which policy belongs at the gateway and service, and whether the service checks critical object-level access itself.

## Interceptor order is part of the policy

Suppose an RPC passes through `requestID`, `metrics`, `authentication`, `authorization`, then the handler. The request travels left to right; response/error returns through wrappers. If authentication rejects, outer metrics can still record it; authorization and the handler do not run. If authorization rejects, a principal exists but the handler has not run.

Putting `authorization` before `authentication` leaves the permission check without a trusted principal unless it authenticates itself. A cache before authorization can return data for the wrong tenant. An outer error-mapping layer can normalize a response but must preserve gRPC status and not conceal security failures. Choose order from observable requirements, not middleware names.

Unary and streaming RPCs use different interceptor types in Go. A stream interceptor can wrap `ServerStream` to read context/metadata, but messages arrive over time; authorization usually needs a decision before opening a stream and may need checks per message/resource. Unary middleware does not automatically cover streaming.

## Trace: an authenticated caller cannot read the order

Suppose user `u-17` has a valid token and permission to read tenant `acme`, then calls `GetOrder(ord-900)` in tenant `beta`.

1. The client verifies the server certificate chain to a trusted root and the SAN matches `orders.internal`; TLS encrypts the connection.
2. The server reads the bearer token from metadata over TLS, verifies signature, issuer, audience, and expiry; authentication creates principal `u-17`.
3. Request-ID/metrics interceptors record the RPC; authentication passed, so authorization checks access.
4. Authorization reads the tenant/owner of `ord-900`, compares it with `acme`, and rejects.
5. The handler does not return the order contents; the client receives `PERMISSION_DENIED`.

Change only the final condition so `ord-900` belongs to `acme`; authorization may allow the call and the handler returns the order. If the server certificate has the wrong SAN, the handshake fails before step 2. If the token is expired, authentication rejects it before the tenant check. The failures stop at different boundaries and should be observed separately.

## Check your understanding: does mTLS let a service read every order?

No. mTLS can verify that a peer holds the private key for a certificate issued by a trusted CA. Authentication maps that certificate to a principal; authorization still checks method, tenant, and object. If several services share one workload certificate, policy may need another identity, token, or claim for narrower permissions.

## Certificate rotation and operational controls

Certificates expire, keys can leak, and a CA may need replacement. An issuance/rotation plan should record the owner, hostname/SAN, CA chain, expiry, key storage, which workloads trust each bundle, and how old credentials are revoked or removed. Deploy new roots before new certificates, verify that workloads loaded the bundle, and only then remove the old root.

Log handshake/authentication failures by class and the identity needed for investigation, but do not write private keys, bearer tokens, or entire certificate chains to application logs without a clear need. Track TLS handshake, credential validation, authentication, and authorization failures separately; combining them as “gRPC unavailable” makes it hard to tell which layer stopped the call.

## Source notes

Chapter 6 of *gRPC Microservices in Go* is read in two blocks: R106 covers physical PDF pp.112–113, including the TLS introduction and Figures 6.6–6.7 on server/client verification; R114 covers pp.114–119 on certificate creation and signing, transport credentials, mTLS, and the chapter summary. Figure 6.8 is explained through trust roots, leaf certificates, and each side's verification direction. Certificate commands in the book use inconsistent filenames, repeat a SAN, and use `0.0.0.0`/a wildcard as the target identity; the note records those issues, the difference between a CA-signed CSR and a self-signed certificate, and the unencrypted-key meaning of `-nodes`. Go examples use `grpc.NewClient`, `os.ReadFile`, and a concrete hostname; the server requires `RequireAndVerifyClientCert`. The book's `RequireAnyClientCert` listing is not treated as chain verification. Authentication, authorization, and interceptor ordering are supplemented from current gRPC and Go documentation.

## References

- [gRPC Authentication](https://grpc.io/docs/guides/auth/)
- [gRPC Interceptors](https://grpc.io/docs/guides/interceptors/)
- [gRPC Metadata](https://grpc.io/docs/guides/metadata/)
- [gRPC-Go API](https://pkg.go.dev/google.golang.org/grpc)
- [gRPC-Go credentials](https://pkg.go.dev/google.golang.org/grpc/credentials)
- [gRPC-Go peer](https://pkg.go.dev/google.golang.org/grpc/peer)
- [gRPC-Go API: ChainUnaryInterceptor](https://pkg.go.dev/google.golang.org/grpc#ChainUnaryInterceptor)
- [Go crypto/tls](https://pkg.go.dev/crypto/tls)
- [Go crypto/x509](https://pkg.go.dev/crypto/x509)
- [Go io/ioutil](https://pkg.go.dev/io/ioutil)
- [Go os.ReadFile](https://pkg.go.dev/os#ReadFile)
- [OpenSSL req](https://docs.openssl.org/master/man1/openssl-req/)
- [OpenSSL x509](https://docs.openssl.org/master/man1/openssl-x509/)
- [gRPC-Go API: NewClient](https://pkg.go.dev/google.golang.org/grpc#NewClient)
- [gRPC HTTP/2 protocol](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md)
