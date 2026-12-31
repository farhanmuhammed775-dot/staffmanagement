import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Order } from '../types';
import { formatDate } from './format';

export interface PdfColumnOption {
  key: string;
  label: string;
  defaultSelected?: boolean;
}

export const PDF_COLUMN_OPTIONS: PdfColumnOption[] = [
  { key: 'serial', label: 'Serial Number', defaultSelected: true },
  { key: 'customer_name', label: 'Customer Name', defaultSelected: true },
  { key: 'mattress_name', label: 'Mattress Name', defaultSelected: true },
  { key: 'mattress_size', label: 'Mattress Size', defaultSelected: true },
  { key: 'order_code', label: 'Order ID' },
  { key: 'order_date', label: 'Order Date' },
  { key: 'customer_phone', label: 'Customer Phone' },
  { key: 'customer_address', label: 'Address' },
  { key: 'mattress_qty', label: 'Mattress Qty' },
  { key: 'pillow_details', label: 'Pillow Details' },
  { key: 'staff_name', label: 'Staff Name' },
  { key: 'payment_type', label: 'Payment Type' },
  { key: 'partner_account', label: 'Partner Account' },
  { key: 'total_bill', label: 'Total Bill' },
  { key: 'amount_paid', label: 'Amount Paid' },
  { key: 'remaining_balance', label: 'Balance' },
  { key: 'delivery_date', label: 'Delivery Date' },
  { key: 'status', label: 'Order Status' },
  { key: 'notes', label: 'Notes' },
];

function pdfRs(n: number): string {
  return `Rs. ${Number(n || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function generateOrdersPdf(options: {
  businessName?: string;
  title?: string;
  orders: Order[];
  selectedColumns: string[];
  startDate?: string;
  endDate?: string;
}): void {
  const {
    businessName = 'SleepCore Mattresses',
    title = 'Orders Dispatch & Sales Report',
    orders,
    selectedColumns,
    startDate,
    endDate,
  } = options;

  const isWide = selectedColumns.length > 7;
  const doc = new jsPDF({
    orientation: isWide ? 'landscape' : 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  // Header Banner (Navy Blue)
  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, pageWidth, 74, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(businessName, 36, 33);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(210, 224, 245);
  doc.text(title, 36, 53);

  doc.setFontSize(9);
  doc.setTextColor(235, 242, 252);
  const rangeLabel =
    startDate && endDate
      ? `Period: ${formatDate(startDate)} – ${formatDate(endDate)}`
      : startDate
        ? `From: ${formatDate(startDate)}`
        : endDate
          ? `Up to: ${formatDate(endDate)}`
          : 'Period: Selected Orders';
  doc.text(rangeLabel, pageWidth - 36, 33, { align: 'right' });
  doc.text(`Generated: ${new Date().toLocaleString('en-IN')}`, pageWidth - 36, 48, { align: 'right' });
  doc.text(`Total Orders: ${orders.length}`, pageWidth - 36, 62, { align: 'right' });

  // Build table columns
  const cols = PDF_COLUMN_OPTIONS.filter((c) => selectedColumns.includes(c.key));
  const head = [cols.map((c) => c.label)];

  const body = orders.map((order, idx) =>
    cols.map((c) => {
      const mNames = order.mattress_items.map((i) => i.product_name).join(', ') || '—';
      const mSizes = order.mattress_items.map((i) => i.size || 'Std').join(', ') || '—';
      const pDetails =
        order.pillow_items.length > 0
          ? order.pillow_items.map((p) => `${p.product_name} (${p.quantity})`).join(', ')
          : 'None';

      switch (c.key) {
        case 'serial':
          return String(idx + 1);
        case 'customer_name':
          return order.customer_name;
        case 'mattress_name':
          return mNames;
        case 'mattress_size':
          return mSizes;
        case 'order_code':
          return order.order_code;
        case 'order_date':
          return formatDate(order.order_date);
        case 'customer_phone':
          return order.customer_phone;
        case 'customer_address':
          return order.customer_address;
        case 'mattress_qty':
          return String(order.mattress_qty);
        case 'pillow_details':
          return pDetails;
        case 'staff_name':
          return order.staff_name || '—';
        case 'payment_type':
          return order.payment_type;
        case 'partner_account':
          return order.partner_account_text || '—';
        case 'total_bill':
          return pdfRs(order.total_bill);
        case 'amount_paid':
          return pdfRs(order.amount_paid);
        case 'remaining_balance':
          return pdfRs(order.remaining_balance);
        case 'delivery_date':
          return order.expected_delivery_date ? formatDate(order.expected_delivery_date) : '—';
        case 'status':
          return order.status;
        case 'notes':
          return order.additional_notes || '—';
        default:
          return '—';
      }
    })
  );

  autoTable(doc, {
    startY: 92,
    head,
    body,
    theme: 'grid',
    styles: {
      fontSize: isWide ? 7.5 : 8.5,
      cellPadding: isWide ? 4.5 : 6,
      textColor: [15, 23, 42],
      lineColor: [216, 226, 240],
      lineWidth: 0.5,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [15, 42, 77],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'left',
    },
    alternateRowStyles: {
      fillColor: [244, 247, 251],
    },
    margin: { left: 28, right: 28, bottom: 48 },
    didDrawPage: (data) => {
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `${businessName} • Confidential Business Report`,
        28,
        pageHeight - 20
      );
      doc.text(
        `Page ${data.pageNumber}`,
        pageWidth - 28,
        pageHeight - 20,
        { align: 'right' }
      );
    },
  });

  // Summary strip below table
  const finalY = (doc as any).lastAutoTable?.finalY || 120;
  const totalBill = orders.reduce((s, o) => s + Number(o.total_bill || 0), 0);
  const totalPaid = orders.reduce((s, o) => s + Number(o.amount_paid || 0), 0);
  const totalBal = orders.reduce((s, o) => s + Number(o.remaining_balance || 0), 0);
  const totalMat = orders.reduce((s, o) => s + Number(o.mattress_qty || 0), 0);
  const totalPil = orders.reduce((s, o) => s + Number(o.pillow_qty || 0), 0);

  if (finalY + 55 < pageHeight - 36) {
    doc.setFillColor(244, 247, 251);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(28, finalY + 14, pageWidth - 56, 38, 4, 4, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(11, 31, 58);
    doc.text(
      `Summary:  Mattresses: ${totalMat}   |   Pillows: ${totalPil}   |   Total Bill: ${pdfRs(totalBill)}   |   Paid: ${pdfRs(totalPaid)}   |   Balance: ${pdfRs(totalBal)}`,
      40,
      finalY + 37
    );
  }

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`sleepcore-orders-${stamp}.pdf`);
}
