---
title: "Xác thực, phân quyền và cách ly tenant trong API Go"
category: "Go"
tags: ["golang", "api-security", "authorization", "multi-tenant"]
description: "Theo dấu identity từ token đến quyền trên từng operation và object, rồi xây ranh giới tenant không dựa vào ID khó đoán."
updated: 2026-11-27
translationKey: "go/api-authentication-authorization-and-tenants"
---

Một nhân viên của cửa hàng North đăng nhập thành công rồi mở một đơn hàng của cửa hàng South bằng cách thay ID trên URL. Token của họ còn hạn, API trả về dữ liệu thật, nhưng họ không có lý do gì để xem đơn hàng đó. Điều gì đã bị bỏ sót?

Đăng nhập chỉ trả lời **request đang được gửi dưới identity nào**. Nó chưa trả lời identity ấy được gọi operation nào, được xem object nào, hay được phép thay đổi object đó đến đâu. Ta sẽ theo một request qua các lớp kiểm tra này và giữ cùng một quy tắc khi đổi từ đọc sang hủy đơn hoặc tải hóa đơn.

## 1. Hai câu hỏi khác nhau: bạn là ai và được làm gì?

**Authentication**, hay xác thực, kiểm tra danh tính mà request trình ra. Với API dùng bearer token, server cần xác minh token theo cách mà issuer quy định trước khi tin các dữ liệu như subject, client hay tenant. Chỉ giải mã một JWT không chứng minh chữ ký, issuer, audience hoặc thời hạn hợp lệ; token cũng có thể là chuỗi opaque cần introspection thay vì JWT.

**Authorization**, hay phân quyền, quyết định danh tính ấy có được thực hiện hành động cụ thể trên dữ liệu cụ thể trong ngữ cảnh hiện tại hay không. Một request có thể qua xác thực nhưng vẫn không được phép đọc đơn hàng của tenant khác.

Vì vậy, câu “token hợp lệ” mới trả lời một phần nhỏ của quyết định. Nó không tự chứng minh quyền sở hữu object, quan hệ với tenant, quyền đối với operation, hay điều kiện nghiệp vụ như “đơn này chưa giao”.

## 2. Theo dấu một quyết định truy cập

Khi xử lý một operation, server thường cần lần lượt trả lời các câu hỏi sau:

| Lớp | Câu hỏi | Ví dụ |
| --- | --- | --- |
| Kênh | Credential có đi qua kết nối được bảo vệ và endpoint dự kiến không? | Bearer token chỉ gửi tới API qua HTTPS |
| Identity | Credential có hợp lệ theo issuer và resource server này không? | Subject là user-42, client là mobile-app |
| Quyền operation | Client hoặc principal có quyền gọi hành động này không? | Token có scope orders:read |
| Quyền object | Principal có quan hệ được phép với bản ghi này không? | Đơn thuộc tenant đang hoạt động |
| Quyền hành động và dữ liệu | Hành động có hợp lệ với vai trò, trường dữ liệu và trạng thái hiện tại không? | Nhân viên được đọc nhưng không được hoàn tiền |

Một gateway có thể chặn request thiếu scope, nhưng việc đó không xóa các câu hỏi về object và nghiệp vụ ở implementation. Sơ đồ trong sách *The Design of Web APIs* thể hiện ranh giới này: gateway xét scope của ứng dụng; implementation còn xét quyền của người dùng và dữ liệu đơn hàng.

## 3. Identity trong một request có thể có nhiều chủ thể

Với ứng dụng thay mặt người dùng gọi API, request có thể gắn với cả **consumer/client** lẫn **end user**. Với service-to-service, không nhất thiết có end user; principal có thể là workload hoặc service account. Hệ thống phải biết đang quyết định quyền cho ai và đang hành động thay mặt ai.

Một principal nội bộ có thể giữ subject, client, tenant đang hoạt động, scopes và các thuộc tính đã được xác minh. Nó là dữ liệu request-scoped, không phải bằng chứng để tự cấp quyền. Nếu người dùng có thể chọn tenant, server phải xác minh membership hoặc delegation trước rồi mới tạo ngữ cảnh tenant đáng tin.

## 4. Xác thực token không đồng nghĩa với kiểm tra quyền

Trong OAuth, authorization server cấp token cho client; resource server nhận token để xử lý request. Token thường được gửi trong header Authorization theo scheme Bearer. Bearer có nghĩa là ai cầm được token có thể dùng nó, nên token phải được giữ bí mật khi truyền và lưu.

Resource server cần xác minh token theo loại token và cấu hình issuer: token còn hiệu lực, được phát hành bởi issuer tin cậy, dành cho resource server này, và có các thuộc tính cần thiết. Nếu dùng token opaque, việc tra cứu trạng thái có thể được thực hiện qua introspection. Nếu dùng JWT, đừng coi thao tác decode là validation.

