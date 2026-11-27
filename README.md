# Theo dõi cho thuê (nội bộ team Leasing)

Web nội bộ: hợp đồng và phụ lục, tuổi nợ, cọc so với phải thu, biên bản vi phạm. Stack: Vite + React + TypeScript, Supabase (Postgres + đăng nhập), Vercel.

**Dữ liệu hợp đồng không nằm trong repo.** Repo chỉ chứa code và cấu trúc bảng. Dữ liệu thật nằm trong Supabase, truy cập bằng đăng nhập, mỗi bảng bật RLS.

## 1. Supabase (làm trước)

1. Tạo project tại supabase.com. Chọn region gần Việt Nam (Singapore). Đặt mật khẩu database mạnh.
2. **SQL Editor** → dán toàn bộ `supabase/schema.sql` → Run.
3. Thêm người được phép dùng (email phải trùng email đăng nhập):
   ```sql
   insert into public.allowed_users (email) values ('ban@congty.com'), ('dong-nghiep@congty.com');
   ```
4. **Authentication → Sign In / Providers → Email**: tắt **Allow new users to sign up** (chỉ mời, không tự đăng ký). Bật MFA nếu gói cho phép.
5. **Authentication → Users → Add user**: tạo tài khoản cho từng người trong danh sách ở bước 3 (email + mật khẩu, tick Auto Confirm).
6. Nạp dữ liệu hợp đồng: mở file `supabase/seed.private.sql` (file này **không** commit lên git) → dán vào SQL Editor → Run. Chạy một lần; chạy lại sẽ nhân đôi dòng.
7. **Project Settings → API**: copy `Project URL` và khóa `anon public`. Không bao giờ dùng khóa `service_role` trong web.

## 2. Chạy thử trên máy

```bash
cp .env.example .env.local      # điền VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY
npm install
npm run dev                     # http://localhost:5173
npm test                        # 15 test cho logic tính toán
```

## 3. GitHub

Tạo repo **Private** rỗng, rồi:

```bash
git init -b main
git add .
git status                      # kiểm tra: KHÔNG có seed.private.sql, .env*, node_modules
git commit -m "Khởi tạo web theo dõi cho thuê"
git remote add origin git@github.com:<tài-khoản>/<tên-repo>.git
git push -u origin main
```

## 4. Vercel

1. Vercel → Add New → Project → import repo vừa tạo. Framework tự nhận Vite.
2. **Environment Variables**: thêm `VITE_SUPABASE_URL` và `VITE_SUPABASE_ANON_KEY`.
3. Deploy. `vercel.json` đã có rewrite cho SPA, chặn nhúng iframe và `noindex`.
4. Supabase → Authentication → URL Configuration: đặt Site URL là địa chỉ Vercel.

## Lưu ý vận hành

- **Gói dịch vụ:** Vercel Hobby chỉ cho dùng phi thương mại; dùng cho công việc công ty thì cần gói Pro. Supabase Free tự tạm dừng sau 1 tuần không truy cập và không có sao lưu; dữ liệu công nợ nên dùng gói Pro (có sao lưu hằng ngày). Kiểm tra giá hiện hành trước khi quyết.
- **Bảo mật:** khóa `anon` nằm trong bundle web là bình thường; an toàn dựa vào RLS (`public.is_allowed()` kiểm tra email trong `allowed_users`). Thêm bảng mới thì phải bật RLS và tạo policy tương tự.
- **Nhập liệu:** sổ công nợ và doanh thu nạp bằng CSV/Excel ở màn Nhập liệu (có file mẫu). Phạt chỉ nhập ở Lập biên bản, không nạp qua sổ để tránh tính hai lần.
- **Điều khoản:** mỗi hợp đồng/phụ lục là một dòng hiệu lực theo thời gian (`contract_terms`). Thêm phụ lục ở hồ sơ gian hàng, dòng cũ chỉ bị rút ngày kết thúc.
- **Lãi chậm trả:** chỉ tính sau ân hạn. Lãi = còn nợ × lãi suất ngày × (số ngày quá hạn − ngày ân hạn), âm thì bằng 0. Mặc định 0,05%/ngày, ân hạn 15 ngày, sửa theo từng hợp đồng trong form điều khoản.
- **Chia sẻ doanh thu theo bậc:** hỗ trợ bậc theo doanh thu từng tháng (cột `tiers`) và bậc theo tăng trưởng so với cùng tháng năm trước (cột `growth_tiers`, cần nạp doanh thu cùng kỳ năm trước ở Nhập liệu). Hiện chỉ seed điền được hai cột này; form điều khoản chưa sửa được chúng.
- **Cần Legal/kế toán xác nhận:** mức phạt trong `src/lib/penalties.ts` (đọc từ bản quét); phạt tính lần 1/2/3 theo cả thời gian hay theo tháng.
