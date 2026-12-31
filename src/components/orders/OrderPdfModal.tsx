import React, { useEffect, useState } from 'react';
import { FileDown, CheckSquare, Square } from 'lucide-react';
import { generateOrdersPdf, PDF_COLUMN_OPTIONS } from '../../lib/pdfGenerator';
import { formatDate, formatCurrencyExact } from '../../lib/format';
import { useToast } from '../../context/ToastContext';
import type { Order } from '../../types';
import { Button, Field, inputCls, Modal } from '../ui';

interface OrderPdfModalProps {
  open: boolean;
  onClose: () => void;
  orders: Order[];
}

export const OrderPdfModal: React.FC<OrderPdfModalProps> = ({ open, onClose, orders }) => {
  const { showToast } = useToast();
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [title, setTitle] = useState('Orders Dispatch & Sales Report');
  const [selectedCols, setSelectedCols] = useState<string[]>(
    PDF_COLUMN_OPTIONS.filter((c) => c.defaultSelected).map((c) => c.key)
  );
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const filteredOrders = orders.filter((o) => {
    if (startDate && o.order_date < startDate) return false;
    if (endDate && o.order_date > endDate) return false;
    return true;
  });

  useEffect(() => {
    if (open) {
      setSelectedIds(filteredOrders.map((o) => o.id));
    }
  }, [open, startDate, endDate, orders.length]);

  const toggleCol = (key: string) => {
    setSelectedCols((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleOrder = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleGenerate = () => {
    const chosen = filteredOrders.filter((o) => selectedIds.includes(o.id));
    if (!chosen.length) {
      showToast('Select at least one order to include in the PDF.', 'error');
      return;
    }
    if (!selectedCols.length) {
      showToast('Select at least one column to include in the PDF.', 'error');
      return;
    }
    generateOrdersPdf({
      title: title.trim() || 'Orders Report',
      orders: chosen,
      selectedColumns: selectedCols,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
    });
    showToast(`PDF generated for ${chosen.length} order(s).`, 'success');
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Generate Custom PDF Report"
      subtitle="Default columns: Serial Number, Customer Name, Mattress Name, Mattress Size"
      maxWidth="max-w-3xl"
    >
      <div className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Report Title">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="From Date">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="To Date">
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className={inputCls}
            />
          </Field>
        </div>

        {/* Columns Picker */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F3A]">
              Choose Columns ({selectedCols.length} selected)
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() =>
                  setSelectedCols(PDF_COLUMN_OPTIONS.filter((c) => c.defaultSelected).map((c) => c.key))
                }
                className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                Reset Default
              </button>
              <button
                type="button"
                onClick={() => setSelectedCols(PDF_COLUMN_OPTIONS.map((c) => c.key))}
                className="text-xs font-semibold text-[#0B1F3A] hover:underline cursor-pointer"
              >
                Select All
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {PDF_COLUMN_OPTIONS.map((col) => {
              const checked = selectedCols.includes(col.key);
              return (
                <button
                  key={col.key}
                  type="button"
                  onClick={() => toggleCol(col.key)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-semibold text-left transition-colors min-h-[40px] cursor-pointer ${
                    checked
                      ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {checked ? (
                    <CheckSquare className="h-4 w-4 shrink-0 text-emerald-300" />
                  ) : (
                    <Square className="h-4 w-4 shrink-0 text-slate-400" />
                  )}
                  <span className="truncate">{col.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Orders Picker */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F3A]">
              Select Orders ({selectedIds.length}/{filteredOrders.length})
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSelectedIds(filteredOrders.map((o) => o.id))}
                className="text-xs font-semibold text-[#0B1F3A] hover:underline cursor-pointer"
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
              >
                None
              </button>
            </div>
          </div>
          <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
            {filteredOrders.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500">
                No orders match the selected date range.
              </div>
            ) : (
              filteredOrders.map((o) => {
                const checked = selectedIds.includes(o.id);
                return (
                  <label
                    key={o.id}
                    className={`flex items-center gap-3 p-3 cursor-pointer text-xs hover:bg-slate-50 ${
                      checked ? 'bg-blue-50/40' : ''
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleOrder(o.id)}
                      className="h-4 w-4 accent-[#0B1F3A]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-[#0B1F3A] truncate">
                        {o.order_code} — {o.customer_name}
                      </p>
                      <p className="text-slate-500 truncate">
                        {o.mattress_items.map((m) => `${m.product_name} (${m.size})`).join(', ')} •{' '}
                        {formatDate(o.order_date)}
                      </p>
                    </div>
                    <span className="font-bold text-[#0B1F3A] shrink-0">
                      {formatCurrencyExact(o.total_bill)}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-3 border-t border-slate-200">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleGenerate} size="lg">
            <FileDown className="h-4 w-4" /> Download Printable PDF
          </Button>
        </div>
      </div>
    </Modal>
  );
};