Để bảo vệ token, không đặt bearer token vào URL query. URL thường xuất hiện trong browser history, access logs, proxy logs và telemetry. Chi tiết authorization code, PKCE, refresh, session, token revocation và phân biệt access token với ID token thuộc bài riêng về session, token và OAuth.

## 5. Scope thường giới hạn operation của client

Scope là một tên quyền do hệ thống authorization định nghĩa. Ví dụ, orders:read có thể cho ứng dụng đọc đơn; orders:cancel có thể cho phép gọi operation hủy. Với OAuth, người dùng có thể đồng ý cho client một tập scope nhất định, và có thể thu hồi quyền đã cấp mà không cần đổi mật khẩu.

Scope phải có nghĩa rõ với provider, developer và người dùng. Nếu một scope write cho phép vừa đánh dấu giao dịch đã kiểm tra, vừa chuyển tiền, một ứng dụng cần hành động ít nhạy cảm đã được cấp quyền quá rộng. Scope theo operation chính xác nhưng nhiều; scope theo resource, use case, consumer hay read/write dễ gom hơn nhưng có thể trộn thao tác với mức nhạy cảm khác nhau. Có thể kết hợp các kiểu này, miễn mỗi tổ hợp còn giải thích được.

Một scope cũng có thể cho phép trả thêm dữ liệu nhạy cảm. Khi đó, scope thay đổi behavior mà implementation phải thực sự áp dụng; khai báo scope trong gateway hay OpenAPI không tự lọc property khỏi response.

Một số API còn trả metadata để developer biết token hiện có quyền gì và operation đang cần quyền nào. Ví dụ trong sách năm 2018, GitHub dùng `X-OAuth-Scopes` cho scope đã cấp và `X-Accepted-OAuth-Scopes` cho scope endpoint chấp nhận; Slack có thể trả lỗi `missing_scope` cùng các trường `needed` và `provided`. Đây là quy ước theo provider, không phải header chuẩn OAuth hay bảo đảm còn đúng với mọi phiên bản API. Metadata giúp chẩn đoán cấu hình, nhưng server vẫn phải kiểm scope trên từng request; nó không thay kiểm tra tenant, object hoặc business state.

Ví dụ ở Hình 12.7 tách hai quyết định. API gateway kiểm tra scope của ứng dụng gọi: SpendAdvize không có scope `transfer` nên không được gọi operation chuyển tiền. Nếu ứng dụng có scope, implementation vẫn kiểm tra quyền của người dùng và trạng thái nghiệp vụ: Bob không có quyền chuyển số tiền lớn hơn hạn mức của mình, còn Alice có quyền quản trị cần thiết; số dư tài khoản cũng phải đủ. Scope của client mở một loại operation, không tự biến người dùng cuối thành người được phép thực hiện mọi giao dịch.

## 6. Scope không chứng minh quyền sở hữu object

Giả sử token có orders:read. Scope đó có thể cho phép gọi operation đọc đơn, nhưng không nói đơn có ID ord-918 thuộc về người đang gọi hay tenant của họ.

Tách hai câu hỏi:

1. **Có được gọi operation này không?** Kiểm tra scope, vai trò hoặc quyền chức năng phù hợp.
2. **Có được thực hiện hành động này trên object này không?** Kiểm tra quan hệ giữa principal và object, chẳng hạn tenant, chủ sở hữu, người được phân công hoặc quan hệ ủy quyền.

OWASP gọi lỗi thiếu kiểm tra thứ hai trên object là Broken Object Level Authorization (BOLA). Mỗi endpoint dùng ID từ client để đọc hoặc thay đổi một record cần kiểm tra quyền trên chính record ấy. UUID ngẫu nhiên làm ID khó đoán hơn, nhưng không thay authorization: ID vẫn có thể lộ qua link, log, response khác hoặc một user được cấp quyền hợp lệ.

## 7. Tenant hiện hành phải đến từ ngữ cảnh đã xác minh

Trong hệ thống nhiều tenant, client thường gửi một tenant ID ở path, query hoặc header. Giá trị đó chỉ cho biết client **muốn** làm việc trong tenant nào; nó không chứng minh user thuộc tenant ấy.

Một flow an toàn có thể nhận tenant được yêu cầu, xác minh subject có membership hoặc quyền đại diện hợp lệ, rồi tạo principal có tenant hiện hành đã được xác nhận. Các operation sau dùng tenant trong principal. Nếu API cho phép đổi tenant, lần đổi đó cũng là một quyết định phân quyền, không phải phép gán header tùy ý.

Với tác vụ quản trị xuyên tenant, hãy khai báo đó là quyền riêng, giới hạn chủ thể có quyền, ghi audit và làm rõ khi nào được dùng. Đừng tạo đường tắt ngầm kiểu “role admin thì bỏ qua mọi tenant check”.

## 8. Ranh giới tenant nên được áp dụng ngay lúc tìm dữ liệu

Giả sử principal hợp lệ có tenant t-north và client gửi order ID ord-918. Truy vấn đọc nên mang cả hai điều kiện:

