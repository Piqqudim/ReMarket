function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function text(value: unknown, fallback = "-"): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function money(value: unknown, currency: string): string {
  return typeof value === "number" && Number.isFinite(value)
    ? `${currency} ${value.toLocaleString("en-NG")}`
    : `${currency} 0`;
}

function ascii(value: string): string {
  return value.normalize("NFKD").replace(/[^\x20-\x7E]/g, " ").replace(/\s+/g, " ").trim();
}

function pdfEscape(value: string): string {
  return ascii(value).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrap(value: string, width = 86): string[] {
  const words = ascii(value).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

export function generateInvoicePdf(snapshotValue: unknown, invoiceNumber: string): Buffer {
  const snapshot = asRecord(snapshotValue);
  const issuer = asRecord(snapshot.issuer);
  const buyer = asRecord(snapshot.buyer);
  const order = asRecord(snapshot.order);
  const delivery = asRecord(snapshot.delivery);
  const currency = text(order.currency, "NGN");
  const lines: string[] = [
    "REMARKET",
    "INVOICE",
    `Invoice number: ${invoiceNumber}`,
    `Issue date: ${text(order.paidAt, new Date().toISOString()).slice(0, 10)}`,
    `Order reference: ${text(order.orderCode)}`,
    "",
    `Issued by: ${text(issuer.legalName, "ReMarket")}`,
    `Issuer address: ${text(issuer.address)}`,
    `Issuer email: ${text(issuer.email)}`,
    `Issuer phone: ${text(issuer.phone)}`,
    `Registration number: ${text(issuer.registrationNumber)}`,
    `Tax ID: ${text(issuer.taxIdentificationNumber)}`,
    `Buyer: ${text(buyer.name, "Customer")}`,
    `Buyer email: ${text(buyer.email)}`,
    "",
    "ITEMS",
    "Product | Qty | Unit price | Original unit | Discount | Line total",
    "-".repeat(86),
  ];

  const items = Array.isArray(snapshot.items) ? snapshot.items : [];
  for (const rawItem of items) {
    const item = asRecord(rawItem);
    const name = text(item.productName, "Product");
    const quantity = typeof item.quantity === "number" ? item.quantity : 0;
    const unitPrice = money(item.unitPrice, currency);
    const originalUnitPrice = money(item.originalUnitPrice, currency);
    const discount = money(item.discountTotal, currency);
    const total = money(item.lineTotal, currency);
    for (const chunk of wrap(`${name} | ${quantity} | ${unitPrice} | ${originalUnitPrice} | ${discount} | ${total}`, 86)) {
      lines.push(chunk);
    }
  }

  lines.push(
    "",
    `Items subtotal: ${money(order.itemsSubtotal, currency)}`,
    `Delivery fee: ${money(order.deliveryFee, currency)}`,
    ...(typeof order.couponDiscount === "number" && order.couponDiscount > 0
      ? [`Coupon discount${typeof order.couponCode === "string" && order.couponCode ? ` (${order.couponCode})` : ""}: -${money(order.couponDiscount, currency)}`]
      : []),
    `Total: ${money(order.totalAmount, currency)}`,
    `Amount paid: ${money(order.amountPaid, currency)}`,
    `Outstanding: ${money(order.outstandingAmount, currency)}`,
    "",
    "DELIVERY INFORMATION",
    `Recipient: ${text(delivery.recipient)}`,
    `Phone: ${text(delivery.phone)}`,
    `Address: ${text(delivery.address)}`,
    `Area: ${text(delivery.area)}`,
    `LGA: ${text(delivery.lga)}`,
    `State: ${text(delivery.state)}`,
    `Landmark: ${text(delivery.landmark)}`,
    `Delivery notes: ${text(delivery.notes)}`,
    "",
    "Payment references:",
  );

  const payments = Array.isArray(snapshot.payments) ? snapshot.payments : [];
  for (const rawPayment of payments) {
    const payment = asRecord(rawPayment);
    lines.push(`${text(payment.provider, "Payment provider")} | ${text(payment.reference)} | ${money(payment.amount, text(payment.currency, currency))}`);
  }
  lines.push("", "Thank you for shopping with ReMarket.");

  const pageChunks: string[][] = [];
  for (let index = 0; index < lines.length; index += 48) pageChunks.push(lines.slice(index, index + 48));
  if (!pageChunks.length) pageChunks.push(["REMARKET INVOICE"]);

  const objects: string[] = [];
  const pageObjectIds = pageChunks.map((_, index) => 4 + index * 2);
  const contentObjectIds = pageChunks.map((_, index) => 5 + index * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageChunks.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";

  pageChunks.forEach((pageLines, index) => {
    const pageId = pageObjectIds[index];
    const contentId = contentObjectIds[index];
    const commands = ["BT", "/F1 10 Tf", "50 748 Td", "14 TL"];
    pageLines.forEach((line, lineIndex) => {
      if (lineIndex > 0) commands.push("T*");
      commands.push(`(${pdfEscape(line)}) Tj`);
    });
    commands.push("ET");
    const stream = commands.join("\n");
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId] = `<< /Length ${Buffer.byteLength(stream, "ascii")} >>\nstream\n${stream}\nendstream`;
  });

  let output = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(output, "ascii");
    output += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(output, "ascii");
  output += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) {
    output += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  }
  output += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(output, "ascii");
}
