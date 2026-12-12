---
title: "Reader, Writer và vòng đời tài nguyên"
category: "Go"
tags: ["golang", "io", "resource-lifetime", "errors", "interfaces"]
description: "Theo byte qua Reader và Writer, xử lý lần đọc ngắn và lỗi kèm dữ liệu, rồi xác định ai phải đóng từng tài nguyên."
updated: 2026-11-27
translationKey: "go/io-readers-writers-and-resource-lifetimes"
---

Một chức năng nhập đơn hàng thường bắt đầu bằng đường dẫn: mở file CSV, đọc dòng rồi lưu. Sau đó cùng logic cần nhận file tải lên qua HTTP, dữ liệu trong bộ nhớ hoặc luồng từ dịch vụ khác. Nếu hàm tự mở file theo tên đường dẫn, nó gắn chặt với một nguồn và khó tái sử dụng.

Go có các hợp đồng nhỏ như **io.Reader** và **io.Writer** cho ranh giới này. Chúng cho biết một giá trị có thể cung cấp hoặc nhận dữ liệu theo luồng; chúng không hứa dữ liệu đến đúng kích thước ta muốn, không quyết định ai sở hữu resource và không thay việc xử lý lỗi. Bạn nên biết [hàm](/vi/notes/go/functions/), [xử lý lỗi](/vi/notes/go/errors/) và [interface](/vi/notes/go/interfaces/) trong Go. Ta sẽ theo byte qua hợp đồng rồi xác định caller nào phải đóng file, response body hay iterator.

## 1. Hàm nhập cần dữ liệu, không nhất thiết cần đường dẫn

Nếu hàm chỉ nhận path, nó phải tự mở file. Khi nguồn là request body, caller phải tạo file tạm hoặc viết nhánh nhập khác. Thay vào đó, hàm nhận Reader; caller mở nguồn phù hợp rồi truyền vào. Cùng use case có thể nhận *os.File, strings.Reader hoặc http.Request.Body mà không phụ thuộc kiểu cụ thể.

Không phải hàm nào cũng nên nhận Reader. Nếu thuật toán cần quay lại đầu, đọc theo offset hoặc tự mở một file theo trách nhiệm của nó, hợp đồng cần nêu capability ấy. Chọn abstraction theo điều hàm thực sự cần làm.

Khác biệt này đặc biệt dễ thấy trong test. Nếu hàm tự nhận tên file, mỗi trường hợp phải tạo rồi dọn một file; nếu nó nhận `io.Reader`, test có thể tạo luồng từ chuỗi ngay trong bộ nhớ:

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

Đoạn này cần `bufio`, `io`, `strings` và `testing`. Hàm chỉ phụ thuộc vào khả năng đọc byte; test tự tạo ba nguồn dữ liệu mà không chạm filesystem. Nếu `Scan` gặp lỗi, hàm trả 0 cùng lỗi thay vì gọi một kết quả đếm chưa đầy đủ là thành công. `Scanner.Text() == ""` đếm dòng rỗng đúng nghĩa độ dài bằng 0; một dòng chỉ có dấu cách không được tính là rỗng, và newline cuối không tự tạo thêm một dòng rỗng. `bufio.Scanner` mặc định giới hạn mỗi token ở 64 KiB; nếu một dòng hợp lệ có thể dài hơn, hãy tăng giới hạn bằng `Scanner.Buffer` trước lần `Scan` đầu tiên hoặc dùng `bufio.Reader`.

## 2. Reader và Writer là hợp đồng hành vi

~~~go
type Reader interface {
    Read(p []byte) (n int, err error)
}
~~~

Caller đưa buffer p; Reader ghi dữ liệu vào đó rồi trả n, số byte mới có thể dùng, cùng err nếu gặp điều kiện kết thúc hay lỗi. Writer có dạng tương ứng: caller đưa bytes, Writer trả số byte đã nhận cùng lỗi.

File, buffer, string reader và nhiều kiểu khác dùng chung được nếu có đúng method. Go kiểm tra method set; không cần kiểu cha hay khai báo implements. Nhưng hai kiểu có cùng method vẫn có thể khác ngữ nghĩa: một Reader hỗ trợ seek hay close, kiểu khác không. Dựa vào hợp đồng đã công bố, đừng suy diễn từ kiểu concrete.

Khi test code đọc dữ liệu, đừng chỉ đưa một `strings.Reader` hoàn hảo rồi kết luận mọi Reader đều sẽ cư xử như vậy. `testing/iotest` cung cấp các wrapper để buộc test đi qua những tình huống ít gặp:

| Helper | Hành vi được tạo ra | Câu hỏi test có thể trả lời |
| --- | --- | --- |
| `iotest.TestReader` | Đọc nội dung theo nhiều kích thước buffer; nếu Reader còn implement `ReaderAt` hoặc `Seeker`, kiểm tra cả các hợp đồng đó. | Reader có trả đúng byte và hỗ trợ đúng capability đã khai báo không? |
| `iotest.OneByteReader` / `HalfReader` | Giới hạn lượng byte trả về trong một lần đọc. | Vòng đọc có tiếp tục ghép dữ liệu sau lần đọc ngắn không? |
| `iotest.ErrReader` | Trả lỗi ngay khi được đọc. | Lỗi từ nguồn có được truyền hoặc xử lý đúng không? |
| `iotest.DataErrReader` | Chuyển lỗi cuối thành kết quả trả cùng lần đọc có các byte dữ liệu cuối. | Caller có xử lý `n > 0` trước khi xử lý lỗi hay không? |
| `iotest.TimeoutReader` | Trả `ErrTimeout` ở lần đọc thứ hai không có dữ liệu; các lần sau đọc tiếp bình thường. | Code phản ứng thế nào với một lỗi tạm thời rồi nguồn phục hồi? |
| `iotest.TruncateWriter` | Ngừng ghi âm thầm sau số byte đã đặt. | Caller có phát hiện output bị cắt theo đúng hợp đồng của mình không? |

Các wrapper này tạo hành vi có thể lặp lại ở biên Reader/Writer; chúng không mô phỏng độ trễ hay hiệu năng thật của file và socket. `iotest.TestReader` kiểm tra chính contract của Reader, không thay thế test nghiệp vụ của hàm dùng Reader. Khi `Read` trả cả `n > 0` lẫn lỗi, vẫn xử lý `p[:n]` trước khi xét lỗi, như phần sau giải thích.

Sách còn dùng một `LowerCaseReader` tự viết để minh họa adapter biến đổi dữ liệu trên đường đọc. Ví dụ này giúp nhận ra Reader không bắt buộc chỉ chuyển nguyên byte từ nguồn; wrapper có thể áp dụng một phép biến đổi miễn vẫn giữ đúng hợp đồng đọc. Test wrapper với buffer nhiều kích thước và nội dung ở ranh giới chữ hoa/thường.

Ví dụ `readAll` có retry hữu hạn cũng minh họa vì sao cần nghĩ đến lỗi đọc tạm thời. Đừng sao chép nó thành bản thay thế chung cho `io.ReadAll`: retry chỉ hợp lý với loại lỗi được định nghĩa là retryable, phải có giới hạn và phải giữ lại byte đã nhận khi `Read` trả đồng thời dữ liệu cùng lỗi. Phần xử lý `n` trước `err` bên dưới giải thích ranh giới đó.

## 3. Read đọc tối đa; lần đọc ngắn không phải EOF

Giả sử buffer dài 8 byte nhưng stream hiện có 3. Reader có thể trả 3 thay vì chờ đủ 8. Read(p) nghĩa là “đọc tối đa len(p) byte”, không phải “đọc đúng len(p) byte”. Kết quả n nhỏ hơn len(p) không tự nói dữ liệu đã hết; lần sau có thể nhận phần còn lại.

Chỉ p[:n] là byte mới mà Reader báo đã đọc. Ranh giới lần đọc thuộc cách vận chuyển byte; ranh giới record thuộc định dạng. CSV parser phải ghép byte theo cú pháp CSV, không lấy kích thước buffer làm ranh giới record. encoding/csv.Reader tự đọc thêm khi cần hoàn thành record.

## 4. Xử lý n trước khi xử lý err

Read có thể trả byte và lỗi trong cùng lần gọi. Kết quả n=3, err=io.EOF nghĩa là ba byte đã được đọc rồi nguồn báo hết. Cũng có thể có n=3 cùng lỗi khác EOF. Dùng p[:n] trước, sau đó mới xét lỗi:

~~~go
n, readErr := src.Read(buf)

// Nếu n > 0, xử lý buf[:n] trước.
// Sau đó mới phân loại readErr.
~~~

Nếu kiểm tra readErr trước rồi return ngay, byte đã nhận sẽ mất khỏi luồng xử lý. Hợp đồng Reader yêu cầu caller xử lý n>0 trước khi xét lỗi; io.Copy cũng tuân thủ thứ tự đó. Nếu lỗi không phải EOF, thêm ngữ cảnh, ghi tiến độ và quyết định dừng hay phục hồi. Đã nhận một phần dữ liệu không biến thao tác thành thành công.