~~~sql
SELECT id, tenant_id, owner_id, status, total_cents
FROM orders
WHERE tenant_id = $1
  AND id = $2;
~~~

Giá trị $1 đến từ principal đã xác minh; $2 đến từ request và vẫn là dữ liệu không đáng tin. Nếu bản ghi thuộc tenant khác, truy vấn không trả nó về để handler vô tình serialize.

Đối với mô hình có quyền theo owner hoặc quan hệ phân công, tenant filter vẫn chưa đủ. Use case còn kiểm tra principal có quyền trên owner hoặc record đó không. Truy vấn có thể đưa điều kiện quan hệ vào database để tránh tải dữ liệu ngoài phạm vi; dù chọn cách nào, quyết định phải diễn ra trước khi trả dữ liệu hoặc thực hiện side effect.

## 9. List, search và batch cũng phải giữ cùng ranh giới

Chỉ kiểm tra GET /orders/{id} là chưa đủ. GET /orders phải giới hạn kết quả trong tenant được phép, kể cả khi có filter, sort, count hoặc export. Một endpoint list trả ID của tenant khác cũng có thể giúp kẻ tấn công nhắm vào endpoint đọc chi tiết.

Với POST /orders/bulk-export hoặc PATCH /orders/bulk-status, xác minh từng ID đầu vào theo cùng principal và tenant. Không kết luận “request hợp lệ” chỉ vì một ID trong danh sách thuộc tenant của caller. Hợp đồng phải nói rõ toàn batch bị từ chối hay chỉ item sai bị loại; bài [bulk operation và async job](/vi/notes/go/api-bulk-operations-and-async-jobs/) giải thích kết quả từng phần.

### Cùng một list có thể trả kết quả khác theo ngữ cảnh người gọi

Danh sách tài khoản không nhất thiết có cùng tập kết quả cho mọi caller. Ví dụ trong sách, chủ tài khoản thấy tài khoản của mình; nhân viên ngân hàng chỉ thấy tài khoản của những chủ tài khoản họ được giao quản lý; đối tác chỉ thấy tài khoản liên quan đến hợp đồng của họ. Hợp đồng nên mô tả rõ ai thấy loại dữ liệu nào, thay vì chỉ ghi “trả danh sách tài khoản”.

Server phải suy ra phạm vi từ principal và quan hệ đã xác minh. Một filter như `ownerId` do client gửi có thể thu hẹp phạm vi hợp lệ, nhưng không được mở rộng phạm vi mà caller có quyền xem. Cùng nguyên tắc đó áp dụng cho pagination, số lượng tổng, export và các biến thể tìm kiếm: không được để một cách biểu diễn khác vô tình trả thêm object ngoài phạm vi.

## 10. Cùng object nhưng mỗi operation có thể cần quyền khác

Đọc đơn, hủy đơn, sửa địa chỉ giao hàng và tải hóa đơn không nhất thiết có cùng quyền. Scope có thể giới hạn loại operation mà ứng dụng được gọi; policy trong use case còn xét actor, quan hệ với object, property được trả và trạng thái nghiệp vụ.

| Request | Câu hỏi ngoài việc token hợp lệ |
| --- | --- |
| GET /orders/ord-918 | Đơn có nằm trong tenant và quan hệ người gọi được đọc không? |
| PATCH /orders/ord-918/cancel | Có quyền hủy và trạng thái đơn còn cho hủy không? |
| GET /orders/ord-918/invoice | Người gọi có quyền xem hóa đơn và dữ liệu nhạy cảm trong đó không? |

Kiểm tra ở một endpoint rồi giả định các route còn lại an toàn sẽ tạo lỗ hổng theo chức năng. Cần áp dụng policy tới mọi nơi có thể đọc, cập nhật, xóa, xuất hoặc gọi side effect trên object.

Ngữ cảnh còn có thể quyết định trường nào được trả và giới hạn nghiệp vụ nào áp dụng. Trong ví dụ ngân hàng của sách, chủ tài khoản có thể thấy merchant của giao dịch còn nhân viên tư vấn không thấy; một giao dịch vượt giới hạn được giao cho nhân viên có thể cần một bước phê duyệt khác. Mô tả sự khác nhau này trong hợp đồng API và thực thi bằng dữ liệu actor đã xác minh. Không dùng một scope chung hay một role label để bỏ qua kiểm tra object, field và ngưỡng nghiệp vụ.

Có thể làm quan hệ dễ giới hạn hơn ngay trong cách chọn resource, chẳng hạn đặt nguồn tiền dưới `/owners/{ownerId}/sources` thay vì nhận tùy ý một `sourceAccountId`. Cấu trúc lồng nhau giúp request gắn với chủ sở hữu cụ thể, nhưng không tự chứng minh caller có quyền trên owner đó; server vẫn phải kiểm tra quan hệ trước khi đọc hoặc chuyển tiền.

