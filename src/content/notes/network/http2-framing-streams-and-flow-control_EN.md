---
title: "HTTP/2 framing, streams, and flow control"
category: "Network"
tags: ["network", "http2", "grpc", "frames", "streams", "flow-control"]
description: "Follow a call through HTTP/2 frames, streams, both flow-control windows, and the scope of failures."
updated: 2026-11-01
translationKey: "network/http2-framing-streams-and-flow-control"
sources:
  - title: "gRPC Microservices in Go, Chapter 2: gRPC meets microservices"
    url: "https://www.manning.com/books/grpc-microservices-in-go"
  - title: "HTTP/2 (RFC 9113)"
    url: "https://www.rfc-editor.org/rfc/rfc9113.html"
  - title: "gRPC over HTTP/2 protocol"
    url: "https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md"
---

A gRPC call in Go can look like an ordinary function call: build a request, call a client stub, and receive a response or an error. On the network, both endpoints need a way to encode and reassemble that call. HTTP/2 uses frames as its protocol units, groups frames into streams, and lets many streams share one TCP connection. Flow control determines how much data one endpoint is allowed to send. It limits data being delivered to a receiver, but it does not give every stream its own TCP connection.

The note on [HTTP messages, semantics, and connections](/en/notes/network/http-messages-semantics-and-connections/) introduces HTTP/2 at a high level. This note looks more closely at frames, streams, flow-control windows, and failure scope. It helps to understand [TCP as a reliable byte stream](/en/notes/network/tcp-service-byte-stream/) first: TCP delivers bytes in order, while HTTP/2 must identify which bytes belong to each frame and stream.

## 1. Follow one call through the layers

Suppose a client calls a gRPC method named **GetOrder**. Go code creates a structured request; the gRPC library encodes it into bytes using gRPC message framing; HTTP/2 puts those bytes into frames associated with a stream; and TCP carries the frame bytes over a connection.

    Application calls GetOrder
             ↓
    gRPC: metadata and encoded messages
             ↓
    HTTP/2: HEADERS, DATA, and a stream ID
             ↓
    TCP: one ordered byte stream on a connection

Each layer has its own boundaries. A Go struct is not an HTTP/2 frame. A gRPC message does not necessarily fit inside exactly one DATA frame. A TCP segment is how TCP and IP split data for transmission; it is not a message boundary that the application sees. Confusing these boundaries makes packet captures harder to read and encourages us to blame the wrong layer.

## 2. A frame is the basic unit on an HTTP/2 connection

Every HTTP/2 frame begins with a fixed 9-byte header, followed by a variable-length payload. The header contains a 24-bit payload length, an 8-bit frame type, 8 bits of flags, one reserved bit, and a 31-bit stream ID. That totals 72 bits, or 9 bytes. The length field excludes the 9-byte header.

| Field | What it tells the receiver |
|---|---|
| Length | How many bytes are in the frame payload |
| Type | How to interpret the payload |
| Flags | Whether a type-specific condition applies |
| Stream ID | Whether the frame belongs to a stream or the connection |
| Payload | Content whose format depends on the frame type |

Stream ID zero is reserved for frames that apply to the connection as a whole, such as some SETTINGS or WINDOW_UPDATE frames. A nonzero stream ID associates a frame with one stream. The frame header does not contain the HTTP method or business data; the payload’s meaning depends on its type.

The default maximum payload size is 16,384 bytes. The endpoints can negotiate a larger limit with SETTINGS, up to 16,777,215 bytes. A frame is not a TCP packet: TCP may combine or split frame bytes as it carries them, while the HTTP/2 receiver reads each frame header to find where that frame ends.

## 3. A stream is a logical exchange inside a connection

An HTTP/2 stream is an ordered, bidirectional sequence of frames exchanged between a client and server within one HTTP/2 connection. An HTTP request/response exchange is usually associated with one stream. The client opens a stream with HEADERS; later frames with the same stream ID carry more metadata or content in either direction.

A stream has its own state. Each direction can finish independently: the END_STREAM flag ends sending in one direction, but it does not close the whole HTTP/2 connection. The stream closes when both sides finish or when it is reset. Because frames may still be in transit, the two endpoints can temporarily have different views of the stream’s state.

A connection is the transport relationship between two endpoints. It can carry multiple streams at once. So “open another stream” does not mean “open another TCP connection”; several RPC calls can share one connection.

