---
title: "Wi-Fi: association, contention, and airtime"
category: "Network"
tags: ["network", "wifi", "802.11", "wireless"]
description: "Follow a client from scanning and authentication to association, then understand CSMA/CA, retries, and airtime fairness."
updated: 2026-10-29
sources:
  - title: "IEEE Standard for Wireless LAN MAC and PHY (IEEE 802.11-2024)"
    url: "https://standards.ieee.org/ieee/802.11/10548/"
  - title: "WPA3 and Wi-Fi Enhanced Open (Android Open Source Project)"
    url: "https://source.android.com/docs/core/connect/wifi-wpa3-owe"
  - title: "Wi-Fi Security Guidelines (Wireless Broadband Alliance)"
    url: "https://wballiance.com/wba-wi-fi-security-guidelines/"
  - title: "Mapping Diffserv to IEEE 802.11 (RFC 8325)"
    url: "https://www.rfc-editor.org/rfc/rfc8325.html"
  - title: "Linux Wireless: IEEE 802.11n aggregation"
    url: "https://wireless.docs.kernel.org/en/latest/en/developers/documentation/ieee80211/802.11n.html"
  - title: "Linux kernel: mac80211 aggregation sessions"
    url: "https://www.kernel.org/doc/html/latest/driver-api/80211/mac80211-advanced.html"
translationKey: "network/wifi-association-and-airtime"
---

A Wi-Fi client scans beacons, selects an access point and SSID, authenticates, and associates before exchanging frames. WPA3-Personal/SAE or WPA3-Enterprise with 802.1X/EAP protects access according to the network profile; association does not mean the client already has an IP address or DNS configuration.

In infrastructure mode, an AP and its associated stations form a **BSS**. Multiple BSSs connected through a distribution system can form an **ESS**, often advertising one SSID so clients can move between APs. An SSID is a network name, not a secret or proof of identity. Management frames handle scanning, beacons, authentication, and association; control frames coordinate transmission and acknowledgments; data frames carry higher-layer traffic. An 802.11 header can contain several addresses because frames may travel between a station, AP, and distribution system; it is not simply a wireless Ethernet header.

An **IBSS** is an ad hoc network in which stations communicate within one BSS without an AP. Infrastructure BSSs and ESSs are more common in AP-based networks; multiple APs advertising one SSID do not by themselves guarantee seamless roaming, because client, security, and roaming policies also matter.

## Reading an 802.11 header

Frame Control identifies the version, frame type/subtype, and flags such as `To DS`, `From DS`, `Retry`, `More Fragments`, `Power Management`, and `Protected Frame`. A data MPDU commonly contains the following fields; the subtype and direction determine which optional fields appear:

| Field | Common size | Role |
| --- | --- | --- |
| Frame Control | 2 bytes | Frame type/subtype and control flags |
| Duration/ID | 2 bytes | Channel reservation for NAV, or an ID meaning in some frames |
| Address 1–3 | 6 bytes each | Receiver/transmitter, BSSID, source, or destination depending on DS flags |
| Sequence Control | 2 bytes | Sequence and fragment numbers for duplicate detection, ordering, or reassembly |
| Address 4 | Additional 6 bytes when needed | Appears on a forwarded WDS path when both `To DS` and `From DS` are set |
| QoS Control | Additional 2 bytes in QoS frames | TID/access category and some QoS/acknowledgment controls |
| HT Control | Additional 4 bytes when used | Extended control information for the relevant capabilities |
| Frame body and FCS | Variable; FCS is 4 bytes | MAC payload and frame error detection |

`Address 1` is commonly the receiver on the current hop; `Address 2` is commonly the transmitter. `Address 3` may be the BSSID or the original source/destination, depending on the DS flags. When `To DS=1` and `From DS=1`, `Address 4` carries the remaining endpoint address in a frame forwarded between APs/bridges. Read the direction flags before assigning meaning to each MAC; the first address is not always the IP destination, and the last is not always the client.

Sequence Control does not replace TCP sequence numbers: it numbers 802.11 link frames/fragments. Duration is also not payload time; receivers use reservation information to update NAV. The preamble and PLCP header belong to the over-the-air PHY transmission, outside the MAC header listed above.

## CSMA/CA