Bài tập về API bệnh viện đặt hai ứng dụng, PatientFolder và Treatment, trước một yêu cầu chặt hơn: chỉ bác sĩ đang điều trị bệnh nhân mới được mở hồ sơ. Scope có thể giới hạn mỗi ứng dụng vào đúng nhóm operation cần dùng; nó không thể thay việc xác minh quan hệ giữa bác sĩ đang đăng nhập và bệnh nhân cụ thể. Khi xử lý cả `/patients/{patientId}` lẫn danh sách bệnh nhân, use case phải lấy principal đã xác minh, kiểm tra quan hệ điều trị từ dữ liệu tin cậy rồi mới đọc hồ sơ. Một `doctorId` hay `patientId` do client gửi không tự chứng minh quan hệ ấy.

## 11. Đặt policy trong use case, không trong DTO hay model

Trong Go, handler nhận request HTTP, lấy principal do middleware xác thực tạo ra, gọi use case và ánh xạ lỗi thành response. Use case quyết định quyền theo nghiệp vụ. Repository chỉ nên cung cấp thao tác dữ liệu cần thiết, chẳng hạn tìm đơn trong tenant; không để DTO hoặc entity chứa method tự gọi service, quyết định role hay đổi trạng thái.

Principal là plain data. Có thể truyền nó tường minh vào use case; nếu cần chuyển qua ranh giới HTTP, có thể gắn vào request context bằng key riêng, rồi đọc lại bằng accessor có kiểu rõ ràng. Context value chỉ dành cho dữ liệu theo request đi qua các ranh giới API, không phải nơi giấu tham số tùy chọn hay nhét cả service.

~~~go
type Principal struct {
    SubjectID string
    ClientID  string
    TenantID  string
    Scopes    []string
}

func (s *OrderService) GetOrder(
    ctx context.Context,
    principal Principal,
    orderID string,
) (Order, error) {
    if !hasScope(principal.Scopes, "orders:read") {
        return Order{}, ErrForbidden
    }

    order, err := s.orders.FindInTenant(ctx, principal.TenantID, orderID)
    if err != nil {
        return Order{}, err
    }
    if !s.policy.CanReadOrder(principal, order) {
        return Order{}, ErrNotFound
    }
    return order, nil
}
~~~

Đoạn code chỉ minh họa vị trí của quyết định, không phải thư viện auth hoàn chỉnh. Principal được tạo sau khi token đã được xác minh; FindInTenant không được nhận tenant do client tự khai. Policy ở service/use case xét quan hệ nghiệp vụ. Các kiểu Principal, Order và DTO vẫn chỉ chứa dữ liệu.

## 12. Kiểm tra quyền gần với side effect

Nếu use case đọc quan hệ membership, kiểm tra quyền, rồi lâu sau mới cập nhật dữ liệu, membership có thể bị thu hồi giữa hai bước. Đây là một dạng race giữa kiểm tra và sử dụng kết quả kiểm tra.

Khi quyền phụ thuộc dữ liệu có thể đổi đồng thời, hãy đặt truy vấn quyền và cập nhật trong transaction phù hợp hoặc viết điều kiện quyền vào chính truy vấn cập nhật. Ví dụ, hủy đơn có thể yêu cầu cả tenant khớp, principal được phân quyền và trạng thái hiện là pending. Nếu điều kiện nào không còn đúng, update không tác động dòng nào và use case trả kết quả phù hợp. Bài [idempotency và cập nhật đồng thời](/vi/notes/go/api-idempotency-and-concurrent-updates/) giải thích sâu hơn về cạnh tranh cập nhật; quyền truy cập vẫn cần được kiểm tra riêng trong luồng đó.

Không phải mọi quyền đều cần transaction dài. Chọn ranh giới theo điều gì có thể thay đổi giữa check và write, và giữ transaction ngắn để tránh khóa dữ liệu lâu.

## 13. Thiết kế scope dễ hiểu nhưng không gom quá tay

Có vài cách nhóm scope:

| Cách nhóm | Lợi ích | Rủi ro cần xem |
| --- | --- | --- |
| Theo operation | Quyền chính xác, dễ biết operation nào được gọi | Danh sách scope dài và khó duy trì |
| Theo resource hoặc concept | Dễ cấu hình hơn cho một nhóm thao tác liên quan | Có thể gộp đọc với hủy, sửa hoặc thao tác nhạy cảm |
| Theo use case | Bao gồm nhiều operation cần cho một nhiệm vụ hoàn chỉnh | Cần định nghĩa chính xác use case và mọi operation đi kèm |
| Theo read/write | Dễ tách xem khỏi thay đổi | write chung có thể cho quyền quá rộng |
| Theo loại consumer hoặc user | Phản ánh khác biệt giữa app nội bộ, đối tác và user | Scope lớn có thể che khuất những quyền thật sự được cấp |
| Theo dữ liệu hoặc behavior nhạy cảm | Tách quyền xem trường nhạy cảm | Implementation phải thật sự lọc hoặc biến đổi response |

