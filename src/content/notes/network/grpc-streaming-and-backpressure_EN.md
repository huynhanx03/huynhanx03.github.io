---
title: "The Four gRPC Call Shapes and Backpressure"
category: "Network"
tags: ["grpc", "streaming", "flow-control", "backpressure", "network"]
description: "Distinguish unary RPCs from the three streaming forms, then trace transport flow control and application queues when a receiver falls behind."
updated: 2026-11-27
translationKey: "network/grpc-streaming-and-backpressure"
sources:
  - title: "gRPC Microservices in Go, Chapter 2, physical PDF pp.43–44"
    url: "https://www.manning.com/books/grpc-microservices-in-go"
  - title: "gRPC Core Concepts: RPC forms and lifecycle"
    url: "https://grpc.io/docs/what-is-grpc/core-concepts/"
  - title: "gRPC Flow Control"
    url: "https://grpc.io/docs/guides/flow-control/"
  - title: "gRPC-Go API: streaming calls"
    url: "https://pkg.go.dev/google.golang.org/grpc"
  - title: "gRPC Go generated-code reference"
    url: "https://grpc.io/docs/languages/go/generated-code/"
  - title: "gRPC Performance Best Practices"
    url: "https://grpc.io/docs/guides/performance/"
  - title: "Go context package"
    url: "https://pkg.go.dev/context"
  - title: "Go x/sync/errgroup package API"
    url: "https://pkg.go.dev/golang.org/x/sync/errgroup"
---

An inventory service might send stock changes to an administrative application. If every change opens a separate call, the system repeatedly creates RPCs and repeats call setup. A server stream lets the client make one subscription request and then read many events within the same RPC.

Opening a stream still leaves a more important question: what happens when the server produces data faster than the client can process it? gRPC has transport-level flow control, while an application can add its own channel or queue. To avoid growing memory use or losing data, we need to understand both layers and choose what happens when the receiver falls behind.

This note connects [HTTP/2 frames, streams, and flow-control windows](/en/notes/network/http2-framing-streams-and-flow-control/) with [the lifecycle of a gRPC call](/en/notes/network/grpc-call-lifecycle-metadata-and-status/). HTTP/2 explains how bytes are allowed to cross a connection; this note focuses on how an application sends, reads, and ends a sequence of messages.

## An RPC can carry one message or a sequence of messages

A service in a `.proto` file declares the shape of each method. The `stream` keyword says that one side sends multiple messages within a call:

~~~protobuf
service InventoryService {
  rpc GetStock(GetStockRequest) returns (GetStockResponse);

  rpc WatchStock(WatchStockRequest)
      returns (stream StockEvent);

  rpc UploadAdjustments(stream StockAdjustment)
      returns (UploadSummary);

  rpc Synchronize(stream ClientChange)
      returns (stream ServerChange);
}
~~~

These declarations describe four RPC shapes:

| Shape | Client sends | Server sends | Suitable example |
|---|---|---|---|
| Unary | One request | One response | Read the current quantity for one SKU |
| Server streaming | One request | Many responses | Continuously watch inventory changes |
| Client streaming | Many requests | One response | Send a batch of adjustments and receive a summary |
| Bidirectional streaming | Many requests | Many responses | Synchronize changes in both directions within one session |

What changes is the number of messages in each direction; each shape is still one RPC with a beginning and an end. A stream is not a separate TCP connection, and it does not automatically become a durable queue. Multiple RPCs can still share one HTTP/2 connection, as the previous note explains.

## Unary fits one request and one result

With a unary RPC, the client calls a method, sends one request, and waits for one response or an error. It is the closest shape to a local function call, so it is often easy to read, time, and give an operation-specific deadline.

If an application needs to ask, “How much of SKU A is in stock right now?”, one `GetStockRequest` and one `GetStockResponse` express that need. There is no reason to keep a long-lived stream open if the caller only needs a snapshot at one point in time.

Unary RPCs also have limits. If an application needs a long sequence of results or data delivered in pieces, placing everything in one response can make the message too large, consume memory, or force the client to wait for the entire result. Streaming can express that data flow more naturally. “Can” does not mean a stream is always faster: a long-lived stream also holds resources and needs a clear policy for ending, cancellation, and resumption.

## Server streaming: one request, many results

With server streaming, the client sends an initial request and then keeps reading responses. For inventory, the request might include the warehouse to watch and the last event position the client saved:

~~~text
Client                                  Server
  |--- WatchStock(request) ------------->|
  |<-- StockEvent #101 ------------------|
  |<-- StockEvent #102 ------------------|
  |<-- StockEvent #103 ------------------|
  |<-- end with final status -------------|
~~~

