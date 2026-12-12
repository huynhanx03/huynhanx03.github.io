---
title: "Kafka Security: Identities, Permissions, and Data"
category: "Messaging"
tags: ["kafka", "security", "tls", "sasl", "acl", "encryption"]
description: "Follow a record from client to broker to consumer to understand TLS, SASL, principals, ACLs, data encryption, and how to secure Kafka in layers."
updated: 2026-11-26
translationKey: "messaging/kafka-security-authentication-acls-and-encryption"
draft: false
---

A producer needs to write an order to the <code>orders-blue</code> topic. Before a broker accepts the record, several questions must be answered: is the client talking to the real broker, who is the client, which topics may that identity write to, can anyone read the data in transit, and who can review access attempts later?

Kafka security answers these questions in layers. TLS protects a connection; SASL or a certificate can authenticate a client; a principal carries that identity into requests; an authorizer checks permissions; logs support investigations; and quotas limit how much of the cluster a client can consume. No single layer does all of this.

## 1. Security belongs to the whole data flow

A record does not travel only from a producer to one broker. The producer connects to a listener, the broker receives a request, the leader appends the record to its log, followers replicate it, a consumer reads it later, and the application may send it to another system. Administrative connections, replication, and controller communication are part of the system too.

If client-to-broker traffic is encrypted but broker-to-broker traffic crosses an untrusted network, replicas may still be exposed. If producers are authenticated but consumers are not restricted by topic, a valid user can still read the wrong data. If the ACL is correct but credentials are stored in a public file, someone else may use the identity that was granted access.

Draw the full path before choosing configuration. Protecting one port while forgetting a broker-advertised endpoint, controller listener, or JMX leaves another route open.

## 2. Five layers answer five different questions

When client Alice sends a record, Kafka and its surrounding infrastructure need to handle these concerns:

| Layer | Question | Example |
|---|---|---|
| Authentication | Which identity owns this connection? | SASL authenticates user <code>alice</code> |
| Authorization | What may that identity do on which resource? | Alice may write to <code>orders-blue</code> |
| Encryption | Can a network observer read the bytes in transit? | TLS encrypts the connection |
| Auditing | Who attempted which operation, and was it allowed? | The broker records an authorization decision |
| Quotas and limits | How much of the system may one client use? | Limit connections or bandwidth |

A mechanism can support more than one layer, but the outcomes still need to be distinguished. For example, TLS can authenticate the broker and, when configured, authenticate the client with a certificate. TLS does not decide whether Alice may read a topic.

## 3. Trace a record before setting an ACL

Suppose Alice sends an order. The client starts with a bootstrap address, establishes a connection to a listener, and receives metadata identifying the broker that leads the target partition. The producer connects to that leader and sends a request. The broker authenticates the connection, creates a principal, and asks the authorizer whether that principal may write to the topic.

If allowed, the leader appends the record to its log. Followers fetch data from the leader over broker-to-broker connections. Later, consumer Bob connects to a broker, is authenticated as a different principal, and needs permission to read the topic. If Bob joins a consumer group, permission on that group may also be required.

Figure 11-1 in the book also shows an internal application reading records to calculate real-time metrics. It depicts the leader updating partition and ISR state in ZooKeeper when needed. That is the architecture of the book's edition: Kafka 4.4 uses KRaft, where controllers manage the metadata quorum. The record path through leader, follower, and consumer is still useful to learn; the ZooKeeper write is not how to describe a current cluster.

Each step has its own endpoint, identity, permission, and data. “SSL is enabled” does not tell us whether all of these steps are protected.

## 4. Separate authenticity, privacy, integrity, and availability

Turn security goals into questions that can be checked:

- **Client authenticity:** Does the broker have evidence that Alice is Alice?
- **Server authenticity:** Does the client verify that it is talking to the real broker?
- **Privacy:** Can a network observer or someone who obtains the disk read the payload?
- **Integrity:** Can the system detect bytes changed in transit or in a message?
- **Access control:** May this principal perform this operation on this topic, group, or cluster?
- **Auditability:** Do the logs let us determine who attempted what?
- **Availability:** Can one user exhaust connections or overload a broker?

Do not compress these goals into a single label such as “secure.” TLS protects bytes in transit, but Kafka does not automatically encrypt log segments on disk. An ACL limits requests, but it does not protect a broker from an administrator with shell access to its host.

Here, the book suggests including a message digest when data crosses an insecure network so a change can be detected. An unkeyed digest is trustworthy only if the comparison value is protected separately: an active attacker who changes a message can calculate a new digest and send both. A plain hash therefore does not authenticate the sender or, by itself, prevent deliberate modification. Use TLS with correct peer verification, or a MAC/signature that fits the threat model; a MAC based on a secret key can check both message integrity and origin.

## 5. The four security protocols combine different features

Kafka associates a transport with an authentication mechanism on each listener:

| Protocol | Transport encryption | Client authentication | Typical use |
|---|---|---|---|
| <code>PLAINTEXT</code> | None | None | Only on controlled networks with non-sensitive data; unsuitable as a production-facing endpoint |
| <code>SSL</code> | TLS | May use a client certificate | The client can verify the broker; the broker verifies the client when mutual TLS is required |
| <code>SASL_PLAINTEXT</code> | None | SASL | Only when another layer already protects the network path |
| <code>SASL_SSL</code> | TLS | SASL, with client certificates also possible in supported configurations | Common when both credentials or tokens and transport encryption are needed |

Kafka configuration still uses the name <code>SSL</code>, even though modern connections use TLS. The word in the protocol name is not a reason to enable an old SSL protocol.

## 6. A listener is a connection boundary, not just a port

A broker can expose several listeners. Each has a name, address, port, and protocol; for example, <code>CLIENT</code> for applications and <code>BROKER</code> for replication. <code>listener.security.protocol.map</code> maps a listener name to <code>SSL</code>, <code>SASL_SSL</code>, or another protocol.

Separate listeners let different traffic paths use different policies. An internet-facing client may need SASL with TLS; internal replication may use mutual TLS; and a controller listener may be reserved for control-plane communication. But a listener name does not restrict network access by itself. Firewalls, routes, bind addresses, and permissions still need to match the design.

This example illustrates three connection paths like the book's example, with explicit listener names and protocols:

```properties
# Illustrative broker fragment; this is not a complete deployment configuration.
listeners=EXTERNAL://0.0.0.0:9092,INTERNAL://10.0.0.2:9093,BROKER://10.0.0.2:9094
advertised.listeners=EXTERNAL://broker1.example.com:9092,INTERNAL://broker1.local:9093,BROKER://broker1.local:9094
listener.security.protocol.map=EXTERNAL:SASL_SSL,INTERNAL:SSL,BROKER:SSL
inter.broker.listener.name=BROKER
```

The broker opens the addresses in <code>listeners</code>; <code>advertised.listeners</code> publishes the endpoints clients and other brokers use after receiving metadata. The map assigns <code>SASL_SSL</code> to the external endpoint and <code>SSL</code> to the two internal paths; <code>inter.broker.listener.name</code> selects <code>BROKER</code> for replication between brokers. An external client might start with:

```properties
bootstrap.servers=broker1.example.com:9092,broker2.example.com:9092
security.protocol=SASL_SSL
```

The client protocol must match the listener it connects to. The example omits certificates, truststores, the SASL mechanism, and credentials; if the inter-broker listener uses SASL, brokers also need client-side authentication settings for those connections. You can select the inter-broker protocol with <code>security.inter.broker.protocol</code> instead of a listener name, but do not set both properties. This is only an illustrative fragment: a KRaft configuration also has a controller listener, as explained in section 8, and advertised addresses, firewalls, and permissions must be designed for each real broker.

## 7. <code>advertised.listeners</code> is part of the security design

A client uses a bootstrap server to get started. After receiving metadata, it connects to the hostname advertised by the broker that leads the partition. Therefore, <code>advertised.listeners</code> must contain endpoints that the client is allowed and able to reach.

If bootstrap uses a secure hostname but metadata returns an internal address or a name that does not match the certificate, the next connection may fail or travel across an unexpected network. TLS hostname verification checks the destination name against the certificate; it cannot correct a wrongly advertised listener.

Before enabling security, check the path after the first metadata request too. A successful bootstrap connection does not prove that every partition leader advertises a usable endpoint.

## 8. Brokers and KRaft controllers have separate listeners

In current Kafka deployments using KRaft, brokers serve clients and replication, while controllers manage the metadata quorum. <code>inter.broker.listener.name</code> selects a listener for broker-to-broker communication. <code>controller.listener.names</code> identifies the listener used for controller traffic. These boundaries should not be collapsed into a public client endpoint.

Clients do not need direct access to the controller listener. Brokers and controllers must authenticate one another, and the controller network should be restricted to the control plane. When changing a protocol or port, proceed in stages and keep broker-controller communication working throughout the change.

A dedicated controller listener also limits the impact of a compromise: credentials or network access issued to an application should not automatically grant access to the metadata quorum.

## 9. Authentication creates a principal for the connection

After authentication succeeds, Kafka associates a principal with the connection. SASL may create a principal such as <code>User:alice</code>; mutual TLS may use the certificate's distinguished name and then apply a mapping rule to produce a shorter name.

The principal is the identity used by the authorizer and by some quota policies for later requests. It should be stable and distinguish service accounts, users, and brokers. If two applications share one credential, Kafka sees one principal: logs cannot easily distinguish them, and ACLs cannot give each workload a separate boundary.

A change in certificate mapping or a Kerberos principal can change the name that ACLs see. Choose a principal naming convention before creating many ACLs that depend on it.

Kafka also lets a broker change how it creates identities through <code>principal.builder.class</code>. A custom builder can normalize certificates or principals to an organization-wide convention, but the authorizer and quotas use the identity it returns; a mapping mistake can therefore change access. In KRaft, if a broker must forward a created principal to the controller, a custom builder must support <code>KafkaPrincipalSerde</code> so that identity can be serialized. Use a builder whose compatibility has been checked, and keep its mapping rules consistent across brokers.

## 10. An unauthenticated connection often has the <code>ANONYMOUS</code> principal