## 4. HEADERS, DATA, and control frames

Common frame types answer different questions:

- **HEADERS** carries HTTP fields for a request or response. If a header block is too large, it can continue in CONTINUATION frames.
- **DATA** carries the HTTP message content.
- **SETTINGS** exchanges connection limits and choices between the endpoints.
- **WINDOW_UPDATE** returns flow-control credit to one stream or to the whole connection.
- **RST_STREAM** ends one particular stream.
- **GOAWAY** tells a peer that the endpoint is stopping acceptance of new streams on the connection.

These frame types are not interchangeable. HEADERS opens or adds metadata; DATA carries content bytes; WINDOW_UPDATE changes how much data may be sent; RST_STREAM ends a stream; and GOAWAY relates to stopping a connection. Control frames let HTTP/2 manage concurrent exchanges without turning every request into a separate socket.

## 5. Multiplexing interleaves frames from different streams

Suppose a client sends two requests. It can send HEADERS for stream A, then HEADERS for stream B. When both server responses are ready, the server can send DATA for A and B in turn. The receiver uses each stream ID to put the bytes back with the right exchange.

    One TCP connection
      HEADERS stream A
      HEADERS stream B
      DATA stream B
      DATA stream A
      DATA stream B
      ...

Frame order still matters within a stream: the receiver processes HEADERS and DATA in the order received. Frames from different streams, however, can be interleaved. A long response or a response that is waiting on one stream does not require every other response to wait behind it at the HTTP layer in the way HTTP/1.1 pipelining preserves response order.

Multiplexing combines multiple logical exchanges on one connection. It does not create independent TCP byte streams, and it cannot interrupt a frame that is already being transmitted to insert another frame in its middle.

## 6. HTTP/2 removes one kind of waiting, but TCP still orders bytes

Two different effects are often called head-of-line blocking:

1. **Waiting at the HTTP layer:** one response waits for another because of HTTP/1.1 processing or message ordering. HTTP/2 multiplexing reduces this kind of waiting by associating frames with separate streams.
2. **Waiting at the TCP layer:** several HTTP/2 streams share one TCP byte stream. If a TCP byte range is lost, TCP cannot deliver newer bytes to HTTP/2 until the missing range is recovered. Frames that follow it, including frames for another stream, can be held back.

So a stream can make progress independently of another at the HTTP/2 layer and still be affected by packet loss on their shared TCP connection. Multiplexing removes HTTP/1.1 response-order waiting in many cases; it does not remove TCP’s ordered byte delivery.

## 7. Flow control is credit granted by the receiver

Multiplexing means multiple streams can compete for receiver buffers. If a sender keeps pushing data faster than an endpoint can consume it, waiting data uses resources. HTTP/2 flow control lets a receiver tell its peer how much DATA it is currently prepared to receive.

Think of the receiver as granting the sender a byte allowance. Sending DATA reduces that allowance. As the receiver reads and frees data, it sends WINDOW_UPDATE to add more credit. This mechanism is directional: each endpoint advertises how much it is willing to receive, and must respect the limits its peer places on the opposite sending direction.

Flow control is managed separately on each HTTP/2 hop. If a proxy sits between a client and server, client-to-proxy and proxy-to-server are different connections. Each side advertises its own windows on each connection. WINDOW_UPDATE is not forwarded as an end-to-end message; a proxy can apply backpressure on one hop, which may indirectly create pressure on the hop before it.

## 8. Every DATA frame must fit both the stream and connection windows

HTTP/2 maintains two kinds of windows for a sending direction:

| Window | What it limits | What happens when credit runs out |
|---|---|---|
| Stream window | DATA on one particular stream | The sender must stop DATA on that stream |
| Connection window | Total DATA on the connection | The sender must stop DATA on every stream on that connection |

Each DATA frame reduces both windows by its payload length. A sender can transmit only when the DATA it is about to send fits within both the stream window and the connection window. In other words, the tighter of the two remaining limits is the effective limit. The frame’s 9-byte header is not charged against the flow-control windows; padding inside the DATA payload is.

When a connection is first established, the initial window is 65,535 bytes for each new stream and for the connection as a whole. SETTINGS can change the initial stream window. WINDOW_UPDATE adjusts the connection window. Actual values change with configuration and with data already sent or consumed, so do not assume that a configured value remains entirely available.

