/**
 * RFC-4180 compliant CSV export utility with UTF-8 BOM for Excel & Google Sheets compatibility
 * and CWE-1236 formula injection neutralization.
 */

const PLAIN_NUMBER_RE = /^-?\d+(?:\.\d+)?$/;
const FORMULA_TRIGGER_RE = /^[\s]*[=+\-@\t\r]/;

export function escapeCsvField(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }

  let str = String(value);

  // Neutralize spreadsheet formula triggers on non-numeric strings (CWE-1236)
  if (
    typeof value !== 'number' &&
    !PLAIN_NUMBER_RE.test(str.trim()) &&
    FORMULA_TRIGGER_RE.test(str)
  ) {
    str = `'${str}`;
  }

  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvContent(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map(escapeCsvField).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvField).join(','));
  // Prepend UTF-8 BOM so Excel opens special characters (like ••1234 or currency symbols) cleanly
  return '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
}

export function downloadCsv(filename: string, headers: string[], rows: unknown[][]): void {
  if (typeof window === 'undefined') return;
  const csv = buildCsvContent(headers, rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
