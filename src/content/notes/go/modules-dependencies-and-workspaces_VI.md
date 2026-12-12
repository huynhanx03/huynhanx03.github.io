---
title: "Module, dependency và workspace trong Go"
category: "Go"
tags: ["golang", "modules", "dependencies", "workspaces"]
description: "Phân biệt package với module, lần theo import path, hiểu cách Go chọn phiên bản dependency và dùng workspace khi phát triển nhiều module cùng lúc."
updated: 2026-11-15
translationKey: "go/modules-dependencies-and-workspaces"
---

Một sản phẩm có thể chạy bằng hai chương trình: API phục vụ người dùng và CLI để nhập lại dữ liệu. Cả hai cần tra cứu cùng một danh mục. Nếu chép logic danh mục vào hai nơi, mỗi lần sửa quy tắc ta phải nhớ sửa cả hai. Ta muốn đặt logic dùng chung vào một package, nhưng vẫn giữ hai điểm khởi động riêng.

Trong Go, câu trả lời bắt đầu từ việc phân biệt **file**, **package**, **module** và **workspace**. Chúng liên quan với nhau nhưng không phải bốn tên gọi cho cùng một thứ. Khi đã tách đúng các ranh giới này, ta có thể đọc đường dẫn import, biết package nào được phép dùng, hiểu dependency đến từ đâu và dự đoán một bản build có lặp lại được hay không.

Bài dùng một module có hai executable. Các đoạn lệnh và mã là ví dụ để suy luận; chúng chưa được chạy. Dòng phiên bản trong `go.mod` minh họa Go 1.27; nếu dùng bản Go khác, hãy ghi phiên bản thực tế mà dự án hỗ trợ.

## Bốn ranh giới trong một dự án

Một **file Go** chứa khai báo. Các file Go trong cùng thư mục, cùng package name và cùng điều kiện build được biên dịch như một package. Vì vậy, việc chia một file lớn thành `catalog.go` và `search.go` trong cùng thư mục không tạo ra hai package.

Một **package** là đơn vị tổ chức mã mà chương trình import và sử dụng. Trong cách dùng thông thường, một thư mục là một package; các file thuộc thư mục ấy khai báo cùng tên sau từ khóa `package`. Tên package trong mã không nhất thiết giống tên thư mục, dù đặt tên gần nhau thường dễ đọc hơn.

Một **module** là đơn vị được nhận diện bằng module path và được quản lý qua file `go.mod`. Một module chứa một hoặc nhiều package. Thư mục đặt `go.mod` là module root; package ở thư mục con có import path hình thành từ module path cộng đường dẫn tương đối của thư mục đó.

Một **workspace** là môi trường phát triển có thể ghép nhiều module local để Go dùng chúng như các main module trong lúc làm việc. Workspace không biến nhiều module thành một module lớn hơn, cũng không tự xuất bản hay phát hành chúng.

| Khái niệm | Câu hỏi mà nó trả lời | Dấu hiệu thường thấy |
| --- | --- | --- |
| File | Khai báo nào nằm trong file này? | `catalog.go` |
| Package | Mã nào được biên dịch và import cùng nhau? | Thư mục `internal/catalog/` |
| Module | Gốc và đường dẫn import của nhóm package này là gì? | `go.mod` |
| Workspace | Những module local nào cùng tham gia lần chạy lệnh này? | `go.work` |

Nếu thấy lệnh `go test ./...`, dấu `./...` có nghĩa là các package bên dưới thư mục hiện tại trong phạm vi module/workspace đang được Go xét. Nó không có nghĩa là Go sẽ đi xuyên mọi module lồng bên trong như thể chúng là package con bình thường.

## Tổ chức API và CLI trong cùng module

Giả sử repo được gọi là `shop` và có module path `example.com/acme/shop`. Ta muốn API và CLI dùng chung quy tắc đọc danh mục:

```text
shop/
├── go.mod
├── internal/
│   └── catalog/
│       ├── catalog.go
│       └── catalog_test.go
└── cmd/
    ├── api/
    │   └── main.go
    └── reindex/
        └── main.go
```

Ở đây `go.mod` nằm tại `shop/`, nên `shop/` là module root. `internal/catalog` là một package có đường dẫn import `example.com/acme/shop/internal/catalog`. Hai thư mục trong `cmd` là hai package `main`, thường được build thành hai executable riêng.

