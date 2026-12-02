/**
 * Deteksi otomatis apakah suatu produk berstatus PO (Pre-Order) atau Ready Stok.
 * Aturan:
 * - Mengandung kata "Custom" (misal: "Batik Custom", "Gamis Custom") -> PO
 * - Mengandung kata "PO" (berdiri sendiri / boundary, misal: "PO", "PO BATIK", "[PO]", "PO-01") -> PO
 * - Kata "POLOS", "PORSI", "POTONG", dsb TIDAK dianggap PO.
 * - Mengandung "Pre-Order" atau "Preorder" -> PO
 * Default jika tidak memenuhi kriteria: 'Ready Stok'
 */
export function detectStatusOrder(namaProduk = '', sku = '') {
  const combined = `${namaProduk || ''} ${sku || ''}`;

  if (/\bcustom\b/i.test(combined)) return 'PO';
  if (/\bpre[\s-_]?order\b/i.test(combined)) return 'PO';
  if (/\bpreorder\b/i.test(combined)) return 'PO';
  if (/\bPO\b/i.test(combined)) return 'PO';
  if (/\bPO[-_/\s]?\d+/i.test(combined)) return 'PO';

  return 'Ready Stok';
}

/**
 * Deteksi otomatis apakah suatu produk merupakan tipe Bundle / Satu Setel atau Single.
 * Aturan:
 * - SKU mengandung awalan 'SET-' atau pola bundle setelan (misal 'SET-BP-...', 'SETELAN')
 * - Nama mengandung 'Satu Setel', '1 Set', 'Setelan', 'Setel', 'Bundle', 'Paket'
 * - Default: 'Single'
 */
export function detectBundleSet(namaProduk = '', sku = '') {
  const combined = `${namaProduk || ''} ${sku || ''}`;

  if (/^SET-/i.test(sku?.trim() || '')) return 'Satu Setel';
  if (/\b(satu\s*setel|1\s*setel|1\s*set|setelan|bundle|paket)\b/i.test(combined)) return 'Satu Setel';

  return 'Single';
}

/**
 * Deteksi SKU Induk otomatis dengan menghapus akhiran ukuran/varian pakaian.
 */
export function detectSkuInduk(sku = '') {
  let s = String(sku || '').trim().toUpperCase();
  if (!s) return '';

  if (s.startsWith('RSG-')) {
    s = s.substring(4);
  }

  const SIZE_PATTERN = '(?:[2-8]XL|X{1,5}L|[2-3]XS|XXS|XS|S|M|L|ALL[\\s_-]?SIZE|FREE[\\s_-]?SIZE|JUMBO|NO\\.?[-_\\s]?(?:[1-9]|[1-4]\\d|50)|(?:[1-9]|[1-4]\\d|50))';

  if (/^SET[-_]/i.test(s)) {
    const midSizeRe = new RegExp(`[-_](?:(?:SIZE|UK)[-_])?${SIZE_PATTERN}(?=-(?:CLN|ROK|CELANA|JLB|RMP|BAWAHAN)-)`, 'i');
    s = s.replace(midSizeRe, '');
  }

  const endSizeRe = new RegExp(`[-_\\s]+(?:(?:SIZE|UK)[-_\\s]+)?${SIZE_PATTERN}$`, 'i');
  const stripped = s.replace(endSizeRe, '').replace(/[-_]+$/, '').trim();

  return (stripped.length >= 2 ? stripped : s).slice(0, 255);
}