## 5. EOF khác dữ liệu bị cụt; dùng ReadFull khi cần số byte cố định

io.EOF báo stream không còn byte. Khi đọc đến hết, nó thường là kết thúc bình thường. Nhưng nếu header bắt buộc dài 6 byte mà nguồn chỉ đưa 4, parser phải báo io.ErrUnexpectedEOF hoặc lỗi định dạng tương đương.

Nếu giao thức quy định trường dài chính xác 6 byte, io.ReadFull tiếp tục đến khi buffer đầy hoặc gặp lỗi:

~~~go
header := make([]byte, 6)
n, err := io.ReadFull(src, header)
if err != nil {
    return fmt.Errorf("read header: got %d bytes: %w", n, err)
}
// Chỉ phân tích sau khi đủ 6 byte.
~~~

Nguồn hết trước byte đầu tiên thì kết quả là io.EOF; hết giữa buffer thì io.ErrUnexpectedEOF. ReadFull chỉ giải quyết yêu cầu đọc đủ trường này; nó không kiểm checksum/schema và không quyết định ai đóng nguồn.

## 6. Writer cũng có thể nhận thiếu dữ liệu

Write(p) trả số byte đã nhận. Theo hợp đồng io.Writer, nếu n nhỏ hơn len(p), err phải khác nil. Writer không được báo thành công khi âm thầm nhận thiếu. Khi lỗi xảy ra, một phần byte có thể đã được ghi; n không chứng minh toàn bộ output hoàn tất.

Nếu chỉ cần chuyển byte, io.Copy nói rõ ý định:

~~~go
written, err := io.Copy(dst, src)
if err != nil {
    return fmt.Errorf("copy stopped after %d bytes: %w", written, err)
}
~~~

Hàm lặp đọc/ghi, xử lý lần đọc ngắn và trả tổng byte cùng lỗi đầu tiên. Nếu lỗi xuất hiện giữa chừng, đừng công bố output dở dang như hoàn chỉnh. io.Copy có thể dùng WriterTo/ReaderFrom để tối ưu, nhưng không thêm bảo đảm flush, close hay durability.

## 7. Stream không đồng nghĩa với đọc hết vào RAM

io.ReadAll tiện khi dữ liệu nhỏ và cần toàn bộ cùng lúc. Với file lớn hay request bên ngoài kiểm soát, RAM tăng theo tổng body; buffer nhỏ chỉ giới hạn byte mỗi lần đọc, không giới hạn tổng byte tích lũy.

Có thể bọc nguồn bằng io.LimitReader. Nếu cần phát hiện input vượt mức, cho đọc tối đa limit+1 byte để phân biệt “đúng bằng giới hạn” với “đã vượt”. Đọc đúng limit byte rồi thấy EOF do LimitReader có thể che việc nguồn gốc còn dữ liệu.

Streaming theo record giảm bộ nhớ nhưng không làm toàn bộ import nguyên tử. Nếu record 500 lỗi sau khi 499 record đã lưu, cần chọn giữ phần thành công, staging/transaction hoặc resume theo khóa ổn định.

## 8. Ví dụ chính: use case nhập CSV nhận Reader

File có header sku,quantity; mỗi dòng có mã SKU và số lượng. OrderInput chỉ chứa dữ liệu. Quy tắc nghiệp vụ như SKU có được đặt hay kho còn đủ thuộc service/use case xử lý đơn hàng.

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

Đoạn này cần import context, encoding/csv, errors, fmt, io và strconv. Parser xử lý cú pháp; use case gọi hành vi nghiệp vụ qua OrderCreator. Hàm không đóng src vì Reader không trao quyền sở hữu việc đóng. Lỗi có số record để caller tìm đúng chỗ.

## 9. Caller mở file thì caller đóng file

Caller chọn file và mở nó; vì caller tạo resource, caller sở hữu việc đóng:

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

Cần thêm import os. defer được đăng ký ngay sau khi mở thành công. Named result ghép lỗi Close với lỗi import; import thành công nhưng Close lỗi vẫn được caller biết.

Reader và Closer là hai hợp đồng riêng. io.ReadCloser nhóm hai capability, nhưng ownership vẫn cần nói rõ. “Có thể gọi Close” không đồng nghĩa “hàm nhận phải gọi Close”. Hàm xử lý thường mượn nguồn; wrapper tạo nguồn mới thường sở hữu nó. Đừng dựa vào garbage collector để đóng file hay socket kịp thời.

