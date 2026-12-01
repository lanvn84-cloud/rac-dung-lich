# Rác Đúng Lịch · Vận hành thu gom và thu phí

Phiên bản dành cho công ty dịch vụ, kế toán, điều phối, nhân viên thu gom và hộ dân. Hồ sơ, ca, kỳ phí, sao kê, phiếu thu và nhật ký nằm trong cơ sở dữ liệu của môi trường triển khai. Tài khoản mỗi công ty đăng nhập bằng mã công ty và email. Công ty cấp lời mời liên kết một lần cho từng nhân viên và hộ.

## Chạy và kiểm thử

Yêu cầu Node.js 20 trở lên và Python 3 cho SQLite cục bộ.

    npm test
    npm run build
    npm start

Mặc định máy chủ cục bộ lắng nghe ở cổng 3210 và tạo cơ sở dữ liệu SQLite. Đặt RDL_DB để dùng file riêng. Worker dùng bản dựng dist/server/index.js cùng DB binding và migration trong drizzle. Vercel dùng thư mục gốc operations và biến môi trường DATABASE_URL hoặc POSTGRES_URL của một cơ sở dữ liệu Neon riêng. Điểm kiểm tra sẵn sàng là GET /api/health. Có thể đặt REGISTRATION_CODE để giới hạn mở công ty trong giai đoạn triển khai thử.

## Hướng dẫn theo vai trò

Mở /huong-dan trong ứng dụng. Quản trị bắt đầu từ Thiết lập. Điều phối dùng Tuyến & ca và Tiến độ. Nhân viên mở Ca được giao, Thu phí theo kỳ hoặc Tiền mặt của tôi. Kế toán xác nhận theo sao kê ở Đối soát và chốt tiền ở Bàn giao. Hộ dân liên kết qua lời mời, xem lịch, thanh toán và mở phiếu thu từ lịch sử.

Kế toán dùng Chốt đối soát ở Kỳ phí sau khi hoàn tất xác nhận, xử lý chênh lệch và nhận đủ tiền mặt. Hệ thống lưu số chốt, người thực hiện và thời điểm. Các khoản công nợ vẫn được theo dõi sau khi chốt.

## Quy tắc ghi sổ

- QR do công ty cấu hình. Mã gồm tài khoản thụ hưởng, số VND còn phải thu và mã tham chiếu của phiếu. Xem trước QR để kiểm tra tài khoản trước khi hướng dẫn hộ.
- Việc hộ báo đã chuyển tạo yêu cầu chờ xác nhận. Kế toán đối chiếu theo sao kê và chỉ ghi phiếu thu khi đã nhận. QR tại hộ lưu người hỗ trợ, chuyển khoản vẫn về công ty.
- Tiền mặt được ghi nhận khi nhân viên thực nhận và được bàn giao theo từng phiếu. Hồ sơ nhân viên đã ngừng quyền vẫn xuất hiện ở bàn giao nếu có tiền đã thu.
- Giao dịch thừa, thiếu, sai nội dung và phiếu đảo đều có dấu vết. Mã sao kê được dùng một lần trong mỗi công ty. Chỉnh sai lệch thực hiện sau khi đối chiếu chứng từ.
- Các dòng báo cáo là dữ liệu đã phân quyền. Mốc thời gian để lọc phụ thuộc loại báo cáo. Ứng dụng ghi nhận phiếu thu nghiệp vụ, chưa tích hợp phát hành hóa đơn điện tử hoặc nhận xác nhận ngân hàng tự động.

## Kịch bản nghiệm thu có thể chạy lại

Bộ kiểm thử tự tạo hai công ty độc lập, năm vai trò, bốn hộ, một kỳ và ca trong kỳ. Phát sinh 215.000 đ. Ba hộ trả 170.000 đ, gồm 115.000 đ chuyển khoản và 55.000 đ tiền mặt đã bàn giao. Còn một hộ 45.000 đ. Kịch bản kiểm thử nộp trùng, sai mã chuyển khoản, nộp thiếu và thừa, hoàn 5.000 đ, bàn giao hai lần, đảo phiếu, thu hồi quyền, lọc và xuất CSV.

Thông tin và số tiền trong kiểm thử là dữ liệu giả. Không có chuyển tiền qua ngân hàng trong quá trình kiểm thử.

