import {
  formatDateTimeID,
  formatQty,
  formatRupiah,
} from './calculator';
import { calcQRISFeeAmount } from './qris';
import type { PrintableDocument } from '../components/DocumentModal';
import type { Business } from '../types/models';

export type ReceiptFormat = 'thermal58' | 'thermal80' | 'a4';

const FONT_FAMILY = "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";
const COLOR_TEXT = '#102120';
const COLOR_MUTED = '#556b68';
const COLOR_SUBTLE = '#3c524f';
const COLOR_ACCENT = '#0F766E';
const COLOR_AMBER = '#b45309';
const COLOR_LINE = 'rgba(16, 33, 32, 0.16)';
const COLOR_LINE_SOLID = 'rgba(16, 33, 32, 0.12)';

type DrawCmd = (ctx: CanvasRenderingContext2D) => void;

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const clean = text.replace(/\r/g, '');
  const paragraphs = clean.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (ctx.measureText(word).width <= maxWidth) {
          current = word;
        } else {
          // Break very long single word
          let chunk = '';
          for (const ch of word) {
            if (ctx.measureText(chunk + ch).width <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : [''];
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function makeFont(weight: number, size: number): string {
  return `${weight} ${size}px ${FONT_FAMILY}`;
}

function buildSafeFilename(docData: PrintableDocument): string {
  const raw = `${docData.docLabel}-${docData.docNumber}`;
  const safe = raw
    .trim()
    .replace(/[^a-zA-Z0-9-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return `${safe || 'Struk'}.png`;
}

export async function renderReceiptBlob(params: {
  business: Business;
  docData: PrintableDocument;
  format: ReceiptFormat;
  qrisImg?: string;
}): Promise<{ blob: Blob; filename: string }> {
  const { business, docData, format, qrisImg } = params;

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await Promise.race([
      document.fonts.ready,
      new Promise((resolve) => setTimeout(resolve, 200)),
    ]);
  }

  const qrImage = qrisImg ? await loadImage(qrisImg) : null;

  const isA4 = format === 'a4';
  const width = format === 'thermal58' ? 280 : format === 'thermal80' ? 360 : 740;
  const padX = isA4 ? 40 : 20;
  const padY = isA4 ? 36 : 22;
  const innerW = width - padX * 2;
  const scale = isA4 ? 2 : 3;

  const baseSize = isA4 ? 13 : 11.5;
  const lineH = isA4 ? 19 : 16;
  const titleSize = isA4 ? 20 : 15;
  const totalSize = isA4 ? 18 : 15;

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) {
    throw new Error('Canvas tidak tersedia di browser ini.');
  }

  const cmds: DrawCmd[] = [];
  let y = padY;

  const drawTextLines = (
    text: string,
    opts: {
      x: number;
      maxW: number;
      size?: number;
      weight?: number;
      color?: string;
      align?: CanvasTextAlign;
      lh?: number;
    }
  ) => {
    const size = opts.size ?? baseSize;
    const weight = opts.weight ?? 400;
    const color = opts.color ?? COLOR_TEXT;
    const align = opts.align ?? 'left';
    const lh = opts.lh ?? Math.round(size * 1.42);
    mctx.font = makeFont(weight, size);
    const wrapped = wrapText(mctx, text, opts.maxW);
    for (const line of wrapped) {
      const drawY = y;
      cmds.push((ctx) => {
        ctx.font = makeFont(weight, size);
        ctx.fillStyle = color;
        ctx.textAlign = align;
        ctx.textBaseline = 'top';
        ctx.fillText(line, opts.x, drawY);
      });
      y += lh;
    }
  };

  const drawPairRow = (
    left: string,
    right: string,
    opts?: {
      size?: number;
      leftWeight?: number;
      rightWeight?: number;
      leftColor?: string;
      rightColor?: string;
      lh?: number;
    }
  ) => {
    const size = opts?.size ?? baseSize;
    const leftWeight = opts?.leftWeight ?? 400;
    const rightWeight = opts?.rightWeight ?? leftWeight;
    const leftColor = opts?.leftColor ?? COLOR_MUTED;
    const rightColor = opts?.rightColor ?? COLOR_TEXT;
    const lh = opts?.lh ?? Math.round(size * 1.45);

    mctx.font = makeFont(rightWeight, size);
    const rightW = mctx.measureText(right).width;
    const maxLeftW = Math.max(60, innerW - rightW - 12);

    mctx.font = makeFont(leftWeight, size);
    const leftLines = wrapText(mctx, left, maxLeftW);

    const startY = y;
    cmds.push((ctx) => {
      ctx.font = makeFont(rightWeight, size);
      ctx.fillStyle = rightColor;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(right, width - padX, startY);
    });
    for (const line of leftLines) {
      const drawY = y;
      cmds.push((ctx) => {
        ctx.font = makeFont(leftWeight, size);
        ctx.fillStyle = leftColor;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(line, padX, drawY);
      });
      y += lh;
    }
    if (y - startY < lh) {
      y = startY + lh;
    }
  };

  const drawDivider = (dashed = true, color = COLOR_LINE, gapBefore = 10, gapAfter = 10) => {
    y += gapBefore;
    const drawY = y;
    cmds.push((ctx) => {
      ctx.save();
      ctx.beginPath();
      if (dashed) {
        ctx.setLineDash([4, 3]);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.moveTo(padX, drawY + 0.5);
      ctx.lineTo(width - padX, drawY + 0.5);
      ctx.stroke();
      ctx.restore();
    });
    y += gapAfter;
  };

  const regularLines = docData.lines.filter((l) => !l.isPassThrough);
  const titipanLines = docData.lines.filter((l) => l.isPassThrough);
  const titipanCharges = docData.summary.computedCharges.filter((c) => c.isPassThrough);
  const revCharges = docData.summary.computedCharges.filter((c) => !c.isPassThrough);
  const hasPaymentTracking =
    docData.balanceDue !== undefined ||
    docData.paidTotal !== undefined ||
    (docData.payments && docData.payments.length > 0);
  const resolvedBalanceDue = Math.max(0, Math.round(docData.balanceDue ?? 0));
  const resolvedPaidTotal = Math.max(
    0,
    Math.round(docData.paidTotal ?? Math.max(0, docData.summary.grandTotal - resolvedBalanceDue))
  );
  const paymentStatusLabel =
    resolvedBalanceDue <= 0
      ? 'Lunas'
      : resolvedPaidTotal > 0
        ? 'Belum Lunas (DP)'
        : 'Belum Dibayar';
  const dateLabel = formatDateTimeID(docData.createdAt || new Date(), business.timezone);

  // Header
  if (isA4) {
    const startY = y;
    const leftMaxW = Math.round(innerW * 0.58);
    const rightMaxW = Math.round(innerW * 0.38);

    drawTextLines(business.name, {
      x: padX,
      maxW: leftMaxW,
      size: titleSize,
      weight: 700,
      color: COLOR_TEXT,
      lh: 26,
    });
    if (business.address) {
      drawTextLines(business.address, { x: padX, maxW: leftMaxW, color: COLOR_MUTED, lh: lineH });
    }
    if (business.phone) {
      drawTextLines(business.phone, { x: padX, maxW: leftMaxW, color: COLOR_MUTED, lh: lineH });
    }
    if (business.npwp) {
      drawTextLines(`NPWP: ${business.npwp}`, {
        x: padX,
        maxW: leftMaxW,
        color: COLOR_MUTED,
        lh: lineH,
      });
    }
    const leftEndY = y;

    y = startY;
    drawTextLines(docData.docLabel, {
      x: width - padX,
      maxW: rightMaxW,
      size: 16,
      weight: 600,
      color: COLOR_ACCENT,
      align: 'right',
      lh: 22,
    });
    drawTextLines(docData.docNumber, {
      x: width - padX,
      maxW: rightMaxW,
      weight: 600,
      color: COLOR_TEXT,
      align: 'right',
      lh: lineH,
    });
    drawTextLines(dateLabel, {
      x: width - padX,
      maxW: rightMaxW,
      color: COLOR_MUTED,
      align: 'right',
      lh: lineH,
    });
    if (hasPaymentTracking) {
      drawTextLines(paymentStatusLabel.toUpperCase(), {
        x: width - padX,
        maxW: rightMaxW,
        size: 11.5,
        weight: 700,
        color: resolvedBalanceDue <= 0 ? COLOR_ACCENT : COLOR_AMBER,
        align: 'right',
        lh: lineH,
      });
    }
    y = Math.max(leftEndY, y);
    drawDivider(false, COLOR_LINE_SOLID, 16, 12);
  } else {
    const cx = width / 2;
    drawTextLines(business.name, {
      x: cx,
      maxW: innerW,
      size: titleSize,
      weight: 700,
      color: COLOR_TEXT,
      align: 'center',
      lh: 21,
    });
    if (business.address) {
      drawTextLines(business.address, {
        x: cx,
        maxW: innerW,
        color: COLOR_MUTED,
        align: 'center',
        lh: lineH,
      });
    }
    if (business.phone) {
      drawTextLines(business.phone, {
        x: cx,
        maxW: innerW,
        color: COLOR_MUTED,
        align: 'center',
        lh: lineH,
      });
    }
    if (business.npwp) {
      drawTextLines(`NPWP: ${business.npwp}`, {
        x: cx,
        maxW: innerW,
        color: COLOR_MUTED,
        align: 'center',
        lh: lineH,
      });
    }
    y += 8;
    drawTextLines(docData.docLabel, {
      x: cx,
      maxW: innerW,
      weight: 600,
      color: COLOR_TEXT,
      align: 'center',
      lh: lineH,
    });
    drawTextLines(docData.docNumber, {
      x: cx,
      maxW: innerW,
      weight: 500,
      color: COLOR_TEXT,
      align: 'center',
      lh: lineH,
    });
    drawTextLines(dateLabel, {
      x: cx,
      maxW: innerW,
      color: COLOR_MUTED,
      align: 'center',
      lh: lineH,
    });
    if (hasPaymentTracking) {
      drawTextLines(paymentStatusLabel.toUpperCase(), {
        x: cx,
        maxW: innerW,
        size: 11,
        weight: 700,
        color: resolvedBalanceDue <= 0 ? COLOR_ACCENT : COLOR_AMBER,
        align: 'center',
        lh: lineH,
      });
    }
    drawDivider(true, COLOR_LINE, 10, 10);
  }

  // Client info
  const hasClientBlock =
    docData.customerName ||
    docData.tableOrRef ||
    docData.orderStatus ||
    docData.estimatedFinish ||
    docData.dueDate;
  if (hasClientBlock) {
    if (isA4) {
      const startY = y;
      const colW = Math.round(innerW * 0.48);
      if (docData.customerName) {
        drawTextLines(`Klien: ${docData.customerName}`, {
          x: padX,
          maxW: colW,
          weight: 500,
          color: COLOR_TEXT,
          lh: lineH,
        });
      }
      if (docData.customerPhone) {
        drawTextLines(docData.customerPhone, { x: padX, maxW: colW, color: COLOR_MUTED, lh: lineH });
      }
      if (docData.customerTaxId) {
        drawTextLines(`NPWP/NIK: ${docData.customerTaxId}`, {
          x: padX,
          maxW: colW,
          color: COLOR_MUTED,
          lh: lineH,
        });
      }
      const leftEnd = y;

      y = startY;
      if (docData.tableOrRef) {
        drawTextLines(`Ref/Meja: ${docData.tableOrRef}`, {
          x: width - padX,
          maxW: colW,
          weight: 500,
          align: 'right',
          lh: lineH,
        });
      }
      if (docData.orderStatus) {
        drawTextLines(`Status: ${docData.orderStatus}`, {
          x: width - padX,
          maxW: colW,
          weight: 500,
          align: 'right',
          lh: lineH,
        });
      }
      if (docData.estimatedFinish) {
        drawTextLines(`Estimasi: ${docData.estimatedFinish}`, {
          x: width - padX,
          maxW: colW,
          color: COLOR_MUTED,
          align: 'right',
          lh: lineH,
        });
      }
      if (docData.dueDate) {
        drawTextLines(`Jatuh Tempo: ${docData.dueDate}`, {
          x: width - padX,
          maxW: colW,
          weight: 500,
          align: 'right',
          lh: lineH,
        });
      }
      y = Math.max(leftEnd, y);
      drawDivider(false, COLOR_LINE_SOLID, 10, 12);
    } else {
      if (docData.customerName) {
        drawTextLines(`Klien: ${docData.customerName}`, {
          x: padX,
          maxW: innerW,
          weight: 500,
          lh: lineH,
        });
      }
      if (docData.customerPhone) {
        drawTextLines(docData.customerPhone, { x: padX, maxW: innerW, color: COLOR_MUTED, lh: lineH });
      }
      if (docData.customerTaxId) {
        drawTextLines(`NPWP/NIK: ${docData.customerTaxId}`, {
          x: padX,
          maxW: innerW,
          color: COLOR_MUTED,
          lh: lineH,
        });
      }
      if (docData.tableOrRef) {
        drawTextLines(`Ref/Meja: ${docData.tableOrRef}`, {
          x: padX,
          maxW: innerW,
          weight: 500,
          lh: lineH,
        });
      }
      if (docData.orderStatus) {
        drawTextLines(`Status: ${docData.orderStatus}`, {
          x: padX,
          maxW: innerW,
          weight: 500,
          lh: lineH,
        });
      }
      if (docData.estimatedFinish) {
        drawTextLines(`Estimasi: ${docData.estimatedFinish}`, {
          x: padX,
          maxW: innerW,
          color: COLOR_MUTED,
          lh: lineH,
        });
      }
      if (docData.dueDate) {
        drawTextLines(`Jatuh Tempo: ${docData.dueDate}`, {
          x: padX,
          maxW: innerW,
          weight: 500,
          lh: lineH,
        });
      }
      drawDivider(true, COLOR_LINE, 10, 10);
    }
  }

  // Regular items
  for (let i = 0; i < regularLines.length; i++) {
    const line = regularLines[i];
    const idx = docData.lines.findIndex((x) => x.id === line.id);
    const res = docData.summary.lineResults[idx];
    const title = `${line.name}${line.variantName ? ` — ${line.variantName}` : ''}`;
    const totalStr = formatRupiah(res?.netAfterItemDiscount ?? 0);

    drawPairRow(title, totalStr, {
      leftWeight: 500,
      rightWeight: 500,
      leftColor: COLOR_TEXT,
      rightColor: COLOR_TEXT,
      lh: lineH,
    });
    const detail = `${formatQty(line.effectiveQty)} ${line.unit} x ${formatRupiah(line.unitPrice)}${
      line.minOrder > 0 && line.qty < line.minOrder ? ` (min. ${line.minOrder} ${line.unit})` : ''
    }`;
    drawTextLines(detail, { x: padX, maxW: innerW, color: COLOR_MUTED, lh: lineH - 1 });
    if (res && res.itemDiscountAmount > 0) {
      drawTextLines(`Diskon item: -${formatRupiah(res.itemDiscountAmount)}`, {
        x: padX,
        maxW: innerW,
        color: COLOR_MUTED,
        lh: lineH - 1,
      });
    }
    if (i < regularLines.length - 1) y += isA4 ? 10 : 8;
  }

  drawDivider(true, COLOR_LINE, 12, 10);

  // Totals breakdown
  drawPairRow(
    'Subtotal',
    formatRupiah(docData.summary.revenueGrossSubtotal - docData.summary.itemDiscountTotal),
    { lh: lineH + 2 }
  );
  if (docData.summary.notaDiscountTotal > 0) {
    drawPairRow('Diskon Nota', `-${formatRupiah(docData.summary.notaDiscountTotal)}`, {
      lh: lineH + 2,
    });
  }
  if (docData.summary.serviceChargeAmount > 0) {
    drawPairRow(
      `${docData.settings.serviceLabel} (${docData.settings.serviceRate}%)`,
      formatRupiah(docData.summary.serviceChargeAmount),
      { lh: lineH + 2 }
    );
  }
  for (const c of revCharges) {
    drawPairRow(c.label, formatRupiah(c.amount), { lh: lineH + 2 });
  }
  if (docData.settings.taxEnabled && docData.summary.taxAmount > 0) {
    drawPairRow('DPP', formatRupiah(docData.summary.dpp), {
      rightColor: COLOR_MUTED,
      lh: lineH + 2,
    });
    drawPairRow(
      `${docData.settings.taxLabel} (${docData.settings.taxRate}%${
        docData.settings.taxMode === 'inclusive' ? ', termasuk harga' : ''
      })`,
      formatRupiah(docData.summary.taxAmount),
      { lh: lineH + 2 }
    );
  }
  if (docData.settings.pphEnabled && docData.summary.pphAmount > 0) {
    drawPairRow(
      `Potongan ${docData.settings.pphLabel} (${docData.settings.pphRate}%)`,
      `-${formatRupiah(docData.summary.pphAmount)}`,
      { lh: lineH + 2 }
    );
  }

  // Pass-through / Titipan
  if (titipanLines.length > 0 || titipanCharges.length > 0) {
    drawDivider(true, COLOR_LINE, 8, 10);
    drawTextLines('Biaya Titipan / Non-Omzet', {
      x: padX,
      maxW: innerW,
      weight: 600,
      color: COLOR_SUBTLE,
      lh: lineH + 2,
    });
    for (const line of titipanLines) {
      const idx = docData.lines.findIndex((x) => x.id === line.id);
      const res = docData.summary.lineResults[idx];
      drawPairRow(
        `${line.name} (${formatQty(line.effectiveQty)} ${line.unit})`,
        formatRupiah(res?.grossTotal ?? 0),
        { lh: lineH + 2 }
      );
    }
    for (const c of titipanCharges) {
      drawPairRow(c.label, formatRupiah(c.amount), { lh: lineH + 2 });
    }
  }

  if (docData.summary.roundingDiff !== 0) {
    drawDivider(true, COLOR_LINE, 8, 8);
    const sign = docData.summary.roundingDiff > 0 ? '+' : '';
    drawPairRow('Pembulatan', `${sign}${formatRupiah(docData.summary.roundingDiff)}`, {
      lh: lineH + 2,
    });
  }

  drawDivider(false, COLOR_LINE, 8, 12);

  // Grand total
  drawPairRow('Total Tagihan', formatRupiah(docData.summary.grandTotal), {
    size: totalSize,
    leftWeight: 700,
    rightWeight: 700,
    leftColor: COLOR_TEXT,
    rightColor: COLOR_TEXT,
    lh: Math.round(totalSize * 1.4),
  });

  // Payment history
  if (hasPaymentTracking) {
    drawDivider(true, COLOR_LINE, 10, 10);
    drawTextLines('Rincian Pembayaran', {
      x: padX,
      maxW: innerW,
      weight: 600,
      color: COLOR_SUBTLE,
      lh: lineH + 2,
    });
    for (const p of docData.payments ?? []) {
      drawPairRow(p.method, formatRupiah(p.amount), {
        rightColor: COLOR_MUTED,
        lh: lineH,
      });
    }
    drawPairRow('Total Dibayar', formatRupiah(resolvedPaidTotal), {
      leftWeight: 500,
      rightWeight: 500,
      leftColor: COLOR_TEXT,
      rightColor: COLOR_TEXT,
      lh: lineH + 2,
    });
    if (resolvedBalanceDue > 0) {
      drawPairRow('Sisa Tagihan', formatRupiah(resolvedBalanceDue), {
        leftWeight: 600,
        rightWeight: 600,
        leftColor: COLOR_AMBER,
        rightColor: COLOR_AMBER,
        lh: lineH + 2,
      });
    }
    drawPairRow('Status', paymentStatusLabel, {
      leftWeight: 600,
      rightWeight: 600,
      leftColor: COLOR_TEXT,
      rightColor: resolvedBalanceDue <= 0 ? COLOR_ACCENT : COLOR_AMBER,
      lh: lineH + 2,
    });
  }

  // QRIS
  const payableAmount =
    typeof docData.balanceDue === 'number'
      ? Math.max(0, Math.round(docData.balanceDue))
      : Math.max(0, Math.round(docData.summary.grandTotal));
  if (qrImage && payableAmount > 0) {
    const feeOption =
      business.qrisFeeEnabled && (business.qrisFeeValue ?? 0) > 0
        ? {
            type: business.qrisFeeType || 'fixed',
            value: Number(business.qrisFeeValue) || 0,
          }
        : undefined;
    const totalWithFee = payableAmount + calcQRISFeeAmount(payableAmount, feeOption);
    drawDivider(true, COLOR_LINE, 10, 12);
    drawTextLines('Scan QRIS untuk Pembayaran', {
      x: width / 2,
      maxW: innerW,
      weight: 600,
      color: COLOR_TEXT,
      align: 'center',
      lh: lineH + 2,
    });
    y += 6;
    const qrBox = isA4 ? 140 : 128;
    const qrX = (width - qrBox) / 2;
    const qrY = y;
    cmds.push((ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = COLOR_LINE_SOLID;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(qrX, qrY, qrBox, qrBox, 8);
      ctx.fill();
      ctx.stroke();
      ctx.drawImage(qrImage, qrX + 6, qrY + 6, qrBox - 12, qrBox - 12);
    });
    y += qrBox + 8;
    const qrSub = `Nominal: ${formatRupiah(totalWithFee)}${
      business.qrisMerchantName ? ` · ${business.qrisMerchantName}` : ''
    }`;
    drawTextLines(qrSub, {
      x: width / 2,
      maxW: innerW,
      size: 10.5,
      color: COLOR_MUTED,
      align: 'center',
      lh: 15,
    });
  }

  if (docData.notes) {
    y += 8;
    drawTextLines(`Catatan: ${docData.notes}`, {
      x: padX,
      maxW: innerW,
      color: COLOR_MUTED,
      lh: lineH,
    });
  }

  if (business.receiptFooter) {
    drawDivider(true, COLOR_LINE_SOLID, 10, 10);
    drawTextLines(business.receiptFooter, {
      x: width / 2,
      maxW: innerW,
      color: COLOR_MUTED,
      align: 'center',
      lh: lineH,
    });
  }

  const height = Math.ceil(y + padY);
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas tidak tersedia di browser ini.');
  }

  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Subtle outer frame matching preview card
  ctx.strokeStyle = COLOR_LINE_SOLID;
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, width - 1, height - 1);

  for (const cmd of cmds) {
    cmd(ctx);
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Gagal membuat gambar struk.'))),
      'image/png'
    );
  });

  return { blob, filename: buildSafeFilename(docData) };
}

export function downloadReceiptBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyReceiptImage(
  params: {
    business: Business;
    docData: PrintableDocument;
    format: ReceiptFormat;
    qrisImg?: string;
  }
): Promise<'copied' | 'shared' | 'downloaded' | 'cancelled'> {
  const canClipboardWrite =
    typeof navigator !== 'undefined' &&
    typeof ClipboardItem !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function';

  if (canClipboardWrite) {
    try {
      // Pass Promise<Blob> directly so Safari iOS keeps the user gesture context
      const blobPromise = renderReceiptBlob(params).then((r) => r.blob);
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blobPromise }),
      ]);
      return 'copied';
    } catch {
      // Fall through to Web Share / download fallback
    }
  }

  const { blob, filename } = await renderReceiptBlob(params);

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const file = new File([blob], filename, { type: 'image/png' });
    if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename.replace(/\.png$/i, '') });
        return 'shared';
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return 'cancelled';
        }
        // Fall through to download for other errors
      }
    }
  }

  downloadReceiptBlob(blob, filename);
  return 'downloaded';
}