```go
// internal/catalog/catalog.go
package catalog

type Item struct {
	id   string
	name string
}

func NewItem(id, name string) Item {
	return Item{id: id, name: name}
}

func (item Item) Name() string {
	return item.name
}

func Find(items []Item, id string) (Item, bool) {
    for _, item := range items {
		if item.id == id {
            return item, true
        }
    }
    return Item{}, false
}
```

```go
// cmd/api/main.go
package main

import (
    "fmt"

    "example.com/acme/shop/internal/catalog"
)

func main() {
	items := []catalog.Item{catalog.NewItem("A1", "Tea")}
	item, ok := catalog.Find(items, "A1")
	fmt.Println(item.Name(), ok) // Tea true
}
```

CLI import cùng package bằng cùng import path. Mỗi chương trình có `main` riêng, nhưng quy tắc tra cứu chỉ có một bản. Thư mục `cmd` là quy ước tổ chức thường dùng trong Go; bản thân tên `cmd` không có phép thuật của compiler. Điểm khiến mỗi thư mục trở thành executable là package `main` có hàm `main` phù hợp.

## Import path được ghép từ đâu?

Phần đầu của `go.mod` khai báo danh tính module:

```go
module example.com/acme/shop

go 1.27
```

Với package ở đúng module root, import path chính là `example.com/acme/shop`. Với package ở `internal/catalog`, Go nối module path với đường dẫn thư mục con: `example.com/acme/shop/internal/catalog`. Tên `package catalog` dùng bên trong mã; import path là tên định vị package trong chương trình. Chúng thường liên hệ nhưng trả lời hai câu hỏi khác nhau.

Đường dẫn thư mục repo trên máy, chẳng hạn `/Users/mai/code/shop`, không quyết định import path. Ta có thể clone repo vào một thư mục khác mà import path trong mã vẫn giữ nguyên. Module path phải ổn định vì các package khác dùng nó làm địa chỉ để import và `go.mod` của module khác dùng nó để yêu cầu dependency.

Nếu chuyển package từ `internal/catalog` sang `catalog`, import path đổi từ `example.com/acme/shop/internal/catalog` thành `example.com/acme/shop/catalog`. Đây là thay đổi đường dẫn công khai với các caller bên ngoài package. Đổi vị trí thư mục vì vậy có thể là thay đổi API, kể cả khi các hàm không đổi.

## Package là một ranh giới truy cập

Trong Go, tên bắt đầu bằng chữ hoa được export khỏi package; tên bắt đầu bằng chữ thường chỉ được dùng bên trong package. Khi `catalog` trở thành package riêng, caller có thể dùng `catalog.Find` và `catalog.Item`, nhưng không thể truy cập field hay hàm không export.

Đây là một dạng đóng gói: package quyết định những gì caller được biết. Trong ví dụ, `cmd/api` không thể đọc `item.name` vì field ấy không export. Nó gọi `item.Name()` để lấy tên, và gọi `catalog.NewItem` để tạo `Item` qua API công khai mà không cần sửa field riêng. `NewItem` không phải cú pháp constructor đặc biệt; đó là một hàm công khai do package cung cấp. Nếu trước đó mã nằm cùng package `main`, việc chuyển nó sang `catalog` có thể làm các truy cập trực tiếp không còn hợp lệ. Khi ấy ta phải quyết định dữ liệu nào caller được đọc, thao tác nào caller được yêu cầu và invariant nào package cần tự giữ.

### Theo dấu lúc `stocks` trở thành package riêng

Chương 5 của *Learning Test-Driven Development* cho thấy ranh giới này xuất hiện qua một lần refactor cụ thể. Ban đầu `Money`, `Portfolio` và test cùng nằm trong package `main`; các file ở cùng package dùng tên kiểu trực tiếp, nên test chưa cần import `Money` hay `Portfolio`. Khi chuyển hai file production vào thư mục con `stocks`, sách đổi khai báo thành `package stocks`, còn test ở package ngoài phải import đường dẫn đầy đủ `tdd/stocks` và có thể đặt bí danh `s` để viết `s.Money`.