Radio cannot detect a collision while transmitting as easily as classic wired Ethernet. 802.11 uses Carrier Sense Multiple Access with Collision Avoidance: a station listens, waits a random backoff, and acknowledges frames at the link layer. Collisions and interference cause retries that consume airtime.

A hidden node may let two clients that cannot hear each other transmit to the same AP. RTS/CTS can reduce this problem in some conditions, at the cost of additional overhead.

Stations use **physical carrier sense** (the radio reports channel busy through CCA) and **virtual carrier sense**: they read the Duration field of a frame and set a Network Allocation Vector (NAV) timer to defer access. After the channel remains idle for the required inter-frame spacing, a station chooses a random backoff from its contention window. The counter decreases only while the medium stays idle. After a successful unicast, the receiver sends a link ACK after SIFS; without an ACK, the sender retries with a larger backoff. Multicast and broadcast usually do not get this kind of ACK, so their reliability differs from unicast.

Optional RTS/CTS tells stations that hear the sender or receiver how long the channel is reserved, helping with hidden nodes. It also adds frames and channel time; its value depends on frame size, density, and topology.

Wi-Fi can **fragment** a large frame into smaller pieces so only a failed piece needs retransmission, but each piece has its own header and ACK. In good conditions this adds overhead. **Aggregation** addresses a different cost: instead of paying channel-contention and transmission-preamble costs for each small packet, a sender combines several pieces of data into one transmission. There are two ways to aggregate; they differ in where the data is combined and what must be sent again after an error.

### A-MSDU and A-MPDU have different error boundaries

**A-MSDU** combines multiple MSDUs as subframes inside one MPDU. Each subframe carries a destination address, source address, length, and payload; the MPDU shares one 802.11 MAC header and one Frame Check Sequence (FCS). Because the whole MPDU has one FCS, the receiver can tell whether the MPDU is valid but cannot acknowledge its subframes independently. If the FCS reports an error, the MPDU containing the entire aggregate must be sent again.

**A-MPDU** combines multiple complete MPDUs in one PHY transmission. Each MPDU keeps its own MAC header and FCS; a delimiter separates MPDUs, with padding when needed for alignment. A Block Ack returns a bitmap showing which sequence numbers arrived. The sender can retransmit a missing or failed MPDU without sending the MPDUs that were already acknowledged.

| Comparison | A-MSDU | A-MPDU |
| --- | --- | --- |
| Where does aggregation happen? | Multiple MSDUs are inside one MPDU | Multiple MPDUs are sent in one transmission |
| Headers and FCS | One 802.11 MAC header and one FCS for the aggregate | Each MPDU has its own header/FCS; each also has a delimiter and may need padding |
| Unit retransmitted after an error | The whole MPDU, including every subframe | The MPDU not confirmed by the Block Ack |
| Trade-off | Fewer headers; one error can resend several payloads | More header/delimiter overhead; selective retransmission is possible |

#### Calculate the overhead in a small model

Assume four payloads of 498 bytes each. To compare structure only, assume a 30-byte 802.11 MAC header, a 14-byte A-MSDU subframe header (6-byte destination + 6-byte source + 2-byte length), a 4-byte FCS, and a 4-byte A-MPDU delimiter; all pieces are aligned, so no padding is needed. Ignore the preamble/PLCP, ACKs, inter-frame spacing, encryption, and other PHY-dependent costs.

- A-MSDU: `30 + 4 × (14 + 498) + 4 = 2,082 bytes`.
- A-MPDU: `4 × (30 + 498 + 4 + 4) = 2,144 bytes`.

In this clean model, A-MSDU saves 62 bytes because it does not repeat a full MAC header for each payload. This is only an overhead comparison under the stated assumptions; it does not predict real Wi-Fi throughput.

Now add a simple error model: assume each payload independently has a 1% chance of an error on the first transmission, ignore header and ACK errors, and assume the FCS detects every such error. For A-MSDU, the probability that at least one payload fails is `1 − 0.99⁴ ≈ 3.94%`; when it happens, all 1,992 payload bytes must be retransmitted. The expected payload bytes retransmitted after the first attempt are `1,992 × 3.94% ≈ 78.5 bytes`. With A-MPDU, a Block Ack allows retransmitting failed MPDUs individually, so the expected payload bytes retransmitted after the first attempt are `4 × 1% × 498 ≈ 19.9 bytes`. This result holds only for the independent-error model; it excludes ACK loss, later retries, correlated fading, and channel contention time.

