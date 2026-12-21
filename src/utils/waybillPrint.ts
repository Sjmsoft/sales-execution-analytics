import { getCachedCompanyDetails } from "../services/companyDetailsService";
import {
  formatCasesAndBottles,
  type StockMovement,
  type Warehouse,
} from "../services/inventoryService";
import type { Outlet } from "../services/referenceService";

function esc(raw: string | null | undefined): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Opens a clean, print-ready A4 Waybill / Dispatch Note window for a warehouse transfer
 * or outlet order dispatch.
 */
export function printWaybillNote(params: {
  movement: StockMovement;
  sourceWarehouse?: Warehouse | null;
  destinationWarehouse?: Warehouse | null;
  outlet?: Outlet | null;
}): void {
  const { movement, sourceWarehouse, destinationWarehouse, outlet } = params;
  const company = getCachedCompanyDetails();
  const isTransfer = movement.movementType === "transfer_out" || movement.movementType === "transfer_in";
  const docTitle = isTransfer
    ? "Inter-Warehouse Transfer Waybill"
    : movement.movementType === "mt_direct_order"
    ? "Modern Trade Direct Dispatch Note"
    : "Outlet Delivery Waybill";

  const qty = Math.abs(movement.quantityBottles || 0);
  const bpc = Math.max(1, movement.bottlesPerCase || 12);
  const qtyText = formatCasesAndBottles(qty, bpc);
  const dateText = new Date(movement.createdAt).toLocaleString("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  const destName = isTransfer
    ? destinationWarehouse?.name || "Regional Warehouse"
    : movement.outletName || outlet?.name || "Outlet";
  const destSub = isTransfer
    ? [destinationWarehouse?.regionName, destinationWarehouse?.address].filter(Boolean).join(" • ")
    : [outlet?.address, outlet?.state].filter(Boolean).join(", ");
  const destContact = isTransfer
    ? [destinationWarehouse?.managerName, destinationWarehouse?.contactPhone].filter(Boolean).join(" • ")
    : [outlet?.contact_person_name, outlet?.contact_person_phone].filter(Boolean).join(" • ");

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(movement.referenceNo)} — ${esc(docTitle)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: Arial, Helvetica, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 28px;
      background: #ffffff;
    }
    .sheet {
      max-width: 780px;
      margin: 0 auto;
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 28px 32px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #065f46;
      padding-bottom: 16px;
      margin-bottom: 20px;
      gap: 16px;
    }
    .brand h1 { margin: 0; font-size: 20px; color: #065f46; }
    .brand p { margin: 3px 0 0; font-size: 12px; color: #475569; }
    .doc-meta { text-align: right; }
    .doc-meta h2 { margin: 0; font-size: 16px; color: #0f172a; }
    .doc-meta .ref { font-size: 14px; font-weight: 800; color: #065f46; margin-top: 4px; }
    .doc-meta .dt { font-size: 11.5px; color: #64748b; margin-top: 2px; }
    .parties {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 16px;
      margin-bottom: 20px;
    }
    .box {
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 12px 14px;
      background: #f8fafc;
      font-size: 12.5px;
    }
    .box h3 {
      margin: 0 0 6px;
      font-size: 10.5px;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #64748b;
    }
    .box strong { font-size: 13.5px; color: #0f172a; }
    .box .sub { margin-top: 3px; color: #475569; font-size: 11.5px; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 20px;
      font-size: 12.5px;
    }
    th {
      background: #f1f5f9;
      text-align: left;
      padding: 10px 12px;
      font-size: 11px;
      text-transform: uppercase;
      color: #475569;
      border-top: 1px solid #cbd5e1;
      border-bottom: 1px solid #cbd5e1;
    }
    td {
      padding: 12px;
      border-bottom: 1px solid #e2e8f0;
    }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .note {
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 10px 14px;
      font-size: 12px;
      color: #334155;
      margin-bottom: 24px;
    }
    .logistics {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
      margin-bottom: 28px;
      font-size: 12px;
    }
    .line-field {
      border-bottom: 1px dashed #94a3b8;
      padding: 18px 0 4px;
      color: #475569;
    }
    .sigs {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 20px;
      margin-top: 30px;
      font-size: 11.5px;
      color: #475569;
    }
    .sig-line {
      border-top: 1px solid #334155;
      padding-top: 6px;
      margin-top: 34px;
    }
    .print-bar {
      text-align: right;
      margin-bottom: 14px;
    }
    .print-btn {
      padding: 8px 16px;
      background: #065f46;
      color: #fff;
      border: none;
      border-radius: 6px;
      font-weight: 700;
      cursor: pointer;
    }
    @media print {
      body { padding: 0; }
      .sheet { border: none; padding: 12px; }
      .print-bar { display: none; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="print-bar">
      <button class="print-btn" onclick="window.print()">Print Waybill</button>
    </div>

    <div class="header">
      <div class="brand">
        <h1>${esc(company.companyName)}</h1>
        <p>${esc(company.address)}</p>
        <p>${esc(company.phone)} &bull; ${esc(company.email)}</p>
      </div>
      <div class="doc-meta">
        <h2>${esc(docTitle)}</h2>
        <div class="ref">${esc(movement.referenceNo)}</div>
        <div class="dt">${esc(dateText)}</div>
      </div>
    </div>

    <div class="parties">
      <div class="box">
        <h3>From (Dispatching Warehouse)</h3>
        <strong>${esc(sourceWarehouse?.name || "Warehouse")}${sourceWarehouse?.code ? ` (${esc(sourceWarehouse.code)})` : ""}</strong>
        ${sourceWarehouse?.address ? `<div class="sub">${esc(sourceWarehouse.address)}</div>` : ""}
        ${sourceWarehouse?.managerName || sourceWarehouse?.contactPhone
          ? `<div class="sub">${esc([sourceWarehouse?.managerName, sourceWarehouse?.contactPhone].filter(Boolean).join(" • "))}</div>`
          : ""}
      </div>
      <div class="box">
        <h3>To (${isTransfer ? "Receiving Warehouse" : "Outlet"})</h3>
        <strong>${esc(destName)}</strong>
        ${destSub ? `<div class="sub">${esc(destSub)}</div>` : ""}
        ${destContact ? `<div class="sub">${esc(destContact)}</div>` : ""}
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Product (SKU)</th>
          <th class="num">Pack Size</th>
          <th class="num">Qty (Cases / Loose)</th>
          <th class="num">Total Bottles</th>
          <th>Batch</th>
          <th>Condition on Receipt</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>${esc(movement.productName)}</strong></td>
          <td class="num">${bpc} btl/cs</td>
          <td class="num"><strong>${esc(qtyText)}</strong></td>
          <td class="num">${qty.toLocaleString("en-NG")}</td>
          <td>${esc(movement.batchNumber || "—")}</td>
          <td>&nbsp;</td>
        </tr>
      </tbody>
    </table>

    <div class="note">
      <strong>Notes / Waybill Ref:</strong> ${esc(movement.reason || "—")}
    </div>

    <div class="logistics">
      <div class="line-field">Driver Name:</div>
      <div class="line-field">Vehicle Plate No.:</div>
      <div class="line-field">Driver Phone:</div>
      <div class="line-field">Departure / Arrival Time:</div>
    </div>

    <div class="sigs">
      <div>
        <div class="sig-line"><strong>Dispatched By</strong><br/>${esc(movement.createdByName || "Warehouse Officer")}</div>
      </div>
      <div>
        <div class="sig-line"><strong>Driver Signature &amp; Date</strong></div>
      </div>
      <div>
        <div class="sig-line"><strong>Received By (Name &amp; Sign)</strong></div>
      </div>
    </div>
  </div>
  <script>window.addEventListener('load', () => { setTimeout(() => window.print(), 250); });</script>
</body>
</html>`;

  const win = window.open("", "_blank", "width=900,height=720");
  if (!win) return;
  win.document.open();
  win.document.write(html);
  win.document.close();
}
