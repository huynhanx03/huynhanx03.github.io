---
title: "Reader, Writer, and Resource Lifetimes"
category: "Go"
tags: ["golang", "io", "resource-lifetime", "errors", "interfaces"]
description: "Follow bytes through Reader and Writer, handle short reads and data-with-error results, and identify who must close each resource."
updated: 2026-11-27
translationKey: "go/io-readers-writers-and-resource-lifetimes"
---

An order importer often starts with a path: open a CSV file, read rows, and save them. Later, the same logic must accept an HTTP upload, in-memory data, or a stream from another service. If the function opens a file by name, it is tied to one source and is harder to reuse.

Go provides small contracts such as **io.Reader** and **io.Writer** for this boundary. They say a value can provide or accept a stream of data; they do not promise data arrives in the size we want, decide who owns a resource, or replace error handling. You should know [Go functions](/en/notes/go/functions/), [error handling](/en/notes/go/errors/), and [interfaces](/en/notes/go/interfaces/). We will follow bytes through the contracts, then identify which caller must close a file, response body, or iterator.

## 1. An importer needs data, not necessarily a path

If a function accepts only a path, it must open the file itself. When the source is an HTTP request body, the caller must create a temporary file or write another import path. Instead, the function accepts a Reader; the caller opens the appropriate source and passes it in. One use case can accept *os.File, strings.Reader, or http.Request.Body without depending on their concrete type.

Not every function should accept a Reader. If the algorithm must rewind, read at offsets, or open a particular file as part of its responsibility, the contract should state that capability. Choose an abstraction for what the function actually needs.

The difference is especially clear in tests. If a function accepts a filename, each case must create and clean up a file; if it accepts an `io.Reader`, a test can build the input stream from a string in memory:

~~~go
func countEmptyLines(src io.Reader) (int, error) {
    scanner := bufio.NewScanner(src)
    count := 0
    for scanner.Scan() {
        if scanner.Text() == "" {
            count++
        }
    }
    if err := scanner.Err(); err != nil {
        return 0, err
    }
    return count, nil
}

func TestCountEmptyLines(t *testing.T) {
    cases := []struct {
        name, input string
        want        int
    }{
        {"nominal", "first\n\nlast", 1},
        {"empty file", "", 0},
        {"only empty lines", "\n\n", 2},
    }
    for _, tc := range cases {
        got, err := countEmptyLines(strings.NewReader(tc.input))
        if err != nil {
            t.Fatal(err)
        }
        if got != tc.want {
            t.Fatalf("%s: got %d, want %d", tc.name, got, tc.want)
        }
    }
}
~~~

This needs `bufio`, `io`, `strings`, and `testing`. The function depends only on the ability to read bytes; the test creates three data sources without touching the filesystem. If `Scan` fails, the function returns zero with the error instead of presenting an incomplete count as success. `Scanner.Text() == ""` counts lines whose length is zero; a whitespace-only line does not count, and a trailing newline does not create an extra empty line by itself. `bufio.Scanner` defaults to a 64 KiB maximum token size. If a valid line may be longer, increase the limit with `Scanner.Buffer` before the first `Scan`, or use `bufio.Reader`.

## 2. Reader and Writer are behavioral contracts

~~~go
type Reader interface {
    Read(p []byte) (n int, err error)
}
~~~

The caller provides buffer p; the Reader writes data into it and returns n, the number of newly usable bytes, together with err if an end condition or failure occurred. Writer has the corresponding form: the caller supplies bytes, and Writer returns how many it accepted and any error.

Files, buffers, string readers, and many other types can be shared by this code if they have the required method. Go checks the method set; no parent type or implements declaration is needed. But two types with the same method may have different semantics: one Reader may support seeking or closing while another does not. Rely on the published contract, not the concrete type.

When testing code that reads input, do not give it only a perfect `strings.Reader` and conclude that every Reader will behave the same way. `testing/iotest` provides wrappers that make less common cases reproducible:

| Helper | Behavior it creates | Question the test can answer |
| --- | --- | --- |
| `iotest.TestReader` | Reads content with different buffer sizes; if the Reader also implements `ReaderAt` or `Seeker`, it checks those contracts too. | Does the Reader return the right bytes and honor the capabilities it advertises? |
| `iotest.OneByteReader` / `HalfReader` | Limits how many bytes are returned by one read. | Does the read loop keep assembling data after a short read? |
| `iotest.ErrReader` | Returns an error immediately when read. | Is a source error propagated or handled correctly? |
| `iotest.DataErrReader` | Changes the final error so it is returned in the same call as the final bytes. | Does the caller process `n > 0` before handling the error? |
| `iotest.TimeoutReader` | Returns `ErrTimeout` on the second read with no data; subsequent reads succeed. | How does the code handle a temporary error followed by recovery? |
| `iotest.TruncateWriter` | Silently stops writing after the requested number of bytes. | Does the caller detect truncated output as its contract requires? |