The two forms can also be nested if devices support it: an MPDU in an A-MPDU can contain an A-MSDU. The Block Ack then identifies the containing MPDU; if it fails, all subframes in its A-MSDU still have to be retransmitted together. In Linux `mac80211`, a TX Block Ack session is established per station and traffic identifier (TID), and becomes operational only after the peer responds; the receive path uses a reorder buffer for the session. Whether the driver, firmware, or hardware handles each step depends on the device, so the standard's behavior does not imply one identical internal implementation.

## Power saving and airtime access

In power-save mode, a station can turn off its receive radio for part of the time. The AP buffers frames for sleeping stations and indicates pending data in a beacon; a station wakes on schedule, checks, and retrieves its frames. This reduces radio-on time but increases delay and may reduce throughput. AP/station time synchronization helps the client wake for beacons; actual battery use also depends on display, CPU, firmware, and workload.

802.11 QoS maps traffic to access categories such as background, best effort, video, and voice, each with different contention parameters or TXOP. Priority gives a better chance to access the channel; it does not guarantee latency or bandwidth in a noisy or congested environment.

## Airtime matters more than raw bytes

A slow client occupies the channel longer for the same amount of data. More clients competing for a channel, retries, and beacon/management overhead reduce aggregate throughput. A wider channel can increase peak rate but is more exposed to interference and consumes more spectrum.

PHY rate varies with modulation/coding, channel width, spatial streams/MIMO, signal quality, and both endpoints' capabilities. Higher-order modulation carries more bits but is more sensitive to noise; forward error correction trades some raw throughput for error recovery. Wider channels can raise peak rate but leave fewer non-overlapping channels and may increase co-channel interference. For deployment, consider the regulatory domain, bands supported by both AP and clients, measured interference, retry rate, and airtime; verify channel choices against the devices actually in use.

Roaming depends on client/AP policy, signal, and authentication. An application may see packet loss or a latency spike during a roam; TCP retries may mask some of it but user experience can still suffer.

## Security and link-layer limits

For a personal network, WPA3-Personal uses SAE for password-based authentication and protects access; the WPA3 profile requires Protected Management Frames. For an enterprise network, WPA3-Enterprise uses 802.1X/EAP to authenticate each user or device; validate the authentication server certificate and manage identity lifecycles before granting access. Wi-Fi encryption protects the station-to-AP hop; TLS is still needed for end-to-end server authentication and data protection.

The security passage in *TCP/IP Illustrated* also carries a historical lesson: WEP and WPA with TKIP had cryptographic weaknesses. WPA2 with AES was a major improvement, but Personal mode still depends on the passphrase's strength. If an attacker records a suitable authentication handshake, they can test password guesses offline. Limiting failed logins at the access point does not stop this kind of guessing; a weak passphrase remains weak even when traffic is encrypted. WPA3's SAE changes the authentication exchange to better resist this passive offline guessing. Treat WEP/TKIP as obsolete when reading older material, and do not mistake the book's assessment of WPA2 for a current security recommendation.

Wi-Fi mesh lets nodes forward traffic instead of relying on a central AP. It can extend coverage but adds hops, airtime contention, routing, and security requirements. When choosing a mesh system, check whether backhaul is wired or wireless, which channels it shares, client roaming behavior, interoperability, and how firmware is managed and updated.

## Summary

- Association is link-layer state, separate from IP, DNS, and applications.
- Wi-Fi shares radio using contention, backoff, and acknowledgments.
- Retries and interference consume airtime; PHY rate is not useful throughput.
- A slow client can affect shared airtime.
- Roaming can cause short periods of latency or loss.

## Check your understanding

**Does a 600 Mbps Wi-Fi link rate mean an application gets 600 Mbps?** No.

**Does successful association mean DHCP is complete?** No.

**Is a wider channel always better?** No. Interference and spectrum competition can reduce quality.

**There are four payloads. If only one is corrupted, what do the two aggregation forms retransmit?** A-MSDU retransmits the MPDU containing all four subframes because they share one FCS. A-MPDU can retransmit only the failed MPDU if the Block Ack confirms the others. If an A-MSDU is nested inside an A-MPDU MPDU, the retransmission unit is still the MPDU containing that A-MSDU.

## Read next

After a host joins a link, its IP address/prefix and route determine where traffic goes.
