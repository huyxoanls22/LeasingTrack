// Danh mục phạt trích từ Nội quy gian hàng 2025 (mục 4.2). Số đọc từ bản quét OCR, chưa đối chiếu bản gốc.
// Mỗi mục: mức phạt (đồng) cho lần 1, lần 2, từ lần 3 trở đi. 0 nghĩa là chỉ lập biên bản/nhắc nhở.
export interface Violation {
  code: string;
  label: string;
  amounts: [number, number, number];
  action: [string, string, string];
}

export const VIOLATIONS: Violation[] = [
  {
    code: "hours_open_close",
    label: "Đóng cửa trước 22:00 hoặc mở cửa sau 09:30",
    amounts: [0, 500_000, 1_000_000],
    action: ["Lập biên bản, gửi công văn nhắc nhở", "Lập biên bản, công văn nhắc nhở và phạt", "Lập biên bản, công văn nhắc nhở và phạt mỗi lần"],
  },
  {
    code: "hours_outside",
    label: "Làm việc ngoài khung giờ quy định, chưa đăng ký với LWA",
    amounts: [0, 0, 500_000],
    action: ["Lập biên bản, gửi công văn nhắc nhở", "Lập biên bản, gửi công văn nhắc nhở", "Lập biên bản, gửi công văn và phạt mỗi lần"],
  },
  {
    code: "electric_off",
    label: "Không tắt thiết bị điện trước khi ra về",
    amounts: [0, 0, 1_000_000],
    action: ["Nhắc nhở", "Lập biên bản", "Lập biên bản, gửi công văn và phạt mỗi lần"],
  },
  {
    code: "electric_unsafe",
    label: "Điện quá tải, ổ cắm hoặc dây điện không an toàn",
    amounts: [1_000_000, 2_000_000, 2_000_000],
    action: ["Lập biên bản, công văn, phạt; có thể cắt điện nếu cần an toàn", "Lập biên bản, phạt, cắt điện, yêu cầu cam kết", "Như lần 2"],
  },
  {
    code: "fire_safety",
    label: "Nấu nướng ngoài mục đích kinh doanh, đốt hương, che chắn PCCC, kho bừa bộn",
    amounts: [0, 2_000_000, 2_000_000],
    action: ["Lập biên bản, công văn, đưa ra thời hạn sửa", "Lập biên bản, công văn, phạt và đòi bồi thường chi phí dọn", "Như lần 2, có thể niêm phong gian hàng"],
  },
  {
    code: "other",
    label: "Vi phạm khác (nhập mức phạt thủ công)",
    amounts: [0, 0, 0],
    action: ["Xử lý theo đánh giá của LWA", "Xử lý theo đánh giá của LWA", "Xử lý theo đánh giá của LWA"],
  },
];

export const violationByCode = (code: string): Violation | undefined => VIOLATIONS.find((v) => v.code === code);
export const amountFor = (v: Violation, level: number): number => v.amounts[Math.min(Math.max(level, 1), 3) - 1];