These wrappers create repeatable behavior at the Reader/Writer boundary; they do not simulate the real latency or performance of a file or socket. `iotest.TestReader` checks the Reader contract, not the business behavior of every function that consumes a Reader. When `Read` returns both `n > 0` and an error, still process `p[:n]` before handling the error, as the next section explains.

The book also writes a small `LowerCaseReader` adapter to show that a Reader can transform data as it is read, not merely pass source bytes through unchanged. A wrapper can apply such a transformation while preserving the read contract. Test it with different buffer sizes and input that crosses the upper/lower-case boundary.

The bounded `readAll` retry example also illustrates why transient read errors deserve attention. Do not copy it as a general replacement for `io.ReadAll`: retry only an error class that the contract defines as retryable, bound the attempts, and preserve bytes already returned when `Read` reports data together with an error. The section below on processing `n` before `err` explains that boundary.

## 3. Read returns up to the buffer length; a short read is not EOF

Suppose the buffer is 8 bytes long but the stream currently has 3. The Reader may return 3 instead of waiting for all 8. Read(p) means “read up to len(p) bytes,” not “read exactly len(p) bytes.” An n smaller than len(p) does not by itself mean input has ended; the next call may return the rest.

Only p[:n] contains new bytes the Reader reports as read. Read boundaries belong to byte transport; record boundaries belong to the format. A CSV parser must assemble bytes according to CSV syntax, not use buffer size as a record boundary. encoding/csv.Reader reads more when needed to complete a record.

## 4. Process n before processing err

Read may return bytes and an error in the same call. A result n=3, err=io.EOF means three bytes were read and then the source reported its end. It may also return n=3 with a non-EOF error. Use p[:n] first, then inspect the error:

~~~go
n, readErr := src.Read(buf)

// If n > 0, process buf[:n] first.
// Then classify readErr.
~~~

If code checks readErr first and returns immediately, the bytes already received disappear from the processing flow. The Reader contract requires the caller to process n>0 before considering the error; io.Copy follows that order too. If the error is not EOF, add context, record progress, and decide whether to stop or recover. Receiving some data does not make the operation successful.

## 5. EOF differs from truncated data; use ReadFull for a fixed byte count

io.EOF reports that no more bytes are available. When reading to the end, it is often a normal finish. But if a header must be 6 bytes and the source provides only 4, the parser must report io.ErrUnexpectedEOF or an equivalent format error.

If a protocol specifies an exactly 6-byte field, io.ReadFull continues until the buffer is full or an error occurs:

~~~go
header := make([]byte, 6)
n, err := io.ReadFull(src, header)
if err != nil {
    return fmt.Errorf("read header: got %d bytes: %w", n, err)
}
// Parse only after all 6 bytes arrive.
~~~

If the source ends before the first byte, the result is io.EOF; if it ends in the middle of the buffer, the result is io.ErrUnexpectedEOF. ReadFull solves only the requirement to fill this field; it does not check a checksum or schema or decide who closes the source.

## 6. A Writer may also accept less than the full input

Write(p) returns how many bytes it accepted. Under the io.Writer contract, if n is smaller than len(p), err must be non-nil. A Writer must not report success while silently accepting less. When an error occurs, some bytes may already have been written; n does not prove the entire output finished.

If the task is only to transfer bytes, io.Copy states the intent:

~~~go
written, err := io.Copy(dst, src)
if err != nil {
    return fmt.Errorf("copy stopped after %d bytes: %w", written, err)
}
~~~

It repeats reads and writes, handles short reads, and returns the total byte count with the first error. If failure occurs midway, do not publish an incomplete output as finished. io.Copy may use WriterTo or ReaderFrom for efficiency, but those capabilities do not add flush, close, or durability guarantees.

## 7. A stream does not mean reading everything into RAM

io.ReadAll is convenient when data is small and the whole body is needed at once. For a large file or externally controlled request, RAM grows with the total body; a small buffer limits bytes per read, not total accumulated bytes.

You can wrap the source with io.LimitReader. If the program must detect oversized input, allow up to limit+1 bytes to distinguish “exactly at the limit” from “over the limit.” Reading exactly limit bytes and then seeing EOF from LimitReader may hide that the original source still has data.

Streaming by record reduces memory use but does not make the whole import atomic. If record 500 fails after 499 were saved, choose whether to keep successful records, roll back through a transaction/staging area, or resume with a stable key.