## 10. Đăng ký defer trong scope sở hữu resource

Sau os.Open thành công, đăng ký cleanup ngay trong cùng scope để mọi return đều đóng file. Nhưng defer file.Close() bên trong vòng lặp dài sẽ giữ mọi file mở đến khi hàm chứa vòng lặp kết thúc. Hàng nghìn file có thể cùng mở dù có defer.

Đưa mỗi lượt vào helper riêng hoặc đóng ở cuối từng lượt. Nếu mở resource thứ hai thất bại sau khi resource thứ nhất mở, đóng resource thứ nhất trước khi trả lỗi. Với nhiều resource, cleanup thường đi ngược thứ tự tạo.

Hàm nhận Reader cũng không mặc định có thể seek, đọc theo offset, biết kích thước, cancellation hay gọi song song an toàn. Nếu cần capability, nhận interface đủ hẹp như io.ReadSeeker hoặc truyền context riêng. Đừng type assert ở runtime rồi mới biết request body không hỗ trợ.

## 11. Lỗi Close có thể thay đổi kết quả

Với file output hoặc writer có buffer, lỗi có thể lộ ra lúc Flush hay Close. Bỏ qua lỗi đó có thể khiến chương trình báo thành công dù output chưa hoàn chỉnh.

Nếu chỉ công bố file sau khi ghi xong, có thể ghi vào file tạm, kiểm tra copy/flush/close rồi rename theo bảo đảm của filesystem. Close tự nó không bảo đảm publish nguyên tử hay durability. Nếu cần durability, phải hiểu riêng Sync, rename và môi trường lưu trữ.

Có thể ghép lỗi bằng errors.Join, ghi nhận lỗi cleanup riêng hoặc trả lỗi chính kèm lỗi phụ. Nếu side effect đã xảy ra, đừng retry cả import chỉ vì Close lỗi mà chưa xét idempotency.

## 12. HTTP response body và sql.Rows cũng là resource

Với HTTP client, khi Client.Do trả response không lỗi, caller phải đóng Response.Body. Đọc tới EOF rồi đóng thường giúp transport tái dùng kết nối; nếu body bị bỏ dở, kết nối HTTP/1 có thể không reuse được. Go transport có thể đọc phần còn lại bất đồng bộ trong giới hạn bảo thủ lúc Close; đừng đọc vô hạn chỉ để drain. Đặt giới hạn phù hợp rồi vẫn đóng body.

sql.Rows không phải io.Reader nhưng là iterator giữ resource. Đóng rows khi dừng sớm và kiểm rows.Err() sau vòng lặp; nếu không, lỗi giữa lúc lấy hàng có thể bị hiểu nhầm là hoàn tất. Connection hay transaction có thể bị giữ lâu hơn dự định.

Close có thể trả connection về pool, giải phóng descriptor hoặc báo lỗi ghi cuối. Đọc xong không thay Close; gọi Close cũng không chứng minh thao tác trước đã thành công.

## 13. Write, Flush, Close và Sync là bảo đảm khác nhau

io.Writer chỉ hứa nhận bytes và trả số byte/lỗi. Nó không hứa buffer đã flush, file đã đóng hay nội dung đã xuống stable storage. Với bufio.Writer, gọi Flush và kiểm tra error; os.File.Close cũng có thể lỗi. Sync là bước riêng khi nghiệp vụ cần filesystem đẩy dữ liệu xuống storage ổn định.

Không gọi Sync theo phản xạ cho mọi write: nó có chi phí và bảo đảm thực tế tùy filesystem/phần cứng. Ngược lại, Write trả nil không chứng minh file quan trọng đã bền vững theo yêu cầu ứng dụng. Nếu cần thay file nguyên tử hay durability, đặt yêu cầu ở adapter/service quản lý filesystem.

## 14. Theo từng record CSV đến use case

Giả sử nguồn là:

~~~text
sku,quantity
A1,2
B2,1
~~~

encoding/csv.Reader có thể đọc nhiều chunk nội bộ trước khi trả một record; caller không cần biết chunk chia ở byte nào. Use case đọc header, rồi lần lượt gọi OrderCreator với hai input. Giả sử cả hai lời gọi thành công:

| Bước | Record parser trả | Input chuyển cho use case | Kết quả giả định |
| --- | --- | --- | --- |
| 1 | sku,quantity | Không gọi tạo đơn | Header hợp lệ |
| 2 | A1,2 | OrderInput{SKU: A1, Quantity: 2} | Đơn A1 được lưu |
| 3 | B2,1 | OrderInput{SKU: B2, Quantity: 1} | Đơn B2 được lưu |
| 4 | io.EOF | Không có input mới | Import kết thúc thành công |

Kết quả ở đây là theo giả định hai lần gọi use case đều thành công; ví dụ không được chạy. ImportOrders không đóng Reader vì caller đã chọn và sở hữu nguồn. Nếu input lớn, parser vẫn tiến dần qua stream thay vì giữ toàn bộ file trong một []byte.

## 15. Theo dữ liệu qua một lần đọc ngắn

Cho buffer 4 byte và stream A1,B2. Reader có thể chia như sau:

| Lần gọi | Byte trong p[:n] | Kết quả | Caller làm gì |
| --- | --- | --- | --- |
| 1 | A1, | n=3, err=nil | Đưa 3 byte vào parser; chưa kết luận stream hết |
| 2 | B2 | n=2, err=nil | Đưa 2 byte tiếp; parser ghép dữ liệu |
| 3 | không có | n=0, err=io.EOF | Kết thúc đọc bình thường; parser kiểm record cuối |

Parser thấy một stream 5 byte dù không lần Read nào lấp buffer. Nếu record cuối hợp lệ, EOF lần 3 là bình thường. Nếu định dạng yêu cầu checksum nhưng byte đó không đến, parser báo thiếu dữ liệu.

## 16. Đổi kết quả Read để thấy vì sao phải giữ n

Giờ lần 2 trả n=2 cùng errNetwork. Hai byte B2 vẫn đã được cung cấp; caller phải đưa chúng vào parser trước khi trả lỗi. Nếu đơn A1 đã lưu trước khi lỗi xảy ra, import có partial success. Retry cả file có thể tạo A1 lần nữa.

Chọn policy rõ ràng: khóa row theo import ID để idempotent, staging rồi commit, hoặc lưu tiến độ để resume ở ranh giới an toàn. Writer cũng có thể ghi 3 byte rồi lỗi; output có nhưng dở dang, phải giữ ở trạng thái tạm. n cho biết lượng byte chuyển; error cho biết thao tác chưa được chứng minh hoàn tất.

## 17. Tự kiểm tra: Read trả n > 0 cùng lỗi thì làm gì trước?

Nếu Read trả n=3 và lỗi ngoài EOF, caller xử lý p[:3] trước rồi truyền hoặc phân loại lỗi. Nếu đích ghi cũng lỗi, giữ lỗi ghi và nhận ra output có thể đã đổi; thao tác không nguyên tử.

Nếu err là io.EOF, vẫn dùng ba byte rồi mới kết thúc stream. Nếu header cần 6 byte nhưng chỉ nhận 3, đó là input cụt; io.ReadFull trả io.ErrUnexpectedEOF. Nếu đọc record tới hết, EOF giữa hai record có thể bình thường. Định dạng và vị trí parser quyết định ý nghĩa, không phải riêng n.

## 18. Nguồn và phạm vi

*100 Go Mistakes and How to Avoid Them*: Chương 6, lỗi #46 “Using a filename as a function input” (PDF pp.154–157); Chương 10, lỗi #79 “Not closing transient resources”, gồm HTTP body, sql.Rows và os.File (PDF pp.269–274); Chương 11, mục #88 về `testing/iotest` (PDF pp.303–305). Các mục #42–45, #47, #75–78 và #80–81 thuộc bài functions/methods/interfaces, timers, JSON, SQL, HTTP handler hoặc HTTP client tương ứng; W090 không nhận coverage thay chúng.

Hợp đồng hiện hành được đối chiếu với tài liệu Go [io](https://pkg.go.dev/io@go1.27.4), [`testing/iotest`](https://pkg.go.dev/testing/iotest), [bufio.Scanner](https://pkg.go.dev/bufio#Scanner), [os.File](https://pkg.go.dev/os@go1.27.4#File), [net/http.Response](https://pkg.go.dev/net/http@go1.27.4#Response), [database/sql.Rows](https://pkg.go.dev/database/sql@go1.27.4#Rows) và [errors.Join](https://pkg.go.dev/errors#Join). Đọc một phần stream không tạo transaction, không bảo đảm side effect một lần và không chứng minh durability; các bảo đảm đó cần thiết kế ở ranh giới nghiệp vụ và resource owner.