A <code>PLAINTEXT</code> listener does not authenticate a client. A TLS listener also might not require a client certificate. In these cases, Kafka cannot infer a real user from the request; the principal may be <code>User:ANONYMOUS</code>.

The broker controls client-certificate behavior with <code>ssl.client.auth</code>. With <code>required</code>, the client must present a certificate the broker trusts; a missing or invalid certificate makes the handshake fail. With <code>requested</code>, the broker asks for a certificate but still lets a client without one connect; that client keeps the <code>ANONYMOUS</code> principal. With <code>none</code>, the broker does not request a client certificate. “Required” and “optional” therefore produce different identity policies.

An encrypted connection does not necessarily mean the client is authenticated: the server certificate can let a client verify the broker while the broker still does not know which user connected. Conversely, SASL_PLAINTEXT can establish a SASL identity without encrypting the traffic.

If many clients collapse into <code>ANONYMOUS</code>, ACLs cannot distinguish their permissions. Verify both the transport and the actual principal instead of checking only one configuration flag.

## 11. A TLS handshake establishes trust before a Kafka request

During a TLS handshake, the client and broker negotiate cryptographic parameters, validate certificates, and establish session keys. Later Kafka data is encrypted with a symmetric session key. Certificates rely on public key infrastructure (PKI) to prove possession of a private key; a truststore defines which certificate authorities (CAs) or certificates the client accepts.

A certificate does not prove that every hostname belongs to the same broker. The client must verify both the trust chain and the server name. The broker authenticates a client by certificate only when the listener requires mutual TLS.

Keep the roles of three components clear: a keystore holds the identity and private key of its owner; a truststore holds CAs or certificates that the owner accepts; and a CA signs certificates to create a chain of trust.

## 12. Hostname verification prevents a client from trusting the wrong server

The client needs to compare the hostname it connected to with the identity in the certificate, usually a Subject Alternative Name (SAN). Trusting the CA is not enough if the broker certificate names a different server.

Hostname verification helps prevent man-in-the-middle attacks, especially when DNS, routing, or a proxy might send the client to an unintended endpoint. Do not disable <code>ssl.endpoint.identification.algorithm</code> just to make a connection work. Fix the SAN or the advertised hostname so they match.

Kafka clients enable hostname verification by default. When changing a bootstrap address or listener, check the broker names returned in metadata as well as the initial name in the client configuration.

## 13. Mutual TLS and SASL can complement each other

With mutual TLS, the broker validates the client's certificate while the client validates the broker's certificate. With SASL, the client responds to an authentication challenge using the selected mechanism. Current Kafka configurations allow SASL over a TLS listener and can also use a client certificate when configured appropriately.

Choose mechanisms based on the identity type. Mutual TLS can suit service-to-service communication when a PKI has reliable issuance, revocation, and certificate rotation. SASL/SCRAM or OAuth may fit applications that use managed users or tokens. Combining mechanisms adds operational obligations: teams must maintain both certificates and SASL credentials and understand how each maps to a principal.

The book shows some SASL_SSL configurations that rely on SASL rather than a client certificate. Current Kafka 4.4 documentation allows mutual TLS to be treated as an additional layer; do not mistake one example in the book for a restriction that applies to every release.

## 14. Choose keystores, truststores, and CAs with rotation in mind

Each broker needs a certificate and private key. Clients need a CA certificate to verify brokers. If brokers authenticate clients by mutual TLS, they need a truststore containing the CA that signed client certificates; when brokers use TLS with one another, their truststores must also trust the CA that signed peer broker certificates. Cluster certificates may share an internal CA, but its private key needs stronger protection than public certificates.

The book's certificate walkthrough starts with a CA key pair, exports its public certificate, creates a broker private key and certificate-signing request (CSR), has the CA sign the request, and imports the resulting certificate chain into the broker keystore. Clients place the public CA certificate in a truststore to verify the broker. For mutual TLS, repeat the process for client certificates and put the client CA in the broker truststore. Keep the CA private key only where certificates are signed; never distribute it to brokers or clients. The sample commands use a self-signed CA, 2048-bit RSA, and a one-year validity period; these are example parameters, not a cryptographic policy required for every system.

After creating the stores, brokers and clients point to them with different properties. The example below shows file-based PKCS12 TLS; values in angle brackets must be injected securely and are not passwords to copy into a file:

```properties
# Broker: the server identity lives in its keystore
ssl.keystore.location=/run/secrets/broker.p12
ssl.keystore.type=PKCS12
ssl.keystore.password=<inject-securely>
ssl.key.password=<inject-securely>

# The broker uses a truststore to verify client or peer-broker certificates
ssl.truststore.location=/run/secrets/trusted-clients.p12
ssl.truststore.type=PKCS12
ssl.truststore.password=<inject-securely>
ssl.client.auth=required
```

Without mutual TLS, a client needs only a truststore to verify the server certificate:

```properties
security.protocol=SSL
ssl.truststore.location=/run/secrets/broker-ca.p12
ssl.truststore.type=PKCS12
ssl.truststore.password=<inject-securely>

# Add these only when the broker requires a client certificate
ssl.keystore.location=/run/secrets/app.p12
ssl.keystore.type=PKCS12
ssl.keystore.password=<inject-securely>
ssl.key.password=<inject-securely>
```

With mutual TLS, the broker needs the CA that issued client certificates; if brokers use TLS with one another, their truststores must also trust peer-broker certificates. A client needs a keystore with its own identity when the broker requires a client certificate. It does not need a keystore when it only verifies the server. <code>ssl.client.auth</code> is a broker-side setting: <code>required</code> requires a client certificate, while <code>requested</code> behaves as explained in section 10. Kafka 4.4 says <code>ssl.truststore.password</code> may be omitted, but the truststore is still used without file-integrity checking, so protect and set the password. This template uses the book's file-based PKCS12 approach; it omits listener configuration, file permissions, and SASL.

The SAN should list the DNS names or IP addresses that clients actually use. A wildcard certificate or one shared keystore can simplify administration, as in the book's example, but exposing one private key may then let an attacker impersonate several brokers. A certificate per broker limits the blast radius. Keystores need restricted filesystem permissions; a truststore usually contains no secret but still controls which certificates are trusted. The default Kafka 4.4 SSL engine supports JKS, PKCS12, and PEM; choose the matching format and protect private keys for the actual deployment.

If a CA is already present in the JVM's default truststore, a client may not need a separately configured truststore. When relying on that default, the JVM's trusted CA set becomes part of the application's trust policy; do not skip checking the trust roots just because the connection works.

Before renewal, test the new certificate with the actual hostname, trust chain, format, and Java/Kafka client versions. An expired certificate or untrusted CA usually fails the TLS handshake before a Kafka request reaches the broker.

## 15. Certificate renewal must account for existing connections

Replacing a keystore file does not prove that every active connection has started using the new certificate. Kafka can dynamically update some keystore settings per broker and listener; clients must also trust the new CA before the new certificate is deployed.

One safe CA transition is to let truststores accept both the old and new CAs during a short overlap, deploy the new certificate broker by broker, confirm the new listener works, and then remove the old CA. Kafka can dynamically update some keystore settings per broker or listener through the Admin API or configuration tool; only properties with a supported update mode can be changed this way. The book shows updating the existing keystore file or switching to a versioned file. Check the property's update mode and confirm which certificate the listener serves instead of assuming that replacing a file takes effect.

The book says standard Java TLS features can check for revoked certificates. Whether the check runs depends on configuration and the runtime; do not assume every cluster automatically rejects a revoked certificate. Short-lived certificates can reduce how long an exposed key remains usable. Even so, revoking a credential does not necessarily close a TLS connection that authenticated earlier. Revoking future use of an identity and cutting off an already-authenticated connection are separate actions; an ACL deny or a connection shutdown may be needed during incident response.

## 16. TLS encryption has a cost and an availability impact

TLS uses CPU for encryption, decryption, and handshakes. A handshake usually costs more than sending data over an established session, so a sudden increase in new connections can create significant load. Some I/O optimizations also provide less benefit when TLS is enabled. The book estimates that overhead may reach 20–30%, depending on traffic; that is an observation from its publication environment, not a fixed factor for forecasting a cluster today.

Kafka 4.4 describes one specific limitation: when SSL is enabled, the broker does not use the zero-copy path based on <code>sendfile</code>, because TLS is handled in user space. Data must pass through TLS processing instead of moving directly from a file descriptor to a socket as it can on a zero-copy path. This is one possible part of the cost; it does not mean every TLS workload is slower by the same percentage. Measure throughput and CPU on the actual workload.

Kafka 4.4 allows <code>TLSv1.2</code> and <code>TLSv1.3</code> by default; <code>ssl.protocol</code> defaults to <code>TLSv1.3</code>. If both sides support TLS 1.3, they prefer it; otherwise, the default configuration can negotiate TLS 1.2. The Java version and the values of these two properties affect the result. Do not enable <code>TLSv1</code> or <code>TLSv1.1</code> just to support an older client without considering the risk. By default, <code>ssl.cipher.suites</code> leaves the suites available from the JVM; restrict them only when a policy requires it and compatibility has been checked. The book suggests strong ciphers with at least 256-bit encryption keys; treat that as guidance from its context, not as proof by itself that a configuration meets a standard. If an organization requires a standard such as FIPS, verify the exact JDK, provider, and approved cipher suites.

Do not disable TLS to fix a bottleneck before measuring it. Monitor CPU, handshake failures, connection churn, request latency, and network throughput. A connection quota limits resources per client. <code>connection.failed.authentication.delay.ms</code> delays closing a connection after failed authentication to slow rapid retries; it does not replace quotas, network limits, or capacity planning.

The book's security discussion says Kafka does not support TLS renegotiation; do not rely on renegotiation to replace an identity or rotate a certificate. Use a certificate or listener update procedure supported by the Kafka version in use, then measure it on your workload and hardware.

## 17. SASL is a framework; the mechanism determines how login works