On the server, the handler calls `Send` for each event. If each send succeeds, gRPC has accepted the message to process further; that does not prove the client has read, stored, or applied the event. On the client, a `Recv` loop reads one message at a time:

~~~go
for {
    event, err := stream.Recv()
    if err == io.EOF {
        // The server ended the stream with an OK status.
        break
    }
    if err != nil {
        // RPC error; inspect its status and apply application policy.
        return err
    }

    if err := applyStockEvent(event); err != nil {
        return err
    }
}
~~~

In gRPC-Go, `Recv` returns `io.EOF` when the server ends the message sequence successfully. An error other than `io.EOF` indicates that the stream ended unexpectedly or with an RPC status error. The application should distinguish these cases; it must not treat every read error as a normal end of data.

The server may send a message before, during, or after the client begins reading. If the client reads slowly, data does not necessarily disappear immediately: the library and transport may hold some data that is in flight. Flow control then limits how much more data can be sent while the receiver is not consuming it. The next section separates this mechanism from queues created by the application.

## Client streaming: many requests, one aggregate result

With client streaming, the client invokes a method once, sends multiple messages, and then signals that it has finished sending. The server reads to the end of the request stream, aggregates the data, and returns a single response.

For example, a worker can send inventory adjustments one at a time. Each message contains an SKU, a quantity change, and the adjustment’s source ID. After sending all messages, the client closes its sending direction with an API such as `CloseAndRecv`; the server observes the end of that direction, commonly as `io.EOF`, and then sends `UploadSummary`.

~~~text
Client                                  Server
  |--- adjustment #1 ------------------->|
  |--- adjustment #2 ------------------->|
  |--- adjustment #3 ------------------->|
  |--- close send direction ------------>|  server reads to EOF
  |<-- UploadSummary --------------------|
  |<-- final status ---------------------|
~~~

Closing the sending direction is a **half-close**: the client says that it will send no more request messages. It does not mean that the server processed them successfully; the client still has to receive the response and final status. If the client calls `CloseSend` but does not read the end of the call, it may miss the status or keep call resources around longer than expected. With a client-streaming API generated by gRPC-Go, `CloseAndRecv` closes the sending direction and waits for the single response.

Client streaming is useful when the server should produce one result after receiving all the data. If each message needs its own immediate response, consider bidirectional streaming or multiple unary RPCs; do not choose client streaming only because you want to send several requests over one connection.

## Bidirectional streaming: two independent directions

With bidi streaming, both the client and server can send many messages. The directions exist within one RPC but progress independently. The client might send several commands before reading a response; the server might read one command and send one update, or collect a group of commands before responding.

For inventory synchronization, the client could send `Subscribe`, `Acknowledge`, and user-created changes; the server could send a snapshot, changes from elsewhere, and requests for the client to refresh. Message order is preserved within each direction: client-to-server commands arrive in the order of that direction, and server-to-client updates arrive in the order of the other. There is no guaranteed global order saying that the client’s third message “happened before” the server’s third message.

In Go, an application often needs one execution path for sending and another for receiving when both directions must make progress at once. gRPC-Go allows one goroutine to call `Send` while another calls `Recv` on the same stream; do not have multiple goroutines call `Send` concurrently on the same stream or multiple goroutines call `Recv` concurrently. Reading and then sending in the same loop is still valid when the protocol really requires ping-pong, but it can make one direction wait for the other.

The two sides can also block each other if both synchronously send many messages without reading. Flow-control windows are finite; if both sides wait for send credit and neither reads to return credit, the stream can deadlock. A bidi protocol needs to define when each side reads and sends; sometimes it needs one goroutine dedicated to reading and another dedicated to sending.

After the client has sent all commands, it can half-close its sending direction and continue receiving updates until the server ends the stream. If it needs to stop the entire call immediately, cancel the context. A half-close tells the server “there is no more input”; cancellation says “this call no longer needs to continue.” These signals have different meanings.

## Flow control regulates data moving through gRPC

A sender can create messages faster than a receiver reads them. Without a regulating mechanism, waiting data can consume memory while the receiver falls behind. For streaming RPCs, gRPC uses transport flow control to determine whether there is enough capacity to accept more data. When the receiving application reads a message, credit is returned so the sender can continue. Unary RPCs do not have a long sequence of messages that needs this mechanism.

The relationship can be traced this way:

~~~text
Sending application
    → gRPC accepts a message and waits if there is not enough credit
    → HTTP/2 moves data within the stream/connection windows
    → receiving gRPC runtime holds a message until the application reads it
    → application calls Recv and gets the message
    → receiver returns credit; sender can continue
~~~

