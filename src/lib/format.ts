export const vnd = (n: number | null | undefined): string =>
  n == null || Number.isNaN(n) ? "—" : Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** triệu đồng, 1 chữ số thập phân, dấu phẩy */
export const tr = (n: number, dec = 1): string => (n / 1e6).toFixed(dec).replace(".", ",") + " tr";

export const num = (n: number, dec = 2): string =>
  (Math.round(n * 10 ** dec) / 10 ** dec).toString().replace(".", ",");

export const fmtDate = (iso: string | null | undefined): string => {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};

/** dd/mm/yyyy -> yyyy-mm-dd, hoặc null nếu sai */
export const parseDate = (s: string): string | null => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s).trim());
  if (!m) return null;
  const d = +m[1], mo = +m[2], y = +m[3];
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return t.toISOString().slice(0, 10);
};

/** "1.234.567,5" hoặc "1234567.5" -> số */
export const parseNum = (s: string | number): number => {
  if (typeof s === "number") return s;
  const t = String(s).trim().replace(/\s/g, "");
  if (!t) return NaN;
  // có cả dấu chấm và phẩy: chấm là hàng nghìn
  if (t.includes(",") && t.includes(".")) return parseFloat(t.replace(/\./g, "").replace(",", "."));
  if (t.includes(",")) return parseFloat(t.replace(",", "."));
  // nhiều dấu chấm: hàng nghìn
  if ((t.match(/\./g) || []).length > 1) return parseFloat(t.replace(/\./g, ""));
  // một dấu chấm + đúng 3 chữ số sau: coi là hàng nghìn (vd 15.000)
  if (/^\d{1,3}\.\d{3}$/.test(t)) return parseFloat(t.replace(".", ""));
  return parseFloat(t);
};

const clean = (s: string | number, extra: RegExp): string => String(s).trim().replace(/\s/g, "").replace(extra, "");

/**
 * Số tiền: "1.234.567", "1,234,567", "1.234.567,5", "1,234,567.89", "500.000đ", "0,05".
 * Từ chối chuỗi lạ (NaN) thay vì đọc phần đầu: "15tr", "12abc", "1,00,000".
 * Một dấu phân cách + đúng 3 chữ số sau và phần trước bắt đầu bằng 1-9 (tối đa 3 chữ số) là hàng nghìn ("15.000", "500,000").
 * Số lẻ nhỏ như "0.125" hoặc "0,05" là phần thập phân.
 */
export const parseMoney = (s: string | number): number => {
  if (typeof s === "number") return s;
  const t = clean(s, /(đ|vnđ|vnd)$/i);
  if (!/^-?[\d.,]+$/.test(t) || /^-?[.,]|[.,]$/.test(t)) return NaN;
  const neg = t.startsWith("-");
  const u = neg ? t.slice(1) : t;
  const sign = neg ? -1 : 1;
  const hasDot = u.includes("."), hasComma = u.includes(",");
  if (hasDot && hasComma) {
    const decimalIsComma = u.lastIndexOf(",") > u.lastIndexOf(".");
    const re = decimalIsComma ? /^\d{1,3}(\.\d{3})*,\d+$/ : /^\d{1,3}(,\d{3})*\.\d+$/;
    if (!re.test(u)) return NaN;
    return sign * parseFloat(decimalIsComma ? u.replace(/\./g, "").replace(",", ".") : u.replace(/,/g, ""));
  }
  const sep = hasDot ? "." : hasComma ? "," : "";
  if (!sep) return /^\d+$/.test(u) ? sign * parseFloat(u) : NaN;
  const parts = u.split(sep);
  if (parts.length > 2) {
    // nhiều dấu giống nhau: phải là nhóm nghìn chuẩn
    return /^\d{1,3}(\.\d{3})+$/.test(u.replace(/,/g, ".")) ? sign * parseFloat(parts.join("")) : NaN;
  }
  if (/^[1-9]\d{0,2}$/.test(parts[0]) && /^\d{3}$/.test(parts[1])) return sign * parseFloat(parts.join(""));
  return /^\d+$/.test(parts[0]) && /^\d+$/.test(parts[1]) ? sign * parseFloat(parts[0] + "." + parts[1]) : NaN;
};
