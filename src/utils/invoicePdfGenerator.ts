import penEdgeLogoUrl from "../assets/pen-edge-logo.png";
import type { CompiledSalesInvoice } from "../services/invoiceEmailService";
import {
  formatCompanyAddressLines,
  getCachedCompanyDetails,
  loadCompanyDetails,
} from "../services/companyDetailsService";

export interface GeneratedInvoicePdf {
  fileName: string;
  base64Content: string;
  blob: Blob;
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof Image === "undefined") {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function dataUrlToUint8Array(dataUrl: string): {
  bytes: Uint8Array;
  base64: string;
} {
  const commaIdx = dataUrl.indexOf(",");
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, base64 };
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Wraps raw RGB JPEG bytes into a spec-compliant single-page A4 PDF-1.4 binary.
 */
function buildSinglePageJpegPdf(
  jpegBytes: Uint8Array,
  imgWidthPx: number,
  imgHeightPx: number
): Uint8Array {
  const encoder = new TextEncoder();
  const pageW = 595.28; // A4 width in PostScript points
  const pageH = 841.89; // A4 height in PostScript points

  const chunks: Uint8Array[] = [];
  let offset = 0;
  const pushBytes = (arr: Uint8Array) => {
    chunks.push(arr);
    offset += arr.length;
  };
  const pushStr = (str: string) => {
    pushBytes(encoder.encode(str));
  };

  // PDF-1.4 Header + binary marker
  pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xff, 0xff, 0xff, 0xff, 0x0a]));

  const objOffsets: number[] = [];

  // Object 1: Catalog
  objOffsets.push(offset);
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // Object 2: Pages
  objOffsets.push(offset);
  pushStr("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  // Object 3: Page
  objOffsets.push(offset);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  // Object 4: JPEG Image XObject (/DCTDecode)
  objOffsets.push(offset);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgWidthPx} /Height ${imgHeightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr("\nendstream\nendobj\n");

  // Object 5: Content Stream scaling image across full A4 sheet
  const contentStream = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
  objOffsets.push(offset);
  pushStr(
    `5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`
  );

  // Cross-reference table (strictly 20 bytes per entry)
  const xrefStart = offset;
  pushStr(`xref\n0 ${objOffsets.length + 1}\n0000000000 65535 f \n`);
  for (const off of objOffsets) {
    pushStr(`${String(off).padStart(10, "0")} 00000 n \n`);
  }

  // Trailer
  pushStr(
    `trailer\n<< /Size ${objOffsets.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`
  );

  const out = new Uint8Array(offset);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

/**
 * Renders the exact Pen Edge Limited Commercial Receipt / Invoice sheet onto a high-DPI A4 canvas
 * and packages it as a crisp PDF document ready for email attachment or preview.
 */
export async function generateInvoiceReceiptPdf(
  invoice: CompiledSalesInvoice
): Promise<GeneratedInvoicePdf | null> {
  if (typeof document === "undefined") return null;

  const W = 1488; // A4 width @ ~180 DPI
  const H = 2105; // A4 height @ ~180 DPI
  const padX = 96;
  const contentW = W - padX * 2;
  const fontStack = "'Inter', 'Segoe UI', Arial, sans-serif";

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // White A4 background
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "top";

  // 1. Top-Right Logo & HQ Address
  let curY = 82;
  const logoImg = await loadImageElement(penEdgeLogoUrl);
  const hqBlockWidth = 440;
  const hqLeftX = W - padX - hqBlockWidth;

  const company = await loadCompanyDetails().catch(() => getCachedCompanyDetails());

  if (logoImg && logoImg.naturalWidth > 0) {
    const targetLogoW = 440;
    const scale = targetLogoW / logoImg.naturalWidth;
    const targetLogoH = logoImg.naturalHeight * scale;
    ctx.drawImage(logoImg, W - padX - targetLogoW, curY, targetLogoW, targetLogoH);
    curY += targetLogoH + 26;
  } else {
    ctx.fillStyle = "#0b2559";
    ctx.font = `800 44px ${fontStack}`;
    ctx.textAlign = "right";
    ctx.fillText(company.companyName.toUpperCase(), W - padX, curY);
    curY += 62;
  }

  ctx.fillStyle = "#000000";
  ctx.font = `600 21px ${fontStack}`;
  ctx.textAlign = "left";
  const hqLines = [
    ...formatCompanyAddressLines(company.address),
    ...(company.email ? [company.email] : []),
  ];
  for (const line of hqLines) {
    const wrapped = wrapCanvasText(ctx, line, W - padX - (hqLeftX + 18));
    for (const wl of wrapped) {
      ctx.fillText(wl, hqLeftX + 18, curY);
      curY += 30;
    }
  }

  // 2. INVOICE TO (Left)
  curY += 20;
  ctx.fillStyle = "#000000";
  ctx.font = `400 42px ${fontStack}`;
  ctx.textAlign = "left";
  ctx.fillText("INVOICE TO:", padX, curY);
  curY += 58;

  ctx.font = `700 24px ${fontStack}`;
  const rec1Lines = wrapCanvasText(ctx, invoice.outletAddressLine, 840);
  for (const l of rec1Lines) {
    ctx.fillText(l, padX, curY);
    curY += 34;
  }
  const rec2Lines = wrapCanvasText(ctx, invoice.outletLocationLine, 840);
  for (const l of rec2Lines) {
    ctx.fillText(l, padX, curY);
    curY += 34;
  }
  if (invoice.outletPhone && invoice.outletPhone.trim()) {
    const phoneLines = wrapCanvasText(ctx, invoice.outletPhone.trim(), 840);
    for (const l of phoneLines) {
      ctx.fillText(l, padX, curY);
      curY += 34;
    }
  }

  // 3. Invoice# & Date Block (Right-aligned)
  curY += 22;
  const metaLabelX = W - padX - 530;
  const metaValueRightX = W - padX;

  ctx.font = `700 25px ${fontStack}`;
  ctx.textAlign = "left";
  ctx.fillText("Invoice#", metaLabelX, curY);
  ctx.font = `400 25px ${fontStack}`;
  ctx.textAlign = "right";
  ctx.fillText(invoice.invoiceNumber, metaValueRightX, curY);

  curY += 46;
  ctx.font = `700 25px ${fontStack}`;
  ctx.textAlign = "left";
  ctx.fillText("Date", metaLabelX, curY);
  ctx.font = `400 25px ${fontStack}`;
  ctx.textAlign = "right";
  ctx.fillText(invoice.invoiceDate, metaValueRightX, curY);

  // 4. Ruled Product Table (Matches PenEdgeInvoiceModal layout)
  curY += 76;
  const colProductX = padX + 20;
  const colQtyCenterX = padX + contentW * 0.52;
  const colPriceCenterX = padX + contentW * 0.70;
  const colTotalCenterX = padX + contentW * 0.90;

  // Top table border
  ctx.strokeStyle = "#222222";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, curY);
  ctx.lineTo(W - padX, curY);
  ctx.stroke();

  // Header row
  const headerH = 68;
  ctx.fillStyle = "#000000";
  ctx.font = `700 23px ${fontStack}`;
  ctx.textAlign = "left";
  ctx.fillText("Product", colProductX, curY + 21);
  ctx.textAlign = "center";
  ctx.fillText("Quantity", colQtyCenterX, curY + 21);
  ctx.fillText("Unit Price", colPriceCenterX, curY + 21);
  ctx.fillText("Total", colTotalCenterX, curY + 21);

  curY += headerH;
  ctx.beginPath();
  ctx.moveTo(padX, curY);
  ctx.lineTo(W - padX, curY);
  ctx.stroke();

  // Item rows + blank ruled rows (minimum 4 rows)
  const totalRows = Math.max(4, invoice.lineItems.length);
  const rowH = 74;

  for (let i = 0; i < totalRows; i++) {
    const item = invoice.lineItems[i];
    if (item) {
      ctx.fillStyle = "#000000";
      ctx.font = `400 23px ${fontStack}`;
      ctx.textAlign = "left";
      const prodLines = wrapCanvasText(ctx, item.product, contentW * 0.41);
      ctx.fillText(prodLines[0] || item.product, colProductX, curY + 24);

      ctx.textAlign = "center";
      ctx.fillText(`${item.quantity}`, colQtyCenterX, curY + 24);
      ctx.fillText(`₦${item.unitPrice.toLocaleString()}`, colPriceCenterX, curY + 24);
      ctx.fillText(`₦${item.total.toLocaleString()}`, colTotalCenterX, curY + 24);
    }

    curY += rowH;
    ctx.strokeStyle = "#222222";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(padX, curY);
    ctx.lineTo(W - padX, curY);
    ctx.stroke();
  }

  // 5. Payment Method (Left) & Grand Total (Right)
  curY += 68;
  const paymentStartY = curY;

  ctx.fillStyle = "#000000";
  ctx.font = `800 23px ${fontStack}`;
  ctx.textAlign = "left";
  ctx.fillText("PAYMENT METHOD", padX, paymentStartY);

  ctx.font = `400 23px ${fontStack}`;
  let payY = paymentStartY + 46;
  ctx.fillText(`Bank: ${invoice.bankName}`, padX, payY);
  payY += 38;
  ctx.fillText(`Name: ${invoice.accountName}`, padX, payY);
  payY += 38;
  ctx.fillText(`Account Number: ${invoice.accountNumber}`, padX, payY);

  // Grand Total Box on Right
  const totalBoxLeftX = W - padX - 520;
  const totalBoxTopY = paymentStartY + 52;
  ctx.strokeStyle = "#222222";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(totalBoxLeftX, totalBoxTopY);
  ctx.lineTo(W - padX, totalBoxTopY);
  ctx.stroke();

  ctx.fillStyle = "#000000";
  ctx.font = `700 33px ${fontStack}`;
  ctx.textAlign = "left";
  ctx.fillText("Total", totalBoxLeftX, totalBoxTopY + 26);

  ctx.font = `800 34px ${fontStack}`;
  ctx.textAlign = "right";
  ctx.fillText(`₦${invoice.grandTotal.toLocaleString()}`, W - padX, totalBoxTopY + 25);

  // Settlement Status subline under Grand Total
  ctx.font = `600 19px ${fontStack}`;
  ctx.fillStyle = invoice.balanceDue > 0 ? "#b91c1c" : "#065f46";
  ctx.textAlign = "right";
  ctx.fillText(
    `Paid: ₦${invoice.amountPaid.toLocaleString()}   •   Balance Due: ₦${invoice.balanceDue.toLocaleString()}`,
    W - padX,
    totalBoxTopY + 76
  );

  // 6. Terms & Conditions anchored near bottom above Navy Footer Bar
  const footerH = 92;
  const footerTopY = H - footerH;
  let termsY = footerTopY - 210;

  ctx.fillStyle = "#ef4444";
  ctx.font = `700 18px ${fontStack}`;
  ctx.textAlign = "left";
  ctx.fillText("Terms & Conditions.", padX, termsY);
  termsY += 28;

  ctx.fillStyle = "#111827";
  ctx.font = `400 16.5px ${fontStack}`;
  const termsLines = [
    "By accepting delivery or making payment, the Buyer agrees that:",
    "(1) consumable goods received in good condition cannot be returned;",
    "(2) all payments are non-refundable;",
    "(3) claims for damaged, defective, or incorrect goods must be made in",
    "writing within 48 hours of delivery, failing which they are waived",
  ];
  for (const tl of termsLines) {
    ctx.fillText(tl, padX, termsY);
    termsY += 24;
  }

  // 7. Bottom Royal Navy Footer Bar (#2e2a7b)
  ctx.fillStyle = "#2e2a7b";
  ctx.fillRect(0, footerTopY, W, footerH);

  ctx.fillStyle = "#ffffff";
  ctx.font = `500 19px ${fontStack}`;
  ctx.textAlign = "center";
  const footerParts = [
    company.phone ? `Tel: ${company.phone}` : "",
    company.email || "",
    company.address || "",
  ].filter(Boolean);
  ctx.fillText(footerParts.join("    •    "), W / 2, footerTopY + 34, W - 80);

  const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.92);
  const { bytes: jpegBytes } = dataUrlToUint8Array(jpegDataUrl);
  const pdfBytes = buildSinglePageJpegPdf(jpegBytes, W, H);
  const base64Content = uint8ArrayToBase64(pdfBytes);
  const safeNum = invoice.invoiceNumber.replace(/[^A-Za-z0-9_-]/g, "");
  const fileName = `PenEdge-Receipt-${safeNum || "Invoice"}.pdf`;
  const blob = new Blob([pdfBytes as unknown as BlobPart], {
    type: "application/pdf",
  });

  return {
    fileName,
    base64Content,
    blob,
  };
}