SASL standardizes authentication on a connection. It does not choose an identity by itself: the broker enables one or more mechanisms on a listener, the client selects one of them, and that mechanism obtains and verifies credentials. The transport remains a separate choice: <code>SASL_PLAINTEXT</code> does not encrypt bytes; <code>SASL_SSL</code> places SASL inside TLS.

| Mechanism | What proves the identity? | Who verifies the credential? |
|---|---|---|
| <code>GSSAPI</code> | A Kerberos ticket for a principal | The KDC issues the ticket; the broker verifies it through Kerberos |
| <code>PLAIN</code> | A username and password | The broker or a callback handler |
| <code>SCRAM-SHA-256</code>/<code>SCRAM-SHA-512</code> | A password-based challenge-response | Kafka checks the SCRAM credential |
| <code>OAUTHBEARER</code> | A bearer token | A broker validator checks the token |

These mechanisms determine how an identity is proven; they do not grant access to a topic. After authentication, Kafka creates a principal. The authorizer then decides which operations that principal may perform on which resources.

JAAS describes the login module and options a broker or client uses to obtain credentials. Clients commonly put this configuration in <code>sasl.jaas.config</code>, allowing two clients in the same process to authenticate as different principals. The JVM-wide <code>java.security.auth.login.config</code> file is another option, but a separate client configuration makes identity and credential boundaries easier to manage.

On a broker, the property name is scoped to a listener and mechanism, with both names written in lowercase: <code>listener.name.&lt;listener&gt;.&lt;mechanism&gt;.sasl.jaas.config</code>. For example, <code>listener.name.external.gssapi.sasl.jaas.config</code> configures GSSAPI on the <code>EXTERNAL</code> listener. If multiple mechanisms are enabled, each needs a suitable login module; a client cannot choose a mechanism the listener has not enabled.

A callback handler lets an operator change how credentials are obtained or verified without implementing the SASL protocol. A broker can configure a server callback per listener and mechanism with <code>listener.name.&lt;listener&gt;.&lt;mechanism&gt;.sasl.server.callback.handler.class</code>; a client uses <code>sasl.client.callback.handler.class</code>. A server callback can check a password in an external store; a client callback can retrieve a credential from a secret manager when opening a connection. These callbacks become part of the login path: a failure, timeout, or lost connection to the credential store can prevent new connections. Restrict access to secrets and do not log JAAS properties that contain passwords.

Kafka also has <code>sasl.login.callback.handler.class</code> for callbacks during JAAS login, for example when a mechanism needs to obtain credentials before its SASL exchange starts. A client uses this property in its client configuration; a broker scopes it to a listener and mechanism with <code>listener.name.&lt;listener&gt;.&lt;mechanism&gt;.sasl.login.callback.handler.class</code>. This is a different callback point from <code>sasl.client.callback.handler.class</code> and <code>sasl.server.callback.handler.class</code>, which handle callbacks for the SASL mechanism on the client/server side. Choose the callback point that matches where credentials are obtained or checked; a custom callback does not make its secret store secure by itself.

The book introduces the four mechanisms above alongside JAAS and callbacks. Kafka 4.4 documentation also lists the built-in mechanisms that can be enabled per listener; the exact settings must match the versions of the client and broker and the identity provider in use.

## 18. GSSAPI/Kerberos uses identities managed by a KDC

Kerberos fits an organization that already operates a Key Distribution Center (KDC), such as the Kerberos service in Active Directory. The KDC manages principals and long-term keys, then issues tickets that let clients and brokers prove identities without sending a user's password on each connection. Kafka uses SASL/GSSAPI to invoke the Kerberos V5 mechanism.

A principal commonly looks like <code>kafka/broker-1.example.com@EXAMPLE.COM</code> for a broker or <code>alice@EXAMPLE.COM</code> for a user. The <code>kafka</code> part is the service name, the hostname identifies the broker, and the realm identifies the Kerberos domain. A broker needs its own service principal and a keytab containing the corresponding key; each broker should have its own keytab. A client also uses its own principal and an application keytab or a previously issued ticket, depending on how it runs.

A connection can be understood as follows: the application logs in as its principal; Kerberos/KDC helps both sides obtain and check tickets; the broker confirms that the ticket is for its service principal; Kafka then attaches the authenticated principal to the connection. The client also checks the broker's service principal and hostname, so service identity and endpoint names must agree. Current Kafka documentation requires hosts to resolve through FQDNs; a mismatch among the bootstrap or advertised listener name, DNS, and principal can fail authentication or slow it through reverse DNS lookups. Set <code>rdns=false</code> in <code>krb5.conf</code> only after confirming that name resolution is the cause; do not use it to conceal an incorrect DNS design.

The broker configuration binds JAAS to GSSAPI on a listener and points it to the broker's keytab. The Kafka service name must match the service part of the principal. A client sets <code>sasl.mechanism=GSSAPI</code>, chooses the listener's protocol, and specifies its own principal and keytab. Command-line tools may use a previously issued ticket cache; long-running processes commonly use a keytab to log in and renew tickets. If brokers use Kerberos for broker-to-broker communication, they must also select GSSAPI for that traffic and use matching service names and principals.

This minimal example pairs the broker's <code>EXTERNAL</code> listener with its own keytab. Values are placeholders; the path, realm, enabled mechanism, and protocol must match the actual environment:

```properties
sasl.enabled.mechanisms=GSSAPI
listener.name.external.gssapi.sasl.jaas.config=com.sun.security.auth.module.Krb5LoginModule required \
  useKeyTab=true storeKey=true \
  keyTab="/run/secrets/broker.keytab" \
  principal="kafka/broker-1.example.com@EXAMPLE.COM";
sasl.mechanism.inter.broker.protocol=GSSAPI
sasl.kerberos.service.name=kafka
```

The listener/mechanism property configures JAAS for the external listener; the inter-broker property selects the mechanism for broker-to-broker connections and must agree with the cluster's inter-broker transport choice. When a deployment has a separate internal listener, configure that listener's JAAS settings as well; this example does not create a listener or enable TLS by itself.

After authentication, Kafka commonly uses the principal's short name as the user name. For example, <code>alice@EXAMPLE.COM</code> may become the Kafka principal <code>User:alice</code>. <code>sasl.kerberos.principal.to.local.rules</code> can map the full principal to a local name; rule order matters because the first matching rule wins. Changing the mapping may make existing ACLs stop matching, so verify the final principal before granting permissions.

A keytab can let its holder act as the principal, so only the broker or client process should be able to read it. Use randomly generated keys issued through the KDC process instead of easy-to-guess secrets; plan how to issue replacements, revoke old keytabs, and limit copies. Kerberos also depends on DNS, the KDC, and synchronized clocks: excessive clock skew can cause tickets to be rejected, while secure timekeeping helps prevent replay. Monitor these systems as Kafka dependencies, not just the brokers.

SASL/GSSAPI authenticates both sides through Kerberos, but the book's configuration recommends <code>SASL_SSL</code> to encrypt both the authentication exchange and Kafka records sent afterward. Do not infer that enabling GSSAPI alone protects all network bytes with TLS.

## 19. PLAIN needs TLS because the password is carried in the SASL message

SASL/PLAIN authenticates with a username and password. The client sends both credentials in its authentication message for the broker to verify. Without an encrypted transport, a network observer can read the password; hashing it in a server-side store does not hide the message travelling over the network. Use PLAIN over <code>SASL_SSL</code>. PLAIN does not encrypt Kafka records after login or grant topic permissions.

The built-in configuration uses the broker's JAAS settings as a password store. Options such as <code>user_alice</code> map Alice's username to an accepted password; a broker may also have its own username and password when it initiates inter-broker connections with PLAIN. This is easy to understand in a small cluster, but credentials are repeated in the configuration of multiple brokers. Adding or removing a user requires consistent updates; the static JAAS setup shown in the book also requires broker restarts. A missed broker may accept the same user while another rejects it.

This shows where the two kinds of credentials live. Passwords are placeholders; do not put real secrets in examples, source control, or logs:

```properties
# Broker: this username/password is used when the broker initiates inter-broker connections.
listener.name.external.plain.sasl.jaas.config=org.apache.kafka.common.security.plain.PlainLoginModule required \
  username="broker-user" password="<broker-secret>" \
  user_Alice="<alice-secret>";

# Alice's client: the broker compares this credential with user_Alice above.
security.protocol=SASL_SSL
sasl.mechanism=PLAIN
sasl.jaas.config=org.apache.kafka.common.security.plain.PlainLoginModule required \
  username="Alice" password="<alice-secret>";
```

On the broker, <code>username</code>/<code>password</code> identify the broker when it logs in; each <code>user_&lt;name&gt;</code> entry is a client credential the broker accepts. If an internal listener uses PLAIN, it needs its own matching JAAS settings and credentials. This is the book-style built-in store, not a substitute for a secret store or a secure deployment process.

In a larger system, a server callback handler can check passwords in an external store instead of keeping every client password in JAAS on every broker. The book illustrates this with files generated by <code>htpasswd</code>; its callback compares against multiple files so old and new passwords can overlap during a transition. The Java sample builds a command string for <code>Runtime.exec</code> from the username and password, and also converts the password from <code>char[]</code> to <code>String</code>; treat it as an illustration of callback flow, not a production password verifier. A real implementation should verify passwords with a suitable library or call an authentication service through an API, avoid putting secrets in command arguments, bound access time, and handle an unavailable external service explicitly. If that service is slow or down, new logins may also be slow or fail.

A client can use a callback handler implementing <code>org.apache.kafka.common.security.auth.AuthenticateCallbackHandler</code> and select it with <code>sasl.client.callback.handler.class</code>. When opening a connection, the handler obtains a fresh username/password from an encrypted file or secret service and populates the callback; the credential does not have to be fixed in JAAS when the application starts. The handler must limit where the secret remains in memory and handle retrieval failures. For custom settings that contain a password, Kafka's <code>Password</code> config type masks the value in some Kafka configuration logs; it does not encrypt a configuration file, shell history, external logs, or deployment-system copies.

Password rotation needs a transition period: the server temporarily accepts old and new values, clients move to the new one in batches, and the server removes the old password after confirming that clients no longer use it. Removing it too early may leave an open connection working while its next reconnect fails. Loading a new credential through a callback and requiring an old connection to authenticate again are different actions; see §23.