## 9. WINDOW_UPDATE returns credit to the right scope

A receiver sends WINDOW_UPDATE after consuming some data and deciding that the sender can send more. If the frame has a nonzero stream ID, it adds credit to that stream. If the stream ID is zero, it adds credit to the connection window.

These windows do different jobs. Increasing stream A’s window does not let A send more if the connection window is empty. Increasing the connection window does not let A send more if A’s own window is still zero. As the application frees capacity, the receiver generally needs to return credit at both stream and connection scope.

Flow control applies only to DATA frames. HEADERS, SETTINGS, PING, WINDOW_UPDATE, and RST_STREAM do not consume DATA window credit. This lets an endpoint send control signals even when DATA credit has run out.

## 10. Trace two streams and their available credit

Consider the server-to-client response direction. At some point on an established connection, the sender has the following credit remaining:

| Remaining credit | Starting value in this example |
|---|---:|
| Stream A | 8 KiB |
| Stream B | 12 KiB |
| Entire connection | 20 KiB |

These are illustrative current values after the endpoints have already exchanged data and adjusted their windows; they are not required starting values for every connection. The client is reading stream B quickly, but its application has not consumed more data from stream A.

1. The server sends 8 KiB of DATA on A. A’s window reaches zero, and the connection has 12 KiB left. A pauses because its own credit is gone.
2. The server sends 12 KiB of DATA on B. B’s window and the connection window both reach zero. B pauses too, even though its application is reading quickly, because the shared connection credit is gone.
3. The client consumes 12 KiB from B and returns WINDOW_UPDATE credit for B and for the connection. B can send again. A remains paused because its stream window has not increased.
4. The client or server resets A with RST_STREAM if call A is no longer needed. Stream A closes; that does not close stream B.

This trace shows why each limit has its own scope. A slow stream first uses up its own window. If its DATA also consumes all shared connection credit, it can cause other streams to pause. When the receiver consumes B’s data, it returns both shared connection credit and B’s stream credit; A still needs credit for its own stream before it can proceed.

## 11. What changes if stream B also slows down?

In the trace above, B continues because the client consumes its response and returns credit. If the application also stops reading B, the receiver will not free B’s data and send WINDOW_UPDATE. The sender gradually uses up the connection window. Once the shared window reaches zero, A cannot send more DATA either, even if A’s own stream window still has credit.

That does not mean flow control has failed. The connection window exists to limit the total DATA received on that connection. The receiver is telling its peer that it is not ready for more. To let B resume, the application must consume data so the receiver can return credit; to let A resume, A also needs stream-level credit.

## 12. Resetting one stream is different from losing the connection

When an error belongs to only one stream, HTTP/2 can send RST_STREAM with that stream’s ID and an error code. That stream closes, while other streams can continue. For example, a client that no longer needs a call can ask its library to reset the corresponding stream.

A connection error has a broader scope: the frame layer cannot continue safely, or the connection state is corrupted. When possible, an endpoint may send GOAWAY and then close the connection. Open streams on that connection are affected. An unexpected TCP connection close also removes the transport path for streams that have not finished. Resetting a stream closes the HTTP/2 exchange; it does not roll back data or guarantee that a business handler’s goroutine has stopped. Cancelling application work must be carried through the runtime API and handled by the application.

GOAWAY can also be used to stop accepting new streams gracefully; it does not mean that every open call has failed immediately. Some signals can guarantee that the server has not processed a request: REFUSED_STREAM means the stream was rejected before processing, while GOAWAY reports the highest stream ID that might have been processed. Under the RFC, a request on a stream with a higher ID than that boundary is safe to retry. With an arbitrary RST_STREAM or an unexpected connection close, do not infer that the server never started processing. The transport does not roll back business changes. When there is no guarantee that the request was unapplied, check the operation’s outcome and idempotency before retrying.

## 13. An HTTP/2 frame is not a gRPC message

The gRPC book demonstrates unary RPC and client-side and server-side streaming. Those terms describe how an application sends and receives one or more messages in a call. HTTP/2 is the layer that transports those bytes: each gRPC call maps to an HTTP/2 stream, while gRPC messages are carried in DATA frames.

gRPC adds its own framing before each message: a compression flag, a message length, and the message bytes. That boundary does not have to line up with a DATA-frame boundary. A gRPC message can be split across several DATA frames, and a DATA frame can carry part or several messages depending on how the byte stream is split. The receiver reassembles messages using gRPC framing within the stream; a DATA frame is not necessarily a complete response.

