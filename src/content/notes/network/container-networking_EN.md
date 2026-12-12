---
title: "Container Networking: Namespaces, Bridges, and Port Mapping"
category: "Network"
tags: ["network", "containers", "bridge", "nat"]
description: "Trace packets from a container network namespace through veth and bridges to the host, NAT, and external networks."
sources:
  - title: "Bridge network driver: Docker documentation"
    url: "https://docs.docker.com/engine/network/drivers/bridge/"
  - title: "Port publishing and mapping: Docker documentation"
    url: "https://docs.docker.com/engine/network/port-publishing/"
  - title: "Network namespaces, Linux manual page"
    url: "https://man7.org/linux/man-pages/man7/network_namespaces.7.html"
  - title: "Virtual Ethernet Device, Linux manual page"
    url: "https://man7.org/linux/man-pages/man4/veth.4.html"
  - title: "Packet filtering and firewalls: Docker documentation"
    url: "https://docs.docker.com/engine/network/packet-filtering-firewalls/"
  - title: "Networking on Docker Desktop"
    url: "https://docs.docker.com/desktop/features/networking/"
  - title: "Rootless mode: Docker documentation"
    url: "https://docs.docker.com/engine/security/rootless/"
  - title: "Rootless networking troubleshooting: Docker documentation"
    url: "https://docs.docker.com/engine/security/rootless/troubleshoot/"
  - title: "Host network driver: Docker documentation"
    url: "https://docs.docker.com/engine/network/drivers/host/"
  - title: "Container Network Interface specification"
    url: "https://github.com/containernetworking/cni/blob/main/SPEC.md"
  - title: "Overlay network driver: Docker documentation"
    url: "https://docs.docker.com/engine/network/drivers/overlay/"
updated: 2026-10-29
translationKey: "network/container-networking"
---

With a bridge-style network, each container commonly has its own network namespace. A runtime connects that namespace to the host through a datapath such as veth and a bridge, then configures routing, NAT, and firewall policy for the chosen network mode. This is a common model, not a requirement for every container: host networking can share the host's network namespace.

## Veth and bridges

A network namespace separates part of the kernel's network state. So two containers can both see an interface named `eth0` without sharing the same device or routing table.

| Network state | What the namespace separates |
| --- | --- |
| Devices and addresses | The interfaces and IPv4/IPv6 addresses visible inside it. |
| Forwarding | Its routing table and neighbor state used to find the next hop. |
| Filtering and configuration | Firewall rules and many network configuration parameters. |
| Sockets | The TCP/UDP socket port space; the same port can be bound in two different namespaces. |

A veth pair is two virtual Ethernet endpoints connected directly: a packet sent into one endpoint is received by the other. A runtime commonly places one endpoint in the container namespace and the other on the host. If either endpoint is brought down, the pair's link state goes down. A Linux bridge connects multiple Layer 2 ports and forwards frames using learned MAC addresses; the bridge does not itself rewrite IP addresses or replace routing.

On a Linux host running rootful Docker with a bridge network, Docker commonly creates a host bridge, connects each container through a veth pair, and uses masquerading for outbound traffic. With the default configuration, containers on the same user-defined bridge can communicate directly; Docker also provides DNS by container name or alias on this network type. Different bridge networks are isolated by Docker policy, except for allowed flows such as published ports. A container subnet that overlaps a VPN or LAN can make route selection ambiguous, so reserve non-overlapping ranges.

Figure 17-1 in *How Linux Works* shows three boundaries worth tracking: the container's `eth0` is inside its own network namespace; one end of a veth pair connects it to a host peer; that peer connects to the `docker0` bridge in the container subnet. The bridge forwards frames among Layer 2 ports. When a packet is sent to the bridge gateway to reach another network, the host handles routing and may apply NAT/masquerading; the bridge does not rewrite the IP address itself.

### Follow a packet out and back

Assume a Linux host running rootful Docker, a container at `172.18.0.5/16`, a bridge gateway at `172.18.0.1`, an external host NIC at `192.0.2.10`, and an application connecting to `203.0.113.20:443`. There is no custom route or port collision in this example. The outbound path is:

| Step | Where the packet is handled | What happens |
| --- | --- | --- |
| 1 | Container network namespace | The destination is outside `172.18.0.0/16`, so the route selects gateway `172.18.0.1`. The packet's IP destination remains `203.0.113.20`. |
| 2 | Host veth and bridge | The frame addressed to the gateway's MAC crosses the veth pair; the bridge delivers it to the host's Layer 3 interface. |
| 3 | Host IP stack | The host looks up a route to `203.0.113.20` and selects the external NIC. If masquerading is enabled, it changes the source IP from `172.18.0.5` to `192.0.2.10` and conntrack records the flow mapping. |
| 4 | Routers and server | The packet continues across the external network. Routers along the way need not know the private container address if the source has been translated. |
| 5 | Return path | The response arrives at the host address matching the NAT state; the host restores destination `172.18.0.5`, looks up a route, and sends it through the bridge and veth into the correct namespace. |

These addresses are only for tracing the mechanism. NAT may also change the source port when needed to distinguish flows, so do not assume that the original port is always preserved. If two containers are on the same subnet and bridge, a container sends a frame directly to the other container's MAC; that flow does not need the gateway or outbound masquerading.