Có thể kết hợp các cách, ví dụ partner:order:read và internal:order:cancel. Tên scope nên ngắn, nhất quán, có mô tả mà người cấp quyền hiểu được. Trước khi thêm scope, xác định operation nào nó mở và dữ liệu nào các operation đó trả về.

Hình 12.8 cho thấy scope được nhìn từ nhiều phía: provider quyết định quyền nào API cung cấp, developer chọn tập quyền cần cho ứng dụng, còn người dùng cần hiểu điều mình chấp thuận. Hãy viết tên và mô tả theo tác động nhìn thấy được, không chỉ theo thuật ngữ nội bộ. Nếu không định nghĩa scope để giới hạn, một ứng dụng đã được phép dùng API có thể gọi mọi operation; đừng xem việc không khai báo scope là mặc định tối thiểu.

Hãy kiểm tra grant theo một use case hoàn chỉnh. Scope `transfer` chỉ mở `POST /transfers` có thể chưa đủ: người dùng còn cần liệt kê nguồn tiền và đích nhận để điền yêu cầu. Một scope theo use case có thể bao gồm `GET /sources`, `GET /sources/{sourceId}/destinations` và `POST /transfers`. Nhưng đừng gom thao tác xác thực giao dịch bất thường dành cho cố vấn ngân hàng vào scope của người chuyển tiền chỉ vì chúng cùng thuộc quy trình chuyển tiền. Hãy đối chiếu mọi operation và dữ liệu mà grant mở ra; scope vừa phải hoàn thành use case vừa không vượt ranh giới nhạy cảm.

Các ví dụ trong *Designing Web APIs* cho thấy độ hạt nên đi theo tác động của quyền: đăng nhập có thể chỉ cần tên và ảnh hồ sơ; cấu hình chứa secret, repository riêng tư hay tin nhắn trực tiếp nên tách khỏi quyền đọc thông thường. Sách nêu ba mức quyền của Twitter là đọc, đọc/ghi và đọc/ghi kèm tin nhắn trực tiếp. Slack minh họa scope theo loại thao tác hoặc resource như messages, pins, reactions, channels và users; ví dụ GitHub tách repository, organization, gists và notifications. Sách ghi rằng Slack chuyển sang 27 scope chi tiết vào cuối năm 2015 và báo cáo rằng thay đổi này tăng niềm tin cũng như tỷ lệ cài ứng dụng. Hãy hiểu con số và kết quả đó là ví dụ theo provider được ghi trong sách năm 2018, không phải số scope hiện tại hay quy luật nhân quả chung. Bài học có thể áp dụng rộng hơn: tách quyền khi dữ liệu hoặc tác động khác mức nhạy cảm, nhưng giữ từng grant đủ dễ hiểu để người dùng biết mình đang đồng ý điều gì.

## 14. Scope, role, permission và rule theo object không thay nhau

Các hệ thống gọi những khái niệm này khác nhau, nên hãy đọc theo **việc chúng kiểm soát**, không chỉ theo tên:

Trong OAuth và OpenID Connect, scope thường mô tả phần API client được cấp quyền dùng. Có thể so sánh scope với role trong RBAC hoặc attribute trong SAML vì chúng đều tham gia quyết định truy cập, nhưng không mặc định là cùng một loại quyền hay được kiểm tra ở cùng một lớp.

- Scope thường giới hạn quyền mà client đã được cấp để gọi API hoặc nhóm operation.
- Role gom các quyền theo trách nhiệm của subject, chẳng hạn nhân viên kho hoặc quản lý cửa hàng.
- Permission thể hiện một hành động cụ thể mà principal có thể thực hiện.
- Object policy quyết định hành động đó có áp dụng lên record cụ thể trong tenant/quan hệ cụ thể không.

Một principal có thể có scope orders:read và role support, nhưng vẫn không được đọc record ở tenant mà họ không quản lý. Ngược lại, principal có quyền xem đúng tenant nhưng client không được cấp scope để gọi operation thì request cũng không nên chạy.

### Hai bài tập kiểm tra scope và quyền trên object

Exercise 12.4 khép lại bằng hai thao tác của API thư viện: `DELETE /members/{memberId}` dùng scope `member`, còn `POST /members/{memberId}/borrowed-books` dùng scope `borrowed books`. Tên scope cho biết client được phép gọi một nhóm thao tác; nó chưa nói người đang đăng nhập được xóa **thành viên nào** hoặc ghi mượn sách **cho thành viên nào**. Nếu scope quá rộng hoặc tên không rõ, người cấp quyền và người bảo trì dễ hiểu nhầm phạm vi thật.

