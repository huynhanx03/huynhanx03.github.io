---
title: "Mất phản hồi commit: chạy lại có an toàn không?"
category: "Database"
tags: ["database", "transactions", "idempotency", "retries"]
description: "Phân biệt transaction đã abort với kết quả commit chưa rõ; theo dõi cách retry cả transaction và khử yêu cầu trùng bằng một khóa nghiệp vụ."
updated: 2026-11-06
translationKey: "database/transaction-retries-and-idempotency"
---

Một khách hàng yêu cầu chuyển 11 đơn vị tiền từ tài khoản A sang B. Database đã trừ A, cộng B và commit xong. Nhưng đúng lúc gửi câu trả lời, kết nối bị ngắt. Ở phía khách hàng, màn hình chỉ hiện timeout. Nếu gửi lại lệnh chuyển tiền như một yêu cầu mới, hai tài khoản có thể bị cập nhật lần thứ hai.

Timeout chỉ nói rằng **client không nhận được kết quả**. Nó không nói transaction chắc chắn đã thất bại. Muốn xử lý đúng, ta phải theo dõi riêng trạng thái database biết được và trạng thái client quan sát được. Bài này dùng PostgreSQL 18 cho ví dụ SQL; nguyên tắc chung áp dụng cho database có transaction và ràng buộc duy nhất.

## Một lần commit, hai kết quả client có thể nhìn thấy

~~~mermaid
sequenceDiagram
    participant C as Client
    participant D as Database
    C->>D: BEGIN; ghi giao dịch R; cập nhật A, B
    C->>D: COMMIT
    alt Transaction commit
        D->>D: Lưu effect và kết quả
        D--xC: Response commit thành công bị mất
    else Transaction abort
        D--xC: Response lỗi bị mất
    end
    Note over C: Cùng một timeout; client chưa biết trạng thái database
    C->>D: Retry cùng request_id R
    D-->>C: Trả result cũ hoặc thực hiện R nếu lần trước đã abort
~~~

Phần response bị mất nằm sau thao tác commit. Vì vậy client không thể suy ra transaction đã abort. Kết nối TCP mới cũng không nhớ các byte của kết nối cũ; database thường gắn transaction với connection đó. *Designing Data-Intensive Applications*, Ch.13, dùng chuyển tiền làm ví dụ: nếu mỗi lần retry đều cộng/trừ thêm 11 thì sau hai lần chạy, tổng số tiền chuyển thành 22.

Hai trạng thái dưới đây cần cách xử lý khác nhau:

| Điều client biết | Ví dụ | Cách xử lý |
| --- | --- | --- |
| Database đã báo transaction abort | Serialization failure hoặc deadlock đã chọn transaction làm nạn nhân | Nếu lỗi tạm thời, bắt đầu transaction mới và chạy lại toàn bộ logic |
| Kết quả chưa biết | Mất kết nối trong lúc gửi hoặc chờ <code>COMMIT</code> | Không tạo yêu cầu nghiệp vụ mới. Tra cứu hoặc retry bằng cùng <code>request_id</code> |
| Lỗi không tạm thời | Dữ liệu đầu vào sai hoặc vi phạm một quy tắc nghiệp vụ cố định | Sửa đầu vào hoặc trả lỗi; lặp nguyên yêu cầu thường không giúp được |

<code>ROLLBACK</code> hoặc một lỗi serialization được database trả về cho ta bằng chứng khác với timeout ở client. Bài [ACID](/vi/notes/database/acid/) giải thích ranh giới transaction; bài [isolation](/vi/notes/database/isolation-levels-and-concurrency-anomalies/) giải thích vì sao một transaction có thể bị từ chối để bảo vệ tính đúng đắn.

## Khi database bảo transaction đã abort

Giả sử số dư ban đầu là A = 20, B = 40. Transaction R đọc hai số dư, kiểm tra A đủ tiền rồi chuẩn bị chuyển 11. Trước khi R commit, một transaction khác thay đổi A. Nếu database báo serialization failure và rollback R, lần chạy sau không được tiếp tục dùng kết quả đọc cũ.

