import React, { useState } from 'react';
import {
  ArrowRight,
  Calculator,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  LogIn,
  Plus,
  QrCode,
  ShieldCheck,
  Store,
} from 'lucide-react';
import { SAMPLE_TEMPLATES, type SampleSeedTemplate } from '../lib/sampleData';
import { isValidBusinessCode, normalizeBusinessCode, normalizeStaffUsername } from '../lib/staffAuth';
import { APP_BRAND } from '../types/models';
import { NumericInput } from './NumericInput';
import { Field, inputCls, Modal, primaryBtnCls, secondaryBtnCls, selectCls } from './UI';

export const SignInScreen: React.FC<{
  onSignIn: () => void;
  onSignInRedirect?: () => void;
  onStaffSignIn: (businessCode: string, username: string, password: string) => Promise<void>;
  onEnterTester: () => void;
  showTester?: boolean;
  loading: boolean;
  error?: string;
}> = ({ onSignIn, onSignInRedirect, onStaffSignIn, onEnterTester, showTester = false, loading, error }) => {
  const [loginMode, setLoginMode] = useState<'owner' | 'staff'>('owner');
  const [businessCode, setBusinessCode] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessCode.trim() || !username.trim() || !password) return;
    await onStaffSignIn(businessCode, username, password);
  };

  return (
    <div className="min-h-dvh flex flex-col justify-between px-4 sm:px-6 lg:px-8 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <header className="max-w-6xl w-full mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <img src="/icon.svg" alt={APP_BRAND} className="w-8 h-8 rounded-lg shadow-xs" />
          <span className="text-lg font-bold tracking-tight text-[#102120]">{APP_BRAND}</span>
        </div>
      </header>

      <main className="max-w-6xl w-full mx-auto grid lg:grid-cols-12 gap-8 lg:gap-12 items-center my-8">
        <div className="lg:col-span-7 space-y-6">
          <h1
            className="text-3xl sm:text-5xl font-bold tracking-tight text-[#102120] leading-[1.12]"
            style={{ textWrap: 'balance' }}
          >
            Urus kasir, stok, dan tagihan jadi lebih ringan.
          </h1>
          <p className="text-base text-[#556b68] max-w-xl leading-relaxed">
            Mau jualan kopi, bahan bangunan, laundry kiloan, sampai jasa kantor — semua bisa dicatat
            rapi di satu tempat, tanpa ribet hitung ulang di buku atau spreadsheet.
          </p>

          <div className="max-w-md space-y-4">
            <div className="grid grid-cols-2 p-1 rounded-xl bg-[#e6eeec] h-[44px] items-center">
              <button
                type="button"
                onClick={() => setLoginMode('owner')}
                className={`h-[36px] rounded-lg text-xs font-semibold transition-all ${
                  loginMode === 'owner'
                    ? 'bg-white text-[#102120] shadow-xs'
                    : 'text-[#556b68] hover:text-[#102120]'
                }`}
              >
                Pemilik (Google)
              </button>
              <button
                type="button"
                onClick={() => setLoginMode('staff')}
                className={`h-[36px] rounded-lg text-xs font-semibold transition-all ${
                  loginMode === 'staff'
                    ? 'bg-white text-[#102120] shadow-xs'
                    : 'text-[#556b68] hover:text-[#102120]'
                }`}
              >
                Tim / Kasir
              </button>
            </div>

            {loginMode === 'owner' ? (
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D625C] shadow-lg shadow-[#0F766E]/20 transition-all"
                >
                  <LogIn className="w-4 h-4" strokeWidth={1.75} />
                  <span>{loading ? 'Sebentar ya...' : 'Masuk dengan Google'}</span>
                </button>
                {showTester && (
                  <button
                    type="button"
                    onClick={onEnterTester}
                    disabled={loading}
                    className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 rounded-xl bg-white border border-[#102120]/12 text-[#102120] text-sm font-semibold hover:bg-[#f4f8f7] transition-all"
                  >
                    <Store className="w-4 h-4" strokeWidth={1.75} />
                    <span>Coba Contoh (Preview)</span>
                  </button>
                )}
              </div>
            ) : (
              <form onSubmit={handleStaffSubmit} className="solid-card rounded-2xl p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#102120]">
                  <KeyRound className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
                  <span>Masuk Tim Tanpa Email / No. HP</span>
                </div>
                <Field label="Kode Toko" hint="Minta Kode Toko dari Pemilik usaha di menu Pengaturan.">
                  <input
                    type="text"
                    required
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={businessCode}
                    onChange={(e) => setBusinessCode(e.target.value)}
                    onBlur={() => setBusinessCode((v) => normalizeBusinessCode(v))}
                    placeholder="Misal: kopi-senja-a1b2"
                    className={inputCls}
                  />
                </Field>
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="User ID">
                    <input
                      type="text"
                      required
                      autoCapitalize="none"
                      autoCorrect="off"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      onBlur={() => setUsername((v) => normalizeStaffUsername(v))}
                      placeholder="Misal: kasir1"
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Password">
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimal 6 karakter"
                        className={`${inputCls} pr-11`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                        className="absolute right-0 top-0 h-[44px] w-[44px] flex items-center justify-center text-[#556b68] hover:text-[#102120]"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" strokeWidth={1.75} />
                        ) : (
                          <Eye className="w-4 h-4" strokeWidth={1.75} />
                        )}
                      </button>
                    </div>
                  </Field>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={loading || !businessCode.trim() || !username.trim() || !password}
                    className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D625C] shadow-lg shadow-[#0F766E]/20 transition-all disabled:opacity-50"
                  >
                    <LogIn className="w-4 h-4" strokeWidth={1.75} />
                    <span>{loading ? 'Memeriksa...' : 'Masuk sebagai Tim'}</span>
                  </button>
                  {showTester && (
                    <button
                      type="button"
                      onClick={onEnterTester}
                      disabled={loading}
                      className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-xl bg-white border border-[#102120]/12 text-[#102120] text-sm font-semibold hover:bg-[#f4f8f7] transition-all"
                    >
                      <Store className="w-4 h-4" strokeWidth={1.75} />
                      <span>Preview</span>
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>

          {showTester && loginMode === 'owner' && (
            <p className="text-xs text-[#617774]">
              Tombol ini khusus tampil di preview untuk melihat contoh Cafe, Material, Laundry, dan Notaris tanpa menyimpan ke akunmu.
            </p>
          )}

          {error && (
            <div className="space-y-2">
              <p className="text-sm text-rose-700">{error}</p>
              {loginMode === 'owner' && onSignInRedirect && (
                <button
                  type="button"
                  onClick={onSignInRedirect}
                  disabled={loading}
                  className="text-xs font-semibold text-[#0F766E] underline hover:text-[#0D625C]"
                >
                  Coba login tanpa pop-up (disarankan untuk Safari iOS)
                </button>
              )}
            </div>
          )}
        </div>

        {/* Layer 2 showcase card: outer rounded-3xl (24px) + p-3 (12px) -> inner icon box rounded-xl (12px) */}
        <div className="lg:col-span-5">
          <div className="glass-surface rounded-3xl p-3 divide-y divide-[#102120]/8">
            <div className="flex items-start gap-4 p-3">
              <div className="w-10 h-10 rounded-xl bg-[#f4f8f7] border border-[#102120]/6 text-[#0F766E] flex items-center justify-center shrink-0">
                <Layers className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#102120]">Cocok buat usaha apa saja</h3>
                <p className="text-xs text-[#556b68] mt-1 leading-relaxed">
                  Dari hitungan satuan, meteran, kiloan, sampai produk berbasis komponen lengkap
                  dengan kemasan. Atur sendiri sesuai cara kerjamu.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-4 p-3">
              <div className="w-10 h-10 rounded-xl bg-[#f4f8f7] border border-[#102120]/6 text-[#0F766E] flex items-center justify-center shrink-0">
                <Calculator className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#102120]">Hitungan jelas dari awal</h3>
                <p className="text-xs text-[#556b68] mt-1 leading-relaxed">
                  Modal, untung, diskon, pajak, sampai biaya titipan seperti materai tercatat
                  terpisah supaya laporan tetap jujur dan mudah dibaca.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-4 p-3">
              <div className="w-10 h-10 rounded-xl bg-[#f4f8f7] border border-[#102120]/6 text-[#0F766E] flex items-center justify-center shrink-0">
                <QrCode className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#102120]">QRIS statis langsung jadi dinamis</h3>
                <p className="text-xs text-[#556b68] mt-1 leading-relaxed">
                  Pakai QRIS statis yang sudah kamu punya, nominal belanja otomatis terisi saat
                  pelanggan scan. Tidak termasuk verifikasi otomatis — cek dana masuk tetap manual
                  dari aplikasi atau soundbox merchant.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-4 p-3">
              <div className="w-10 h-10 rounded-xl bg-[#f4f8f7] border border-[#102120]/6 text-[#0F766E] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#102120]">Punya lebih dari satu usaha?</h3>
                <p className="text-xs text-[#556b68] mt-1 leading-relaxed">
                  Simpan masing-masing terpisah dalam satu akun, tinggal pindah dari atas tanpa
                  takut datanya tercampur.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="max-w-6xl w-full mx-auto pb-12 sm:pb-0 text-xs text-[#617774] flex flex-wrap items-center justify-between gap-2">
        <span>{APP_BRAND} — Teman catatan harian usahamu</span>
        <span>Nyaman dibuka dari HP, tablet, atau laptop</span>
      </footer>
    </div>
  );
};

export const BusinessOnboarding: React.FC<{
  onCreateBlank: (
    name: string,
    category: string,
    taxEnabled: boolean,
    taxLabel: string,
    taxRate: number,
    businessCode?: string
  ) => Promise<void>;
  onLoadTemplate: (
    tpl: SampleSeedTemplate,
    customName?: string,
    customCategory?: string,
    customBusinessCode?: string
  ) => Promise<void>;
  onOpenAdmin?: () => void;
  busy: boolean;
}> = ({ onCreateBlank, onLoadTemplate, onOpenAdmin, busy }) => {
  const [name, setName] = useState('');
  const [businessCode, setBusinessCode] = useState('');
  const [category, setCategory] = useState('Umum / Campuran');
  const [taxEnabled, setTaxEnabled] = useState(false);
  const [taxLabel, setTaxLabel] = useState('PPN');
  const [taxRate, setTaxRate] = useState('11');
  const [formError, setFormError] = useState('');
  const [selectedTpl, setSelectedTpl] = useState<SampleSeedTemplate | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplCategory, setTplCategory] = useState('');
  const [tplBusinessCode, setTplBusinessCode] = useState('');
  const [tplError, setTplError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setFormError('');
    const cleanCode = businessCode.trim() ? normalizeBusinessCode(businessCode) : '';
    if (cleanCode && !isValidBusinessCode(cleanCode)) {
      setFormError('Kode Toko harus 3–32 karakter (huruf kecil, angka, atau tanda hubung).');
      return;
    }
    await onCreateBlank(
      name.trim(),
      category,
      taxEnabled,
      taxLabel.trim() || 'PPN',
      Number(taxRate) || 0,
      cleanCode || undefined
    );
  };

  const openTemplateModal = (tpl: SampleSeedTemplate) => {
    setSelectedTpl(tpl);
    setTplName(tpl.business.name);
    setTplCategory(tpl.business.category || 'Umum');
    setTplBusinessCode(normalizeBusinessCode(tpl.business.name));
    setTplError('');
  };

  const handleConfirmTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTpl) return;
    setTplError('');
    const cleanCode = tplBusinessCode.trim() ? normalizeBusinessCode(tplBusinessCode) : '';
    if (cleanCode && !isValidBusinessCode(cleanCode)) {
      setTplError('Kode Toko harus 3–32 karakter (huruf kecil, angka, atau tanda hubung).');
      return;
    }
    await onLoadTemplate(
      selectedTpl,
      tplName.trim() || selectedTpl.business.name,
      tplCategory.trim() || selectedTpl.business.category,
      cleanCode || undefined
    );
    setSelectedTpl(null);
  };

  return (
    <div className="max-w-4xl mx-auto py-8 px-4 sm:px-6 space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#102120]">
            Yuk, siapkan usaha pertamamu
          </h1>
          <p className="text-sm text-[#556b68] max-w-2xl">
            Mulai dari kosong sesuai kebutuhan sendiri, atau pakai contoh yang sudah terisi biar bisa
            langsung lihat alurnya. Semuanya masih bebas diubah kapan saja.
          </p>
        </div>
        {onOpenAdmin && (
          <button
            type="button"
            onClick={onOpenAdmin}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-white border border-[#102120]/12 text-xs font-semibold text-[#102120] hover:bg-[#f4f8f7] transition-colors"
          >
            <ShieldCheck className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
            <span>Buka Halaman Admin</span>
          </button>
        )}
      </div>

      <form onSubmit={handleSubmit} className="solid-card rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#102120]">
          <Store className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
          <span>Buat Usaha Baru dari Kosong</span>
        </div>
        <div className="grid sm:grid-cols-3 gap-4">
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
          <Field
            label="Kode Toko (Opsional)"
            hint="Buat sendiri agar mudah diingat tim saat login (3–32 karakter)."
          >
            <input
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              value={businessCode}
              onChange={(e) => setBusinessCode(e.target.value)}
              onBlur={() => setBusinessCode((v) => (v.trim() ? normalizeBusinessCode(v) : ''))}
              placeholder={name.trim() ? normalizeBusinessCode(name) || 'toko-berkah' : 'Misal: berkah-mandiri'}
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
        {formError && <p className="text-xs text-rose-700">{formError}</p>}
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
                <NumericInput
                  allowDecimal
                  maxDecimals={2}
                  min={0}
                  max={100}
                  value={taxRate}
                  onValueChange={(_, raw) => setTaxRate(raw)}
                  calcTitle="Tarif Pajak (%)"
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

      <div className="space-y-4">
        <div className="text-sm font-semibold text-[#102120]">Atau Muat Contoh Siap Coba</div>
        <div className="grid sm:grid-cols-2 gap-4">
          {SAMPLE_TEMPLATES.map((tpl) => (
            <button
              key={tpl.key}
              type="button"
              disabled={busy}
              onClick={() => openTemplateModal(tpl)}
              className="solid-card rounded-2xl p-4 text-left hover:border-[#0F766E]/40 hover:bg-white transition-all flex flex-col justify-between gap-3 group disabled:opacity-50"
            >
              <div>
                <div className="text-sm font-semibold text-[#102120] flex items-center justify-between gap-2">
                  <span>{tpl.label}</span>
                  <ArrowRight className="w-4 h-4 text-[#0F766E] group-hover:translate-x-0.5 transition-transform" strokeWidth={1.75} />
                </div>
                <p className="text-xs text-[#556b68] mt-1 leading-relaxed">{tpl.subtitle}</p>
              </div>
              <span className="text-xs font-medium text-[#0F766E]">
                {tpl.items.length} item contoh · Bebas diedit
              </span>
            </button>
          ))}
        </div>
      </div>

      <Modal
        open={!!selectedTpl}
        onClose={() => !busy && setSelectedTpl(null)}
        title={selectedTpl ? `Sesuaikan Template ${selectedTpl.label}` : 'Sesuaikan Template'}
        subtitle="Ubah nama dan bidang usaha sesuai kebutuhanmu, lalu simpan."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleConfirmTemplate} className="space-y-4">
          <Field label="Nama Usaha">
            <input
              type="text"
              required
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
              placeholder="Nama usahamu"
              className={inputCls}
            />
          </Field>
          <Field
            label="Kode Toko (Opsional)"
            hint="Buat sendiri agar mudah diingat tim saat login (huruf kecil, angka, tanda hubung)."
          >
            <input
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              value={tplBusinessCode}
              onChange={(e) => setTplBusinessCode(e.target.value)}
              onBlur={() => setTplBusinessCode((v) => (v.trim() ? normalizeBusinessCode(v) : ''))}
              placeholder="Misal: kopi-senja"
              className={inputCls}
            />
          </Field>
          <Field label="Bidang / Kategori Usaha">
            <input
              type="text"
              value={tplCategory}
              onChange={(e) => setTplCategory(e.target.value)}
              placeholder="F&B, Retail, Jasa, dll."
              className={inputCls}
            />
          </Field>
          {tplError && <p className="text-xs text-rose-700">{tplError}</p>}
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button type="button" disabled={busy} onClick={() => setSelectedTpl(null)} className={secondaryBtnCls}>
              Batal
            </button>
            <button type="submit" disabled={busy || !tplName.trim()} className={primaryBtnCls}>
              <Plus className="w-4 h-4" strokeWidth={1.75} />
              <span>{busy ? 'Menyiapkan...' : 'Gunakan Template'}</span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
