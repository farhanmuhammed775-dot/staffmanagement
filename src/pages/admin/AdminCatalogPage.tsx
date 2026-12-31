import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Edit3, Trash2, Landmark, History } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatCurrencyExact, formatDate } from '../../lib/format';
import { useToast } from '../../context/ToastContext';
import type { MattressProduct, PartnerAccount, PillowProduct } from '../../types';
import {
  Button,
  Card,
  Field,
  inputCls,
  LoadingState,
  Modal,
  PageHeader,
  StatusBadge,
} from '../../components/ui';

export const AdminCatalogPage: React.FC = () => {
  const { showToast } = useToast();
  const [tab, setTab] = useState<'mattresses' | 'pillows' | 'partners' | 'costs'>('mattresses');
  const [mattresses, setMattresses] = useState<MattressProduct[]>([]);
  const [pillows, setPillows] = useState<PillowProduct[]>([]);
  const [partners, setPartners] = useState<PartnerAccount[]>([]);
  const [costHistory, setCostHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Mattress Modal
  const [mOpen, setMOpen] = useState(false);
  const [editM, setEditM] = useState<MattressProduct | null>(null);
  const [mName, setMName] = useState('');
  const [mSku, setMSku] = useState('');
  const [mDesc, setMDesc] = useState('');
  const [mSizes, setMSizes] = useState<Array<{ size: string; price: number; cost: number }>>([
    { size: 'Queen (72x60)', price: 14000, cost: 7500 },
  ]);

  // Pillow Modal
  const [pOpen, setPOpen] = useState(false);
  const [editP, setEditP] = useState<PillowProduct | null>(null);
  const [pName, setPName] = useState('');
  const [pPrice, setPPrice] = useState('');
  const [pCost, setPCost] = useState('');

  // Partner Modal
  const [paOpen, setPaOpen] = useState(false);
  const [editPa, setEditPa] = useState<PartnerAccount | null>(null);
  const [paName, setPaName] = useState('');
  const [paHolder, setPaHolder] = useState('');
  const [paDesc, setPaDesc] = useState('');
  const [paInstr, setPaInstr] = useState('');

  const load = useCallback(async () => {
    try {
      const [cat, ch] = await Promise.all([
        apiFetch('/api/catalog?all=true'),
        apiFetch('/api/catalog/cost-history'),
      ]);
      setMattresses(cat.mattresses || []);
      setPillows(cat.pillows || []);
      setPartners(cat.partner_accounts || []);
      setCostHistory(ch.history || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const saveMattress = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name: mName.trim(),
        sku: mSku.trim() || null,
        description: mDesc.trim(),
        default_size: mSizes[0]?.size || 'Queen (72x60)',
        sizes: mSizes,
        is_active: true,
      };
      if (editM) {
        await apiFetch(`/api/catalog/mattresses/${editM.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/catalog/mattresses', { method: 'POST', body: JSON.stringify(payload) });
      }
      showToast('Mattress saved! Historical order costs remain preserved.', 'success');
      setMOpen(false);
      load();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const savePillow = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = { name: pName.trim(), unit_price: Number(pPrice), unit_cost: Number(pCost), is_active: true };
      if (editP) {
        await apiFetch(`/api/catalog/pillows/${editP.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/catalog/pillows', { method: 'POST', body: JSON.stringify(payload) });
      }
      showToast('Pillow product saved!', 'success');
      setPOpen(false);
      load();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const savePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        partner_name: paName.trim(),
        account_holder: paHolder.trim(),
        account_description: paDesc.trim(),
        instructions: paInstr.trim(),
        is_active: true,
      };
      if (editPa) {
        await apiFetch(`/api/catalog/partners/${editPa.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/catalog/partners', { method: 'POST', body: JSON.stringify(payload) });
      }
      showToast('Partner account saved!', 'success');
      setPaOpen(false);
      load();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  if (loading) return <LoadingState label="Loading catalog & costs..." />;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Products, Costs & Partners"
        subtitle="Manage selling prices, cost prices (historical costs preserved), and partner receiving accounts"
      />

      <div className="flex flex-wrap gap-1.5 bg-white p-1.5 rounded-xl border border-slate-200 card-shadow w-fit">
        {([
          ['mattresses', `Mattresses (${mattresses.length})`],
          ['pillows', `Pillows (${pillows.length})`],
          ['partners', `Partner Accounts (${partners.length})`],
          ['costs', 'Cost History Log'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold min-h-[38px] cursor-pointer transition-colors ${
              tab === key ? 'bg-[#0B1F3A] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'mattresses' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <Button
              onClick={() => {
                setEditM(null);
                setMName('');
                setMSku('');
                setMDesc('');
                setMSizes([
                  { size: 'Single (72x36)', price: 8000, cost: 4300 },
                  { size: 'Queen (72x60)', price: 14500, cost: 7800 },
                  { size: 'King (72x72)', price: 17500, cost: 9400 },
                ]);
                setMOpen(true);
              }}
            >
              <Plus className="h-4 w-4" /> Add Mattress
            </Button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {mattresses.map((m) => (
              <Card key={m.id} className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-base text-[#0B1F3A]">{m.name}</h3>
                    <p className="text-xs text-slate-500">{m.sku || 'No SKU'} • {m.description}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditM(m);
                      setMName(m.name);
                      setMSku(m.sku || '');
                      setMDesc(m.description || '');
                      setMSizes(m.sizes.map((s) => ({ size: s.size, price: Number(s.price), cost: Number(s.cost || 0) })));
                      setMOpen(true);
                    }}
                  >
                    <Edit3 className="h-3.5 w-3.5" /> Edit
                  </Button>
                </div>
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <table className="w-full text-xs">
                    <thead className="bg-[#F4F7FB] text-slate-600">
                      <tr>
                        <th className="px-3 py-2 text-left">Size</th>
                        <th className="px-3 py-2 text-right">Sale Price</th>
                        <th className="px-3 py-2 text-right">Cost Price</th>
                        <th className="px-3 py-2 text-right">Margin</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {m.sizes.map((s, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-2 font-medium text-[#0B1F3A]">{s.size}</td>
                          <td className="px-3 py-2 text-right font-semibold">{formatCurrencyExact(s.price)}</td>
                          <td className="px-3 py-2 text-right text-slate-600">{formatCurrencyExact(s.cost || 0)}</td>
                          <td className="px-3 py-2 text-right font-bold text-emerald-700">
                            {formatCurrencyExact(Number(s.price) - Number(s.cost || 0))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {tab === 'pillows' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <Button onClick={() => { setEditP(null); setPName(''); setPPrice(''); setPCost(''); setPOpen(true); }}>
              <Plus className="h-4 w-4" /> Add Pillow
            </Button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {pillows.map((p) => (
              <Card key={p.id} className="space-y-3">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="font-bold text-[#0B1F3A]">{p.name}</h3>
                    <p className="text-xs text-slate-500">{p.sku || 'Standard'}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditP(p);
                      setPName(p.name);
                      setPPrice(String(p.unit_price));
                      setPCost(String(p.unit_cost || 0));
                      setPOpen(true);
                    }}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="p-2 rounded-lg bg-[#F4F7FB]">
                    <span className="text-slate-500 block">Price</span>
                    <strong className="text-[#0B1F3A]">{formatCurrencyExact(p.unit_price)}</strong>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-50">
                    <span className="text-slate-500 block">Cost</span>
                    <strong>{formatCurrencyExact(p.unit_cost || 0)}</strong>
                  </div>
                  <div className="p-2 rounded-lg bg-emerald-50">
                    <span className="text-emerald-700 block">Margin</span>
                    <strong className="text-emerald-800">{formatCurrencyExact(p.unit_price - (p.unit_cost || 0))}</strong>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {tab === 'partners' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <Button onClick={() => { setEditPa(null); setPaName(''); setPaHolder(''); setPaDesc(''); setPaInstr(''); setPaOpen(true); }}>
              <Plus className="h-4 w-4" /> Add Partner Account
            </Button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {partners.map((pa) => (
              <Card key={pa.id} className="space-y-2.5">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2">
                    <Landmark className="h-5 w-5 text-blue-700" />
                    <h3 className="font-bold text-[#0B1F3A]">{pa.partner_name}</h3>
                  </div>
                  <StatusBadge status={pa.is_active ? 'active' : 'inactive'} />
                </div>
                <p className="text-xs font-semibold text-slate-700">{pa.account_holder}</p>
                <p className="text-xs text-slate-600">{pa.account_description}</p>
                {pa.instructions && <p className="text-[11px] text-blue-800 bg-blue-50 p-2 rounded-lg">{pa.instructions}</p>}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditPa(pa);
                    setPaName(pa.partner_name);
                    setPaHolder(pa.account_holder);
                    setPaDesc(pa.account_description);
                    setPaInstr(pa.instructions);
                    setPaOpen(true);
                  }}
                >
                  <Edit3 className="h-3.5 w-3.5" /> Edit
                </Button>
              </Card>
            ))}
          </div>
        </div>
      )}

      {tab === 'costs' && (
        <Card padding="p-0" className="overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2">
            <History className="h-4 w-4 text-[#0B1F3A]" />
            <h3 className="font-bold text-sm text-[#0B1F3A]">Historical Product Cost Changes</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#0B1F3A] text-white">
                <tr>
                  <th className="px-4 py-3">Effective Date</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Size</th>
                  <th className="px-4 py-3 text-right">Cost Price</th>
                  <th className="px-4 py-3">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {costHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-2.5 whitespace-nowrap">{formatDate(h.effective_from)}</td>
                    <td className="px-4 py-2.5 uppercase text-[10px] font-bold text-slate-600">{h.product_type}</td>
                    <td className="px-4 py-2.5 font-semibold text-[#0B1F3A]">{h.product_name}</td>
                    <td className="px-4 py-2.5">{h.size}</td>
                    <td className="px-4 py-2.5 text-right font-bold">{formatCurrencyExact(h.cost_price)}</td>
                    <td className="px-4 py-2.5 text-slate-500">{h.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Mattress Modal */}
      <Modal open={mOpen} onClose={() => setMOpen(false)} title={editM ? `Edit ${editM.name}` : 'Add Mattress Product'} maxWidth="max-w-2xl">
        <form onSubmit={saveMattress} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Mattress Name" required>
              <input type="text" required value={mName} onChange={(e) => setMName(e.target.value)} className={inputCls} />
            </Field>
            <Field label="SKU (optional)">
              <input type="text" value={mSku} onChange={(e) => setMSku(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Description">
            <input type="text" value={mDesc} onChange={(e) => setMDesc(e.target.value)} className={inputCls} />
          </Field>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#0B1F3A]">Sizes, Sale Prices &amp; Cost Prices</span>
              <Button type="button" size="sm" variant="outline" onClick={() => setMSizes((p) => [...p, { size: 'Custom', price: 0, cost: 0 }])}>
                <Plus className="h-3.5 w-3.5" /> Add Size
              </Button>
            </div>
            {mSizes.map((s, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <input
                  className={`${inputCls} col-span-5`}
                  value={s.size}
                  placeholder="Size"
                  onChange={(e) => setMSizes((prev) => prev.map((r, i) => (i === idx ? { ...r, size: e.target.value } : r)))}
                />
                <input
                  type="number"
                  className={`${inputCls} col-span-3`}
                  value={s.price}
                  placeholder="Price"
                  onChange={(e) => setMSizes((prev) => prev.map((r, i) => (i === idx ? { ...r, price: Number(e.target.value) } : r)))}
                />
                <input
                  type="number"
                  className={`${inputCls} col-span-3`}
                  value={s.cost}
                  placeholder="Cost"
                  onChange={(e) => setMSizes((prev) => prev.map((r, i) => (i === idx ? { ...r, cost: Number(e.target.value) } : r)))}
                />
                <button
                  type="button"
                  onClick={() => setMSizes((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 text-rose-600 flex justify-center"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setMOpen(false)}>Cancel</Button>
            <Button type="submit">Save Mattress</Button>
          </div>
        </form>
      </Modal>

      {/* Pillow Modal */}
      <Modal open={pOpen} onClose={() => setPOpen(false)} title={editP ? `Edit ${editP.name}` : 'Add Pillow Product'} maxWidth="max-w-md">
        <form onSubmit={savePillow} className="space-y-4">
          <Field label="Pillow Name" required>
            <input type="text" required value={pName} onChange={(e) => setPName(e.target.value)} className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Sale Price (₹)" required>
              <input type="number" min={0} required value={pPrice} onChange={(e) => setPPrice(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Cost Price (₹)" required>
              <input type="number" min={0} required value={pCost} onChange={(e) => setPCost(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPOpen(false)}>Cancel</Button>
            <Button type="submit">Save Pillow</Button>
          </div>
        </form>
      </Modal>

      {/* Partner Account Modal */}
      <Modal open={paOpen} onClose={() => setPaOpen(false)} title={editPa ? 'Edit Partner Account' : 'Add Partner Account'} maxWidth="max-w-md">
        <form onSubmit={savePartner} className="space-y-4">
          <Field label="Partner Name" required>
            <input type="text" required value={paName} onChange={(e) => setPaName(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Account Holder / Bank">
            <input type="text" value={paHolder} onChange={(e) => setPaHolder(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Account / UPI Description">
            <input type="text" value={paDesc} onChange={(e) => setPaDesc(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Payment Instructions">
            <input type="text" value={paInstr} onChange={(e) => setPaInstr(e.target.value)} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPaOpen(false)}>Cancel</Button>
            <Button type="submit">Save Partner</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