## 8. Main example: a CSV use case accepts a Reader

The file has header sku,quantity; each row contains a SKU and quantity. OrderInput contains data only. Business rules such as whether a SKU may be ordered or stock is sufficient belong to the service/use case handling the order.

~~~go
type OrderInput struct {
    SKU      string
    Quantity int
}

type OrderCreator interface {
    CreateFromImport(context.Context, OrderInput) error
}

func ImportOrders(ctx context.Context, src io.Reader, orders OrderCreator) error {
    records := csv.NewReader(src)

    header, err := records.Read()
    if err != nil {
        return fmt.Errorf("read CSV header: %w", err)
    }
    if len(header) != 2 || header[0] != "sku" || header[1] != "quantity" {
        return fmt.Errorf("unexpected CSV header")
    }

    for recordNo := 2; ; recordNo++ {
        fields, err := records.Read()
        if errors.Is(err, io.EOF) {
            return nil
        }
        if err != nil {
            return fmt.Errorf("read CSV record %d: %w", recordNo, err)
        }
        if len(fields) != 2 {
            return fmt.Errorf("record %d: expected 2 fields", recordNo)
        }

        quantity, err := strconv.Atoi(fields[1])
        if err != nil {
            return fmt.Errorf("record %d quantity: %w", recordNo, err)
        }
        input := OrderInput{SKU: fields[0], Quantity: quantity}
        if err := orders.CreateFromImport(ctx, input); err != nil {
            return fmt.Errorf("import record %d: %w", recordNo, err)
        }
    }
}
~~~

This snippet needs imports for context, encoding/csv, errors, fmt, io, and strconv. The parser handles CSV syntax; the use case calls business behavior through OrderCreator. The function does not close src because Reader does not transfer ownership of closing it. Errors include the record number so the caller can find the failure.

## 9. The caller that opens the file closes it

The caller chooses and opens the file; because it created the resource, it owns closing it:

~~~go
func ImportFromFile(ctx context.Context, path string, orders OrderCreator) (err error) {
    file, err := os.Open(path)
    if err != nil {
        return fmt.Errorf("open import file: %w", err)
    }
    defer func() {
        err = errors.Join(err, file.Close())
    }()
    return ImportOrders(ctx, file, orders)
}
~~~

Add the os import. defer is registered immediately after a successful open. The named result joins a Close error with an import error; if importing succeeds but Close fails, the caller still learns cleanup failed.

Reader and Closer are separate contracts. io.ReadCloser groups both capabilities, but ownership must still be stated. “Can call Close” does not mean “the receiving function must call Close.” A processing function usually borrows the source; a wrapper that creates a source usually owns it. Do not rely on garbage collection to close a file or socket promptly.

## 10. Register defer within the resource-owning scope

After os.Open succeeds, register cleanup in the same scope so every return closes the file. But defer file.Close() inside a long loop keeps every file open until the containing function returns. Thousands of files can remain open even though a defer exists.

Move each iteration into a helper or close at the end of each iteration. If opening a second resource fails after the first was opened, close the first before returning. When several resources are created in order, cleanup usually runs in reverse order.

A Reader does not automatically support seeking, offset reads, remaining-size inspection, cancellation, or safe concurrent calls. If a capability is required, accept a sufficiently narrow interface such as io.ReadSeeker or pass context separately. Do not type-assert at runtime and only then discover that a request body does not support it.

## 11. A Close error can change the outcome

For an output file or buffered writer, an error may appear only during Flush or Close. Ignoring it can make the program report success even though the output is incomplete.

If a file should be published only after a complete write, write to a temporary file, check copy/flush/close errors, and then rename it under the filesystem’s guarantees. Close alone does not guarantee atomic publication or durability. If durability is required, understand Sync, rename, and the storage environment separately.

You may join an error with errors.Join, record cleanup failure separately, or return the primary error with the cleanup error. If a side effect already happened, do not retry the entire import just because Close failed without considering idempotency.

## 12. HTTP response bodies and sql.Rows are resources too

For an HTTP client, when Client.Do returns a response without an error, the caller must close Response.Body. Reading to EOF and then closing usually helps the transport reuse a connection; if the body is left unread, an HTTP/1 connection may not be reusable. Go’s transport may read the remainder asynchronously within a conservative limit when Close is called; do not drain an unbounded body just to be safe. Apply a suitable limit and still close the body.

sql.Rows is not an io.Reader, but it is an iterator that holds a resource. Close rows when iteration stops early and check rows.Err() after the loop; otherwise, an error during row retrieval may look like successful completion. A connection or transaction may remain occupied longer than intended.

Close may return a connection to a pool, release a descriptor, or report a final write error. Finishing reading does not replace Close; calling Close does not prove the preceding operation succeeded.

