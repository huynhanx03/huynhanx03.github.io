---
title: "CLI điều khiển orchestrator và theo dõi task đến cùng"
category: "Go"
tags: ["golang", "orchestrator", "cli", "cobra", "http", "end-to-end"]
description: "Theo một lệnh từ Cobra qua HTTP đến manager, worker và runtime; đọc những lỗi CLI của ví dụ sách và thiết kế cách báo lỗi, thành công, trạng thái task cho chính xác."
updated: 2026-11-27
translationKey: "go/orchestrator-cli-and-end-to-end-scenarios"
---

Ở bài [Manager và điều phối task](/vi/notes/go/orchestrator-manager-and-dispatch/), ta theo task từ API vào manager, qua scheduler rồi đến worker. Bài [Lưu task và phục hồi sau crash](/vi/notes/go/orchestrator-persistence-and-crash-recovery/) cho thấy mỗi thành phần giữ một phần trạng thái và một lần ghi không đại diện cho toàn bộ công việc. Chương này thêm giao diện mà người vận hành dùng hằng ngày: command-line interface, hay CLI.

Ta sẽ lần theo một lệnh <code>cube run</code> từ file task đến manager, rồi so sánh thông báo của terminal với trạng thái thực tế. Sự khác nhau ấy là điểm quan trọng: một lệnh có thể gửi request thành công nhưng task vẫn đang chờ, đang khởi động hoặc đã thất bại. CLI tốt phải nói rõ nó vừa xác nhận điều gì.

## 1. CLI nối người dùng với control plane

Ban đầu, chương trình <code>main.go</code> trong sách khởi động manager, API của manager, ba worker, API của từng worker và các vòng lặp nền trong cùng một process. Người dùng tương tác với manager bằng <code>curl</code>. Cách đó đủ để thử các chương trước, nhưng buộc người vận hành phải biết nhiều chi tiết nội bộ và khiến việc dừng manager cũng dừng worker.

Chương 12 gom các thao tác người dùng vào một lệnh <code>cube</code>, có các subcommand <code>worker</code>, <code>manager</code>, <code>run</code>, <code>stop</code>, <code>status</code> và <code>node</code>. Hình 12.1 thể hiện cách cũ: người phát triển tác động trực tiếp vào chương trình và API. Hình 12.2 chuyển các thao tác đó thành các lệnh có tên, cờ và trợ giúp nhất quán.

CLI là một adapter ở rìa hệ thống. Nó đọc ý định từ argument và flag, kiểm tra input, gọi service cục bộ hoặc API, rồi trình bày kết quả. Quy tắc chọn worker vẫn ở manager; CLI không nên tự quyết định lịch chạy hay sửa trạng thái task trong model.

## 2. Một command nên đọc như một câu lệnh

Sách dùng mẫu <code>APPNAME COMMAND ARG --FLAG</code>, chẳng hạn:

~~~sh
cube worker --name worker-1 --dbtype memory
cube run --filename task.json
cube stop 8e5c...
~~~

Command biểu thị hành động; argument thường là đối tượng hành động nhắm tới; flag điều chỉnh cách hành động đó chạy. <code>stop &lt;task-id&gt;</code> dễ hiểu hơn việc buộc người dùng đoán một cờ nào chứa task ID. Flag hợp lý cho thông tin có giá trị mặc định hoặc có thể đổi, như địa chỉ manager và file task.

Help cũng là một phần của giao diện. Người dùng cần biết command làm gì, cú pháp nào hợp lệ, flag có mặc định gì và lỗi nào có thể xảy ra. Một câu mô tả chung do generator tạo ra không thay thế được tài liệu sử dụng của command.

## 3. Tách parser, hành động và phần trình bày

Một CLI làm ba việc liên tiếp: phân tích chuỗi người dùng nhập, gọi hành động ứng với command, rồi đưa kết quả về dạng con người đọc được. Khi ba việc này dính chặt vào một hàm lớn, một lỗi parse dễ bị nhầm với lỗi mạng, còn logic gọi API khó được tái sử dụng.

Trong ví dụ Cube, Cobra quản lý cây command và flag; phần <code>Run</code> lấy giá trị rồi gọi package <code>worker</code>, <code>manager</code> hoặc HTTP API; <code>tabwriter</code> định dạng danh sách task/node. Đây là cấu trúc để học, chưa phải phân lớp hoàn chỉnh. Một ứng dụng lớn hơn có thể tách command handler, API client, service và renderer để cùng logic dùng được từ CLI lẫn giao diện khác.

Giữ dữ liệu thuần trong model. Việc xác thực <code>--dbtype</code>, gửi HTTP, chọn format đầu ra, quyết định mã thoát hay retry thuộc command/service/client tương ứng, không phải method trên <code>Task</code> hoặc <code>Node</code>.

## 4. Cobra và cobra-cli giải quyết hai việc khác nhau

Sách chọn Cobra để định nghĩa và chạy command. Thư viện cung cấp cây command, flag, help và kiểm tra argument. Công cụ <code>cobra-cli</code> tạo bộ khung ban đầu như <code>main.go</code>, <code>cmd/root.go</code> và file cho mỗi command. Generator tiết kiệm thao tác lặp; nó không tự thiết kế hợp đồng sản phẩm hay xử lý lỗi của ứng dụng.

Ta vẫn có thể viết CLI bằng <code>flag</code> trong thư viện chuẩn. Khi cần subcommand lồng nhau, help theo từng command, completion và quy tắc argument dùng chung, framework giảm lượng cơ chế phải tự xây. Đổi lại, nhóm cần hiểu vòng đời command, nơi cờ được khai báo và cách lỗi đi về <code>Execute</code>.

Cobra tổ chức giao diện thành command, argument và flag. <code>RunE</code> cho phép handler trả <code>error</code>; <code>Args</code> có thể kiểm tra số lượng/giá trị đối số trước khi chạy. Tài liệu Cobra hiện tại có <code>ExactArgs</code>, <code>MinimumNArgs</code>, flag cục bộ và flag kế thừa. Đây là cách diễn đạt contract rõ hơn việc tự kiểm tra rồi chỉ in log.