Hãy tách hai câu hỏi trong policy: client có scope cho operation này không, và principal có quan hệ/quyền trên object trong `{memberId}` không? Ví dụ, scope `members:delete` vẫn cần kiểm tra actor có vai trò quản lý thành viên; scope `borrowed-books:create` vẫn cần xác minh actor có thể tạo lượt mượn cho đúng member. Tên scope rõ hơn giúp cấp quyền theo nguyên tắc tối thiểu, nhưng kiểm tra quyền theo object mới giới hạn bản ghi cụ thể.

Exercise 12.5 đặt cùng nguyên tắc vào API sự kiện. A và B đều tổ chức sự kiện, nhưng sự kiện `1234` do A tổ chức; B gọi `GET /events/1234/attendees`. Việc B là organizer của **một sự kiện nào đó** không cấp quyền xem danh sách người tham dự của mọi sự kiện. Server phải kiểm tra quan hệ giữa B và sự kiện `1234` trước khi trả dữ liệu nhạy cảm này.

Status phụ thuộc vào chính sách tiết lộ. Nếu API cho phép người gọi biết sự kiện tồn tại nhưng họ không có quyền xem attendees, `403 Forbidden` thể hiện đúng việc thiếu quyền trên object. Nếu xác nhận ID đó là một sự kiện riêng tư cũng tiết lộ thông tin, `404 Not Found` có thể che sự tồn tại. Hãy chọn chính sách có chủ đích và áp dụng nhất quán; đừng dùng scope để thay cho kiểm tra quan hệ hay dùng status khác nhau theo một cách làm lộ object.

## 15. Ghi security context rõ trong hợp đồng API

Tài liệu operation nên nói rõ danh sách trả về được lọc theo actor nào, path ID được đối chiếu với tenant hoặc owner nào, scope nào cho phép gọi, và trường dữ liệu nào chỉ xuất hiện với nhóm quyền nhất định. Những mô tả này giúp implementer không phải đoán “GET /orders có nghĩa là lấy mọi đơn hay đơn của người đang gọi?”.

OpenAPI mô tả security scheme được khai báo trong `components.securitySchemes`, rồi operation tham chiếu scheme và các scope cần bằng `security`. Trong một OAuth scheme, `scopes` là object: tên scope là key, mô tả dễ hiểu là value. Tên có dấu `:` cần được đặt trong dấu nháy của YAML. Ta có thể nhóm scope theo từng operation hoặc theo một resource/use case; operation có thể chấp nhận các nhóm đó như những lựa chọn thay thế:

~~~yaml
components:
  securitySchemes:
    OperationBased:
      type: oauth2
      flows:
        authorizationCode:
          authorizationUrl: https://auth.example.com/authorize
          tokenUrl: https://auth.example.com/token
          scopes:
            "beneficiary:create": Add a beneficiary
    ResourceOrUseCaseBased:
      type: oauth2
      flows:
        authorizationCode:
          authorizationUrl: https://auth.example.com/authorize
          tokenUrl: https://auth.example.com/token
          scopes:
            "beneficiary:all": Manage beneficiaries
paths:
  /beneficiaries:
    post:
      security:
        - OperationBased:
            - "beneficiary:create"
        - ResourceOrUseCaseBased:
            - "beneficiary:all"
~~~

Ví dụ trong sách dùng flow `implicit` để minh họa cách tổ chức scope; ví dụ ở đây dùng `authorizationCode` vì đó là lựa chọn phù hợp hơn với khuyến nghị OAuth hiện hành. Trong một Security Requirement Object, nhiều scheme cùng xuất hiện nghĩa là request phải thỏa tất cả scheme đó. Nhiều object trong danh sách `security` là các lựa chọn thay thế: consumer chỉ cần thỏa một object. Đây là hợp đồng để người và công cụ hiểu, không phải middleware hay policy chạy thật; nó không tự cài tenant filter, kiểm tra ownership hoặc ngăn implementation bỏ sót quyền.

Với mỗi route, implementation vẫn phải thực thi cùng security contract. Cách mô tả scheme, schema và lỗi trong OpenAPI thuộc bài riêng về OpenAPI và schema dùng lại.

## 16. Chọn 401, 403 hay 404 theo điều gì được tiết lộ

Khi token thiếu, hỏng, hết hạn hoặc không hợp lệ, resource server có thể trả 401; RFC 6750 dùng invalid_token cho credential không hợp lệ và insufficient_scope cho quyền scope thiếu. Nếu server tạo response 401, RFC 9110 yêu cầu có header WWW-Authenticate chứa ít nhất một challenge phù hợp. Với Bearer, challenge có thể kèm error code giúp client hiểu vì sao credential không được chấp nhận.

Ví dụ trong sách tách các trường hợp mà một status chung có thể che mất. Token thiếu hoặc sai nhận 401 với thông báo tổng quát. Token hợp lệ nhưng client thiếu scope `account:read` có thể nhận 403 để biết cần xin quyền phù hợp. Nếu account tồn tại và chính sách cho phép tiết lộ điều đó, một cố vấn không được giao quản lý account có thể nhận 403; nếu người gọi không phải chủ account và API không muốn xác nhận account ấy tồn tại, API có thể trả 404.