## 20. SCRAM avoids sending the password verbatim, but still needs a strong password

SCRAM is a password-based challenge-response mechanism. In the first exchange, the client sends a username and nonce; the server replies with a salt, an iteration count, and its own nonce. Both sides combine the password, salt, and hash function to create authentication proofs. The client sends a proof instead of the password itself; the server checks it and returns a server signature so the client can also verify the peer in the exchange. Kafka supports SCRAM-SHA-256 and SCRAM-SHA-512.

When a credential is created, the system generates a per-user salt and derives values such as <code>StoredKey</code> and <code>ServerKey</code>. The broker stores the salt, iteration count, and derived keys to verify a proof instead of storing the password verbatim. A unique salt removes the benefit of a precomputed lookup table; a higher iteration count makes each password guess more expensive. But if an attacker obtains the verifier, they can still try password guesses offline. A short or common password remains weak even though the mechanism does not send it raw over the network.

SCRAM does not replace TLS. A network observer can collect exchange data and attempt offline dictionary or password-guessing attacks, and SCRAM does not encrypt Kafka records after login. Use <code>SASL_SSL</code> to protect both authentication and traffic; use long passwords, per-user salts, a strong hash, and a suitable iteration count. The book cites 4,096 iterations as the default in its edition's example; Kafka 4.4 documentation also gives 4,096 as the default when unspecified and states it as the minimum. Increasing the count raises computation on both sides, so balance resistance to guessing against CPU use and login latency.

In the book's configuration, SCRAM credentials are loaded into broker caches and updated from ZooKeeper. That is the example's publication-era storage model. Kafka 4.4 stores SCRAM credentials in the cluster metadata log for KRaft; credentials may be added when formatting storage or after brokers start with <code>kafka-configs.sh --bootstrap-server</code>. Do not use the book's <code>--zookeeper</code> command for a current KRaft cluster. Inter-broker credentials must exist before brokers open connections with that mechanism; clients and brokers must select a SCRAM variant enabled on the listener.

Because the older example stores SCRAM verifiers and keys in ZooKeeper, the book requires protecting both the ZooKeeper connection with TLS and the data at rest; TLS between a client and broker does not protect this credential store. If a deployment cannot secure ZooKeeper, the book suggests a callback that checks credentials in an external store. In Kafka 4.4 KRaft, the storage location has moved to the metadata log, but Kafka does not encrypt metadata on disk by itself; storage access and encryption remain deployment responsibilities.

A client sets <code>sasl.mechanism</code> and its JAAS username/password. A broker needs JAAS username/password only for broker-initiated inter-broker connections; client credentials live in the SCRAM store and are not represented as PLAIN entries such as <code>user_alice</code>. With the default principal builder, the username becomes the Kafka principal checked by ACLs.

Deleting a SCRAM credential prevents new connections from authenticating as that user, but an already-open connection is not immediately removed. If the time an old connection may continue matters, combine credential deletion with a reauthentication policy in §23. If SCRAM credentials should not live in KRaft metadata, Kafka also supports a server callback backed by another authentication store; that callback and store then become dependencies of authentication.

## 21. OAuth/OAUTHBEARER brings expiring tokens to SASL

OAuth 2.0 lets an application obtain limited access through an identity provider. OAUTHBEARER lets the client carry an OAuth bearer token to Kafka through SASL; it does not turn Kafka into an HTTP resource server or grant permission to read/write a topic. After the broker validates the token and creates a principal, the authorizer still checks ACLs as it does for other login mechanisms.

There are two different callbacks in this flow. On the client, a login callback or token retriever obtains a token from the identity provider, for example through <code>client_credentials</code> or a JWT bearer assertion. On the broker, a server callback validates the token: its signature or trusted source, issuer, audience, expiry, and any claims required by the cluster's policy. The principal is commonly derived from an authenticated subject/claim; decide which claim becomes the Kafka username because ACLs attach to that principal. A token may carry a scope, but its scope does not replace Kafka ACLs.

The book's example uses <code>sasl.login.callback.handler.class</code> to request an access token from the OAuth server with a long-term password or refresh token. That describes the book's publication-era example; token acquisition depends on the identity provider's policy, and a long-lived credential must be protected as a secret. Current Kafka documentation also provides token retrievers for supported flows such as <code>client_credentials</code> and <code>jwt-bearer</code>.

Kafka's built-in unsecured implementation creates and accepts JWTs without production-grade validation. It is for development or testing only. Kafka 4.4 offers a built-in JWT retriever for <code>client_credentials</code> or <code>jwt-bearer</code>, or operators can implement a client login callback and broker validator. When a broker validates JWTs with JWKS, check the issuer and audience for the intended cluster; loosening those checks to work around a setup error may let a token intended for another service be accepted.

The book's unsecured example uses the <code>unsecuredLoginStringClaim_sub</code> claim to set the subject as the default Kafka principal. Setting a claim does not verify a token's signature or issuer; this is not a production OAuth validator. The callback example also allows optional SASL extensions from the client; a broker must validate an extension if policy relies on it, and an extension does not replace token validation.

A token is a bearer credential: anyone who obtains it can try to use it until it expires or is rejected. TLS must protect the token in transit. Short-lived tokens reduce the exposure window, while clients need to refresh a token before it expires. A private-key assertion keeps its private key on the client, whereas a client secret is a credential sent to the identity provider; protect each according to the provider's policy.

The token and the authenticated connection have different lifetimes. A revoked or expired token does not necessarily close a connection that was already authenticated. Combine revocation checks in the validator with periodic reauthentication (§23) when the system needs to limit how long an old connection may continue representing that token. Setting reauthentication too frequently can concentrate login traffic and overload the broker or identity provider.

## 22. Delegation tokens reduce distribution of root credentials

Imagine a large job spread across many workers. If every worker needs a Kerberos keytab or a certificate private key, we must distribute and protect many copies of an original login credential. A delegation token lets an already-authenticated client request a short-lived credential for those workers to use instead.

A token has two parts: a **token ID** that identifies it and an **HMAC** used as the authentication secret. For example, Alice can be the owner and Bob the renewer: Kafka sees workers using the token as Alice's principal, while Bob may extend the token under the granted renewal rules. The renewer does not become the owner, and the token does not create a new ACL. It carries the owner's permissions, so issue it only to the intended workload; a token for an over-privileged owner is over-privileged too.

A client presents the token through SASL/SCRAM: the token ID acts as the username, the HMAC is the password, and token-authentication configuration tells SCRAM how to interpret the pair. A broker must enable a SASL/SCRAM mechanism. A client already logged in with a delegation token cannot use that token to request another one; a new token must be requested over a connection authenticated through SASL or mTLS.

The book demonstrates token creation with an owner, renewer, lifetime, and a renewal command using the HMAC. In Kafka 4.4, treat that example as a lifecycle model rather than copying its storage configuration: the book uses `delegation.token.master.key` and ZooKeeper, while Kafka 4.4 uses `delegation.token.secret.key`, stores token metadata through the KRaft model, and requires the same secret on every broker and controller. This is a read-only configuration and changing it needs a coordinated restart plan. Tokens signed with the old key will no longer authenticate after the key changes, so account for revoking or recreating tokens. Protect this secret like an original credential: restrict file permissions, limit copies in configuration systems, encrypt the value or retrieve it from a secure password store, and manage its rotation. The book says tokens are suitable for production only when that edition’s ZooKeeper is secured; under current KRaft, the same principle applies to controllers and cluster metadata.

A short lifetime limits damage if a token leaks, but it requires a process for issuance, renewal, cancellation, and replacement. In Kafka 4.4, the time before renewal and the maximum lifetime are separate limits. An expired or deleted token blocks a later login; an open connection needs reauthentication or disconnection before it stops using that principal.

## 23. Reauthentication connects credential lifetime to long-lived connections

Kafka authenticates a client when a connection opens. The broker then processes many requests over that connection without asking for the password on every request. Removing a password from the credential store therefore blocks new logins but does not automatically remove every existing connection. Likewise, a login thread may fetch a new credential for future connections while an old connection remains tied to its original authentication.

For SASL, a broker can limit a session's age with `connections.max.reauth.ms`. A positive value is communicated to clients that support reauthentication; the session cannot exceed the configured limit and may be shorter if the credential expires sooner. The client must authenticate again within that interval. If the interval passes and the client continues using the connection, the broker disconnects it. The default `0` means this limit has not been set. Kafka 4.4 allows the setting to be scoped to a listener and SASL mechanism; for example, one OAuth listener can use its own interval.

This helps with OAuth tokens, Kerberos tickets, and passwords that may be changed or revoked. It also creates more logins, so a very short interval can send a synchronized burst to the identity provider. For a compromised user, removing the credential blocks new logins; denying the principal's ACLs can quickly block operations; reauthentication or closing the connection handles a connection that is already open. These actions affect three different states.

Do not treat SASL reauthentication as TLS certificate revocation. `connections.max.reauth.ms` is a SASL mechanism; a TLS connection using a client certificate has a different lifecycle and may remain open after that certificate is revoked in an external system. Identify the listener and credential type before relying on a revocation control.

## 24. Credential rotation is a state transition, not a file replacement

A safe rotation has three states: the system still accepts the old credential; the new credential has been issued and distributed; and clients have moved to the new one. Revoking the old credential too early breaks clients that have not updated. Keeping it indefinitely leaves an exposed credential usable.

A practical sequence is to issue a new secret or certificate; let the server accept both versions temporarily when the mechanism allows it; update clients in groups; watch authentication and connection errors; confirm that no client still uses the old version; and then revoke it. When parallel acceptance is impossible, use a new listener or a maintenance window with a clear rollback.

Credential types have different lifecycles. A password often needs a period of parallel acceptance. OAuth usually replaces tokens through a new token-issuance flow. Certificate rotation coordinates the truststore/CA with certificate expiry. A delegation token has an owner, renewer, expiry, and cluster-wide signing secret; changing that signing secret can invalidate every token already issued. This is not the same operation as changing one user's password.