Phải lặp **cả đơn vị logic**: đọc lại số dư, kiểm tra điều kiện, quyết định thao tác và ghi lại các thay đổi. Nếu chỉ gửi lại câu <code>UPDATE</code> cuối cùng, ta có thể áp dụng quyết định dựa trên snapshot đã lỗi thời. PostgreSQL 18 yêu cầu retry cả transaction cùng phần logic quyết định câu SQL và giá trị; lỗi 40001 là <code>serialization_failure</code>. Lỗi deadlock 40P01 cũng có thể được retry. [Tài liệu PostgreSQL về serialization failure](https://www.postgresql.org/docs/18/mvcc-serialization-failure-handling.html)

Không phải mọi lỗi đều có nghĩa toàn bộ transaction đã rollback. Ví dụ, InnoDB 8.4 rollback toàn transaction khi có deadlock. Mặc định, lock-wait timeout chỉ rollback câu lệnh bị chặn; cấu hình <code>innodb_rollback_on_timeout</code> đổi hành vi thành rollback cả transaction. Ứng dụng cần biết transaction còn mở hay không trước khi tiếp tục. Cách an toàn, dễ suy luận là kết thúc transaction hiện tại theo đúng trạng thái của engine rồi bắt đầu lại toàn bộ phép tính nếu muốn retry. [InnoDB error handling](https://dev.mysql.com/doc/refman/8.4/en/innodb-error-handling.html), [deadlocks in InnoDB](https://dev.mysql.com/doc/refman/8.4/en/innodb-deadlocks.html)

Retry cũng có chi phí. Nếu lỗi do server quá tải hoặc nhiều transaction tranh cùng một hàng, lập tức retry thật nhanh có thể làm server bận hơn và tạo thêm contention. Giới hạn số lần thử, chờ tăng dần giữa các lần retry và xử lý lỗi quá tải riêng với lỗi transaction tạm thời. PostgreSQL cũng cảnh báo rằng retry nhiều lần không bảo đảm cuối cùng sẽ thành công. Constraint violation thường là lỗi lâu dài; đừng retry tự động mọi unique violation như thể nó luôn tạm thời. Có một số tình huống unique violation bắt nguồn từ việc hai transaction cùng chọn một giá trị sau khi đọc trạng thái cũ; chỉ retry chúng khi ứng dụng biết chính xác lỗi đó là một cuộc đua tạm thời và sẽ đọc lại dữ liệu trước khi quyết định. [Tài liệu PostgreSQL về serialization failure](https://www.postgresql.org/docs/18/mvcc-serialization-failure-handling.html)

## Khi client không biết <code>COMMIT</code> đã xong chưa

Với kết quả chưa biết, gửi lại toàn bộ thao tác bằng ID mới là sai: database sẽ xem đó là một ý định khác. Client phải giữ một **ID ổn định cho cùng yêu cầu nghiệp vụ** và dùng lại ID đó mỗi lần gửi lại. Ta gọi đây là <code>request_id</code> hoặc idempotency key.

Một thao tác được gọi là **idempotent** nếu áp dụng cùng thao tác một lần hay nhiều lần đều đưa dữ liệu tới cùng trạng thái cuối. Gán trạng thái đơn hàng thành shipped có thể idempotent; tăng số dư thêm 11 thì không, vì chạy hai lần sẽ tăng 22. Chuyển tiền không tự idempotent. Ta dùng ID yêu cầu và một bản ghi đã commit để nhận ra lần gọi sau chính là lần gọi trước, rồi trả lại kết quả mà không lặp effect.

Trong ví dụ, yêu cầu chuyển 11 từ A sang B được gán ID R-204. Một lần gửi lại sau timeout vẫn là R-204; lần chuyển tiền khác do khách chủ động tạo phải có ID khác. Khóa nên được tạo cho mỗi ý định, lưu đủ lâu để dùng qua reconnect và retry, rồi truyền tới database. Chỉ deduplicate trong một connection không đủ: sau reconnect, database không thể biết yêu cầu mới giống yêu cầu trước nếu ID không đi cùng nó.

Để ràng buộc ID với nội dung, database có thể lưu fingerprint hoặc các trường nghiệp vụ đã chuẩn hóa, chẳng hạn tài khoản nguồn, tài khoản đích và số tiền. Nếu cùng <code>request_id</code> nhưng nội dung khác, hãy báo xung đột thay vì trả kết quả cũ cho yêu cầu mới. Khóa thường được đặt trong phạm vi tenant hoặc khách hàng, ví dụ (<code>tenant_id</code>, <code>request_id</code>), để hai người khác nhau có thể tạo ID giống nhau mà không đụng nhau.

## Ghi yêu cầu, hiệu ứng và kết quả trong cùng transaction

Chỉ có một bảng “đã xử lý” là chưa đủ. Nếu đánh dấu yêu cầu trước rồi crash trước khi chuyển tiền, retry sẽ nghĩ tiền đã được chuyển dù effect còn thiếu. Nếu chuyển tiền trước rồi crash trước khi ghi dấu, retry có thể chuyển lần nữa. Cả dấu nhận diện và thay đổi nghiệp vụ cần cùng ranh giới nguyên tử.

~~~sql
CREATE TABLE request_results (
    tenant_id      bigint NOT NULL,
    request_id     uuid NOT NULL,
    request_hash   bytea NOT NULL,
    result         jsonb,
    created_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, request_id)
);
~~~

<code>request_hash</code> đại diện cho payload nghiệp vụ đã chuẩn hóa. Ứng dụng cần so sánh fingerprint khi gặp ID cũ; cùng ID nhưng khác fingerprint là xung đột, không phải một lần retry hợp lệ. result lưu kết quả đã chốt để lần retry có thể nhận lại cùng một câu trả lời. Trong luồng bên dưới, các bước điều khiển giữa những câu SQL được ứng dụng thực hiện trên cùng transaction connection:

~~~sql
BEGIN;

INSERT INTO request_results
    (tenant_id, request_id, request_hash)
VALUES
    (7, 'b02baf9a-2d5b-4e55-a701-8420e2a7e204', decode('a1b2', 'hex'))
ON CONFLICT (tenant_id, request_id) DO NOTHING
RETURNING request_id;
~~~

Nếu <code>INSERT</code> trả về một hàng, transaction này là bên đầu tiên nhận ID. Trong **chính transaction đó**, kiểm tra và ghi thay đổi tài khoản rồi lưu kết quả:

~~~sql
-- Ví dụ giả định hai tài khoản tồn tại và tài khoản nguồn đủ tiền.
UPDATE accounts
SET balance = balance - 11
WHERE account_id = 'A' AND balance >= 11;

UPDATE accounts
SET balance = balance + 11
WHERE account_id = 'B';

UPDATE request_results
SET result = jsonb_build_object(
    'status', 'transferred',
    'from', 'A',
    'to', 'B',
    'amount', 11
)
WHERE tenant_id = 7
  AND request_id = 'b02baf9a-2d5b-4e55-a701-8420e2a7e204';

COMMIT;
~~~

Ứng dụng phải xác nhận câu trừ tiền thực sự cập nhật một hàng trước khi cộng tiền; ví dụ đầy đủ cũng cần ràng buộc số tiền dương và xử lý tài khoản không tồn tại. Nếu điều kiện nghiệp vụ không đạt, hãy chọn rõ ngữ nghĩa: lưu một kết quả từ chối cuối cùng cùng khóa để retry nhận lại đúng kết quả đó, hoặc rollback toàn bộ để yêu cầu có thể được đánh giá lại sau. Không được commit một hàng “đang xử lý” riêng rồi giả định effect đã hoàn tất.

Bản ghi request còn có thể làm sổ ghi nhận những yêu cầu đã commit. Điều đó hữu ích cho audit hoặc làm dữ liệu đầu vào cho CDC; tuy nhiên một bảng khử trùng lặp chưa tự trở thành thiết kế event sourcing hoàn chỉnh. Bài này dùng nó để nhận diện retry và trả result; cách lưu lịch sử nghiệp vụ, phát hiện thay đổi và cập nhật projection cần được thiết kế riêng.

Nếu <code>INSERT</code> không trả hàng, khóa đó đã tồn tại. Ở mức <code>READ COMMITTED</code> của PostgreSQL, câu <code>SELECT</code> tiếp theo có snapshot mới để đọc hàng đã commit:

~~~sql
SELECT request_hash, result
FROM request_results
WHERE tenant_id = 7
  AND request_id = 'b02baf9a-2d5b-4e55-a701-8420e2a7e204';
~~~

Fingerprint khớp thì trả result đã lưu và không chạy hai câu <code>UPDATE</code> lần nữa. Fingerprint khác thì từ chối vì client đã dùng cùng ID cho hai yêu cầu khác nhau. Đây là ví dụ theo cú pháp PostgreSQL: <code>ON CONFLICT</code> dựa vào unique constraint/index để chọn hành động khi có xung đột; <code>RETURNING</code> chỉ trả hàng thực sự được insert hoặc update. Ở mức <code>READ COMMITTED</code>, hai câu lệnh liên tiếp có thể thấy hai snapshot khác nhau: câu <code>INSERT</code> có thể bỏ qua hàng do transaction khác vừa commit dù hàng đó chưa nằm trong snapshot của câu insert, còn câu <code>SELECT</code> tiếp theo lấy snapshot mới và đọc được result. Với isolation mạnh hơn, transaction có thể phải restart nếu nhận serialization failure; không giả định mọi isolation level dùng cùng snapshot. [PostgreSQL <code>INSERT</code> và <code>ON CONFLICT</code>](https://www.postgresql.org/docs/18/sql-insert.html), [transaction isolation](https://www.postgresql.org/docs/18/transaction-iso.html)

Đừng thay nguyên câu này bằng cú pháp khác mà không kiểm tra ý nghĩa. Trong MySQL 8.4, <code>INSERT ... ON DUPLICATE KEY UPDATE</code> thực hiện <code>UPDATE</code> trên hàng trùng unique key; nó không phải một tên khác cho <code>DO NOTHING</code>. Tài liệu MySQL còn cảnh báo hành vi có thể khó dự đoán khi bảng có nhiều unique index. Với luồng dedup, phải bảo đảm nhánh trùng chỉ đọc và trả kết quả cũ, không vô tình cập nhật effect hoặc result. [MySQL <code>INSERT ... ON DUPLICATE KEY UPDATE</code>](https://dev.mysql.com/doc/refman/8.4/en/insert-on-duplicate.html)

### Hai bản gửi trùng nhau cùng lúc

Unique constraint là điểm phân xử mà database bảo vệ; mẫu <code>SELECT</code> rồi <code>INSERT</code> ở tầng ứng dụng không làm được việc đó an toàn khi hai client chạy đồng thời.

| Thứ tự | Transaction T1 | Transaction T2 |
| --- | --- | --- |
| 1 | Insert khóa R-204, chưa commit | |
| 2 | | Cũng insert R-204; unique index khiến T2 chờ kết quả của T1 |
| 3a | Nếu T1 commit, ghi chuyển tiền và result | T2 không insert được; đọc result đã commit và trả lại |
| 3b | Nếu T1 rollback, không có effect hay request row đã commit | T2 có thể insert ID, thực hiện effect rồi commit |

Do request row, hai thay đổi số dư và result cùng transaction, crash trước commit không để lại một phần đã commit; mất response sau commit thì retry đọc lại result. Đây là **một effect logic trong database cho một ID còn được giữ**, dù code và câu lệnh có thể được gọi nhiều lần. Nó không có nghĩa máy chủ chỉ thực thi câu lệnh đúng một lần trong mọi tầng.

Nếu ID nhận diện request nằm ở một shard còn effect nghiệp vụ nằm ở shard khác, transaction cục bộ trên từng shard không thể tự bảo đảm cả hai cùng commit. Database cần một protocol transaction nội bộ xuyên shard, hoặc thiết kế lại partition key để ID và effect thuộc cùng phạm vi transaction. Dù vậy, commit trong database vẫn không bao gồm thao tác xác nhận message ở một broker hay gọi dịch vụ khác; không nên gọi đó là atomic commit xuyên hệ thống. DDIA 2 dùng chính trường hợp ID và dữ liệu chính ở shard khác để giải thích vì sao distributed transaction nội bộ đôi khi vẫn hữu ích.

## Khử trùng lặp không thay thế invariant

<code>request_id</code> chỉ ngăn cùng một ý định được áp dụng hai lần. Hai yêu cầu khác nhau có hai ID khác nhau và vẫn có thể đồng thời tiêu hết cùng số dư. Quy tắc “không thể trừ nhiều hơn số tiền đang có” vẫn cần được thực thi bằng transaction, điều kiện <code>balance >= amount</code>, constraint phù hợp hoặc isolation/locking đúng với mô hình dữ liệu. Bài [MVCC và locks](/vi/notes/database/concurrency-control-mvcc-and-locks/) giải thích các cơ chế phối hợp truy cập này.

Tương tự, database transaction chỉ bao phủ những thay đổi trong phạm vi database đó. Nếu code gửi email hoặc gọi một dịch vụ thanh toán ngoài database rồi transaction rollback, lời gọi bên ngoài không tự bị hoàn tác. Cần thiết kế riêng ranh giới của effect ngoài database; không nên quảng bá transaction nội bộ thành bảo đảm toàn hệ thống.

Khử trùng lặp chỉ bảo vệ một invariant cụ thể của request. Để biết toàn bộ dữ liệu còn đúng sau nhiều transaction và lần phục hồi, cần kiểm thử các history, đối soát với nguồn chuẩn và kiểm tra những invariant nghiệp vụ khác. Bài [Làm sao biết dữ liệu và các bảo đảm vẫn đúng?](/vi/notes/database/database-correctness-testing-and-audits/) đi tiếp từ ranh giới này.

## Giữ khóa bao lâu?

Nếu xóa R-204 ngay sau một khoảng ngắn nhưng client hoặc người dùng retry muộn hơn, database không còn bằng chứng và có thể áp dụng transfer lần nữa. Thời hạn lưu khóa và result phải bao trùm khoảng retry/replay mà hệ thống cho phép. Giữ lâu hơn tăng dung lượng bảng và index; dọn sớm hơn làm ngắn thời gian bảo vệ. Nếu có thời hạn, hệ thống cần quy định yêu cầu quá hạn bị từ chối hay được xem như yêu cầu mới — không âm thầm cấp cho khóa cũ một ý nghĩa mới.

## Tự kiểm tra

Tài khoản A có 20, B có 40. Client gửi yêu cầu R-204 chuyển 11. Database commit thành công nhưng response mất. Client kết nối lại và gửi cùng R-204; sau đó một transaction khác với ID R-205 cũng yêu cầu chuyển 11. Kết quả nào đúng?

**Lời giải:** lần retry R-204 đọc result đã lưu nên số dư vẫn A = 9, B = 51. R-205 là một ý định khác, vì vậy database phải đánh giá nó như một yêu cầu mới. Với điều kiện trừ tiền `<code>balance >= 11</code>` trong ví dụ, lần trừ thất bại và số dư vẫn A = 9, B = 51. Nếu bỏ điều kiện hoặc ràng buộc tương đương, lần chuyển mới có thể làm A âm: dedup không tự bảo vệ invariant số dư. Bây giờ đổi nội dung của R-204 thành chuyển 15: database phải báo xung đột fingerprint, không được trả kết quả của lệnh chuyển 11 như thể hai payload giống nhau.

Trước khi viết retry handler, hãy trả lời ba câu: lỗi này có xác nhận rollback không? Nếu không, khóa nghiệp vụ nào giữ nguyên qua lần gửi lại? Và effect cùng result có được commit trong một transaction database không? Câu trả lời cho ba điều đó quyết định liệu retry khôi phục yêu cầu hay tạo thêm một effect.

## Nguồn đọc

- *Designing Data-Intensive Applications*, 2nd ed., Ch.8, PDF pp.311–312 và pp.358–359; Ch.13, PDF pp.586–589. Chỉ giữ nội dung transaction, retry, request identity, dedup và database atomicity; không mở rộng sang API/broker.
- Cùng sách, Ch.13 Summary, PDF pp.603–604: request identifier và idempotency là một phần của bảo đảm end-to-end khi retry.
- [PostgreSQL 18: Serialization Failure Handling](https://www.postgresql.org/docs/18/mvcc-serialization-failure-handling.html), [INSERT / ON CONFLICT](https://www.postgresql.org/docs/18/sql-insert.html), [Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html), [Constraints](https://www.postgresql.org/docs/18/ddl-constraints.html).
- [MySQL 8.4: InnoDB Error Handling](https://dev.mysql.com/doc/refman/8.4/en/innodb-error-handling.html), [Deadlocks in InnoDB](https://dev.mysql.com/doc/refman/8.4/en/innodb-deadlocks.html), [<code>INSERT ... ON DUPLICATE KEY UPDATE</code>](https://dev.mysql.com/doc/refman/8.4/en/insert-on-duplicate.html).