| Tình huống | Response minh họa | Điều cần quyết định |
| --- | --- | --- |
| Token thiếu, hết hạn hoặc không hợp lệ | `401`, chẳng hạn “Missing, invalid, or expired token” | Challenge `WWW-Authenticate` phải chỉ ra cơ chế xác thực phù hợp; nội dung không cần tiết lộ chi tiết kiểm tra token. |
| Token hợp lệ nhưng client thiếu scope | `403`, có thể nói thiếu `account:read` hoặc `account:all` | Nếu việc xin thêm scope có thể sửa lỗi và tên scope không nhạy cảm, mô tả cụ thể giúp consumer sửa cấu hình. |
| Người dùng đã xác thực nhưng không có quan hệ phù hợp với object | `403` nếu có thể tiết lộ object và việc xin quyền có ý nghĩa | Ví dụ: cố vấn ngân hàng không phụ trách account 12345. |
| Người gọi không được phép biết object có tồn tại hay không | `404` | Ví dụ: một chủ account hỏi ID của account thuộc người khác; response nói resource không tồn tại “đối với bạn”. |

Chọn 403 khi caller có thể biết object tồn tại nhưng thiếu một quyền có thể được cấp. Chọn 404 khi việc tiết lộ tồn tại là rủi ro, hoặc caller không có cách hợp lệ để xin quyền sửa vấn đề. Đây là quyết định chính sách; hãy giữ nhất quán qua đọc, sửa, xóa, list và search. Nếu body, số lượng kết quả hoặc timing vẫn xác nhận object tồn tại thì status 404 chưa che được thông tin.

Với 500, trả nội dung tổng quát và có thể kèm reference khó đoán để điều tra; không trả hostname, IP nội bộ, mã lỗi database, stack trace hay bí mật. Trường `instance` trong Problem Details có thể là URI tương đối như `/unexpected-errors/12345`; nó nhận diện một lần lỗi và có thể nối tới log nội bộ, nhưng không nhất thiết phải trỏ tới một trang có thể truy cập công khai. Mô tả OpenAPI có thể chi tiết hơn thông báo lỗi công khai, vì nó hướng dẫn implementer chứ không gửi nguyên văn cho caller. Xem thêm [mô hình lỗi API](/vi/notes/go/api-errors-and-problem-details/).

## 17. Ví dụ hoàn chỉnh: token hợp lệ, đơn hàng ngoài tenant

Giả sử hệ thống có hai tenant, North và South. Nhân viên **u-42** thuộc North. Access token đã được kiểm tra và tạo principal như sau:

~~~text
subject: u-42
client: shop-console
active tenant: t-north
scopes: orders:read orders:cancel
~~~

Database có đơn **ord-918** thuộc **t-south**, do **u-91** tạo, trạng thái **paid**. Chính sách cho phép nhân viên của tenant đọc các đơn trong tenant đó và hủy đơn theo điều kiện nghiệp vụ.

1. **GET /v1/orders/ord-918** qua bước xác thực. Scope orders:read cũng cho phép gọi loại operation này. Repository tìm theo cặp tenant=t-north và id=ord-918; không có hàng nào khớp. API trả 404 theo chính sách giấu sự tồn tại ngoài tenant.
2. **PATCH /v1/orders/ord-918/cancel** có scope orders:cancel nhưng vẫn không tìm thấy object trong tenant North. Use case dừng trước side effect. Có scope không biến đơn South thành đơn North.
3. **GET /v1/orders** không được query mọi đơn rồi để client tự lọc. SQL gắn tenant t-north vào điều kiện truy vấn, nên response không lẫn đơn của South.

Đổi đúng một điều kiện: request đọc nhắm tới ord-742, đơn thuộc t-north. Khi đó scope, tenant và object policy cho phép đọc; response là 200. Nếu nhân viên thử hủy ord-742 nhưng nó đã shipped, bước kiểm tra state vẫn từ chối. Token và tenant đúng không bỏ qua điều kiện nghiệp vụ của action.

## 18. Kiểm tra kết luận trước khi cho request chạy

Trước khi một handler trả dữ liệu hoặc ghi side effect, hãy lần theo:

1. Credential nào đã được xác minh, bởi issuer nào, dành cho API nào?
2. Principal có client, subject và tenant hiện hành nào đã được xác nhận?
3. Scope/role nào mở operation này?
4. Mỗi object ID từ path, query, header hoặc body đã được đối chiếu với tenant và quan hệ của principal chưa?
5. Action và từng property trả về có cần quyền riêng không?
6. Nếu quan hệ thay đổi đồng thời, check và write có đủ gần nhau hoặc có cùng điều kiện không?
7. Response có tiết lộ object tồn tại, dữ liệu nhạy cảm hay chi tiết nội bộ ngoài chính sách không?