Record who owns each credential, which applications use it, where it is stored, when it expires, how to revoke it, who is responsible, and how to recover. A secret without an owner or expiry date gradually becomes a permission that is hard to inventory.

## 25. Enable security on a running cluster in stages

Changing listeners, ports, protocols, and credentials all at once can cut off brokers, producers, consumers, or administration tools simultaneously. A safer approach keeps the old route working while the new one is opened and verified:

1. Open a secure listener on the brokers while keeping the current listener. Each new listener needs its own prefixed security settings; in KRaft, the controller listener must also be configured and isolated from client networks.
2. Check DNS, certificate hostnames, bootstrap addresses, and `advertised.listeners`. A client must reach every broker endpoint Kafka advertises, not just the bootstrap broker.
3. Move one client group to the new listener. Verify TLS, authentication, principal mapping, ACLs, consumer groups, and administrative flows.
4. Move inter-broker traffic if needed. Changing the inter-broker listener requires a rolling update or restart according to the configuration; watch replicas, leaders, and ISR before proceeding to another broker.
5. Remove the old listener only after logs and monitoring show that no clients use it; then clean up old credentials and settings.

Kafka 4.4 supports dynamically adding or removing listeners and updating a set of keystore/truststore properties for an existing listener; the new truststore is used to authenticate new connections. During a CA change, keep both old and new CAs trusted while clients move; a replacement keystore also needs a certificate trusted by the peer. But not every property can change while a broker is running. For example, `inter.broker.listener.name` is read-only. Check the update mode for each property and distinguish a dynamic change from a rolling restart. If a step breaks clients, pause the rollout at that group and restore the previous endpoint or setting before expanding the change.

## 26. Changing SASL mechanisms also needs a compatibility period

For example, moving clients from PLAIN to SCRAM changes both their credentials and the mechanism the broker accepts. First create SCRAM credentials for the users; configure brokers to accept both PLAIN and SCRAM temporarily; move clients in groups; then verify that clients, health checks, and administration tools all use SCRAM.

If brokers also use SASL for replication, inter-broker clients are a separate group. Switching them at the wrong time can prevent brokers from handshaking even while application clients work. Update brokers with a rolling plan, preserve compatibility throughout the transition, and watch authentication errors, replica lag, leaders, and ISR.

After every client has moved, remove PLAIN from the listener and delete credentials or listeners that are no longer needed. “The broker has SCRAM enabled” does not mean every connection has moved to SCRAM; while both mechanisms are accepted, the PLAIN route remains open.

## 27. TLS protects data in transit; it does not encrypt log files on disk

Encryption layers address different risks:

| Layer | What it protects | What it does not protect by itself |
| --- | --- | --- |
| TLS on a listener | A network observer or modifier between the TLS endpoints | Someone who can read broker logs, backups, or memory |
| Filesystem/volume encryption | A disk or backup removed from the running environment | A user or administrator authorized to read through a running broker |
| End-to-end message encryption | Payloads as ciphertext inside Kafka, including while brokers store or forward them | Exposed metadata, poorly managed keys, or a compromised application allowed to decrypt |

Kafka 4.4 does not encrypt log segments, indexes, snapshots, or KRaft metadata on disk. Volume encryption is useful for lost devices and backups, but once a broker has mounted the volume, someone authorized to read from that broker may still obtain the data. Heap dumps, application logs, configuration copies, and cloud administrator permissions can expose it too.

If Kafka operators themselves must not read payloads, TLS and disk encryption are not enough; the application must encrypt before sending. The design then has to decide who holds the key, how consumers obtain it, and which fields remain visible for routing or operations.

## 28. End-to-end encryption keeps the payload from the broker

Figure 11-2 shows the flow in five steps:

1. The producer receives a message to send.
2. The producer gets an encryption key from the KMS and encrypts the message in the application.
3. The producer sends ciphertext to the broker, which stores it in the partition log.
4. The broker forwards the ciphertext to the consumer.
5. The consumer gets the appropriate key from the KMS and decrypts the message.

Both producers and consumers need credentials to obtain keys from the KMS. With symmetric encryption, the two sides use corresponding key material; a practical design often stores a key ID/version in the record so the consumer knows which key to request. Kafka does not need the decryption key, so a broker operator cannot directly read the payload from the log.

Encryption should protect both confidentiality and detection of modification. Rather than choosing an encryption primitive alone, an application should use an authenticated-encryption mode such as AES-GCM and manage unique nonces as the algorithm requires, or use an equivalently reviewed design. Do not send the key itself in plaintext with the message. Grant KMS access by producer/consumer identity, audit key access, and plan for temporary KMS unavailability.

Serializers and deserializers are one place to organize encryption and decryption, but schemas, retries, and every other consumer must understand the ciphertext format. Kafka still sees the topic, partition, offset, time, record size, unencrypted headers, and the message key if it remains clear. Encrypting only the payload does not make the whole event private.

In exchange, brokers and Kafka Streams cannot read encrypted fields to filter, aggregate, or inspect their schemas. Compaction also depends on the message key: if each encryption uses a random nonce for the key, two records for the same entity no longer have the same key for compaction. Keep the minimum data Kafka needs for partitioning, routing, and retention stable; either make it non-sensitive or use a deliberately designed representation.

## 29. Key rotation must cover the retention period

A new key protects only messages encrypted after the application starts using it. Consumers still need the old key to read messages already stored. The KMS and applications therefore usually need to accept both old and new keys for an overlap at least as long as old data remains.

On a compacted topic, an old message may remain for a very long time if its key is never written again. Deleting the old key while the record is still on disk leaves data that exists but can no longer be decrypted. If policy requires removing that key, wait until the data expires or plan a job to read and re-encrypt it. The book notes that, for a compacted topic, this rewrite may require taking producers and consumers offline to avoid interfering with new messages.

Some KMS products rotate symmetric keys without requiring Kafka clients to change their code. Even so, the application must retain the ability to read old key versions until every required copy has been handled. Store a key ID/version with the message metadata, grant KMS access by producer and consumer principal, audit key retrieval, and include backups and replicas when setting a revocation date. Permission to read a topic does not automatically grant permission to decrypt its data.

## 30. Encryption affects compression, keys, and searchability

Ciphertext usually has little repeated structure for a compressor to exploit. Compressing after encryption therefore often costs CPU while saving almost no space. If compression is needed, compress plaintext first and then encrypt it. In the book's example, disable Kafka compression for already-encrypted payloads when it only adds overhead without reducing bytes; measure your own application before choosing. For compressed-and-encrypted data sent over an insecure transport, ciphertext length can also reveal signals about the content; TLS is still needed to protect the connection.

A message key may determine the partition and let compaction recognize records for the same entity. If encryption produces a different key value on every write, two records for the same entity no longer have the same key; they may land in different partitions and Kafka cannot compact them as intended.

If the business key contains sensitive data, the book suggests keeping a stable secure hash as the Kafka key and storing the real key encrypted in the value or header. When the encryption key or parameters change, the key transformation must preserve the required hash relationship so an entity keeps the same partition key. In a new design, a stable HMAC is usually safer than an ordinary hash for guessable values such as email addresses or phone numbers, but the HMAC still reveals that two records share a key; changing its secret can change the partition. Weigh these risks against compaction and privacy requirements.

Kafka serializes the message key and value independently, so a producer interceptor can transform the key while the application encrypts the value. An interceptor still does not solve key management or rewrite data already stored; the producer format and every consumer must agree.

## 31. Authentication answers “who are you?”; authorization answers “what may you do?”

Authentication occurs when a client opens a connection and lets Kafka associate a principal with that connection. Authorization happens later, when the broker processes a request: may this principal perform this operation on this resource? A broker can accept a connection but deny a produce, fetch, or administrative request when the ACL does not match.

Keeping the steps separate makes failures easier to diagnose. Handshake, certificate, SASL, or token errors mean the broker has not established identity. An authorization error means identity exists but the requested resource permission does not match. TLS encrypts the connection; it does not grant access.

## 32. An ACL describes which principal may do what on which resource

An ACL can be read as a sentence with several conditions:

**principal + host + operation + resource + pattern + allow/deny**

| Part | Question to answer |
| --- | --- |
| Principal | Which user or service is requesting access? |
| Host | From which IP is the request accepted? `*` usually means any host. |
| Operation | May it read, write, create, delete, alter configuration, or administer? |
| Resource | Which Topic, Group, Cluster, TransactionalId, DelegationToken, or User? |
| Pattern | Exact name, prefix, or wildcard? |
| Permission | Is access allowed or denied? |

For example, `User:billing-reader` may be allowed to `Read` from any host on the exact topic `billing-events`. That permission does not automatically apply to the consumer group, a similarly named topic, or another principal. An ACL with all six conditions can be read as a sentence: `User:Alice`, from host `192.168.0.1`, is allowed to `Write` to topics whose names start with `customer`. In Kafka's ACL model, a matching Deny blocks the request even when another Allow also matches; inspect the full set of matching rules rather than one ACL in isolation. The CLI options `--allow-host` and `--deny-host` accept IP addresses, not hostnames; use `*` to mean any host.

In the book's AclAuthorizer example, Read, Write, Alter, or Delete also implies Describe; AlterConfigs implies DescribeConfigs. This relationship belongs to the authorizer/version being described, so check the API mapping of the broker in use before relying on an implicit permission.

The principal must exactly match the value Kafka creates after mapping a SASL identity or certificate. A case, realm, or principal-mapping difference can make an ACL look correct while it never matches the request.

## 33. A Kafka request often needs permissions on multiple resources

ACLs do not simply label a client as a “producer” or “consumer”; the broker checks the operation and resource for each API request. Some important permission groups are:

| Request or role | Common resource and operation | Meaning |
| --- | --- | --- |
| Produce a regular record | `Topic:Write` | Write records to each destination topic. |
| Idempotent produce | `Cluster:IdempotentWrite`; when a producer uses a `TransactionalId`, `TransactionalId:Write` can satisfy the idempotent permission rule in Kafka | The broker checks idempotent-write access; a producer with `TransactionalId:Write` may be handled by Kafka's corresponding rule. |
| Produce in a transaction | `TransactionalId:Write`, `Topic:Write` | Both the transaction coordinator and destination topic must allow it. |
| Fetch records | `Topic:Read` | A consumer reads topic partitions. |
| Consumer group and offsets | `Group:Read`, plus relevant topic access | Joining/syncing a group and committing/fetching offsets use Group; reading records still needs Topic access. |
| Metadata and offset lookup | Often `Topic:Describe` | A client needs topic/partition metadata or queries offsets. |
| Auto-create a topic | `Cluster:Create` or `Topic:Create` | Cluster permission is broader; topic permission can narrow the scope. |
| Create partitions | `Topic:Alter` | Change a topic's partition count. |
| Replication between brokers | `Cluster:ClusterAction` | Internal broker permission, not a normal producer grant. |
| Topic/broker configuration | `Topic:DescribeConfigs` / `Topic:AlterConfigs` or the corresponding Cluster permission | Permission depends on which resource the client queries or changes. |
| Manage ACLs | `Cluster:Describe` / `Cluster:Alter` | Listing, adding, and deleting ACLs require Cluster access. |

Table 11-1 in the book connects ACLs to specific Kafka requests. The important mappings can be grouped by resource as follows; API names reflect the edition’s examples, so consult the mapping for the broker version in use when diagnosing a failure:

| Resource and operation | Representative requests | How to read it |
| --- | --- | --- |
| `Cluster:ClusterAction` | Inter-broker, controller, and follower-fetch requests for replication | Broker-internal permission; do not grant it to application producers. |
| `Cluster:Create` | `CreateTopics` and auto-creation | `Topic:Create` can narrow topic-creation access. |
| `Cluster:Alter` | Create/delete ACLs, change replica log directories, elect leaders, reassign partitions | Broad cluster administration. |
| `Cluster:AlterConfigs` / `Cluster:DescribeConfigs` | Read or change broker, broker-logger, and client-quota configuration | Choose the operation for reading versus changing. |
| `Cluster:Describe` | Describe ACLs/log directories, cluster metadata, and some reassignment operations | For some APIs such as listing groups, `Group:Describe` is narrower. |
| `Cluster:IdempotentWrite` | `InitProducerId` and `Produce` for idempotent producers without transactions | Do not confuse this with a transactional producer’s `TransactionalId:Write`. |
| `Topic:Create/Delete/Alter` | Create/delete topics and create partitions | Each operation governs a different topic-management action. |
| `Topic:Read/Write/Describe` | Fetch/produce, metadata, and offset lookup | Record access does not grant consumer-group access. |
| `Topic:DescribeConfigs/AlterConfigs` | Read or change topic configuration | Keep inspection separate from modification. |
| `Group:Read/Describe/Delete` | Join/offset, describe, or delete consumer groups | A consumer using group management needs Group access in addition to Topic access. |
| `TransactionalId:Write/Describe` | Initialize, send, and end transactions; find the coordinator | Transactional producers need access to the TransactionalId and related Topics. |
| `DelegationToken:Describe` | Describe a delegation token | Token creation, renewal, and expiry follow additional token-specific rules. |

Offset commits may check both Group and Topic; transactions may check TransactionalId, Topic, and Group. Kafka 4.4 documentation maps individual API keys to their precise operation/resource checks. Use this table to reason about the first permission to inspect; when a request fails, use the denied request and client/broker version to find the exact rule.

The CLI shortcuts `--producer` and `--consumer` create a common group of ACLs but may also grant Describe or Create. List what they create and keep only permissions the application needs.

## 34. Example: restrict the blue tenant's producer to its own topic

Suppose authentication creates the principal `User:tenant-blue-writer`. If the service only needs to write to `orders-blue`, grant `Topic:Write` on that exact topic. The same principal can authenticate while a request to `orders-red` is denied because the resource does not match. This is a resource permission, not a rule based on a name displayed inside the application.

A current CLI example uses `--bootstrap-server` and a protected configuration file for the admin client:

```sh
bin/kafka-acls.sh --bootstrap-server broker.example:9092 \
  --command-config admin.properties \
  --add --allow-principal User:tenant-blue-writer \
  --operation Write --topic orders-blue
```

If every blue-tenant topic follows the `tenant-blue-` prefix, a `PREFIXED` ACL can cover those topics without opening access to another tenant. Before using a prefix or wildcard, check the naming convention, principal mapping, and other ACLs that affect the resource. The book's CLI uses `--zookeeper` for ACL administration; that belongs to its ZooKeeper model and must be replaced by the current tool when using Kafka 4.4 KRaft.

## 35. Literal, prefixed, and wildcard patterns determine resource-name scope

`LITERAL` matches the exact name. `PREFIXED` matches names that start with the given prefix. A literal wildcard `*` may apply to every resource of that type. These patterns let you choose between a narrow permission for one topic and a manageable permission for a family of topics.

A prefix is safe when only the intended team can create names in that range. If any team can create `tenant-blue-*`, the prefix ACL is no longer a tenant boundary. A wildcard is often broader than expected, especially when new resources are created later.

`--list` on a literal name shows ACLs attached directly to that pattern; wildcard or other prefix ACLs may still affect it. Kafka CLI supports `--resource-pattern-type match` to find literal, wildcard, and prefixed patterns that apply to a resource. Before removing an ACL, check its scope the same way; a broad removal may revoke permissions for many clients.

## 36. Without an authorizer access is open; with ACLs the default is deny

Two different configurations are often confused:

- If no authorizer is configured, Kafka does not apply ACL authorization; an authenticated principal may have full access.
- If an authorizer is enabled, a resource with no matching ACL is denied to ordinary principals by default. `super.users` are an exception and bypass ACL checks.

`allow.everyone.if.no.acl.found=true` changes the second behavior for a resource without ACLs: every principal can access that resource. If the resource has ACLs, those rules still apply. This can help with a phased authorization rollout, but a new topic without an ACL may be open to every client; production usually keeps the default-deny setting.

A superuser is not simply a user with one broad ACL: a principal in `super.users` bypasses ACL checks, including Deny. The book uses semicolons to separate entries because certificate distinguished names may contain commas. Keep the list short, protect its credentials carefully, and define a revocation process; a Deny ACL cannot contain a compromised superuser. Changing the superuser list in broker configuration must be rolled out according to how that setting is loaded; the book requires broker restarts for the change to take effect.

## 37. Kafka 4.4 KRaft uses StandardAuthorizer instead of the book's ZooKeeper example

The book describes `AclAuthorizer`, ACL caches in brokers, and a ZooKeeper watcher for updates. Kafka 4.4 KRaft uses `org.apache.kafka.metadata.authorizer.StandardAuthorizer`; ACLs are stored in cluster metadata, and the authorizer must be configured on the relevant nodes, including brokers and controllers.

In KRaft, some administrative requests received by a broker are forwarded to the controller with the client's principal. The controller authenticates the forwarded request from the broker and then authorizes the inner action. Therefore, the controller listener must be configured and isolated correctly; it is not a listener for application clients to connect to directly.

The book's principal/resource/operation model still explains permissions. But do not copy its authorizer class, ZooKeeper connection, or `--authorizer-properties zookeeper.connect=...` command into Kafka 4.4. Use `kafka-acls.sh --bootstrap-server` or the current Admin API. A custom principal in KRaft must support serialization/deserialization so Kafka can forward its identity through the controller. Configure an authorizer at the server layer when changing authorization behavior; do not confuse the authorizer class with a per-operation callback.

## 38. A custom authorizer extends permission decisions, but runs inside the broker

A custom authorizer can use groups or roles from LDAP or an identity service when deciding access. One Java example in the book permits `CREATE_ACLS` and `DELETE_ACLS` only on the `INTERNAL` listener; the same requests from another listener are denied, while other decisions are delegated to the existing authorizer. The next Scala example keeps group/role maps in memory, expands a request principal to include its direct identity and its groups/roles, then checks applicable ACLs. This makes listener and identity additional conditions without replacing the whole ACL model.

In the group/role example, the authorizer creates a request context for each principal while preserving request metadata such as the listener, API type, client, and source address. It then checks the original principal plus its groups and roles, and allows the request if any context has a matching ACL. There is an important limitation: the example does not support `Deny` ACLs for groups or roles. If one principal receives an allow through one group and a deny through another, do not assume the example resolves that conflict as intended. Define precedence explicitly and test permission combinations before using RBAC.

The cache avoids an LDAP lookup for every request, but creates a revocation delay: if a user is removed from a group while the cache is stale, old access remains. Define synchronization intervals, failure behavior when the identity service is unavailable, decision auditing, and cache refresh. Fail closed usually protects data better but may block traffic; fail open keeps availability but can expose data.

In Kafka 4.4, an authorizer receives `AuthorizableRequestContext` with the authenticated principal, client IP, listener, security protocol, and API request type, plus the actions to check. `authorize` runs synchronously on the request thread and is designed for local ACL/cache lookups; blocking that thread on a remote service can stall requests and increase broker latency. The API requires a thread-safe implementation; ACL create/delete calls may complete asynchronously, and `start` must report readiness per listener before the broker accepts requests.

Because an authorizer runs inside the broker process, an unsafe plugin or bug can affect the entire cluster. If a KRaft cluster uses custom principals, the implementation must also serialize and deserialize them. Write a custom authorizer only when ACLs, prefixes, and naming rules cannot meet the requirement; measure latency, protect the plugin, and exercise failure behavior of the group/role store before rollout.

## 39. Least privilege depends on a well-managed identity lifecycle

Grant access only to the data an application needs. A producer does not need to read every topic; a consumer does not need to create or delete topics; and a service should not use an employee's personal credential. In a large organization, naming conventions such as `sales-` and `billing-`, combined with prefixed ACLs, can group permissions by data area instead of creating one ACL per topic. Prefixes can work with groups or roles, provided the naming scheme cannot let one group reach another group's area by accident.