## 13. Write, Flush, Close, and Sync are different guarantees

io.Writer promises only to accept bytes and return a count/error. It does not promise a buffer was flushed, a file closed, or content written to stable storage. With bufio.Writer, call Flush and check the error; os.File.Close may also fail. Sync is separate when the business requirement asks the filesystem to push data to stable storage.

Do not call Sync reflexively for every write: it has a cost, and practical guarantees depend on the filesystem and hardware. Conversely, Write returning nil does not prove an important file is durable under the application’s requirement. If atomic replacement or durability is required, put that requirement in the adapter/service that manages the filesystem.

## 14. Follow each CSV record into the use case

Suppose the source contains:

~~~text
sku,quantity
A1,2
B2,1
~~~

encoding/csv.Reader may read multiple internal chunks before returning a record; the caller does not need to know where those chunks split. The use case reads the header, then calls OrderCreator with each input. Assume both calls succeed:

| Step | Record returned by parser | Input passed to use case | Assumed result |
| --- | --- | --- | --- |
| 1 | sku,quantity | No create call | Valid header |
| 2 | A1,2 | OrderInput{SKU: A1, Quantity: 2} | Order A1 is saved |
| 3 | B2,1 | OrderInput{SKU: B2, Quantity: 1} | Order B2 is saved |
| 4 | io.EOF | No new input | Import completes successfully |

These outcomes follow the assumption that both use-case calls succeed; the example was not executed. ImportOrders does not close the Reader because the caller chose and owns the source. For large input, the parser advances through the stream instead of retaining the whole file in one []byte.

## 15. Follow the data through a short read

Take a 4-byte buffer and a stream A1,B2. A Reader may split it like this:

| Call | Bytes in p[:n] | Result | Caller action |
| --- | --- | --- | --- |
| 1 | A1, | n=3, err=nil | Send 3 bytes to the parser; do not conclude the stream ended |
| 2 | B2 | n=2, err=nil | Send the next 2 bytes; the parser assembles the data |
| 3 | none | n=0, err=io.EOF | Finish reading normally; the parser checks the last record |

The parser sees one 5-byte stream even though no Read call filled the buffer. If the last record is valid, EOF on call 3 is normal. If the format requires a checksum byte that does not arrive, the parser reports missing data.

## 16. Change the Read result to see why n must be preserved

Now call 2 returns n=2 with errNetwork. The bytes B2 were still provided; the caller must pass them to the parser before returning the error. If order A1 was saved before the error occurred, the import has partially succeeded. Retrying the whole file could create A1 again.

Choose a clear policy: use a row key scoped by import ID for idempotency, stage before commit, or store progress so work can resume at a safe boundary. A Writer may similarly write 3 bytes and then fail; the output exists but is incomplete and must remain temporary. n reports how many bytes moved; the error says completion has not been established.

## 17. Check your understanding: what comes first when Read returns n > 0 and an error?

If Read returns n=3 and a non-EOF error, process p[:3] first, then propagate or classify the error. If the destination write also fails, preserve that error and recognize that output may have changed; the operation is not atomic.

If err is io.EOF, still use the three bytes before ending the stream. If a header needs 6 bytes but only 3 arrive, the input is truncated; io.ReadFull returns io.ErrUnexpectedEOF. If reading records to the end, EOF between records may be normal. The format and parser position determine the meaning, not n by itself.

## 18. Sources and scope

*100 Go Mistakes and How to Avoid Them*: Chapter 6, mistake #46, “Using a filename as a function input” (PDF pp.154–157); Chapter 10, mistake #79, “Not closing transient resources,” including HTTP body, sql.Rows, and os.File (PDF pp.269–274); Chapter 11, item #88 on `testing/iotest` (PDF pp.303–305). Items #42–45, #47, #75–78, and #80–81 remain with the functions/methods/interfaces, timers, JSON, SQL, HTTP handler, or HTTP client notes; W090 does not claim their coverage instead.

The current contracts were checked against the Go [io](https://pkg.go.dev/io@go1.27.4), [`testing/iotest`](https://pkg.go.dev/testing/iotest), [bufio.Scanner](https://pkg.go.dev/bufio#Scanner), [os.File](https://pkg.go.dev/os@go1.27.4#File), [net/http.Response](https://pkg.go.dev/net/http@go1.27.4#Response), [database/sql.Rows](https://pkg.go.dev/database/sql@go1.27.4#Rows), and [errors.Join](https://pkg.go.dev/errors#Join) documentation. Reading part of a stream does not create a transaction, guarantee a side effect happens once, or prove durability; those guarantees must be designed at business and resource-owner boundaries.

