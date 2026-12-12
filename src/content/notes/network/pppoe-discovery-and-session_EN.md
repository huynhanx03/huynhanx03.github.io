---
title: "PPPoE: finding an access concentrator and opening a PPP session"
category: "Network"
tags: ["network", "pppoe", "ppp", "ethernet"]
description: "Follow PPPoE from discovery to PPP, distinguish authentication from IP connectivity, and calculate the MTU limit."
updated: 2026-10-28
translationKey: "network/pppoe-discovery-and-session"
---

An Ethernet link can connect a device to a provider without identifying which customer has opened a service session. **PPPoE** creates a PPP session between the customer device and the provider's access concentrator (AC). Through that session, the service can run PPP procedures such as link negotiation, subscriber authentication, and IP configuration.

A common example is a home router opening a PPPoE session through a modem or ONT in bridge mode. The modem/ONT forwards frames; the customer router is the PPP endpoint. An Ethernet carrier/link does not mean that the PPPoE session is open, and an open session does not prove that an IP address has been configured.

## Discovery finds an access concentrator

Suppose the router requests the `internet` service. The discovery phase selects an AC and creates a Session ID:

| Message | Path | Meaning |
| --- | --- | --- |
| **PADI** | Client broadcasts | Asks which ACs offer a suitable service. |
| **PADO** | One or more ACs reply by unicast | Each AC names itself and the services it can provide. |
| **PADR** | Client sends by unicast to the selected AC | Requests that the AC open a session for the service. |
| **PADS** | AC replies by unicast | Accepts the request and assigns a Session ID; if the service is unsupported, the response contains an error and Session ID zero. |

PADI/PADO/PADR/PADS are discovery messages and use EtherType `0x8863`. Type-length-value tags can carry a Service-Name and AC-Name. A client may include Host-Uniq to match a response with its request; an AC may use AC-Cookie to reduce some forms of discovery resource abuse. These are metadata and an abuse-control measure, not subscriber authentication.

After PADS, the session is identified by the Session ID together with the Ethernet addresses of both peers. Session traffic uses EtherType `0x8864`, Ethernet unicast, and a payload containing a PPP frame. The Session ID stays fixed for that session; it does not imply that an IP address is ready.

## PPP negotiates the link and configures IP

After discovery, the peers run PPP inside the session:

1. **LCP** negotiates PPP link parameters.
2. If the service requires it, the peers authenticate the subscriber according to provider policy.
3. **IPCP** negotiates IPv4 configuration; **IPv6CP** configures PPP parameters needed for IPv6. A global IPv6 prefix still commonly depends on RAs or the provider's chosen mechanism.
4. The router installs routes and DNS settings from the configuration, then forwards traffic for LAN devices.

If PADI receives no PADO, authentication has not started: check bridging, VLAN/service tags, the AC, and the Ethernet path. If PADS arrives but IPCP/IPv6CP does not open, inspect LCP, authentication, and the network control protocol. If an IP address exists but websites fail, continue with routes, DNS, MTU, and ICMP instead of repeating discovery.

The session can end with **PADT** from either side or when PPP/LCP or the underlying link fails. After PADT ends a session, further PPP frames cannot be sent under the old Session ID; reconnection requires a new session.

## Where does the 1492 MTU come from?

Ordinary Ethernet allows up to 1500 bytes of payload. In PPPoE, that payload also needs a 6-byte PPPoE header and a 2-byte PPP Protocol ID. Therefore, with an Ethernet MTU of 1500:

```text
1500-byte Ethernet payload - 6-byte PPPoE header - 2-byte PPP Protocol ID
= 1492 bytes maximum for the PPP/IP packet
```

That is why PPPoE normally negotiates an MRU/MTU no larger than 1492. If one endpoint assumes 1500 while a PPPoE segment supports only 1492, small packets may work while large packets are fragmented, dropped, or expose a PMTUD failure. Testing only a small ping can miss this problem.

RFC 4638 defines a `PPP-Max-Payload` tag so the two endpoints can announce support for payloads above 1492 during discovery; they still have to negotiate the MRU, and the entire Ethernet path must carry larger frames. This is a conditional capability, not a default supported by every modem, switch, ISP, or tunnel. If the path is not consistent, 1492 remains the safe limit under basic PPPoE.

## A connection does not mean encryption

PPPoE encapsulates PPP over Ethernet; it does not encrypt traffic by itself. PPP authentication can tell a provider which subscriber opened a session, but it does not provide confidentiality for the IP packets that follow. Use application-layer protection such as TLS or an appropriate network-security mechanism; do not infer that a successful PPPoE login means the connection is encrypted.

## Check your understanding

**The router sends PADI but receives no PADO. Should you look for a PPP authentication problem or a discovery problem?** Discovery. Check whether the broadcast crosses the bridge/VLAN, whether the service name is correct, and whether an AC answers on that segment. Authentication has not started.

**The router receives PADS and a Session ID but has no default route. Is PPPoE necessarily broken?** Discovery succeeded, but that does not prove PPP/IP is ready. Check LCP, authentication, IPCP/IPv6CP, and then whether a route was installed.

**A basic PPPoE path carries a 1500-byte Ethernet payload. What is the maximum IP MTU, and when can it be larger?** 1492 bytes, because PPPoE uses a 6-byte header and PPP Protocol ID uses 2 bytes. A larger value requires the client, server, and all relevant Ethernet segments to support an extension such as PPP-Max-Payload.

## Standards references

[RFC 2516: PPP over Ethernet](https://www.rfc-editor.org/rfc/rfc2516.html) describes discovery/session and the 1492 limit; [RFC 4638: PPPoE MRU above 1492](https://www.rfc-editor.org/rfc/rfc4638.html) describes the conditional extension.

## Read next

Within a session, [LCP, authentication, and NCP](/en/notes/network/ppp-link-negotiation-and-encapsulation/) determine what the PPP link negotiated and how IP is configured.