Revoke permissions when responsibilities change and remove ACLs when a principal no longer exists. A long-lived connection may continue to send requests after an identity is removed from the identity system; the book suggests a deny ACL to prevent an old principal from inheriting access through a wildcard allow. Treat this as a control to design and verify against the running Kafka version's semantics, not as a replacement for connection closure or reauthentication.

One service account per workload keeps an application independent of an employee's account, while short-lived tokens reduce how long an exposed secret can be used. A service account shared across unrelated workloads makes auditing harder and limits tenant isolation. Balance credential count against permission scope and accountability; do not reuse a principal across different users or workloads, because old ACLs and connections can keep access alive longer than intended.

## 40. Audit logs show decisions; request logs show requests

Kafka has separate loggers for authorization and requests. In the book's example, `kafka.authorizer.logger` and `kafka.request.logger` are configured independently in `log4j.properties`: authorizer logging at <code>INFO</code> records denied actions, while <code>DEBUG</code> may include allowed actions too. Request logging at <code>DEBUG</code> identifies the principal, client host, and request; <code>TRACE</code> can record the full request. File names and logger configuration depend on the Kafka distribution version, so do not copy the book's Log4j configuration into a newer release without checking that release's documentation.

Choose log retention, storage, and reader permissions to meet investigation needs. A broker-local log may disappear when its host fails, or an attacker with host access may erase it. Environments that need durable audit records should forward them to a separate, harder-to-modify system.

Authentication-failure and authorization-denial metrics help detect broken credentials or unusual access. Audit metadata in a message header can connect it to a business trace, but a producer-supplied header does not prove who created it. If it is evidence, authenticate its source and protect its integrity; end-to-end encryption can protect the metadata across trust domains.

## 41. The book's ZooKeeper material needs to be translated to today's KRaft boundary

Kafka 2e explains how to protect ZooKeeper because clusters at the time stored metadata and ACLs there. This material helps explain the security boundary in a ZooKeeper-based Kafka deployment; it is not configuration guidance for Kafka 4.4, which uses KRaft and a controller-managed metadata quorum.

In the book's architecture, ZooKeeper must be restricted to the internal network because coordination data directly affects cluster availability. SASL/Kerberos authenticates a broker with a principal and keytab; the JAAS file has separate login sections for the ZooKeeper server and broker client, while `authProvider` enables SASL on the server. The book also presents SASL/DIGEST-MD5 for username/password authentication, but warns to use it only with TLS and not as a production choice. Current ZooKeeper documentation separately warns about its digest ACL scheme, which sends the password during authentication and stores an unsalted SHA-1 hash; do not turn that warning into a claim about the internals of SASL/DIGEST-MD5. Choose a supported mechanism that protects credentials and fits current policy.

A broker's Kerberos principal may include its hostname and realm. The ZooKeeper configuration in the example removes both so ACLs see all brokers as the same principal. This deliberately collapses identities: if permissions or audit need to distinguish brokers, do not remove host and realm mechanically.

The server and broker client have separate configuration roles. ZooKeeper loads a JAAS `Server` entry, enables SASL, and configures its certificate; the broker loads a JAAS `Client` entry and enables TLS when connecting to ZooKeeper. The JVM property `-Djava.security.auth.login.config=/path/to/jaas.conf` points to the login file. This shortened example has separate entries; each process loads the entry it needs:

```text
Server {
  com.sun.security.auth.module.Krb5LoginModule required
  useKeyTab=true storeKey=true
  keyTab="/path/to/zk-server.keytab"
  principal="zookeeper/zk1.example.com@EXAMPLE.COM";
};

Client {
  com.sun.security.auth.module.Krb5LoginModule required
  useKeyTab=true storeKey=true
  keyTab="/path/to/kafka-broker.keytab"
  principal="kafka/broker1.example.com@EXAMPLE.COM";
};
```

The server configuration below shows property names and paths only; substitute deployment-specific values, keep passwords out of public source/configuration, and check the documentation for the exact version:

```properties
# ZooKeeper server: SASL/Kerberos and TLS listener
authProvider.sasl=org.apache.zookeeper.server.auth.SASLAuthenticationProvider
authProvider.x509=org.apache.zookeeper.server.auth.X509AuthenticationProvider
kerberos.removeHostFromPrincipal=true
kerberos.removeRealmFromPrincipal=true
secureClientPort=2181
serverCnxnFactory=org.apache.zookeeper.server.NettyServerCnxnFactory
ssl.keyStore.location=/path/to/zk-server.p12
ssl.keyStore.type=PKCS12
ssl.trustStore.location=/path/to/zk-clients.p12
ssl.trustStore.type=PKCS12
```

The ZooKeeper server process loads a JAAS `Server` entry such as `Krb5LoginModule` with its own keytab/principal. The Kafka broker process separately loads a `Client` entry using the broker keytab/principal. Keep those identities and files scoped to the process that needs them.

TLS protects the connection to ZooKeeper. The server certificate must match the hostname used by the client. The server needs a keystore and truststore; a broker needs a truststore to verify the server and a keystore only when client-certificate authentication is enabled. The book's client properties include `zookeeper.ssl.client.enable=true`, `zookeeper.clientCnxnSocket=org.apache.zookeeper.ClientCnxnSocketNetty`, and `zookeeper.ssl.truststore.location`; add `zookeeper.ssl.keystore.location` when ZooKeeper requires a client certificate. If SASL and mutual TLS are both enabled, one connection can carry a SASL principal and a certificate principal. The book's ZooKeeper ACL model grants access when any principal associated with the connection has permission, so reason about the two mechanisms as two identities that can each grant access, not as two checks that must both pass.

At the authorization layer, `zookeeper.set.acl=true` makes a broker set ACLs on znodes it creates. Ordinary metadata is more broadly readable but writable only by brokers; sensitive paths such as SCRAM credential data need their own protection. ZooKeeper ACLs attach to individual nodes rather than propagating through an entire tree, so inspect child nodes and paths created by applications too.

The underlying principles still apply: protect the metadata plane, authenticate internal nodes, restrict network access, and prevent ordinary clients from reaching coordination infrastructure. In KRaft, protect the controller listener and metadata access; enable SASL/TLS on broker-controller or inter-broker paths when required by the threat model, and keep those listeners on restricted internal networks. Kafka 4.4 stores ACLs in the metadata quorum through `StandardAuthorizer`; it has no step to enable SASL, TLS, or ACLs on ZooKeeper as in the book's historical configuration.

If you still operate a Kafka release that uses ZooKeeper, follow documentation for that release. Securing ZooKeeper in that deployment is a separate concern, not a KRaft setup step.

## 42. Kafka cannot protect against an administrator the system already trusts

A threat model must cover the whole system, not just one broker or listener. List threats from outside and inside the organization, assess their risks, document and prioritize them, and choose a mitigation for each. If the system stores PII or other sensitive data, compliance requirements belong in scope too. The book introduces the principle but does not teach a specific threat-modeling method.

A threat model should say who the adversary is: an unauthenticated network client, an authenticated user with limited permissions, an insider, a compromised broker, or an administrator with host access. Kafka can control client principals and encrypt traffic; an operator with shell or root access to a broker can often read logs, change ACLs, or load code into the process.

JMX, Admin APIs, inter-broker and controller listeners, filesystems, backups, and the JVM classpath are all part of the attack surface. Plugins such as an authorizer, serializer, config provider, or callback handler execute code inside Kafka; installing one is a trust decision. Additional platform controls include firewalls, restricted read permissions for configuration, key-store, trust-store, and Kerberos keytab files, and—where needed—encryption for volumes holding logs and metadata. A cleartext password in a file can still leak when the file is copied, committed, or logged.

Disk encryption protects a stolen device but not an administrator reading data from a running broker. If you need protection from platform operators too, consider message-level encryption and keep key management in a separate trust domain.

## 43. Do not leave secrets in broadly readable configuration files or logs

Client and broker properties may contain passwords, tokens, keystore paths, and private-key passwords. File permissions limit who can read a file, but do not prevent a secret from being committed to Git, attached to a ticket, printed in a log, or copied to a build machine.

Kafka ConfigProvider lets configuration values come from an external source. Kafka 4.4 has `FileConfigProvider`, `DirectoryConfigProvider`, and `EnvVarConfigProvider`; file providers can be restricted with `allowed.paths`, while the environment provider can be restricted with `allowlist.pattern`. A provider retrieves values from a source: it does not encrypt that source, manage a secret's lifecycle, or decide who can read the backing file. A custom ConfigProvider runs inside Kafka, so load only trusted plugins and restrict the paths and environment variables it can access.

The book's example follows a concrete flow: the client names a `gpg` provider; the provider reads `PASSPHRASE`, runs GPG to decrypt the whole file, parses it as Java properties, and returns only the keys requested by the caller. Its key-filtering method preserves the source data's TTL. If reading or decryption fails, it throws so configuration does not continue as though the credential had been retrieved. The encrypted file may contain `username` and `password`; the client refers to individual keys like this:

```properties
config.providers=gpg
config.providers.gpg.class=com.example.GpgProvider
username=${gpg:/path/to/credentials.props.gpg:username}
password=${gpg:/path/to/credentials.props.gpg:password}
```

The book illustrates file encryption with `gpg --symmetric --output credentials.props.gpg --passphrase "$PASSPHRASE" credentials.props`. This is a source-edition example, not a command to copy into production: a passphrase passed as a process argument may be exposed in process listings or monitoring tools. The Java sample also runs GPG as a subprocess and holds plaintext while parsing the file; passing the passphrase through the environment does not automatically make it secret. File paths, read permissions, logs, memory, rotation, and failure behavior all need separate design.

The lesson is that Kafka has an extension point for loading secrets; the provider does not manage the secret lifecycle or encrypt its source. Kafka 4.4 also requires `ConfigProvider` implementations to support concurrent calls safely; a custom provider must manage its state and caches safely when requests overlap. A production implementation should use an evaluated secret store/provider, restrict read access, keep secrets out of command history and logs, and define refresh and failure behavior.

A secret manager should handle owners, expiry, audit, rotation, and read access. Do not assume an environment variable is automatically secret; another process with sufficient privileges, a crash dump, or tooling may still expose it.

