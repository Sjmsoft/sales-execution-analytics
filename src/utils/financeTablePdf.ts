import { getCachedCompanyDetails } from "../services/companyDetailsService";

export interface FinanceTablePdfOptions {
  title: string;
  subtitle?: string;
  fileName: string;
  headers: string[];
  rows: string[][];
  totalsText?: string;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const idx = dataUrl.indexOf(",");
  const b64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function buildSinglePageJpegPdf(jpegBytes: Uint8Array, imgW: number, imgH: number): Uint8Array {
  const pageW = 841.89; // A4 Landscape pt
  const pageH = 595.28;
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [0];
  let cursor = 0;

  const push = (data: string | Uint8Array) => {
    const arr = typeof data === "string" ? enc.encode(data) : data;
    parts.push(arr);
    cursor += arr.length;
  };
  const startObj = (id: number) => {
    offsets[id] = cursor;
    push(`${id} 0 obj\n`);
  };

  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  startObj(1);
  push("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  startObj(2);
  push("<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
  startObj(3);
  push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`);
  startObj(4);
  push(`<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`);
  push(jpegBytes);
  push("\nendstream\nendobj\n");

  const content = `q\n${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm\n/Im0 Do\nQ\n`;
  startObj(5);
  push(`<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);

  const xrefOffset = cursor;
  push("xref\n0 6\n0000000000 65535 f \n");
  for (let i = 1; i <= 5; i++) {
    push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);

  const out = new Uint8Array(cursor);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

/**
 * Generates and downloads a branded A4 Landscape PDF table (zero external dependencies).
 */
export function downloadFinanceTablePdf(opts: FinanceTablePdfOptions): void {
  const company = getCachedCompanyDetails();
  const W = 1754;
  const H = 1240; // A4 Landscape @ 150dpi
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Brand header
  const grad = ctx.createLinearGradient(0, 0, W, 140);
  grad.addColorStop(0, "#064e3b");
  grad.addColorStop(1, "#0284c7");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, 140);

  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = "bold 16px Arial, sans-serif";
  ctx.fillText((company.companyName || "PEN EDGE LIMITED").toUpperCase(), 48, 46);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 32px Arial, sans-serif";
  ctx.fillText(opts.title, 48, 92);

  if (opts.subtitle) {
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.font = "17px Arial, sans-serif";
    ctx.fillText(opts.subtitle, 48, 122);
  }

  let y = 166;
  if (opts.totalsText) {
    ctx.fillStyle = "#f0fdf4";
    ctx.fillRect(48, y, W - 96, 44);
    ctx.strokeStyle = "#bbf7d0";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(48, y, W - 96, 44);
    ctx.fillStyle = "#065f46";
    ctx.font = "bold 17px Arial, sans-serif";
    ctx.fillText(opts.totalsText, 64, y + 28);
    y += 58;
  }

  const colCount = Math.max(1, opts.headers.length);
  const tableW = W - 96;
  const colW = tableW / colCount;

  // Table header
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(48, y, tableW, 38);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 14px Arial, sans-serif";
  opts.headers.forEach((h, i) => {
    ctx.fillText(h.slice(0, 22).toUpperCase(), 58 + i * colW, y + 24);
  });
  y += 38;

  const maxRows = Math.min(opts.rows.length, 30);
  const rowH = 30;
  for (let rIdx = 0; rIdx < maxRows; rIdx++) {
    const row = opts.rows[rIdx];
    if (rIdx % 2 === 1) {
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(48, y, tableW, rowH);
    }
    ctx.fillStyle = "#1e293b";
    ctx.font = "13.5px Arial, sans-serif";
    row.forEach((cell, cIdx) => {
      const maxChars = Math.max(10, Math.floor(colW / 7.5));
      ctx.fillText(String(cell ?? "").slice(0, maxChars), 58 + cIdx * colW, y + 20);
    });
    y += rowH;
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(48, y);
    ctx.lineTo(W - 48, y);
    ctx.stroke();
  }

  if (opts.rows.length > maxRows) {
    ctx.fillStyle = "#64748b";
    ctx.font = "italic 14px Arial, sans-serif";
    ctx.fillText(
      `Showing first ${maxRows} of ${opts.rows.length} rows on this PDF page. Use Export CSV for the complete dataset.`,
      58,
      y + 24
    );
  }

  // Footer
  ctx.fillStyle = "#94a3b8";
  ctx.font = "13px Arial, sans-serif";
  ctx.fillText(
    `Generated on ${new Date().toLocaleString("en-NG")} • ${company.companyName || "Pen Edge Limited"} Finance & Accounts Hub`,
    48,
    H - 28
  );

  const jpegBytes = dataUrlToBytes(canvas.toDataURL("image/jpeg", 0.9));
  const pdfBytes = buildSinglePageJpegPdf(jpegBytes, W, H);
  const buf = pdfBytes.buffer.slice(pdfBytes.byteOffset, pdfBytes.byteOffset + pdfBytes.byteLength) as ArrayBuffer;
  const blob = new Blob([buf], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = opts.fileName.endsWith(".pdf") ? opts.fileName : `${opts.fileName}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}