The name `Send` can make it sound as if the message has arrived at the other end. In gRPC-Go, a successful `Send` does not wait for the peer to receive the message; it means the framework accepted the message to schedule it according to transport capacity. The stream can fail afterwards, before the message reaches the server. To know how the call ended, the application must complete the receive protocol and read the final status. For an operation that must not be repeated, it also needs a business contract such as a stable operation ID or a queryable acknowledgement.

When credit runs out, `Send` may wait until the transport has room, the stream ends, or an error occurs. This waiting is backpressure moving in the opposite direction: the sender must slow down to match the receiver. It does not mean the data was lost. For the HTTP/2 byte windows at stream and connection scope, see [HTTP/2 frames and flow control](/en/notes/network/http2-framing-streams-and-flow-control/).

## Application queues are a different layer from flow control

Flow control responds to data that the application has not yet read from the gRPC stream. But an application can call `Recv` continuously and then put each message into a channel for workers to process later. gRPC sees the receiver still reading, so the transport may keep granting credit; the slower part is now the worker behind the channel.

Suppose a server creates 80 events per second while a worker can process 20 per second. If the client reads each message from the stream and puts it in an unbounded queue, the difference is 60 events per second:

~~~text
queue size after Δt
  = max(0, current size + (production rate - processing rate) × Δt)
~~~

If the queue starts empty, after 30 seconds it holds about `60 × 30 = 1,800` waiting events. gRPC flow control does not automatically set a limit of 1,800—or any other limit—on that Go channel. It does not know how far the worker has processed.

A finite channel with a capacity of 100 changes how pressure travels. With a net increase of 60 events per second, the queue fills in about `100 / 60 ≈ 1.67` seconds. If the read loop writes to the channel and the channel is full, the loop stops before its next `Recv`. After data already buffered in the library and transport windows is consumed, the server will block in `Send` or otherwise have to slow down. Pressure has moved from worker → queue → read loop → flow control → sender.

| Layer | Who owns the limit? | What happens when it is full or out of credit? |
|---|---|---|
| HTTP/2/gRPC flow control | The transport and gRPC runtime | Sender waits for more transport/receiver capacity |
| Bounded Go channel | The application | Sending into the channel waits for space, or follows the application’s error policy |
| Unbounded application queue | No limit imposed by the queue | Memory keeps growing while production exceeds processing |
| Durable storage | The storage system and retention policy | It can slow down, reach a quota, or require a cursor for replay |

A message-count limit may not bound memory: a 200-byte event is very different from a 2 MB event. When message sizes vary widely, also limit payload size, total queued bytes, or both.

Here is one form of a read loop and worker using `errgroup` to carry backpressure, errors, and cancellation across one boundary:

~~~go
callCtx, cancel := context.WithCancel(ctx)
defer cancel()

g, groupCtx := errgroup.WithContext(callCtx)
stream, err := client.WatchStock(groupCtx, request)
if err != nil {
    return err
}

events := make(chan *pb.StockEvent, 100)

g.Go(func() error {
    defer close(events)
    for {
        event, err := stream.Recv()
        if err == io.EOF {
            return nil
        }
        if err != nil {
            return err
        }

        select {
        case events <- event: // Blocks when the bounded queue is full.
        case <-groupCtx.Done():
            return groupCtx.Err()
        }
    }
})

g.Go(func() error {
    for event := range events {
        if err := applyStockEvent(groupCtx, event); err != nil {
            return err
        }
    }
    return nil
})

return g.Wait()
~~~

When the channel is full, the receiving goroutine holds at most the event it just read and stops before the next `Recv`. When the worker removes an event, there is room and the read loop continues. If the worker returns an error, `errgroup` cancels `groupCtx`; because this is also the RPC context, a call waiting for data can stop. `callCtx` is cancelled when the function exits, including when opening the stream fails. The example limits the application queue to 100 elements; it does not limit all bytes held in the runtime, socket, or other queues. If an event is large, add a size or byte limit. See [errgroup and collecting concurrent errors](/en/notes/go/errgroup-and-concurrent-errors/) for coordinating goroutines with a shared lifetime.

## Trace a slow consumer

Keep the same `WatchStock` example, with these assumptions:

- The server emits 80 events per second while stock changes are happening.
- The client worker processes 20 events per second.
- One goroutine reads the stream and puts events into a channel with capacity 100.
- The queue starts empty; ignore event byte sizes so that we can track only message count.

| Time | Rate and queue | What happened? |
|---|---|---|
| Start | 80/second produced, 20/second processed, queue = 0 | The reader gets messages and puts them in the channel; the worker removes them more slowly than the server produces them. |
| After 1 second | Queue is about 60 | 80 new messages arrive and 20 are processed, leaving a net 60. |
| Around 1.67 seconds | Queue reaches about 100 | The channel fills. The reader blocks while trying to put the next message in the queue and temporarily stops calling `Recv`. |
| After in-flight data is consumed | Sender begins to wait or gets an error | The receiver is not reading more, so it returns no credit; flow control carries backpressure to the server. |
| As the worker processes more | Queue has room again | The reader continues, gRPC reads more, credit is returned, and the sender can continue. |