Phần cài đặt trong sách dùng hai lệnh cho hai việc khác nhau: <code>go get -u github.com/spf13/cobra@latest</code> thêm hoặc cập nhật thư viện Cobra trong module; <code>go install github.com/spf13/cobra-cli@latest</code> cài chương trình tạo bộ khung. Từ Go 1.18, <code>go get</code> chỉ quản lý dependency trong <code>go.mod</code>, còn cài executable dùng <code>go install</code>. Hậu tố <code>@latest</code> giúp cài tool mà không phụ thuộc module hiện tại, nhưng toolchain cần tái lập nên ghi rõ phiên bản đã chọn. Xem [hướng dẫn chính thức về thay đổi của <code>go get</code>](https://go.dev/doc/go-get-install-deprecation) và [README của <code>cobra-cli</code>](https://github.com/spf13/cobra-cli/blob/main/README.md).

## 5. <code>main.go</code> và root command là cửa vào của cây lệnh

Trước khi chạy <code>cobra-cli init</code>, sách yêu cầu sao lưu <code>main.go</code> cũ vì generator sẽ ghi đè file đó. Chạy lệnh ở thư mục gốc của module tạo <code>main.go</code> mới cùng thư mục <code>cmd</code> và <code>cmd/root.go</code>. File <code>main.go</code> sinh ra rất ngắn: nó import package <code>cmd</code> của ứng dụng rồi gọi <code>cmd.Execute()</code>. Lệnh <code>go run main.go</code> lúc này cho thấy phần mô tả mặc định của bộ khung; ta cần sửa mô tả và ví dụ để help phản ánh đúng sản phẩm.

<code>cmd/root.go</code> khai báo command gốc <code>cube</code>, đặt <code>Use</code>, <code>Short</code>, <code>Long</code>, gắn command con và khởi chạy cây lệnh. Cách này khiến entry point ngắn: phần phân tích và dispatch nằm trong package <code>cmd</code>.

<code>Use</code> hướng dẫn cách gọi; <code>Short</code> là lời giới thiệu gọn; <code>Long</code> giải thích rõ hơn và có thể chứa ví dụ. <code>Run</code> là hàm thực hiện hành động. Root command thường chỉ tập hợp command con; nếu nó cũng có hành động riêng, cần xác định rõ trường hợp người dùng chỉ gõ <code>cube</code> sẽ làm gì.

Trong bộ khung của sách, <code>rootCmd</code> là một con trỏ tới <code>cobra.Command</code>. Hàm <code>init()</code> đăng ký cờ cấu hình cho command gốc: <code>--config</code> là persistent flag nên command con cũng nhìn thấy; <code>--toggle</code> là cờ cục bộ nên chỉ thuộc root. Mỗi package command có thể dùng <code>init()</code> để nối command con vào cây trước khi <code>main</code> gọi <code>Execute</code>.

Listing của sách có một điểm cần đọc theo giá trị trong code: cờ <code>--config</code> được tạo với default là chuỗi rỗng, trong khi phần mô tả usage ghi “default is $HOME/.cube.yaml”. Chuỗi mô tả không tự đặt giá trị mặc định; listing này cũng chưa cho thấy file cấu hình được đọc ở đâu. Tương tự, comment sinh sẵn nói <code>Execute</code> thêm các command con, nhưng phần thân chỉ gọi <code>rootCmd.Execute()</code>; việc đăng ký thực tế nằm ở các lệnh <code>AddCommand</code> trong <code>init()</code>.

Hàm <code>Execute</code> của sách gọi <code>rootCmd.Execute()</code> và kết thúc process với mã lỗi nếu nhận error. Trong ứng dụng thật, lỗi cần được trình bày đúng một lần, mã thoát cần ổn định và thông báo help không nên bị lặp. <code>os.Exit</code> cũng bỏ qua các <code>defer</code> trong goroutine gọi nó; vì thế chỉ nên đặt quyết định thoát ở biên <code>main</code>, sau khi các resource cần đóng đã được xử lý.

## 6. Flag cục bộ, flag kế thừa và giá trị mặc định

Cobra phân biệt flag cục bộ với persistent flag. Flag cục bộ chỉ thuộc command khai báo nó; persistent flag từ cha có thể dùng ở các command con. Trong ví dụ, <code>--host</code> và <code>--port</code> thuộc <code>worker</code> hoặc <code>manager</code>, còn <code>--manager</code> thuộc các lệnh client như <code>run</code>, <code>stop</code>, <code>status</code> và <code>node</code>.

Root trong bộ khung có một persistent flag <code>--config</code> và một local flag <code>--toggle</code>. Worker sau đó đăng ký cờ riêng của nó bằng <code>workerCmd.Flags()</code>. Các phương thức như <code>StringP</code> và <code>IntP</code> nhận tên dài, ký tự viết tắt, giá trị mặc định và phần mô tả. Vì vậy help vừa cho người dùng biết cú pháp dài/ngắn, vừa cho thấy default thực sự được gắn khi khai báo. Không nên dùng phần mô tả như bằng chứng rằng ứng dụng đã nạp file cấu hình hay kiểm tra giá trị flag.

Giá trị mặc định làm command tiện dùng: worker lắng nghe cổng 5556, manager lắng nghe 5555, API manager mặc định ở <code>localhost:5555</code>, và backend task mặc định là <code>memory</code>. Mặc định là một phần của contract: cần ghi trong help, kiểm tra chúng có phù hợp môi trường và tránh để người dùng tưởng <code>memory</code> sẽ sống qua restart.

Code sách lấy giá trị bằng <code>GetString</code>, <code>GetInt</code> hoặc <code>GetStringSlice</code> nhưng bỏ qua error vì cờ đã được khai báo với default. Cấu hình chuẩn thì truy cập thường thành công; tuy vậy, bỏ qua mọi lỗi khiến lỗi do đổi tên cờ, sai kiểu hay refactor bị che. Handler có thể dùng <code>RunE</code>, đọc cờ và trả lỗi có ngữ cảnh.

## 7. <code>StringSlice</code> là danh sách có quy tắc phân tích riêng

Manager nhận flag <code>--workers</code> qua <code>StringSliceP</code>, ví dụ:

~~~sh
cube manager -w 'localhost:5556,localhost:5557,localhost:5558'
~~~

Trong pflag hiện tại, <code>StringSlice</code> tách giá trị phân cách bằng dấu phẩy và hỗ trợ lặp flag. Dấu nháy ở ví dụ shell giúp danh sách đi vào process như một argument; nó không biến dấu phẩy thành một phần hostname. Nếu giá trị có dấu phẩy hoặc dấu nháy, cần hiểu quy tắc CSV và cách shell truyền argument.

Flag là input cần xác thực. Manager nên kiểm tra từng địa chỉ worker, cổng, giá trị scheduler và loại store trước khi khởi động goroutine hoặc mở file. Việc help liệt kê <code>"memory"</code> và <code>"persistent"</code> không tự giới hạn người dùng vào hai giá trị đó.

## 8. Command <code>worker</code> khởi động một worker riêng

Command <code>worker</code> có cờ <code>host</code>, <code>port</code>, <code>name</code> và <code>dbtype</code>. Tên mặc định ghép chuỗi <code>worker-</code> với UUID ngẫu nhiên, giúp nhiều worker không vô tình dùng chung tên. Khi chạy, handler tạo worker, tạo API, khởi động các vòng lặp <code>RunTasks</code>, <code>CollectStats</code>, <code>UpdateTasks</code> rồi gọi <code>api.Start()</code>.

Trong Listing 12.7, handler lấy <code>host</code>, <code>port</code>, <code>name</code> và <code>dbtype</code> bằng getter đúng kiểu nhưng bỏ qua error. Listing 12.8 tạo worker từ tên và loại storage, dựng API, chạy ba vòng nền trong goroutine, in địa chỉ API rồi gọi <code>Start</code>. Output mẫu cho thấy worker lắng nghe tại <code>0.0.0.0:5556</code> và các vòng nền bắt đầu chạy; đó là log minh họa trong sách, không phải bằng chứng chương trình trên máy khác đã sẵn sàng.

Trước khi có handler thật, <code>cobra-cli add worker</code> tạo <code>cmd/worker.go</code> với một <code>Run</code> mẫu chỉ in <code>worker called</code>; hàm <code>init()</code> gọi <code>rootCmd.AddCommand(workerCmd)</code> để lệnh xuất hiện trong cây. Chạy thử ở giai đoạn này chỉ chứng minh command đã được nối và dispatch, chưa khởi động worker hay API. Help ban đầu cũng còn mô tả chung của generator; sửa <code>Use</code>, <code>Short</code> và <code>Long</code> mới làm nó trở thành trợ giúp hữu ích cho Cube.

Trước đó, <code>main.go</code> tạo ba worker thủ công với các cổng khác nhau. Command cho phép chạy mỗi worker ở terminal hoặc process riêng, và chọn <code>--port</code> cho từng instance. Tuy vậy, CLI không phải supervisor: nếu worker process chết, Cobra không tự khởi động lại nó; việc restart thuộc systemd, container runtime, orchestrator bên ngoài hoặc người vận hành.

Mặc định host <code>0.0.0.0</code> thường có nghĩa là lắng nghe trên mọi địa chỉ mạng của máy. Đây là lựa chọn có ảnh hưởng bảo mật: nếu API không có authentication/TLS phù hợp và firewall không giới hạn truy cập, cổng worker có thể lộ ra ngoài phạm vi dự định. Địa chỉ bind khác với địa chỉ client dùng để kết nối.

Đoạn triển khai trong sách đi từ skeleton đến command thật theo từng bước. Bản do <code>cobra-cli add worker</code> sinh ra chỉ in <code>worker called</code>; khi đó ta kiểm tra được việc đăng ký command và dispatch, chưa kiểm tra được API hay vòng đời worker. Sau đó sách thay environment variables <code>CUBE_WORKER_HOST</code> và <code>CUBE_WORKER_PORT</code> bằng flags. Cobra dùng pflag để khai báo chúng; mỗi flag có tên dài, shorthand, default và lời giải thích, nên kết quả <code>--help</code> trở thành một phần của contract vận hành.

Listing định nghĩa <code>host</code>/<code>-H</code> với default <code>0.0.0.0</code>, <code>port</code>/<code>-p</code> với default <code>5556</code>, <code>name</code>/<code>-n</code> với default dạng <code>worker-&lt;UUID&gt;</code>, và <code>dbtype</code>/<code>-d</code> với default <code>memory</code>. Giá trị UUID được tạo lúc đăng ký cờ nên help có thể in một default cụ thể khác ở process khác. Các cờ cho biết command định khởi chạy worker với cấu hình nào; chúng không chứng minh địa chỉ đã bind, storage đã mở hay API đã sẵn sàng.

## 9. Command <code>manager</code> nối các worker và scheduler

<code>manager</code> nhận <code>host</code>, <code>port</code>, danh sách <code>workers</code>, tên <code>scheduler</code> và <code>dbType</code>. Handler gọi <code>manager.New</code>, dựng API rồi chạy <code>ProcessTasks</code>, <code>UpdateTasks</code>, <code>DoHealthChecks</code> và <code>UpdateNodeStats</code> trước khi API bắt đầu phục vụ request.

Help của sách cho thấy toàn bộ default: <code>--host</code>/<code>-H</code> là <code>0.0.0.0</code>, <code>--port</code>/<code>-p</code> là <code>5555</code>, <code>--workers</code>/<code>-w</code> mặc định là <code>[localhost:5556]</code>, <code>--scheduler</code>/<code>-s</code> là <code>epvm</code>, và <code>--dbType</code>/<code>-d</code> là <code>memory</code>. Phần mô tả command nói manager nhận task, lập lịch lên worker, lập lịch lại khi node lỗi và poll worker để lấy cập nhật. Đây là mô tả trách nhiệm, không phải tín hiệu readiness.

Danh sách worker ở CLI chỉ cung cấp địa chỉ ban đầu. Nó không đảm bảo worker đã sẵn sàng, khỏe mạnh hay còn sống khi scheduler dùng số liệu. Manager vẫn cần xử lý timeout, cập nhật sức khỏe và phản hồi không còn hợp lệ; CLI không thể thay thế cơ chế đó.

Sách minh họa manager với scheduler <code>epvm</code> và store <code>memory</code>. Những giá trị này phục vụ demo. Trước khi khởi động, một command đáng tin cậy nên báo cấu hình cuối cùng, từ chối tổ hợp không hợp lệ và không tuyên bố cluster sẵn sàng chỉ vì constructor trả về.

Listing 12.10 lấy từng flag bằng getter tương ứng nhưng bỏ qua error, rồi Listing 12.11 tạo manager, dựng API, khởi động bốn vòng nền và gọi <code>api.Start()</code>. Lệnh mẫu truyền ba địa chỉ worker bằng <code>-w 'localhost:5556,localhost:5557,localhost:5558'</code>; log cho thấy manager lắng nghe trên <code>0.0.0.0:5555</code>, chạy các vòng xử lý task/update/health/stats và tuần tự hỏi từng worker. Output ghi nhịp ngủ 10, 15 và 60 giây của các vòng minh họa. Các chu kỳ này là chi tiết của demo, không phải cờ cấu hình hay cam kết thời gian thực.

## 10. Chạy server command không đồng nghĩa quản lý vòng đời server

<code>api.Start()</code> giữ command chạy để process tiếp tục phục vụ HTTP; các vòng lặp nền chạy đồng thời. Người học phải mở terminal riêng để chạy manager và các worker. Cách chia này giúp thấy rõ mỗi thành phần có địa chỉ và vòng đời riêng, kể cả khi tất cả cùng chạy trên một máy.

Ví dụ không xây cơ chế shutdown có kiểm soát. Khi process nhận tín hiệu dừng, ứng dụng nên dừng nhận request, báo hủy cho goroutine, chờ công việc đang xử lý trong giới hạn thời gian, đóng store/connection và trả mã thoát phù hợp. Go có <code>signal.NotifyContext</code> để chuyển tín hiệu hệ điều hành thành cancellation context; nó chỉ báo hủy, còn từng server và goroutine phải thực sự tôn trọng context.

Đừng coi <code>Ctrl-C</code> ở terminal là một protocol dừng task. Nó dừng process CLI; task/container có thể nằm ở worker khác và vẫn hoạt động. Lệnh quản lý task đi qua API manager, còn shutdown của manager/worker là một vòng đời process riêng.

## 11. <code>run</code> biến file task thành request

Sau khi tách lệnh khởi động worker và manager, sách bắt đầu thay chuỗi <code>curl</code> bằng một lệnh có tên <code>run</code>. Ở cuối block này, <code>cobra-cli add run</code> mới tạo bộ khung <code>cmd/run.go</code>; p392 là ranh giới và chưa có phần đọc file hay gửi HTTP. Những bước đó được theo dõi ở block tiếp theo.

Lệnh <code>run</code> nhận <code>--manager</code> và <code>--filename</code>. Listing 12.12 đặt default cho manager là <code>localhost:5555</code> và tên file là <code>task.json</code>; help output ở p395 xác nhận hai giá trị đó. Handler lấy chúng bằng <code>GetString</code> nhưng bỏ qua error. Luồng trong sách là: đọc flag, tìm đường dẫn tuyệt đối, kiểm tra file, đọc bytes, tạo <code>POST http://&lt;manager&gt;/tasks</code> với <code>Content-Type: application/json</code>, gửi tới manager rồi kiểm tra status HTTP.

Điểm hay là nó thay một chuỗi <code>curl</code> khó nhớ bằng một thao tác có tên và default rõ ràng. Điểm cần nhớ là CLI chỉ chuyển file thành request; scheduler, worker và Docker vẫn thực hiện các bước sau.

Listing 12.17 log manager và đường dẫn tuyệt đối, đọc bytes bằng <code>os.ReadFile(filename)</code>, rồi in toàn bộ dữ liệu task ra log. Sau đó <code>http.Post</code> gửi bytes qua <code>application/json</code>. Đây là mẫu minh họa ngắn: nó dùng default HTTP client, không gắn request context/deadline, cũng không giới hạn kích thước file trước khi nạp cả file vào bộ nhớ. Tài liệu Go ghi <code>http.Post</code> là wrapper quanh <code>DefaultClient.Post</code>; timeout bằng zero nghĩa là không có timeout. Trong ứng dụng thật, dùng client tái sử dụng có timeout phù hợp, tạo request có context và giới hạn kích thước input; không log nguyên task nếu nó chứa secret. Xem [Go <code>net/http.Post</code>](https://pkg.go.dev/net/http#Post) và [<code>http.Client</code>](https://pkg.go.dev/net/http#Client).

## 12. Kiểm tra file cần phân biệt “không tồn tại” với lỗi khác

Hàm sách <code>fileExists</code> trả <code>true</code> với mọi lỗi <code>os.Stat</code> trừ <code>fs.ErrNotExist</code>. Vì vậy lỗi permission, lỗi I/O hoặc một kiểu lỗi khác có thể bị hiểu thành “file tồn tại”. Một thư mục cũng vượt qua phép kiểm tra chỉ vì <code>Stat</code> không trả lỗi, dù nó không phải file JSON cần đọc.

Sau đó code tính <code>fullFilePath</code> bằng <code>filepath.Abs</code> và dùng nó để kiểm tra file; thông báo “file không tồn tại” lại in tên <code>filename</code> ban đầu. Ở bước sau, log in đường dẫn tuyệt đối nhưng <code>os.ReadFile</code> vẫn đọc bằng đường dẫn ban đầu. Hai đường dẫn thường trỏ tới cùng file trong cùng process, nhưng dùng một biến nhất quán giúp hành vi và chẩn đoán dễ theo dõi hơn. Theo docs, <code>filepath.Abs</code> ghép đường dẫn tương đối với working directory hiện tại rồi làm sạch đường dẫn; nó không xác nhận file tồn tại.

Không cần một lần <code>Stat</code> riêng nếu bước đọc đã trả lỗi rõ ràng. Nếu muốn thông báo “không tìm thấy”, dùng <code>errors.Is(err, fs.ErrNotExist)</code> trên lỗi của thao tác thực sự; nếu cần phân biệt file thường với thư mục, kiểm tra <code>FileInfo.IsDir()</code> hoặc xử lý lỗi đọc.

## 13. Lỗi đọc file phải giữ được nguyên nhân

Code sách dùng <code>log.Fatalf</code> khi không lấy được đường dẫn hoặc không đọc file, nhưng thông báo đọc file chỉ in tên file, không giữ <code>err</code>. Người dùng không biết vấn đề là quyền, I/O hay đường dẫn. <code>log.Fatal</code> cũng gọi <code>os.Exit</code>, nên các <code>defer</code> đã đăng ký trong command không chạy.

Command có thể trả lỗi qua <code>RunE</code>, bọc nguyên nhân bằng <code>%w</code>, rồi để lớp ngoài in một thông báo cùng mã thoát. Cách đó làm error path quan sát được trong tests, cho phép cleanup chạy và tránh mỗi hàm tự in rồi dừng process.

Terminal có hai luồng hữu ích: stdout cho kết quả có thể pipe sang chương trình khác; stderr cho log, warning và lỗi. Khi CLI xuất bảng hoặc JSON, đừng trộn log khởi động vào stdout nếu người dùng cần xử lý dữ liệu máy đọc được.

## 14. HTTP 201 chỉ trả lời về resource được tạo

<code>run</code> sách chấp nhận <code>201 Created</code> từ <code>POST /tasks</code>. Theo HTTP Semantics, 201 có nghĩa request đã tạo một hoặc nhiều resource; phản hồi thường nhận diện resource đó bằng <code>Location</code> hoặc representation. Status này không tự khẳng định container đã chạy hoặc task đã hoàn tất.

Trong hệ thống bất đồng bộ, một phản hồi tạo task có thể đến trước khi scheduler chọn worker. CLI nên nói chính xác “đã tạo task” và in task ID/đường dẫn theo dõi nếu API trả về, rồi dùng <code>status</code> để xem quan sát mới nhất. Trong demo, sách tiếp tục kiểm tra manager log, <code>docker ps</code> và <code>GET /tasks</code>: output cho thấy task ID, container ID và container đang <code>Up</code>. Đây là các kiểm tra riêng ở những thời điểm khác nhau; chúng minh họa cách lần theo kết quả qua manager tới worker/runtime, không tạo thành một xác nhận nguyên tử rằng task sẽ tiếp tục chạy. Nếu contract API nói task chỉ được tạo sau một điều kiện mạnh hơn, hãy ghi rõ điều kiện ấy; không suy từ con số <code>201</code> rằng side effect bên dưới đã xong.

RFC cũng phân biệt <code>202 Accepted</code>: request được nhận để xử lý nhưng quá trình xử lý chưa hoàn tất. Cube dùng 201 trong ví dụ; đối chiếu này giúp ta hiểu semantics, không phải đề xuất tự đổi status của code sách mà chưa đổi API contract.

## 15. <code>run</code> có thể báo thành công dù status code sai

Trong Listing 12.17, lỗi transport đi vào <code>log.Panic</code>; nếu có response nhưng status không phải <code>201</code>, code chỉ log <code>Error sending request</code>. Nó không <code>return</code>, rồi vẫn chạy <code>Successfully sent task request to manager</code>. HTTP client phân biệt hai kênh: lỗi transport được trả qua <code>error</code>, còn status như 400/500 thường nằm trong response và tự nó không phải lỗi Go. Nhánh status cần kết thúc luồng bằng lỗi/kết quả thất bại; nếu tiếp tục, terminal có thể báo hai câu mâu thuẫn. Đoạn code có <code>defer resp.Body.Close()</code>, nhưng không đọc response body nên bỏ lỡ task ID hoặc chi tiết lỗi do manager trả về. [Go <code>net/http</code>](https://pkg.go.dev/net/http#Client.Do).

Đây là lỗi điều khiển luồng: một nhánh báo lỗi phải kết thúc bằng error hoặc một trạng thái kết quả rõ; không nên rơi tiếp vào nhánh success. Handler hiện tại cũng bỏ qua body response, nên không đưa task ID hoặc thông tin lỗi chi tiết cho người dùng.

Một API client tốt kiểm tra lỗi transport trước, sau đó status code theo contract, đọc body trong giới hạn hợp lý, đóng body và trả kết quả có cấu trúc. Khi chỉ nhận 201, lệnh nên gọi kết quả là resource đã được tạo, không gọi task là <code>Running</code>.

## 16. <code>stop</code> dùng task ID làm argument vị trí

Sách bắt đầu §12.9 ở p399 bằng cách tạo scaffold <code>stop</code>; Listing 12.18 mới đăng ký flag <code>--manager</code> với default <code>localhost:5555</code>. Cách truyền task ID như positional argument và kiểm tra số argument bắt đầu ở p400, thuộc R0400. Khi hoàn thiện, command dùng <code>--manager</code> để chọn manager và nhận task ID theo dạng <code>cube stop &lt;task-id&gt;</code>, hợp với mô hình “động từ rồi đối tượng”. Sách gắn <code>cobra.MinimumNArgs(1)</code>, nghĩa là command cần ít nhất một argument. Listing 12.19 lấy ID từ <code>args[0]</code> và ghép thẳng vào đường dẫn <code>/tasks/&lt;id&gt;</code>. Vì vậy validator cho phép nhiều argument dù handler chỉ dùng argument đầu; ID có ký tự đặc biệt cũng cần được escape/validate trước khi tạo URL.

Nhưng handler chỉ dùng <code>args[0]</code>. Nếu người dùng nhập hai ID, command im lặng bỏ qua phần còn lại. Nếu đúng một ID là contract, <code>cobra.ExactArgs(1)</code> nói rõ hơn; nếu muốn stop nhiều task, hãy mô tả và xử lý danh sách đó có chủ ý.

Argument cần được kiểm tra trước khi ghép URL. URL-escape task ID hoặc dùng <code>url.URL</code>/<code>url.PathEscape</code> phù hợp để ký tự đặc biệt không biến thành path segment hay query ngoài ý muốn.

## 17. Tạo request và gửi request đều có thể thất bại

Listing 12.19 tạo <code>&amp;http.Client{}</code> rồi gọi <code>http.NewRequest("DELETE", url, nil)</code> và <code>client.Do(req)</code>. Hai lời gọi lỗi chỉ được log, không trả lỗi ra khỏi handler; nhánh tạo request có thể tiếp tục với request không hợp lệ, còn nhánh gửi không bảo đảm có response để đọc. Với HTTP client chuẩn, lỗi cần được kiểm tra trước khi dùng response; một lỗi gửi request còn có thể để lại outcome chưa xác định ở phía server. Request không có context/deadline hay client timeout.

Mỗi lỗi cần dừng đúng tại boundary của nó. Nếu không tạo được request thì không có gì để gửi. Nếu không nhận được response thì chưa biết server đã xử lý ra sao; đây có thể là outcome không rõ chứ không đồng nghĩa lệnh chưa chạy. Cần giữ task ID để sau đó hỏi <code>status</code> hoặc retry theo idempotency contract.

Lỗi transport và lỗi HTTP khác nhau. <code>Client.Do</code> có thể trả response cho status 404/500 mà không coi đó là lỗi Go; command phải kiểm tra status và xử lý body/headers theo API contract.

## 18. <code>stop</code> cũng cần đóng body và báo đúng status

Listing yêu cầu <code>204 No Content</code> rồi in “Task ... has been stopped.” Nhưng khi status khác, nó log biến <code>err</code> từ <code>client.Do</code>; ở nhánh response hợp lệ thì <code>err</code> thường là nil, nên log không cho biết status gây lỗi. Phản hồi body cũng không được đóng.

Một response body của Go HTTP client cần được đóng. Nếu bỏ, transport có thể không tái sử dụng kết nối keep-alive; đây cũng là resource leak trong lệnh lặp nhiều lần. Ghi nhận status, đọc phần body nhỏ cần thiết, đóng body, rồi trả lỗi mô tả status thực tế.

Ngay cả <code>204</code> cũng chỉ có ý nghĩa theo contract endpoint. Nếu manager mới xác nhận lệnh dừng được chấp nhận, CLI phải nói “đã gửi/yêu cầu dừng”; nếu manager chỉ trả 204 sau khi worker đã xác nhận dừng, lúc đó mới có thể diễn đạt mạnh hơn. Hãy đọc API contract thay vì đoán từ tên lệnh.

## 19. <code>status</code> hỏi manager, không hỏi Docker trực tiếp

Lệnh <code>status</code> gửi GET đến <code>/tasks</code>, giải mã JSON thành danh sách task và dùng <code>tabwriter</code> in ID, tên, thời gian, state, container và image. Nguồn dữ liệu chính ở đây là manager. Docker có thể cho biết container hiện có trên một worker, còn manager tổng hợp góc nhìn task mà CLI cần. Listings 12.20–12.21 đặt default manager là <code>localhost:5555</code>, gọi <code>http.Get</code>, đọc toàn bộ response bằng <code>io.ReadAll</code>, unmarshal vào <code>[]*task.Task</code>, rồi ghi header/row vào writer và gọi <code>Flush</code>. Code sách bỏ qua error của <code>http.Get</code> và không kiểm tra HTTP status trước khi đọc body; trong ứng dụng thật cần giới hạn body và kiểm tra lỗi/status trước khi giải mã.

Đây là snapshot tại thời điểm manager trả lời. Nếu worker vừa đổi trạng thái mà manager chưa poll, dữ liệu có thể cũ. Vì vậy cột <code>Running</code> phải hiểu là trạng thái mà manager quan sát/ghi nhận tại thời điểm ấy, trừ khi API bảo đảm mạnh hơn.

Status lỗi cần đi theo các bước: kiểm tra lỗi <code>http.Get</code>, kiểm tra status HTTP, giới hạn body, đọc và giải mã JSON, rồi mới trình bày. Code sách bỏ qua lỗi GET; nếu <code>resp</code> nil mà tiếp tục dùng <code>resp.Body</code>, process có thể panic. <code>List</code> cũng cần hành vi rõ khi JSON sai thay vì in bảng rỗng như thể không có task.

## 20. Bảng status có hai nhãn cần đối chiếu với dữ liệu

Figure 12.3 cho thấy bảng mẫu có ba task, mỗi dòng in ID, tên, thời lượng, state, container name và image; đây là output đã được manager trả về, không phải truy vấn trực tiếp Docker. Trong Listing 12.21, cột có nhãn <code>CREATED</code> nhưng giá trị được tính từ <code>StartTime</code>. Nếu <code>StartTime</code> là thời điểm bắt đầu chạy, tuổi task không phải tuổi resource; nếu thời điểm bằng zero, code lấy hiệu giữa hai lần <code>time.Now()</code> gần nhau nên gần bằng không chứ không biểu thị “chưa từng bắt đầu”.

Cột <code>CONTAINERNAME</code> trong dòng in lại dùng <code>task.Name</code>, giống cột <code>NAME</code>; nó không phải một container name khác. Điều này có thể làm người vận hành tưởng cột phản ánh container. Tên cột và nguồn dữ liệu phải được kiểm tra cùng nhau.

Mỗi field trong bảng là một phép biến đổi từ API representation. Nếu cần hiển thị thời gian tạo, model/API phải cung cấp thời điểm tạo. Nếu chưa có dữ liệu, ghi <code>—</code> hoặc <code>not started</code>, thay vì tính thời gian từ zero value.

## 21. Lệnh <code>node</code> là snapshot worker và phải ghi rõ đơn vị

Trang 408 tạo command bằng <code>cobra-cli add node</code>. Nó nhận một cờ duy nhất: <code>--manager</code> (viết tắt <code>-m</code>), mặc định <code>localhost:5555</code>. Help ở p409 xác nhận command dùng để liệt kê thông tin node. Phần <code>Run</code> ở Listing 12.24 gọi <code>GET /nodes</code> trên manager, giải mã JSON thành <code>[]*node.Node</code>, rồi in một số field thành bảng. Vì vậy đây là snapshot manager trả về tại thời điểm request; output không kèm timestamp hay độ mới của snapshot.

JSON mẫu ở p407 có một node với <code>Memory=32793076</code>, <code>Disk=20411170816</code>, các field <code>MemoryAllocated</code>/<code>DiskAllocated</code>, nhóm <code>Stats</code>, <code>Role</code> và <code>TaskCount</code>. Bảng chỉ in tên, memory, disk, role và task count. Nó bỏ phần allocated cùng các thống kê chi tiết, nên không cho biết chính xác dung lượng còn trống, sức khỏe worker hay việc một task đã chạy xong. P411 cho thấy ba worker cùng máy bắt đầu với task count 0; sau khi gửi ba task, mỗi dòng thành 1. Đây là thay đổi trong góc nhìn manager, không phải một phép đo độc lập của runtime.

Listing 12.24 chia <code>Memory</code> cho 1000 nhưng ghi <code>MEMORY (MiB)</code>; giá trị mẫu 32793076 vì thế in thành 32793. Chia 1000 chỉ tạo ra đơn vị thập phân nếu field đầu vào là kilobyte; nếu nó là KiB thì phải chia 1024 để ra MiB. JSON mẫu không nói rõ đơn vị của <code>Memory</code>, vì vậy cần xác nhận hợp đồng ở nơi tạo field trước khi khẳng định giá trị. Với <code>Disk=20411170816</code>, code chia nguyên cho 1.000.000.000 và in 20 nhưng ghi <code>GiB</code>: đó là cách đổi gần với GB thập phân và còn cắt phần lẻ; giá trị nhị phân tương ứng xấp xỉ 19.0 GiB. Đổi đơn vị một lần ở lớp trình bày và đặt nhãn khớp với phép đổi.

Listing cũng bỏ qua lỗi từ <code>http.Get</code>, <code>io.ReadAll</code> và <code>json.Unmarshal</code>, đồng thời không kiểm tra status HTTP. <code>http.Get</code> không coi response non-2xx là lỗi; nếu lệnh chỉ xem <code>err</code>, trang lỗi vẫn có thể đi vào bước giải mã. Nếu request lỗi mà <code>resp</code> nil, truy cập <code>resp.Body</code> có thể panic. Lệnh có đóng body, nhưng đọc toàn bộ response không giới hạn kích thước và không báo lỗi đọc/giải mã. Cần kiểm tra transport error, status, giới hạn body và JSON trước khi in; timeout/context được giải thích ở §24.

## 22. <code>tabwriter</code> căn cột chứ không xác thực dữ liệu

Listing 12.24 đưa header và từng dòng qua <code>text/tabwriter</code>, dùng tab làm dấu phân cách để căn cột theo nội dung. Các dòng có thể dài khác nhau mà cột vẫn thẳng. Sách gọi <code>Flush</code> sau vòng lặp để đẩy phần đang buffer ra output; code mẫu bỏ qua lỗi của các lệnh <code>fmt.Fprintln</code>, <code>fmt.Fprintf</code> lẫn giá trị lỗi mà <code>Flush</code> trả về.

Formatter chỉ xử lý trình bày. Nó không sửa nhãn sai, kiểm tra JSON, phát hiện node thiếu field hay bảo đảm bảng dễ đọc trên terminal hẹp. Với CLI dùng trong script, nên có output máy đọc được như JSON/JSONL bên cạnh bảng người đọc; khi đó stdout của chế độ JSON không nên xen log.

Lỗi ghi hoặc flush cũng là lỗi output. Nếu người dùng pipe vào file hoặc chương trình khác, ghi thất bại cần được báo, không được coi bảng đã xuất đầy đủ.

## 23. Dùng <code>RunE</code> để giữ lỗi trong luồng điều khiển

Ở mỗi handler, có thể lần theo một pipeline ngắn: parse flag/argument, validate, gọi client hoặc service, kiểm tra kết quả, render. Bất kỳ bước nào lỗi đều trả error với context; chỉ lớp <code>main</code> quyết định cách in, mã thoát và cleanup.

<code>RunE</code> phù hợp với pipeline này vì hàm có thể trả error thay vì gọi <code>log.Fatal</code> hoặc <code>panic</code>. <code>Args</code> nên xác nhận số lượng/format argument trước khi handler chạy. Cobra hiện có validator như <code>ExactArgs(1)</code>; lỗi parse/validation sẽ dừng trước khi gửi HTTP request.

Khi có thể, inject <code>io.Writer</code>, HTTP client và service vào handler để kiểm tra hành vi mà không gọi production manager. Đây là thiết kế để test ở mức command/use case; không phải yêu cầu phải chạy test trong lúc biên soạn ghi chú này.

## 24. HTTP client cần timeout, context và body lifecycle

Code sách gọi <code>http.Get</code>, <code>http.Post</code> hoặc tạo <code>http.Client{}</code> không đặt timeout. Với manager mất phản hồi, command có thể đợi rất lâu. Client tái sử dụng được nên có timeout phù hợp; request có thể được tạo bằng <code>http.NewRequestWithContext</code> để người dùng hủy bằng Ctrl-C hoặc deadline.

Sau response, body phải được đóng. Khi cần đọc body, đặt giới hạn kích thước để server/proxy không khiến CLI nạp dữ liệu vô hạn vào RAM. Kiểm tra status trước khi giải mã model thành công; error response cũng có thể chứa JSON nhưng không đồng nghĩa payload là danh sách task.

Một lần timeout không chứng minh server chưa xử lý request. Với <code>run</code> hoặc <code>stop</code>, nên trả outcome unknown có task ID/operation ID nếu biết, rồi cho người dùng truy vấn lại. Retry POST tự động chỉ an toàn khi API có idempotency contract.

## 25. Ranh giới bảo mật bắt đầu từ flag và file

Task file có thể chứa image, port bindings và cấu hình khác; không log nguyên bytes mặc định. Địa chỉ manager đi qua flag và ghép vào URL, vì vậy cần parse/validate scheme, host và port theo contract. Không cho input tùy ý tạo URL lạ hoặc gửi task đến nơi không mong muốn.

Worker mặc định bind <code>0.0.0.0</code>, còn ví dụ không cho thấy authentication hay TLS. Đừng xem help và cổng là kiểm soát truy cập. CLI vận hành nên kết nối đúng endpoint tin cậy, tránh ghi credential vào log, và không lộ API nội bộ ra mạng rộng nếu chưa được bảo vệ.

Các rủi ro này không biến CLI thành hệ thống bảo mật riêng; chúng là phần của ranh giới mà CLI tạo giữa người dùng, file local và service từ xa.

## 26. Theo một lần chạy task từ file đến runtime

Giả sử file mô tả task <code>T42</code> dùng image <code>echo-server</code>, cần cổng 7777. Người dùng chạy <code>cube run --filename task.json</code>. CLI đọc JSON và POST <code>/tasks</code>; manager tạo resource/task, xếp event, scheduler chọn worker <code>W2</code>; worker gọi Docker để tạo container <code>C9</code>; sau đó worker và manager cập nhật trạng thái. Người dùng dùng <code>cube status</code> để hỏi snapshot từ manager, và <code>cube node</code> để xem worker nào có bao nhiêu task.

Có nhiều điểm phản hồi khác nhau: <code>run</code> hoàn tất HTTP request; manager tạo task; scheduler gán worker; worker nhận lệnh; Docker trả container ID; runtime báo container Running; manager nhận poll cập nhật. Một phản hồi sớm không chứng minh những mốc sau đã xong.

Muốn biết “task đã chạy chưa?”, hãy hỏi API trạng thái và hiểu độ mới của observation. Muốn biết “lệnh đã được manager ghi nhận chưa?”, hãy dùng response contract của <code>POST /tasks</code>. Một giao diện tốt không gộp hai câu hỏi thành một chữ “success”.

## 27. Đổi một điều kiện: manager trả lỗi sau khi nhận request

Giả sử CLI gửi <code>T42</code>, nhưng proxy mất kết nối trước khi response tới. Có hai khả năng quan trọng: manager chưa xử lý, hoặc manager đã tạo task nhưng response bị mất. CLI chỉ quan sát lỗi transport; nó không thể tự biết khả năng nào đã xảy ra.

Nếu API trả <code>500</code>, handler phải không in “đã gửi thành công”. Nếu kết nối timeout, thông báo nên nói “không nhận được kết quả”, giữ cùng identity để status/reconciliation tìm task, và không tạo request mới với ID khác một cách mù quáng.

Đổi khác một chút: manager trả <code>201</code> và <code>T42</code> vẫn là <code>Pending</code>. Đây không phải lỗi command nếu contract chỉ là tạo task; CLI nên in “đã tạo T42, trạng thái Pending” và hướng dẫn status. Câu chữ đúng phụ thuộc vào điều mà server đã chứng minh.

## 28. Test phải đi qua hành vi, không chỉ gọi hàm formatter

Command cần được kiểm tra ở lớp sở hữu hành vi: argument hợp lệ hay không, cờ được chuyển đúng, file không đọc được dừng trước HTTP, status HTTP lỗi tạo exit error, response 201 in task ID, response body được đóng, và output không nói task Running khi chỉ mới tạo resource.

Để tránh phụ thuộc mạng thật, command có thể nhận một HTTP client/interface; test dùng server giả hoặc transport giả và kiểm tra method/path/body/status thực sự được gửi. Manager API cần integration test riêng cho hợp đồng tạo task, còn một end-to-end test cần kiểm tra cả manager, worker và runtime phù hợp môi trường.

Điều quan trọng là khẳng định kết quả ở đúng mức: command unit test chứng minh handler phản ứng đúng với response giả; không chứng minh Docker đã chạy. Integration test với manager chứng minh API/database phối hợp trong phạm vi đó; không tự chứng minh worker/runtime. Một test đầu-cuối kiểm tra trạng thái terminal mới trả lời câu hỏi task có hoàn tất hay không.

Ví dụ test phản biện: server giả trả 201 với task ở Pending. Kết quả kỳ vọng là CLI báo task được tạo và trạng thái Pending, không phải “task đã chạy”. Thay response bằng timeout sau khi server đã ghi task; lệnh phải báo outcome chưa rõ và không âm thầm gửi một operation mới.

## 29. Bảng trạng thái giúp chọn lời khẳng định

| Bằng chứng mà CLI có | Câu có thể nói | Câu chưa được phép kết luận |
| --- | --- | --- |
| File JSON đọc và decode thành công | “Đã đọc được task spec.” | “Manager đã nhận task.” |
| <code>POST /tasks</code> trả 201 theo contract | “Manager đã tạo resource/task.” | “Worker đã nhận hoặc container đang chạy.” |
| Manager trả task <code>Scheduled</code> | “Manager ghi nhận đã gán/lập lịch.” | “Runtime đã bắt đầu.” |
| Worker/runtime observation mới báo Running | “Task được quan sát đang chạy tại thời điểm …” | “Task sẽ tiếp tục chạy vô thời hạn.” |
| Task ở trạng thái terminal và response hợp lệ | “Manager ghi nhận kết quả terminal …” | “Mọi side effect ngoài hệ thống đã được hoàn tác/đồng bộ.” |

Ngôn ngữ sản phẩm là một phần của độ chính xác kỹ thuật. Nếu CLI nói quá điều nó biết, người vận hành có thể đưa ra quyết định dựa trên một bảo đảm không tồn tại.

## 30. CLI vận hành thành phần; nó không tự là control plane

Các lệnh <code>worker</code> và <code>manager</code> khởi động process tương ứng. Các lệnh <code>run</code>, <code>stop</code>, <code>status</code> và <code>node</code> gửi request tới manager. Phân biệt hai nhóm giúp thấy CLI vừa có thể khởi động dịch vụ, vừa có thể là client điều khiển dịch vụ.

Manager-worker pattern xuất hiện ở nhiều hệ. Tuy vậy, lệnh <code>kubectl</code> là giao diện để tương tác với Kubernetes API; <code>kubelet</code> là agent chạy trên node, còn <code>kubeadm</code> hỗ trợ bootstrap cluster. Chúng không phải ba command của một CLI duy nhất với cùng nhiệm vụ. Nomad đưa nhiều thao tác vào binary <code>nomad</code>, nhưng kiến trúc điều khiển và API vẫn là những khái niệm riêng.

Hình ảnh từ chương giúp ta nhận ra control plane và worker; nó không có nghĩa Cube có tính sẵn sàng, phân quyền, rolling update hay khả năng điều phối như Kubernetes/Nomad.

## 31. Chapter 13 chuyển mẫu manager-worker sang bài toán khác

Chương cuối nhìn lại worker, manager, storage, scheduler và CLI đã xây trong sách rồi hỏi kiến thức ấy có thể dùng ở đâu tiếp. Tác giả gợi ý đóng góp cho Kubernetes và công cụ liên quan, hoặc làm một sản phẩm nhỏ giải quyết nhu cầu thật, thay vì mặc định phải tự viết một orchestrator tổng quát để cạnh tranh với Kubernetes. Các ví dụ trong sách gồm K3s — một bản Kubernetes gọn trong một binary, nhắm tới edge/IoT, phát triển và triển khai quy mô nhỏ — cùng K9s và Wander, các giao diện terminal để quan sát/vận hành Kubernetes hoặc Nomad. Đây là những ví dụ được nêu trong ấn bản sách; đoạn này không đánh giá tình trạng hay độ phổ biến hiện tại của từng dự án.

Một hướng khác là workflow system. Orchestrator tổng quát nhận task và phân phối chúng cho một worker pool; workflow system diễn tả quy trình chuyên biệt thành các bước có thứ tự. Sách nêu Apache Airflow làm ví dụ. Trong một công ty, SRE/DevOps có thể phải vận hành database, máy ảo, cụm Kubernetes/Nomad và hệ thống build; nếu quy trình đang làm thủ công có thể diễn tả thành các bước rời nhau, workflow system có thể tự động hóa và phối hợp chúng. Tùy quy trình, ta còn phải quyết định dependency giữa bước, cách retry, trạng thái chờ và lịch sử chạy. Đó là câu hỏi thiết kế cần làm rõ, không phải bảo đảm Cube trong sách đã cung cấp.

Chương còn mô tả một integration service nhận dữ liệu từ thiết bị IoT, biến đổi dữ liệu rồi chuyển đến database, hệ thống monitoring hoặc hệ thống tài chính. Phiên bản cũ chỉ hỗ trợ vài phép biến đổi viết cứng trong một backend monolith, nên khó mở rộng chức năng và khó tăng quy mô. Thiết kế mới dùng manager để tạo/cập nhật/xóa workflow và chuyển request từ thiết bị tới worker; worker thực hiện từng bước của workflow. Có thể chạy toàn bộ trong monolith, gói các thành phần trong một process/microservice trên một máy để phát triển, hoặc tách chúng thành nhiều process/máy khi cần scale. Chọn topology không tự tạo ra retry, bảo đảm thứ tự, độ bền hay khôi phục lỗi; những hợp đồng vận hành ấy vẫn phải được thiết kế riêng.

## 32. Đừng nhầm bản demo hoàn chỉnh với nền tảng production

Đến đây, Cube có đường sử dụng mạch lạc: khởi chạy worker/manager, tạo task, dừng task, xem task và xem node. Nhưng giao diện đẹp không bù cho lỗi trong status handling, missing authentication, shutdown, persistent state chưa đầy đủ hoặc scheduling dựa trên observation cũ. Chương 13 mở ra hướng áp dụng mẫu thiết kế; nó không khẳng định Cube đã có các bảo đảm production.

Một hệ production còn cần API versioning, xác thực và phân quyền, timeout/retry có điều kiện, giới hạn body, graceful shutdown, structured logs, metrics, state reconciliation, migration, backup, HA và kiểm soát tài nguyên. Đây là danh sách câu hỏi theo ranh giới đã học, không phải yêu cầu nhồi từng hệ thống phụ vào bài CLI.

Giá trị của bài là thấy toàn luồng và biết ở đâu cần đặt hợp đồng: command input, HTTP response, manager state, worker acknowledgment và runtime observation. Các bài trước giải thích từng thành phần; luồng CLI cho thấy người dùng chạm vào chúng như thế nào.

## 33. Tự kiểm tra: <code>run</code> trả thành công có chứng minh task hoàn tất?

Không. “Thành công” của <code>run</code> có thể chỉ là file đọc được hoặc request được manager chấp nhận/tạo resource. Để kết luận task hoàn tất, cần biết status endpoint định nghĩa trạng thái nào là terminal, nguồn observation là ai, dữ liệu có đủ mới không và response không báo lỗi.

Nếu manager trả 201 rồi task còn Pending, lệnh nên hiển thị trạng thái đó và cung cấp task ID. Nếu request timeout, kết quả là chưa xác định; cần truy vấn bằng cùng identity trước khi retry. Nếu worker báo Running, đó là observation tại một thời điểm, chưa phải đảm bảo chạy mãi.

## 34. Chương này giải quyết gì và để lại gì?

Chương 12 xây CLI Cobra với các lệnh worker/manager để khởi động thành phần và run/stop/status/node để gọi manager API. Nó cho thấy cây command, cờ, argument, help, POST/DELETE/GET và bảng terminal. Chương 13 tổng kết kiến thức rồi chỉ ra nơi có thể áp dụng mẫu manager-worker vào workflow và integration service. Phần tổng kết còn nối bài học về các chương trước: mental model và kiểu Go (Chương 2), dùng Docker để khởi động/dừng container (Chương 3), trạng thái và vòng đời task (Chương 4), HTTP API bằng <code>chi</code> (Chương 5 và 8), xếp lịch task lên worker pool (Chương 7 và 10), lưu trữ key-value bằng BoltDB (Chương 11), và CLI bằng Cobra (Chương 12).

Code ví dụ cũng cho ta bài học cụ thể: giữ lỗi từ Stat/read/HTTP/JSON; kiểm tra đúng status; đóng response body; dùng validator argument chính xác; không báo success sau nhánh lỗi; không gán đơn vị sai; tách việc tạo resource khỏi task runtime; và quản lý process shutdown có chủ đích.

Nguồn chính: <em>Build an Orchestrator in Go</em>, Chương 12–13. Đã đối chiếu trực tiếp PDF đến p419, gồm Listings 12.1–12.24, Figures 12.1–12.3, ví dụ workflow/integration của Chương 13 và bản đồ tổng kết cuối sách. P420 bắt đầu phụ lục cài đặt môi trường và chỉ được xem làm trang ranh giới. Các hướng <code>RunE</code>, validation hiện hành, HTTP lifecycle, <code>tabwriter</code>, signal cancellation và phân biệt semantics HTTP được đánh dấu là đối chiếu/ứng dụng ngoài listing sách.

- [Cobra User Guide](https://github.com/spf13/cobra/blob/main/site/content/user_guide.md) và [Cobra command API](https://github.com/spf13/cobra/blob/main/command.go) — command tree, <code>RunE</code>, flag, argument validator và help.
- [pflag StringSlice](https://github.com/spf13/pflag/blob/master/string_slice.go) — parsing danh sách flag phân cách bằng dấu phẩy.
- [Go <code>net/http</code>](https://pkg.go.dev/net/http#Get), [<code>Post</code>](https://pkg.go.dev/net/http#Post), [<code>http.Client</code>](https://pkg.go.dev/net/http#Client) và [<code>Client.Do</code>](https://pkg.go.dev/net/http#Client.Do) — default client, response non-2xx, timeout, request context, status và vòng đời response body.
- [Go <code>io.ReadAll</code>](https://pkg.go.dev/io#ReadAll) và [<code>json.Unmarshal</code>](https://pkg.go.dev/encoding/json#Unmarshal) — cần xử lý lỗi đọc stream và giải mã JSON trước khi coi danh sách là hợp lệ.
- [Go <code>os</code>](https://pkg.go.dev/os), [<code>io/fs</code>](https://pkg.go.dev/io/fs), [<code>filepath.Abs</code>](https://pkg.go.dev/path/filepath#Abs) — đọc file, lỗi <code>fs.ErrNotExist</code>, đường dẫn tuyệt đối và việc <code>os.Exit</code> bỏ qua <code>defer</code>.
- [Go <code>text/tabwriter</code>](https://pkg.go.dev/text/tabwriter) — căn cột và yêu cầu <code>Flush</code>.
- [Go <code>os/signal</code>](https://pkg.go.dev/os/signal) — chuyển tín hiệu thành cancellation cho shutdown.
- [RFC 9110, HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.2) — ý nghĩa <code>201 Created</code> và sự khác với trạng thái task.
- [Kiến trúc Kubernetes](https://kubernetes.io/docs/concepts/architecture/), [tài liệu kubectl](https://kubernetes.io/docs/reference/kubectl/) và [kubeadm](https://kubernetes.io/docs/setup/production-environment/tools/kubeadm/install-kubeadm/) — đối chiếu vai trò kubelet, kubectl và công cụ bootstrap cluster.