Ở bước đầu này, sách chạy test bằng `go test .`. Đừng nhầm tên package `main` với hàm `main()`: để chạy ứng dụng bằng `go run .`, cần có entry point `func main()`, còn `go test` dựng test binary riêng nên test package không cần hàm chạy ứng dụng. Tài liệu chính thức của [`go test` và `go run`](https://pkg.go.dev/cmd/go) mô tả hai lệnh này.

Hình 5-3 chốt lại đồ thị sau khi tách: `money_test.go` import cả `stocks` lẫn thư viện `testing`; bên trong `stocks`, `Portfolio` dùng `Money` trực tiếp vì hai kiểu vẫn thuộc cùng package. Ranh giới mới làm cạnh test → production hiện ra, nhưng không tạo dependency ngược từ production sang test.

Các lỗi compile sau khi chuyển package chỉ ra API nào test đang phụ thuộc. Trước ranh giới, test có thể tạo `Money` bằng struct literal và ghi thẳng vào `amount`, `currency`. Sau ranh giới, hai field viết thường không còn truy cập được từ bên ngoài package. Sách giải quyết bằng hàm công khai `NewMoney(amount, currency)` được định nghĩa bên trong package sở hữu `Money`; hàm ấy vẫn gán được field riêng. Caller nhận một giá trị đã khởi tạo mà không có quyền sửa các field ấy trực tiếp. `tdd/stocks` là module path ví dụ của sách; trong dự án thật, phần đầu import path phải lấy từ `go.mod` của dự án.

Ẩn field không cấm caller so sánh hai giá trị struct bằng `==`: với một struct comparable, Go vẫn so sánh các field tương ứng dù chúng không export. Nhưng nếu struct chứa slice, map hoặc function thì kiểu đó không comparable và phép so sánh sẽ không biên dịch. Vì vậy, quyền đọc field và khả năng so sánh giá trị là hai câu hỏi khác nhau; API vẫn nên hướng caller tới hành vi có ý nghĩa, thay vì buộc họ dựa vào chi tiết biểu diễn.

Hai kiểu test cũng cho hai góc nhìn. File `catalog_test.go` khai báo `package catalog` có thể kiểm tra chi tiết nội bộ package. Nếu khai báo `package catalog_test`, test phải import `catalog` và chỉ dùng API công khai, gần với góc nhìn của caller. Chọn kiểu thứ hai khi mục tiêu là kiểm tra hợp đồng mà code bên ngoài thật sự nhìn thấy.

### Python gọi từng file là module; Go gọi cả nhóm package là module

Trong Chương 7, sách đặt `money.py`, `portfolio.py` và `test_money.py` cùng một thư mục. Ở ví dụ Python đó, mỗi file source là một module: test import `Money` và `Portfolio`, còn `portfolio.py` import `Money`. Sau khi chuyển file, lỗi `NameError` chỉ ra import nào chưa được khai báo; khi sửa test, lỗi tiếp theo cho thấy chính `portfolio.py` cũng cần import `Money`. Hình 7-1 làm rõ các cạnh phụ thuộc sau khi tách.

Từ “module” ở đây không có cùng ranh giới với Go. Một Go module bắt đầu tại `go.mod` và có thể chứa nhiều package; các file `.go` trong cùng thư mục/package có thể dùng tên khai báo trực tiếp mà không import lẫn nhau. Vì vậy, bài học cần giữ là làm cho dependency và hướng của nó dễ nhìn. Không nên sao chép ba file Python thành ba package hoặc ba module Go; `money.go` và `portfolio.go` có thể cùng thuộc một package nếu đó là một ranh giới phù hợp.

## `internal` giới hạn nơi được phép import

Tên `internal` có ý nghĩa đặc biệt với Go. Một package nằm dưới thư mục tên `internal` chỉ có thể được import từ cây thư mục nằm bên dưới thư mục cha trực tiếp của `internal`.

Với `example.com/acme/shop/internal/catalog`, package trong module `shop` như `cmd/api` và `cmd/reindex` được phép import. Một module khác, chẳng hạn `example.com/acme/report`, không được import package ấy chỉ vì biết import path. Nếu thử, compiler từ chối.

Giới hạn này giúp thể hiện ý định: package là chi tiết triển khai của cây mã `shop`, không phải API cho mọi module. Nó không phải cơ chế bảo mật. Người dùng vẫn có thể đọc source hoặc chạy chương trình; `internal` chỉ là quy tắc import được compiler thực thi.

Nếu muốn module khác dùng thư viện, hãy đặt package ở một vị trí công khai và chủ động duy trì API. Đừng chuyển mã ra khỏi `internal` chỉ để làm compiler hết báo lỗi trước khi quyết định ai sở hữu package, ai được hỗ trợ dùng nó và những thay đổi tương lai có tương thích hay không.

## Một module thường chứa nhiều package

Thêm thư mục mới không tự tạo module. Nếu thư mục đó không có `go.mod` riêng, package mới thuộc module gần nhất phía trên có `go.mod`. Vì vậy, một module có thể chứa `cmd/api`, `cmd/reindex`, `internal/catalog`, `internal/storage` và nhiều package khác.

Tách package hữu ích khi nó làm rõ trách nhiệm, API hoặc chiều phụ thuộc. Tách module tạo thêm một ranh giới khác: module có path, phiên bản, file `go.mod`, đồ thị dependency và quy trình phát hành riêng. Hai thao tác này không nên bị gộp thành một quyết định.

Trong repo ví dụ, API và CLI được phát hành cùng nhau và thay đổi cùng quy tắc danh mục. Một module là đủ. Ta cân nhắc module riêng khi thư viện cần được version và phát hành độc lập, do nhóm khác sở hữu, có nhịp tương thích riêng hoặc cần được dùng từ nhiều repo. Đổi lại, ta phải quản lý phiên bản, tags, tương thích API và dependency giữa các module.

Một `go.mod` lồng bên trong tạo module mới. Các lệnh module ở thư mục cha không xem module con như package thuộc module cha; module con cần được quản lý và phát hành riêng. Nếu chỉ muốn chia file hoặc đặt package vào một thư mục con, không thêm `go.mod`.

## Module path và phiên bản tương thích

Go modules dùng phiên bản theo Semantic Versioning (`vMAJOR.MINOR.PATCH`). Patch thường sửa lỗi tương thích, minor có thể thêm chức năng tương thích, còn major mới báo rằng người dùng có thể cần sửa code khi nâng cấp. Cách phân loại cụ thể vẫn phải tuân theo hợp đồng API và chính sách dự án.

Với major version 0 và 1, module path thường không có hậu tố major. Từ v2 trở lên, hậu tố major trở thành một phần của module path và import path, ví dụ:

```text
example.com/acme/pricing       phiên bản v1.8.2
example.com/acme/pricing/v2    phiên bản v2.3.0
```

Caller dùng path tương ứng:

```go
import pricing "example.com/acme/pricing/v2"
```

Nếu API v2 không tương thích v1, package ở path `/v2` có thể cùng tồn tại với package ở path cũ. Go xem chúng là hai package khác nhau, nhờ vậy một chương trình có thể nâng dần các nơi sử dụng. Việc đổi module path là một phần của migration; chỉ gắn tag `v2.0.0` mà không tuân thủ quy tắc path không tạo ra một v2 module hợp lệ theo semantic import versioning.

Đừng nhầm phiên bản module `v2.3.0` với dòng `go 1.27`. Cái đầu nhận diện phiên bản thư viện và tương thích API; dòng `go` nêu phiên bản ngôn ngữ/toolchain tối thiểu và ảnh hưởng đến cách Go xử lý module graph. Chúng phục vụ hai mục đích khác nhau.

## `require` nêu mức tối thiểu; Go chọn một build list

Giả sử module chính `shop` dùng `catalog-lib` trực tiếp. Một module khác trong graph cũng phụ thuộc vào `catalog-lib`:

```text
go.mod của shop:         catalog-lib v1.4.0, reporting-lib v1.2.0
go.mod của reporting-lib: catalog-lib v1.7.0
```

Trong mô hình chọn phiên bản của Go modules, mỗi chỉ thị `require` nêu phiên bản tối thiểu cần có. Module graph chọn phiên bản cao nhất được yêu cầu cho cùng module path, nên build list có `catalog-lib v1.7.0`. Đây là **Minimal Version Selection** (MVS): “minimal” nói rằng Go chọn phiên bản tối thiểu thỏa toàn bộ yêu cầu đã khai báo, không phải phiên bản mới nhất tồn tại trên máy chủ.

MVS không tự quét để luôn nâng dependency lên bản mới nhất. Nếu muốn nâng, người phát triển yêu cầu một phiên bản mới rồi xem thay đổi của graph và chạy kiểm tra phù hợp. Go không ghi build list vào một lockfile riêng; lệnh Go tính nó từ module graph. Có thể xem kết quả bằng:

```sh
go list -m all
```

Lệnh này hiển thị build list của module hiện hành. Nếu hai dependency yêu cầu các phiên bản tối thiểu khác nhau, ta đọc kết quả để thấy phiên bản đã được chọn thay vì suy luận rằng từng dòng `require` luôn là phiên bản cuối cùng được build.

## `go.mod`, `go.sum` và việc xác minh nội dung

`go.mod` nêu module path, phiên bản Go và các yêu cầu/replacement quan trọng của module. Nó giúp Go dựng module graph và chọn phiên bản. Ví dụ rút gọn:

```go
module example.com/acme/shop

go 1.27

require example.com/acme/catalog-lib v1.7.0
```

`go.sum` lưu checksum để Go xác minh nội dung module đã tải có khớp nội dung đã được xác nhận hay không. Với module công khai, Go có thể hỏi checksum database nếu chưa có hash cần dùng. Module riêng tư thường được miễn tra cứu checksum database công khai theo cấu hình `GOPRIVATE` hoặc `GONOSUMDB`, nên quy trình tin cậy cho mã riêng tư cần được cân nhắc riêng. File này có thể có checksum cho nhiều module hoặc phiên bản mà graph cần xác minh; nó không phải danh sách duy nhất các module đang được chọn, và không tự pin compiler, hệ điều hành hay toàn bộ môi trường build.

Với ứng dụng, thường commit cả `go.mod` lẫn `go.sum` để người khác và CI dùng cùng khai báo dependency, đồng thời xác minh nội dung đã tải. Việc chọn phiên bản vẫn do graph và MVS xác định; checksum phát hiện nội dung không khớp, chứ không thay cho quyết định phiên bản.

Một số lệnh giúp làm rõ trạng thái module:

```sh
go mod tidy       # đồng bộ yêu cầu và checksum với package/test hiện dùng
go list -m all    # xem build list sau khi giải dependency
go mod verify     # kiểm tra nội dung module trong module cache
```

`go mod tidy` có thể thêm hoặc bỏ yêu cầu và checksum sau khi xét import, test, tag build và phiên bản Go liên quan. Hãy xem diff trước khi commit, vì thay đổi đó có thể phản ánh package mới được import hoặc một dependency không còn được dùng. `go mod verify` kiểm tra module đã tải trong cache khớp checksum; nó không thay thế việc đọc thay đổi của dependency hoặc chạy kiểm tra ứng dụng.

## `replace` và khác biệt giữa mã local với dependency đã phát hành

Khi phát triển module cùng lúc với ứng dụng, có thể tạm thay một module path bằng thư mục local:

```go
require example.com/acme/catalog-lib v1.7.0

replace example.com/acme/catalog-lib => ../catalog-lib
```

`require` vẫn ghi dependency và phiên bản trong graph; `replace` chỉ hướng cách phân giải sang source ở đường dẫn local trong module chính. `replace` một mình không thêm dependency vào graph. Replacement trong `go.mod` của dependency không được module tiêu thụ áp dụng; replacement có hiệu lực khi ở module chính, hoặc trong workspace `go.work`.

Vì source local có thể chưa được tag hoặc chưa giống bản đã xuất bản, chương trình build với `replace` có thể chạy khác chương trình người dùng tải từ registry. Trước khi phát hành, kiểm tra kết quả không còn phụ thuộc đường dẫn local ngoài dự kiến. Khi replacement được dùng như giải pháp tạm thời, ghi rõ lý do và thời điểm bỏ để nó không âm thầm trở thành cấu hình release.

## Workspace ghép các module local khi phát triển

Giả sử ta chủ động tách `catalog-lib` thành module riêng vì nó được phát hành độc lập. Repo làm việc có thể đặt hai module cạnh nhau:

```text
work/
├── go.work
├── shop/
│   └── go.mod
└── catalog-lib/
    └── go.mod
```

Từ `work/`, có thể tạo workspace trỏ tới hai module:

```sh
go work init ./shop ./catalog-lib
```

`go.work` liệt kê những module local được dùng làm main modules trong các lệnh Go chạy bên dưới workspace. Khi `shop` import `example.com/acme/catalog-lib`, Go có thể lấy source trong `./catalog-lib` mà không cần chờ phát hành phiên bản mới. Điều này hữu ích khi sửa thư viện và ứng dụng cùng lúc.

Workspace không hợp nhất `go.mod`, không tự đồng bộ mọi thay đổi thành bản phát hành và không chứng minh dependency đã publish hoạt động. Nếu quên rằng `go.work` đang bật, ta có thể thấy build thành công chỉ vì source local được chọn, trong khi người dùng ngoài workspace chưa thể build.

Muốn kiểm tra góc nhìn module `shop` độc lập, chuyển vào thư mục module đó rồi tắt workspace cho lệnh:

```sh
cd shop
GOWORK=off go test ./...
```

Trong CI phát hành, xác định rõ workspace có được phép tham gia hay không. Thường ta muốn xác nhận module build được từ `go.mod` và dependency đã phát hành, nên chạy với workspace tắt hoặc trong checkout không có `go.work`. Commit `go.work` khi cả nhóm chủ ý dùng một workspace được chia sẻ; nếu chỉ là cấu hình cá nhân, thường giữ nó ngoài repo để không làm thay đổi cách đồng đội và CI phân giải module.

## Từ “module version” đến một build có thể lặp lại

Một build lặp lại được cần biết ít nhất source revision, dependency graph và toolchain nào được dùng. `go.mod` cùng `go.sum` làm cho việc chọn và xác minh module rõ ràng hơn, nhưng không tự mô tả mọi yếu tố ảnh hưởng đến binary.

Chỉ thị `go` trong `go.mod` đặt phiên bản Go tối thiểu mà module yêu cầu và chọn một số quy tắc ngôn ngữ/module. Chỉ thị `toolchain`, nếu có, gợi ý một Go toolchain cụ thể khi lệnh Go chọn toolchain tự động; biến môi trường `GOTOOLCHAIN` có thể ảnh hưởng lựa chọn đó. Đây không phải phiên bản thư viện và không thay cho việc kiểm soát môi trường CI. Hãy pin hoặc chủ động chọn toolchain trong CI, đồng thời ghi rõ hệ điều hành, kiến trúc, build tags và phụ thuộc C/compiler khi chúng ảnh hưởng kết quả.

Chương 0 của *Learning Test-Driven Development* đặt ví dụ đa ngôn ngữ dưới một `TDD_PROJECT_ROOT`, gồm các thư mục `go`, `js` và `py`. Cách đặt này giữ code của ba ngôn ngữ riêng nhưng gần nhau, giúp phần lớn lệnh dùng chung, chuẩn bị CI cho cả ba và khớp với repository ví dụ để người học so sánh code qua từng bước.

Người đọc đặt `TDD_PROJECT_ROOT` thành đường dẫn đầy đủ, rồi chuyển vào `go/` trước khi chạy lệnh Go. Để khỏi phải đặt lại biến trong mỗi shell, sách gợi ý đưa nó vào file khởi tạo shell; ví dụ là `.bashrc` trên nhiều hệ Unix-like và `.bash_profile` với Git Bash trên Windows. Tên file phụ thuộc shell và hệ điều hành. Sách giả định Bash-like shell, còn lựa chọn text editor hay IDE để lại cho người học.

Sách xác minh Git bằng `git --version`, rồi khởi tạo repository local tại gốc bằng `git init .`. Thư mục `.git` lưu metadata nội bộ và không cần sửa tay; các thay đổi được commit bằng Git CLI trong lúc học. Git là hệ thống quản lý phiên bản, còn GitHub là dịch vụ lưu trữ và cộng tác. Sách để việc tạo repository remote đến chương CI.

Trong cách tổ chức này, gốc repository có thể chứa nhiều dự án ngôn ngữ, còn gốc module Go nằm trong `go/`. Hai gốc thư mục đó không bắt buộc trùng nhau.

Phần Go của chương dùng Go 1.17, kiểm tra bằng `go version`, đặt `GO111MODULE=on` và đặt `GOPATH` thành chuỗi rỗng trong shell. Từ thư mục `go/`, sách chạy `go mod init tdd`, tạo `go.mod` với module path `tdd` và dòng `go 1.17`. Đây là ví dụ học tập trong giai đoạn cách quản lý package đang chuyển từ `GOPATH` sang module; nó không đặt module dưới `go/src`. Module mode đã mặc định bật từ Go 1.16, nên dự án mới không cần ép `GO111MODULE=on` hay xóa `GOPATH`. Hãy dùng module path thật của dự án và phiên bản Go mà dự án hỗ trợ. `GOPATH` vẫn có vai trò như module cache và thư mục mặc định cho binary cài bằng `go install`, nhưng không còn là ranh giới bắt buộc của source project.

Appendix A của *Build an Orchestrator in Go* cho một project local khác: tạo `$HOME/cube`, vào thư mục ấy rồi chạy `go mod init cube`. Kết quả là `go.mod` nằm ở gốc module và khai báo `module cube`; lệnh này không tự sinh `main.go` hay package. Với package ở thư mục con `internal/node`, đường dẫn import được ghép thành `cube/internal/node`. Tên `cube` tiện cho bài tập local, nhưng module định phát hành như dependency nên dùng path ổn định theo repository, chẳng hạn `github.com/acme/cube`. Module path là tiền tố import, không phải đường dẫn local như `$HOME/cube`.

Phụ lục này ghi code đã được thử với Go 1.20, 1.19 và 1.16; listing Linux dùng archive Go 1.21.6. Đây là thông tin theo ấn bản, không phải ma trận hỗ trợ hiện tại, còn các bước cài riêng theo hệ điều hành là hướng dẫn thiết lập chứ không phải quy tắc module. Cam kết Go 1 nói rằng chương trình tuân theo đặc tả Go 1 tiếp tục compile/chạy theo cam kết tương thích của các bản Go về sau; điều đó không làm mọi dependency, công cụ hay project tương thích với mọi toolchain, nhất là khi project khai báo phiên bản tối thiểu riêng. Hãy đọc dòng `go` trong `go.mod`, yêu cầu của dependency và CI trước khi chọn phiên bản. Nếu cần cài hoặc gỡ Go, dùng hướng dẫn chính thức hiện hành cho đúng hệ điều hành và kiểm tra `GOROOT` trước khi xóa.

Appendix A, pp.257–258, nhắc lại Go 1.17 và làm rõ rằng IDE cần toolchain Go được cài riêng, rồi được cấu hình để gọi khi build, chạy, test hoặc debug. Giữ nguyên nguyên tắc phân biệt IDE với toolchain; các phiên bản và bước cài theo hệ điều hành trong sách chỉ phản ánh thời điểm xuất bản. Hướng dẫn cài Go hiện hành được dẫn từ trang chính thức.

Kết quả build còn có thể bị ảnh hưởng bởi `replace`, `go.work`, biến môi trường, toolchain, platform, build tags và CGO. Vì vậy, “đã commit `go.sum`” là một phần của quy trình tái lập, không phải bằng chứng duy nhất rằng hai máy chắc chắn tạo ra binary byte-for-byte giống nhau.

## Theo một dependency từ mã nguồn đến build list

Ta lần lại ứng dụng API:

1. `cmd/api/main.go` import `example.com/acme/shop/internal/catalog`.
2. Go tìm module root chứa package đó bằng `go.mod` gần nhất; ở đây là `shop/go.mod`.
3. Import path khớp module path `example.com/acme/shop` cộng thư mục `internal/catalog`.
4. Quy tắc `internal` cho phép caller ở `cmd/api` vì cả hai nằm trong cây `shop`.
5. Nếu `catalog` import dependency ngoài, Go đọc module graph, giải `require` theo MVS rồi xác minh checksum cần thiết.
6. Nếu workspace đang hoạt động và liệt kê module local tương ứng, source local có thể thay cho phiên bản registry khi phân giải module.
7. Nếu tắt workspace, Go quay về module graph được khai báo và dependency có thể tải từ nguồn module đã cấu hình.

Thay đúng một điều kiện: chuyển CLI sang repo/module `shop-cli`, rồi để nó import `example.com/acme/shop/internal/catalog`. Import không hợp lệ vì caller đã ra ngoài cây cha được phép của `internal`. Nếu CLI cần thư viện ấy độc lập, ta phải thiết kế package công khai và phát hành nó, hoặc giữ CLI trong cùng cây/module. Thêm một `replace` không làm mất quy tắc `internal`; nó đổi source được phân giải, không cấp thêm quyền import.

## Khi nào nên chọn từng cách?

| Tình huống | Lựa chọn thường hợp lý | Chi phí cần tính |
| --- | --- | --- |
| API và CLI phát hành cùng sản phẩm, chia sẻ code nội bộ | Một module, nhiều package; `cmd` cho executable và `internal` cho implementation riêng | Giữ package có trách nhiệm rõ, tránh phụ thuộc vòng |
| Thư viện có người dùng ở nhiều repo và lịch phát hành riêng | Module riêng với path và phiên bản ổn định | Tương thích API, tags, dependency và hỗ trợ nâng cấp |
| Đang sửa ứng dụng cùng thư viện ở hai module local | `go.work` trong môi trường phát triển | Bảo đảm CI/release cũng kiểm tra đường build không dựa vào source local |
| Cần thử thay đổi local ngắn hạn trong một module | `replace` có phạm vi rõ | Có thể che khác biệt với module đã xuất bản; phải kiểm tra trước release |

Một module lớn không tự động là monolith xấu; nhiều module không tự động là kiến trúc tốt. Hãy đặt ranh giới theo quyền sở hữu, hợp đồng import và nhịp phát hành mà nhóm thật sự cần. Mỗi module mới là một lời hứa về đường dẫn, phiên bản và cách người khác nâng cấp.

## Tự kiểm tra

Một nhóm có `shop`, `catalog-lib` và `shop-cli`. `shop` cùng `shop-cli` cần dùng `catalog-lib`. Nhóm đang sửa cả ba repo local và muốn chạy thử trước khi phát hành thư viện. Sau đó, CI cần xác nhận `shop-cli` cài được chỉ từ dependency đã phát hành. Nên dùng cấu hình nào cho từng giai đoạn, và đâu là ranh giới không thể giải quyết chỉ bằng `replace`?

**Gợi ý trả lời:** Trong phát triển, nếu ba phần đã là ba module có nhịp phát hành riêng, một `go.work` có thể trỏ đến cả ba để thử thay đổi cùng lúc. Với một thử nghiệm cục bộ hẹp, `replace` trong module chính cũng có thể trỏ đến source của `catalog-lib`; cần nhớ nó chỉ thay cách phân giải source và không tự thêm dependency. Khi kiểm tra kiểu người dùng bên ngoài, CI nên tắt workspace hoặc chạy trong checkout không dùng `go.work`, đồng thời bỏ replacement local ngoài dự kiến để lấy phiên bản được khai báo trong graph. Nếu `catalog-lib` đặt dưới `internal` của `shop`, `shop-cli` ở module ngoài vẫn không được import package đó; cần chuyển chức năng cần chia sẻ thành API công khai hoặc đổi ranh giới module.

## Tài liệu đối chiếu

- *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, chương 0, “Introduction and Setup”, tr. 33–40; trang 41 là trang mở đầu Part I và trang 42 để trắng; chương 5, “Packages and Modules in Go”, tr. 95–104; chương 7, “Modules in Python”, PDF tr. 121–124 để phân biệt nghĩa module theo ngôn ngữ; Appendix A, tr. 257–258, về Go toolchain và IDE; Appendix B, mục Go, tr. 259–260. *Build an Orchestrator in Go*, Appendix A.1–A.2, PDF pp. 420–422, về Go 1.x, cài Linux theo archive và khởi tạo `go.mod`; pp. 423–427 là index, chỉ dùng để tra cứu. Các phần JavaScript, Python và phụ lục được đọc để xác định phạm vi nhưng không chuyển cơ chế riêng của chúng vào bài Go.
- [Go Modules Reference](https://go.dev/ref/mod): module root, package path, module graph, MVS, `go.mod`, `go.sum`, `replace` và workspace.
- [Organizing a Go module](https://go.dev/doc/modules/layout): tổ chức package, executable và thư mục `internal`.
- [Go module version numbers](https://go.dev/doc/modules/version-numbers) và [Major version suffixes](https://go.dev/doc/modules/major-version): Semantic Versioning và import path cho v2 trở lên.
- [Managing dependencies](https://go.dev/doc/modules/managing-dependencies), [Go workspaces](https://go.dev/doc/tutorial/workspaces) và [Go toolchains](https://go.dev/doc/toolchain): lệnh module, workspace và chọn toolchain.
- [Download and install Go](https://go.dev/doc/install): hướng dẫn cài đặt theo hệ điều hành và xác nhận phiên bản bằng `go version`.
- [Managing Go installations](https://go.dev/doc/manage-install): quản lý nhiều toolchain Go và quy trình gỡ cài đặt.
- [Go 1 and the Future of Go Programs](https://go.dev/doc/go1compat): phạm vi của cam kết tương thích Go 1.
- [Go 1.16 release notes](https://go.dev/doc/go1.16): module mode mặc định.