## 44. Dynamic configuration passwords have a separate encryption mechanism

In the book's ZooKeeper model, a broker can store some sensitive dynamic settings—such as a listener keystore password—in ZooKeeper in encrypted form. `password.encoder.secret` and the encoder parameters are used when writing the value; the encoder secret is not stored alongside it in ZooKeeper, so brokers need the appropriate secret to decrypt it. This keeps that password out of `server.properties` in cleartext, but does not encrypt every setting, Kafka log, message, or disk. The encryption secret itself needs separate protected storage and access control.

The book illustrates writing a broker keystore password to ZooKeeper with a command like this:

```sh
kafka-configs.sh --zookeeper <zk-host>:2181 --alter \
  --entity-type brokers --entity-name <broker-id> --add-config \
  'listener.name.external.ssl.keystore.password=<keystore-password>,password.encoder.secret=<encoder-secret>'
```

This is the ZooKeeper-era syntax from the book, not a current KRaft deployment command. The example uses placeholders; never put real secrets in command arguments, shell history, or logs.

The book describes changing from an old secret to a new one through a rolling restart: a broker decrypts stored configuration with the old secret and re-encrypts it with the new one. Protect both secrets during the transition, keep a recoverable configuration copy, and verify that brokers can read the values after startup. The book's `kafka-configs.sh --zookeeper` command belongs to ZooKeeper-based Kafka; check the exact Kafka release separately.

**Kafka 4.4 KRaft boundary:** the `password.encoder.*` settings have been removed. Kafka 4.4's *KRaft vs ZooKeeper* page says sensitive data is stored in metadata records and is not encrypted by Kafka itself. Therefore, do not use `password.encoder.secret` as at-rest protection for KRaft. Protect metadata with filesystem or volume encryption and platform access controls; load application secrets from a separately managed source.

Kafka 4.4 documentation currently conflicts on this point: its *Security Model* page still says dynamic broker configuration is encrypted in the metadata log with `password.encoder.secret`, while *KRaft vs ZooKeeper* lists `password.encoder.*` as removed and says KRaft data is not encrypted by Kafka; the Kafka 4.4 Broker Configs page no longer lists the encoder settings either. This note follows the mode-specific KRaft difference page and the current broker configuration list. Before deployment, check the exact Kafka release; do not infer that KRaft metadata is encrypted from the general Security Model sentence.

## 45. Availability is also a security goal

A user with valid access can still send requests too quickly, open too many connections, or force brokers to process repeated handshakes. Quotas, connection limits by listener or IP, authentication failure delays, and monitoring can distribute resources fairly and limit some denial-of-service scenarios.

Dependencies such as KDC, DNS, OAuth issuer/JWKS endpoint, KMS, secret store, and metadata quorum also affect the ability to connect or decrypt data. Monitor latency, refresh failures, token expiry, handshake errors, and controller reachability so you can tell a Kafka problem from an identity or key service outage. In the book's ZooKeeper deployment, metadata is safe only when ZooKeeper is also network-restricted and protected with TLS, SASL, and ACLs; KRaft moves the metadata boundary to the controller quorum.

Limits set too low can cause an outage for legitimate workloads. Base them on traffic volume, connection counts, and reconnect behavior; protecting availability does not mean blocking as much as possible.

## 46. Trace one write from the blue tenant to a deny decision

Suppose a blue-tenant producer opens a <code>SASL_SSL</code> connection, the broker validates its OAuth token, creates the principal <code>User:tenant-blue-writer</code>, and receives a record for <code>orders-blue</code>. TLS protects the bytes in transit; SASL authenticates the identity; StandardAuthorizer checks for Topic Write.

If the same producer sends to <code>orders-red</code>, authentication still succeeds and TLS is still valid. But no ACL matches that resource, so the authorizer rejects the request. If the user is deleted from the identity provider, the existing connection may remain open until reauthentication or disconnection; an ACL deny and a connection revocation address different states.

Now change one condition: use <code>SASL_PLAINTEXT</code> instead of SASL_SSL. The principal and ACL can remain unchanged, but the token is no longer encrypted in transit. Correct permissions do not make up for missing confidentiality.

## 47. Check yourself: does TLS limit who can write to a topic?

A producer uses TLS, the broker certificate is valid, and the client certificate is valid. The producer sends a record to another tenant's topic. No ACL has allowed or denied this operation yet. Should the broker allow the write?

**Answer:** TLS verifies the connection and encrypts traffic; it does not grant tenant-level permissions. Kafka needs to create a principal from the certificate and have an authorizer check that principal's Write permission on the exact topic. With StandardAuthorizer's default-deny behavior, an ordinary user without a matching allow ACL is denied. If <code>allow.everyone.if.no.acl.found=true</code> is set, a resource with no ACL may be open to everyone, so do not use that setting to isolate production tenants.

## 48. Check yourself: does revoking a password immediately close an old connection?

An application authenticated with SASL/PLAIN this morning. At noon, an administrator removes its password from the credential store. Can the application still send requests over its existing connection?

**Answer:** It may. Authentication already occurred when the connection opened; removing the password usually prevents a new login but does not necessarily close an existing connection immediately. Reauthentication limits how long the old connection can use the credential; an ACL can block operations for the principal; closing the connection is a separate response step. Choose based on urgency and the impact on the client.

## 49. Design security by starting with flows and identities

Before opening listeners, draw clients, brokers, controllers, KMS, identity providers, admin tools, and record paths. For every flow, identify the network boundary, protocol, principal, resource, operation, key or secret owner, audit log, and failure behavior.

Then configure a secure listener, verify hostnames, principal mapping, minimum ACLs, and client metadata endpoints. Roll out in stages, monitor authentication failures, ACL denials, and ISR, and then close the old listener. Finally, check rotation, revocation, log retention, backup encryption, controller networking, and JMX.

A good design can answer: **who is connecting, what proves that identity, what may the principal do, where is the record protected, and how long would revocation take if a credential were exposed?**

## 50. Summary

The cost of a data breach includes isolating and resolving it, service outages while fixes are applied, possible regulatory penalties, and long-term reputational damage. The book therefore summarizes security by the goals that must be protected across the data flow, rather than treating one setting as a solution to every risk.

| Goal | Protection layer | Boundary to remember |
| --- | --- | --- |
| Authenticate the client | SASL or TLS with a client certificate | Reauthentication limits how long an exposed credential remains usable; authentication does not grant topic permissions |
| Authenticate the server | TLS with hostname verification; some SASL mechanisms provide mutual authentication | The client must verify it reached the right broker, not merely that the connection is encrypted |
| Protect data in transit | TLS | Does not encrypt log segments, metadata, or backups on disk |
| Control operations | A custom authorizer or built-in ACLs | In the book's model, the authorizer checks client and broker operations; permissions do not encrypt payloads or protect against a trusted operator |
| Protect data at rest | Volume encryption or encryption before producing a message | Volume encryption does not stop an operator; message encryption prevents brokers from reading payloads |
| Integrity | TLS on a connection; digital signatures or end-to-end mechanisms when needed | TLS protects one transport hop; end-to-end signatures cover a broader path |
| Traceability | Authorizer logs, request logs, and metrics | Producer-supplied headers do not prove their own origin; logs also need suitable protection and retention |
| Availability | Quotas, connection limits, KRaft-controller or ZooKeeper protection | Bad limits or a failed identity/key dependency can also cause an outage |
| Configuration secrets | ConfigProvider or a secret store | A provider retrieves values; it does not manage secrets or encrypt the backing store |

TLS does not replace ACLs. ACLs do not encrypt a disk. Disk encryption does not prevent an administrator from reading data through a broker. A short-lived token does not automatically close an old connection. With Kafka 4.4 KRaft, sensitive metadata is not encrypted by Kafka itself; storage and secret protection must be provided by the platform or application layer.

No single set of settings fits every use case. Choose mechanisms for the risk of each flow, combine Kafka's built-in options and extension points with the organization's existing security infrastructure, and secure the platform beneath Kafka as well.

Book source: *Kafka: The Definitive Guide*, second edition, Chapter 11, PDF pp.420–481. Figures 11-1 (p.422) and 11-2 (p.459), and Table 11-1 (pp.464–465), were also inspected visually. Current models and APIs were checked against Kafka 4.4: [Security Overview](https://kafka.apache.org/44/security/security-overview/), [Listener Configuration](https://kafka.apache.org/44/security/listener-configuration/), [Encryption and Authentication using SSL](https://kafka.apache.org/44/security/encryption-and-authentication-using-ssl/), [Authentication using SASL](https://kafka.apache.org/44/security/authentication-using-sasl/), [Authorization and ACLs](https://kafka.apache.org/44/security/authorization-and-acls/), [RFC 5802 SCRAM](https://www.rfc-editor.org/rfc/rfc5802.html), [RFC 7628 OAUTHBEARER](https://www.rfc-editor.org/rfc/rfc7628.html), [Security Model](https://kafka.apache.org/44/security/security-model/), [KRaft vs ZooKeeper](https://kafka.apache.org/44/getting-started/zk2kraft/), [Kafka Design](https://kafka.apache.org/44/design/design/), [Incorporating Security Features in a Running Cluster](https://kafka.apache.org/44/security/incorporating-security-features-in-a-running-cluster/), [Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/), [Configuration Providers](https://kafka.apache.org/44/configuration/configuration-providers/), [ConfigProvider API](https://kafka.apache.org/44/javadoc/org/apache/kafka/common/config/provider/ConfigProvider.html), [Authorizer API](https://kafka.apache.org/44/javadoc/org/apache/kafka/server/authorizer/Authorizer.html), [KafkaPrincipalSerde API](https://kafka.apache.org/44/javadoc/org/apache/kafka/common/security/auth/package-summary.html), [ZooKeeper Security](https://zookeeper.apache.org/security/), and [NIST Message Authentication Codes](https://csrc.nist.gov/projects/message-authentication-codes). Kafka 4.4 documentation conflicts about `password.encoder.*` in KRaft; the note records this disagreement rather than silently inferring a resolution. CLI commands and configuration shown in the note are illustrative examples; no Kafka cluster was run.