The important point is that streaming does not remove queues. A bounded queue limits how many messages wait and creates a point where pressure can travel backwards. If the producer cannot be blocked for long, the application must decide whether to reject, coalesce, drop, persist, or ask the client to reconnect from a cursor.

## Choose a policy for a slow receiver

There is no one correct full-queue policy for every kind of data. The policy must match what each message means:

- **Wait and apply backpressure:** appropriate when the sender may slow down and the receiver will eventually catch up. Use deadlines, cancellation, and wait-time observability so a stalled dependency does not hold resources forever.
- **Reject or close the stream:** use when continuing would exceed resource limits or violate the contract. The client needs to know the error and how to resume.
- **Drop or keep only the latest value:** suitable only when old data is truly replaceable, such as a state snapshot; unsuitable for a financial event or command that must not be lost.
- **Persist and read again from a cursor:** suitable for replayable events. The application must define ordering, retention, how far the consumer has applied data, and how duplicates behave during replay.
- **Coalesce or batch:** reduces overhead when messages can be combined without changing their meaning. A larger batch can increase latency and peak memory.

If several workers process messages concurrently, they can finish out of order even though the stream preserves the order in which messages arrived. When business ordering matters, use one consumer per key, sequence numbers with a reordering step, or a partitioning strategy that preserves order. Transport order does not guarantee commit order across goroutines or database transactions.

## Ending a stream, half-closing, and cancelling a call

A stream still has a final status. Server streaming ends when the server handler finishes; the client reads messages until `io.EOF` if the call succeeds or gets a status error if the RPC fails. Client streaming closes the request direction, then receives one response and a status. In bidi streaming, either side can half-close its sending direction while it continues reading the other; the RPC is complete only when the protocol ends and the final status is observed.

`CloseSend` means the client will send no more request messages. It is not a command to cancel the response that is still arriving. Cancelling the context signals that the call should stop; the server should pass cancellation down to its work and stop when it can. Cancelling an RPC does not roll back a change that was already committed. A successful `Send` is not a business acknowledgement either. These boundaries are the same ones we saw in [the gRPC call lifecycle and status](/en/notes/network/grpc-call-lifecycle-metadata-and-status/).

The longer a stream remains open, the longer it keeps the RPC, context, and related resources alive. It can also remain attached to the backend that accepted the call; gRPC cannot move an active stream to a different backend the way it balances a new RPC. The gRPC performance guide recommends streaming when a long-lived data flow makes application logic simpler or more effective, not as an automatic way to “make gRPC faster.” The note on [API communication](/en/notes/network/api-communication/) explains further how connections, proxies, and load balancing affect a call’s path.

## Check your understanding

A server emits 80 events per second. The client reads the stream and places messages in an unbounded channel, while a worker processes only 20 events per second. Will flow control stop that channel from growing?

**No.** The reader keeps calling `Recv`, so gRPC sees messages being consumed at the stream layer and can return credit. The worker is slow behind the channel, an application queue that flow control does not control. The queue grows by about 60 events per second. To keep memory bounded, use a finite queue and choose what to do when it is full; if events cannot be lost, add storage/cursors and application-level acknowledgement.

If the client finishes sending requests in a client-streaming RPC, does `CloseSend` prove that the server processed all of them?

**No.** It only closes the client’s sending direction. The client must read the response and final status; even when the RPC succeeds, the business contract defines what “processed” means and whether a separate durable acknowledgement is needed.

## References

- [gRPC Core Concepts: the four RPC shapes, message ordering, and lifecycle](https://grpc.io/docs/what-is-grpc/core-concepts/)
- [gRPC Flow Control: credit, message writes, and the risk of both sides writing without reading](https://grpc.io/docs/guides/flow-control/)
- [gRPC-Go API: `Send`, `Recv`, `CloseSend`, `CloseAndRecv`, and final status](https://pkg.go.dev/google.golang.org/grpc)
- [gRPC Go generated-code reference](https://grpc.io/docs/languages/go/generated-code/)
- [gRPC Performance Best Practices: benefits and costs of long-lived streams](https://grpc.io/docs/guides/performance/)
- [Go context package: cancellation and resource release](https://pkg.go.dev/context)
- [Go x/sync/errgroup API: context cancellation on goroutine errors](https://pkg.go.dev/golang.org/x/sync/errgroup)
