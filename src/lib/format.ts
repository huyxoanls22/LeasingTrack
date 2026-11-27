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
