import React, { useState } from 'react';
import { ArrowRight, Calculator, Layers, LogIn, Plus, ShieldCheck, Store } from 'lucide-react';
import { SAMPLE_TEMPLATES, type SampleSeedTemplate } from '../lib/sampleData';
import { APP_BRAND } from '../types/models';
import { PWAInstallButton } from './PWAControls';
import { Field, inputCls, primaryBtnCls, selectCls } from './UI';

export const SignInScreen: React.FC<{
  onSignIn: () => void;
  onEnterTester: () => void;
  loading: boolean;
  error?: string;
}> = ({ onSignIn, onEnterTester, loading, error }) => {
  return (
    <div className="min-h-dvh flex flex-col justify-between p-5 sm:p-8 lg:p-12 pt-safe pb-safe">
      <header className="max-w-6xl w-full mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <img src="/icon.svg" alt={APP_BRAND} className="w-8 h-8 rounded-xl shadow-xs" />
          <span className="text-lg font-bold tracking-tight text-[#102120]">{APP_BRAND}</span>
        </div>
        <PWAInstallButton compact />
      </header>

      <main className="max-w-6xl w-full mx-auto grid lg:grid-cols-12 gap-8 lg:gap-12 items-center my-8">
        <div className="lg:col-span-7 space-y-5">
          <h1
            className="text-3xl sm:text-5xl font-bold tracking-tight text-[#102120] leading-[1.12]"
            style={{ textWrap: 'balance' }}
          >
            Satu kasir universal untuk barang, resep, dan jasa.
          </h1>
          <p className="text-base text-[#4f6663] max-w-xl leading-relaxed">
            Rancang sendiri aturan tiap usaha — satuan desimal meter/gram/kg, HPP resep dan
            kemasan, diskon, biaya layanan, PPN/PB1, PPh, biaya titipan, hingga simulasi
            penawaran yang siap dikonversi satu klik.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onSignIn}
              disabled={loading}
              className="inline-flex items-center justify-center gap-2.5 min-h-[48px] px-6 rounded-2xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D625C] shadow-lg shadow-[#0F766E]/20 transition-all"
            >
              <LogIn className="w-4 h-4" strokeWidth={1.75} />
              <span>{loading ? 'Menghubungkan...' : 'Masuk dengan Google'}</span>
            </button>
            <button
              type="button"
              onClick={onEnterTester}
              disabled={loading}
              className="inline-flex items-center justify-center gap-2.5 min-h-[48px] px-6 rounded-2xl bg-white/85 border border-[#0F766E]/25 text-[#0F766E] text-sm font-semibold hover:bg-white transition-all"
            >
              <Store className="w-4 h-4" strokeWidth={1.75} />
              <span>Masuk Mode Tester</span>
            </button>
          </div>
          <p className="text-xs text-[#617774]">
            Mode Tester langsung membuka 4 contoh usaha lengkap (Cafe, Material, Laundry, Notaris) beserta transaksi uji tanpa perlu login.
          </p>
          {error && <p className="text-sm text-rose-700">{error}</p>}
        </div>

        <div className="lg:col-span-5">
          <div className="glass-surface rounded-3xl p-6 space-y-5">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-[#E6F4F2] text-[#0F766E] flex items-center justify-center shrink-0">
                <Layers className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#102120]">Item & Satuan Universal</h3>
                <p className="text-xs text-[#59706d] mt-1 leading-relaxed">
                  Barang jadi, produk resep/kemasan, hingga jasa profesional dalam satu mesin tanpa
                  preset kaku.
                </p>
              </div>
            </div>
            <div className="h-px bg-[#102120]/8" />
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-[#E6F4F2] text-[#0F766E] flex items-center justify-center shrink-0">
                <Calculator className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#102120]">HPP, Pajak & Simulasi</h3>
                <p className="text-xs text-[#59706d] mt-1 leading-relaxed">
                  Moving Average, susut bahan, PB1/PPN eksklusif atau inklusif, PPh, biaya titipan
                  non-omzet, serta draft penawaran.
                </p>
              </div>
            </div>
            <div className="h-px bg-[#102120]/8" />
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-[#E6F4F2] text-[#0F766E] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#102120]">Multi-Usaha Terisolasi</h3>
                <p className="text-xs text-[#59706d] mt-1 leading-relaxed">
                  Kelola beberapa usaha terpisah dalam satu akun lengkap dengan pemisahan role dan
                  PIN otorisasi.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="max-w-6xl w-full mx-auto text-xs text-[#697f7c] flex flex-wrap items-center justify-between gap-2">
        <span>{APP_BRAND} — Aplikasi Kasir &amp; Tagihan Multi-Usaha</span>
        <span>Responsif untuk HP, Tablet &amp; Desktop</span>
      </footer>
    </div>
  );
};

export const BusinessOnboarding: React.FC<{
  onCreateBlank: (name: string, category: string, taxEnabled: boolean, taxLabel: string, taxRate: number) => Promise<void>;
  onLoadTemplate: (tpl: SampleSeedTemplate) => Promise<void>;
  busy: boolean;
}> = ({ onCreateBlank, onLoadTemplate, busy }) => {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Umum / Campuran');
  const [taxEnabled, setTaxEnabled] = useState(false);
  const [taxLabel, setTaxLabel] = useState('PPN');
  const [taxRate, setTaxRate] = useState('11');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onCreateBlank(name.trim(), category, taxEnabled, taxLabel.trim() || 'PPN', Number(taxRate) || 0);
  };

  return (
    <div className="max-w-4xl mx-auto py-8 px-4 space-y-8">
      <div className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#102120]">
          Mulai Usaha Pertama Anda
        </h1>
        <p className="text-sm text-[#556b68] max-w-2xl">
          Buat usaha kosong sesuai kebutuhan sendiri, atau muat contoh usaha siap coba yang tetap
          bebas Anda ubah seluruh pengaturannya.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="glass-surface rounded-3xl p-6 space-y-4">
        <div className="flex items-center gap-2.5 text-sm font-semibold text-[#102120]">
          <Store className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
          <span>Buat Usaha Baru dari Kosong</span>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Nama Usaha">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Misal: Toko Berkah Mandiri"
              required
              className={inputCls}
            />
          </Field>
          <Field label="Keterangan Singkat (Opsional)">
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Retail, Jasa, Cafe, dll."
              className={inputCls}
            />
          </Field>
        </div>
        <div className="grid sm:grid-cols-3 gap-4 items-end">
          <Field label="Status Pajak Default">
            <select
              value={taxEnabled ? 'on' : 'off'}
              onChange={(e) => setTaxEnabled(e.target.value === 'on')}
              className={selectCls}
            >
              <option value="off">Non-aktif (bisa diubah nanti)</option>
              <option value="on">Aktif</option>
            </select>
          </Field>
          {taxEnabled && (
            <>
              <Field label="Label Pajak">
                <input
                  type="text"
                  value={taxLabel}
                  onChange={(e) => setTaxLabel(e.target.value)}
                  placeholder="PPN / PB1"
                  className={inputCls}
                />
              </Field>
              <Field label="Tarif (%)">
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={100}
                  step="0.5"
                  value={taxRate}
                  onChange={(e) => setTaxRate(e.target.value)}
                  className={inputCls}
                />
              </Field>
            </>
          )}
        </div>
        <div className="pt-2">
          <button type="submit" disabled={busy || !name.trim()} className={primaryBtnCls}>
            <Plus className="w-4 h-4" strokeWidth={1.75} />
            <span>{busy ? 'Menyimpan...' : 'Buat Usaha'}</span>
          </button>
        </div>
      </form>

      <div className="space-y-3">
        <div className="text-sm font-semibold text-[#102120]">Atau Muat Contoh Siap Coba</div>
        <div className="grid sm:grid-cols-2 gap-3.5">
          {SAMPLE_TEMPLATES.map((tpl) => (
            <button
              key={tpl.key}
              type="button"
              disabled={busy}
              onClick={() => onLoadTemplate(tpl)}
              className="solid-card rounded-2xl p-5 text-left hover:border-[#0F766E]/40 hover:bg-white transition-all flex flex-col justify-between gap-3 group disabled:opacity-50"
            >
              <div>
                <div className="text-sm font-semibold text-[#102120] flex items-center justify-between gap-2">
                  <span>{tpl.label}</span>
                  <ArrowRight className="w-4 h-4 text-[#0F766E] group-hover:translate-x-0.5 transition-transform" strokeWidth={1.75} />
                </div>
                <p className="text-xs text-[#59706d] mt-1.5 leading-relaxed">{tpl.subtitle}</p>
              </div>
              <span className="text-xs font-medium text-[#0F766E]">
                {tpl.items.length} item contoh · Bebas diedit
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