## NAT and port publishing

Outbound masquerading and inbound port publishing are different paths. With Docker's `-p 8080:80`, host port `8080` is forwarded to port `80` in the container; if no host IP is specified, Docker publishes on every host address by default. To make the port reachable only from the host, you can bind it to `127.0.0.1`, but this depends on the Docker version: before Docker Engine 28.0.0, another host on the same Layer 2 segment could still reach some ports bound to localhost.

On Docker bridge networks, publishing a port asks Docker to configure a forwarding path and firewall rules. NAT changes addresses or ports so a flow can reach its destination; firewall policy decides which flows may pass. Therefore, “published” does not prove that a process is listening, a health check passes, or only the intended clients can connect. Docker also supports a routed gateway mode: permitted traffic can go directly to a container IP without NAT, but the external network needs a route to that subnet, and the firewall still decides which ports are open.

Container IPs may change on recreation; service discovery should use service names, a service network, or a control plane instead of hard-coding an IP indefinitely.

Host network mode does not create a separate network address for the container: the container shares the host's network stack, and `-p` has no effect. Rootless Docker instead runs its daemon inside a user namespace; its network path and port forwarding may be handled by RootlessKit with a driver such as `slirp4netns` or `pasta`. Source-IP preservation and port-publishing behavior depend on the driver, configuration, and version.

On macOS Docker Desktop, the Docker Engine runs inside a lightweight Linux VM. The bridge, veth devices, and container IPs are inside that VM; on macOS, published ports pass through Docker Desktop's backend. So you should not assume that `docker0` or Linux veth devices will appear directly in macOS network interfaces.

## Overlays and multiple hosts

An overlay creates a logical network across hosts by wrapping packets inside packets sent over the underlay. The extra headers reduce usable MTU; if the endpoints disagree about MTU or Path MTU Discovery does not work correctly, small packets may pass while larger packets stall or drop. Some overlays offer their own encryption option, but the word “overlay” alone does not mean that payloads are encrypted.

CNI (Container Network Interface) is not a datapath type such as a bridge or overlay. It is a plugin protocol between a container runtime and programs that configure networking: the runtime invokes plugins to add, check, or remove an attachment; the plugin chooses the actual interfaces, addresses, routes, and policy. So learning that a cluster uses CNI is not enough to infer whether it creates a bridge, tunnel, or overlay.

When debugging, first identify the runtime and network mode. Then trace each hop: addresses and routes inside the namespace; the veth pair and bridge state; host routes and neighbors; NAT/conntrack and firewall policy; and finally whether a process is listening on the expected address and port. For overlays, inspect the underlay path and MTU too. With Docker Desktop, remember that part of the path is inside its VM and backend.

## Summary

- A network namespace separates network state; veth connects two network namespaces, and a bridge forwards Layer 2 frames.
- Host routing, NAT, and firewall are separate steps; publishing a port does not mean that the application is healthy.
- Container IPs can change; use service discovery.
- Rootless, host mode, and Docker Desktop may use paths unlike a rootful bridge.
- Overlays add headers and affect MTU; CNI defines a plugin interface, not the datapath.

## Check your understanding

**Does a private container IP mean it cannot be reached from outside?** No. The host can publish a port through NAT/proxy, or the network can route directly to the container IP; routes and firewall policy determine which clients can actually reach it.

**Do two containers on the same bridge need NAT to communicate?** Usually not: when they are on the same subnet, they resolve each other's MAC addresses and exchange frames across the bridge. Traffic to an external network uses the host gateway.

**Does publishing a port mean the application is healthy?** No. It creates a network path to a port; a process may not be listening or may return an application error.

**Why might `docker0` be missing on a Mac even though containers run?** With Docker Desktop, the Engine and bridge are inside a Linux VM; the Desktop backend forwards traffic between the VM and macOS.

**Does an overlay MTU always equal the physical interface MTU?** No. Encapsulation headers reduce usable payload, so inspect the real path MTU.

## Where to go next

Continue with [routing and gateways](/en/notes/network/routing-next-hop-and-gateway/), [Ethernet and switch learning](/en/notes/network/ethernet-frame-mtu-and-switch-learning/), [firewalls and NAT](/en/notes/network/firewalls-nat-conntrack/), and [container namespaces and cgroups](/en/notes/operating-system/container-namespaces-cgroups/) to follow each boundary in more detail.

## References

- [Docker bridge network](https://docs.docker.com/engine/network/drivers/bridge/)
- [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/)
- [Network namespaces](https://man7.org/linux/man-pages/man7/network_namespaces.7.html)
- [veth(4)](https://man7.org/linux/man-pages/man4/veth.4.html)
- [Docker packet filtering and firewalls](https://docs.docker.com/engine/network/packet-filtering-firewalls/)
- [Docker Desktop networking](https://docs.docker.com/desktop/features/networking/)
- [Docker rootless mode](https://docs.docker.com/engine/security/rootless/) and [rootless networking troubleshooting](https://docs.docker.com/engine/security/rootless/troubleshoot/)
- [Docker host networking](https://docs.docker.com/engine/network/drivers/host/)
- [CNI specification](https://github.com/containernetworking/cni/blob/main/SPEC.md)
- [Docker overlay network](https://docs.docker.com/engine/network/drivers/overlay/)