An HTTP status and a gRPC status are also different layers. A response with HTTP :status 200 can still report a failed gRPC call through grpc-status in trailing headers. RST_STREAM, meanwhile, is a signal that closes the stream at the HTTP/2 layer. The gRPC library maps these signals to a call result for the application; they should not all be collapsed into “an HTTP error.”

## 14. What flow control does not limit

Flow control protects a receiver from a peer sending DATA beyond the credit granted on one hop. It does not automatically cap every place where data or work can wait:

- requests sitting in an application queue;
- work running in a Go goroutine or channel;
- a query already sent to a database;
- a buffer in a layer after HTTP/2 has delivered data to the application;
- end-to-end latency or traffic on other connections.

TCP has its own flow control at the TCP-connection level, as well as congestion control that responds to the capacity of the network path. HTTP/2 windows operate at the application layer and are divided by stream and connection. All of these mechanisms affect whether data can move, but they do not replace one another. If a service still consumes growing amounts of memory despite HTTP/2 flow control, trace its application queues and buffers instead of only increasing the windows.

## 15. When a call is slow or fails

Trace each boundary:

1. **Which stream?** Use the stream ID to group HEADERS, DATA, END_STREAM, and RST_STREAM for the same call.
2. **Which frame is waiting?** Distinguish a frame that has not arrived because TCP is recovering missing bytes from DATA that has not been sent because a flow-control window is zero.
3. **Which window is empty?** Check stream and connection credit; a WINDOW_UPDATE for one scope does not increase the other.
4. **What is the failure scope?** RST_STREAM usually targets one stream; a connection error or close can interrupt many open streams.
5. **What has the application already done?** Find out whether the handler started, whether data was written, and whether the operation is safe to retry. Frame boundaries do not tell you whether a business transaction committed.

A packet capture often shows frames only when traffic is unencrypted or has been decrypted. When the payload is not visible, client and server logs, stream IDs, deadlines, gRPC status, and connection state can still narrow down the problem. A “slow” request does not tell you whether it is waiting on TCP, flow-control credit, server work, or application consumption of the response.

## 16. Check your understanding: does multiplexing remove every kind of head-of-line blocking?

**No.** HTTP/2 allows streams to progress independently at the application layer and interleaves their frames, so a response does not always have to wait for the previous response to finish as it would with HTTP/1.1 pipelining. But multiple streams still travel over one ordered TCP byte stream. A lost TCP byte range can hold later bytes until retransmission succeeds.

Flow control adds another possible wait: a zero stream window pauses that stream, while a zero connection window pauses DATA on every stream on the connection. When tracing a bottleneck, identify whether it comes from HTTP response ordering, TCP byte ordering, one stream’s window, or shared connection credit.

## Summary

HTTP/2 divides exchanges into frames; stream IDs associate frames with logical request/response exchanges; and multiple streams can share one TCP connection. A stream-level flow-control window protects one stream, while the connection window limits total DATA on that connection. WINDOW_UPDATE returns credit at the right scope; RST_STREAM closes one stream, while a connection error can interrupt many streams. Multiplexing reduces waiting at the HTTP layer, but TCP still delivers bytes in order. With gRPC, message framing lives inside the DATA payload and does not have to match frame boundaries. Flow control does not cap every application queue or make retries safe.

## Sources

- [gRPC Microservices in Go, Chapter 2: gRPC meets microservices](https://www.manning.com/books/grpc-microservices-in-go), physical PDF pp. 31–47: microservice communication, Protocol Buffer service definitions, unary and streaming RPCs, Go stubs, and the client timeout example.
- [RFC 9113: HTTP/2](https://www.rfc-editor.org/rfc/rfc9113.html), §§2, 4–6.9, 7–8.7: frame format, streams and multiplexing, flow-control windows, WINDOW_UPDATE, reset, and connection errors.
- [gRPC over HTTP/2 protocol](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md): gRPC message framing inside DATA, stream mapping, trailers, and transport-error mapping.

## Further reading

- [HTTP messages, semantics, and connections](/en/notes/network/http-messages-semantics-and-connections/)
- [TCP as a reliable byte stream](/en/notes/network/tcp-service-byte-stream/)
