# VNI Glass Keyboard (Android 12+ Soft Light Glass IME)

Ứng dụng bàn phím Android hỗ trợ:
- **Bộ gõ VNI chuẩn Laban Key**: bỏ dấu tự do, kiểu mới (`hòa/thúy`) & cũ (`hoà/thuý`), lặp số trả về chữ số, gõ tắt (`ko`, `dc`, `vn`, `tphcm`...).
- **Tiên đoán song ngữ Việt & Anh**: gợi ý không cần gõ dấu trước và tiên đoán từ tiếp theo sau phím Space.
- **Nền Blur thời gian thực 1 tầng (`Window.setBackgroundBlurRadius`)**: mặc định `28px` nhẹ máy 120Hz, kèm phong cách **Xiaomi HyperOS 4 Soft Light Glass** & hiệu ứng tán xạ viền kính.
- **Thao tác nâng cao**: popup phóng to phím khi ấn, đè phím trượt chọn dấu/ký tự (độ trễ tùy chỉnh), đè Space di chuyển con trỏ, đè Backspace xóa nhanh tăng tốc, bảng **Chọn văn bản (`‹I›`)**, chỉnh kích cỡ nút bấm `82%–122%`.

## Cách build file `.apk` tự động trên GitHub (không cần cài Android Studio)

### Cách 1: Giải nén rồi đẩy lên GitHub (nhanh nhất)
1. Tạo 1 repository mới trên GitHub.
2. Giải nén `vni_glass_keyboard_android.zip` và upload toàn bộ thư mục (bao gồm `.github/workflows/auto-unzip-build.yml`).
3. Vào tab **Actions** → chọn workflow **Auto Unzip & Build VNI Glass APK** → chờ ~1 phút → tải artifact **VniGlassKeyboard-APK** (`app-debug.apk`) về cài lên máy.

### Cách 2: Upload thẳng file `.zip` (Auto-Unzip Workflow)
1. Upload trực tiếp file `vni_glass_keyboard_android.zip` vào thư mục gốc của repo GitHub.
2. Tạo file `.github/workflows/auto-unzip-build.yml` trên GitHub và dán nội dung workflow từ file `.github/workflows/auto-unzip-build.yml` trong gói này.
3. Workflow sẽ tự động giải nén `.zip`, cài Gradle 8.7 + JDK 17 và xuất ra file `app-debug.apk`.