Nếu chỉ trả lời “JWT hợp lệ”, ta mới kiểm tra danh tính một phần; chưa chứng minh quyền trên operation, object hay tenant.

## 19. Câu hỏi vận dụng: token hợp lệ còn thiếu rule gì?

Một nhân viên có token còn hạn, scope orders:read và role store-staff. Họ gọi GET /orders/ord-918. Token được cấp bởi đúng issuer; vậy còn cần kiểm tra điều gì?

**Lời giải:** API phải xác minh scope thực sự cho phép operation, rồi xác định tenant hiện hành từ principal đã được server xác nhận. Nó phải tìm ord-918 bên trong tenant đó và kiểm tra quan hệ/permission áp dụng cho actor. Nếu object tồn tại nhưng ngoài phạm vi, API chọn 403 hay 404 theo chính sách tiết lộ. Token hợp lệ chỉ xác nhận credential và các claim trong phạm vi tin cậy; nó không xác nhận ownership hay membership của object được gửi trong request.

## 20. Nguồn đọc và phạm vi

Ý về identity, scope, token validation, object context và quyền theo operation được tổng hợp từ *Designing Web APIs*, Chương 3, PDF tr. 41–60; ví dụ header scope ở tr. 49 phản ánh API của provider tại thời điểm sách xuất bản năm 2018. Nguồn còn lại là *The Design of Web APIs, Second Edition*, Chương 12, PDF tr. 307–339; thiết kế scope và các lựa chọn độ hạt được rà kỹ ở §§12.7–12.9, PDF tr. 325–331, gồm Hình 12.7–12.11 ở tr. 326–332. Lựa chọn 401/403/404, lỗi 500 và cách mô tả lỗi được rà ở §§12.10.1–12.10.4, PDF tr. 332–335, đặc biệt Hình 12.12–12.14. Exercises 12.4–12.5 ở tr. 338–339 được dùng để phân biệt scope của client với quyền trên member/sự kiện, đồng thời giải thích khi nào từ chối nên là 403 hoặc cần giấu resource bằng 404. Các chi tiết OAuth flow và vòng đời token được dẫn sang bài session/token/OAuth; bảo vệ webhook có bài riêng. Phần thiết kế dữ liệu và operation nhạy cảm, lộ dữ liệu qua giao thức, giới hạn tài nguyên và SSRF được khai triển ở bài validation và ngân sách tài nguyên. Replay và cập nhật có điều kiện thuộc các bài idempotency/cập nhật đồng thời; schema lỗi OpenAPI được khai triển ở bài thiết kế OpenAPI.

Các tài liệu chuẩn và hướng dẫn chính thức dưới đây được đối chiếu lại ngày 27/11/2026 tại những mục note viện dẫn; đây không phải kiểm định toàn bộ từng tài liệu.

RFC 6750 mô tả cách gửi bearer token và ý nghĩa lỗi token/scope. RFC 9700 là OAuth Security Best Current Practice hiện hành, được đối chiếu ngày 27/11/2026; vì vậy bài không lặp lại lời khuyên implicit flow cũ trong nguồn sách. OWASP API1:2023 nhấn mạnh object-level authorization trên từng endpoint thao tác với ID. OpenAPI mô tả scope trong security requirement nhưng không thay enforcement runtime. Các trang sách được diễn giải lại bằng ví dụ Go; note không tuyên bố đã chạy đoạn code.

- [RFC 6750: OAuth 2.0 Bearer Token Usage](https://www.rfc-editor.org/rfc/rfc6750.html)
- [RFC 9700: OAuth 2.0 Security Best Current Practice](https://www.rfc-editor.org/rfc/rfc9700.html): đối chiếu ngày 27/11/2026; cập nhật RFC 6749/6750 và khuyến nghị không dùng implicit flow nếu chưa giảm thiểu các rủi ro của nó.
- [OWASP API1:2023 — Broken Object Level Authorization](https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/)
- [RFC 9110: HTTP Semantics — §§11.6.1, 15.5.2, 15.5.4–15.5.5](https://www.rfc-editor.org/rfc/rfc9110.html)
- [RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457.html): <code>detail</code> nên giúp caller sửa vấn đề; nội dung lỗi cần được rà để tránh lộ thông tin.
- [OpenAPI Specification 3.2.1 — Security Requirement Object](https://spec.openapis.org/oas/v3.2.1.html#security-requirement-object): đối chiếu ngày 27/11/2026.
- [Go 1.27.4 context package](https://pkg.go.dev/context@go1.27.4): đối chiếu ngày 27/11/2026.
- [Go Code Review Comments — Contexts](https://go.dev/wiki/CodeReviewComments#contexts)

- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.544–545 (printed pp.506–507), Exercises 12.3–12.5: scope không thay cho quan hệ giữa bác sĩ và bệnh nhân; chọn độ rộng scope theo nhu cầu consumer; dùng `403` hoặc `404` tùy chính sách có tiết lộ object tồn tại hay không.
