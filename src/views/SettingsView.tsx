import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Eye, EyeOff, Globe, KeyRound, LogOut, QrCode, RefreshCw, Store, Trash2, Upload, UserCheck, UserX } from 'lucide-react';
import { NumericInput } from '../components/NumericInput';
import { QRISModal } from '../components/QRISModal';
import { SearchableSelect } from '../components/SearchableSelect';
import { hashPin } from '../lib/crypto';
import { decodeQRFromImageFile, renderQRDataUrl, validateQRIS } from '../lib/qris';
import { doc, getDocFromServer } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import { SAMPLE_TEMPLATES, type SampleSeedTemplate } from '../lib/sampleData';
import {
  deriveDefaultBusinessCode,
  isValidBusinessCode,
  isValidStaffUsername,
  normalizeBusinessCode,
  normalizeStaffUsername,
} from '../lib/staffAuth';
import { readStoredEnum, VIEW_STATE_KEYS, writeStoredValue } from '../lib/viewState';
import type { Business, StaffMember, StaffRole } from '../types/models';
import {
  dangerBtnCls,
  Field,
  inputCls,
  Modal,
  primaryBtnCls,
  secondaryBtnCls,
  selectCls,
  SwitchRow,
  textareaCls,
} from '../components/UI';

const ROLE_LABELS: Record<StaffRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  cashier: 'Kasir',
  staff: 'Staf',
  customer: 'Pelanggan',
};

const ASSIGNABLE_STAFF_ROLES: ('admin' | 'cashier' | 'staff')[] = ['admin', 'cashier', 'staff'];
const SIMULABLE_ROLES: ('owner' | 'admin' | 'cashier' | 'staff')[] = ['owner', 'admin', 'cashier', 'staff'];
const ROLE_PREVIEW_HINTS: Record<StaffRole, string> = {
  owner: 'Akses penuh: semua menu, HPP, pengaturan & hapus transaksi.',
  admin: 'Kelola katalog, HPP, transaksi, dan laporan tanpa hapus usaha.',
  cashier: 'Menu Beranda, Kasir & Katalog (tanpa HPP, maks diskon 10%).',
  staff: 'Khusus daftar order di Kasir (tanpa HPP & tanpa checkout).',
  customer: 'Akses terbatas.',
};

export const SettingsView: React.FC<{
  business: Business;
  businesses: Business[];
  staff: StaffMember[];
  activeRole: StaffRole;
  isOwnerSession: boolean;
  sessionActorName?: string;
  sessionUsername?: string;
  onChangeActiveRole: (role: StaffRole) => void;
  onOpenRolePreview?: (role: StaffRole) => void;
  onSwitchBusiness: (businessId: string) => void;
  onCreateBusiness: (name: string, category: string, businessCode?: string) => Promise<void>;
  onLoadTemplate: (
    tpl: SampleSeedTemplate,
    customName?: string,
    customCategory?: string,
    customBusinessCode?: string
  ) => Promise<void>;
  onUpdateBusiness: (patch: Partial<Omit<Business, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>) => Promise<void>;
  onDeleteBusiness: (businessId: string) => Promise<void>;
  onCreateStaffAccount: (payload: {
    name: string;
    username: string;
    password: string;
    role: StaffRole;
    maxDiscountPercent: number;
    canViewHpp: boolean;
    businessCode: string;
  }) => Promise<void>;
  onUpdateStaffAccount: (
    member: StaffMember,
    patch: Partial<Pick<StaffMember, 'name' | 'role' | 'maxDiscountPercent' | 'canViewHpp' | 'active'>>
  ) => Promise<void>;
  onDeleteStaffAccount: (member: StaffMember) => Promise<void>;
  onSignOut: () => void;
  onOpenPublicPreview?: () => void;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}> = ({
  business,
  businesses,
  staff,
  activeRole,
  isOwnerSession,
  sessionActorName,
  sessionUsername,
  onChangeActiveRole,
  onOpenRolePreview,
  onSwitchBusiness,
  onCreateBusiness,
  onLoadTemplate,
  onUpdateBusiness,
  onDeleteBusiness,
  onCreateStaffAccount,
  onUpdateStaffAccount,
  onDeleteStaffAccount,
  onSignOut,
  onOpenPublicPreview,
  onToast,
}) => {
  const effectiveDefaultCode = useMemo(
    () => business.businessCode || deriveDefaultBusinessCode(business.name, business.id),
    [business.businessCode, business.name, business.id]
  );

  const [cfg, setCfg] = useState<Business>({
    ...business,
    businessCode: business.businessCode || deriveDefaultBusinessCode(business.name, business.id),
  });
  const [newPin, setNewPin] = useState('');
  const [qrisPreviewOpen, setQrisPreviewOpen] = useState(false);
  const [qrisScanBusy, setQrisScanBusy] = useState(false);
  const [statusesText, setStatusesText] = useState(
    (business.orderStatuses || ['Masuk', 'Proses', 'Siap Ambil', 'Selesai']).join(', ')
  );
  const [newBizModal, setNewBizModal] = useState(false);
  const [newBizName, setNewBizName] = useState('');
  const [newBizCode, setNewBizCode] = useState('');
  const [newBizCat, setNewBizCat] = useState('');
  const [newBizErr, setNewBizErr] = useState('');
  const [selectedTpl, setSelectedTpl] = useState<SampleSeedTemplate | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplCode, setTplCode] = useState('');
  const [tplCat, setTplCat] = useState('');
  const [tplErr, setTplErr] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [saveErrorDetail, setSaveErrorDetail] = useState('');
  const [deleteBizOpen, setDeleteBizOpen] = useState(false);
  const [deletingBiz, setDeletingBiz] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedPublicUrl, setCopiedPublicUrl] = useState(false);
  const [publicQrOpen, setPublicQrOpen] = useState(false);
  const [publicQrDataUrl, setPublicQrDataUrl] = useState('');
  const [settingsTab, setSettingsTab] = useState<'business' | 'payment' | 'tax' | 'team'>(() =>
    readStoredEnum<'business' | 'payment' | 'tax' | 'team'>(
      VIEW_STATE_KEYS.settingsSubTab,
      ['business', 'payment', 'tax', 'team'],
      'business'
    )
  );
  const handleChangeSettingsTab = (next: 'business' | 'payment' | 'tax' | 'team') => {
    setSettingsTab(next);
    writeStoredValue(VIEW_STATE_KEYS.settingsSubTab, next);
  };

  // Staff creation form
  const [stName, setStName] = useState('');
  const [stUsername, setStUsername] = useState('');
  const [stPassword, setStPassword] = useState('');
  const [stShowPassword, setStShowPassword] = useState(false);
  const [stRole, setStRole] = useState<'admin' | 'cashier' | 'staff'>('cashier');
  const [stMaxDisc, setStMaxDisc] = useState('10');
  const [stCanViewHpp, setStCanViewHpp] = useState(false);
  const [creatingStaff, setCreatingStaff] = useState(false);
  const [busyStaffId, setBusyStaffId] = useState('');

  React.useEffect(() => {
    setCfg({
      ...business,
      businessCode: business.businessCode || deriveDefaultBusinessCode(business.name, business.id),
    });
    setStatusesText((business.orderStatuses || ['Masuk', 'Proses', 'Siap Ambil', 'Selesai']).join(', '));
  }, [business]);

  const qrisCheck = useMemo(() => {
    const raw = (cfg.qrisStaticPayload || '').trim();
    if (!raw) return null;
    return validateQRIS(raw);
  }, [cfg.qrisStaticPayload]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = normalizeBusinessCode(cfg.businessCode || effectiveDefaultCode);
    if (!isValidBusinessCode(cleanCode)) {
      onToast('Kode Toko harus 3–32 karakter (huruf kecil, angka, atau tanda hubung).', 'error');
      return;
    }
    const orderStatuses = statusesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);
    const validTimezone: Business['timezone'] =
      cfg.timezone === 'Asia/Makassar' || cfg.timezone === 'Asia/Jayapura' ? cfg.timezone : 'Asia/Jakarta';
    const patch: Partial<Omit<Business, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>> = {
      businessCode: cleanCode,
      name: (cfg.name.trim() || business.name || 'Usaha').slice(0, 120),
      category: (cfg.category || '').trim().slice(0, 120),
      address: (cfg.address || '').trim().slice(0, 500),
      phone: (cfg.phone || '').trim().slice(0, 60),
      npwp: (cfg.npwp || '').trim().slice(0, 60),
      receiptFooter: (cfg.receiptFooter || '').trim().slice(0, 500),
      timezone: validTimezone,
      taxEnabled: !!cfg.taxEnabled,
      taxLabel: (cfg.taxLabel.trim() || 'PPN').slice(0, 60),
      taxRate: Math.min(100, Math.max(0, Number(cfg.taxRate) || 0)),
      taxMode: cfg.taxMode === 'inclusive' ? 'inclusive' : 'exclusive',
      serviceEnabled: !!cfg.serviceEnabled,
      serviceLabel: ((cfg.serviceLabel || '').trim() || 'Biaya Layanan').slice(0, 60),
      serviceRate: Math.min(100, Math.max(0, Number(cfg.serviceRate) || 0)),
      serviceTaxable: !!cfg.serviceTaxable,
      pphEnabled: !!cfg.pphEnabled,
      pphLabel: ((cfg.pphLabel || '').trim() || 'PPh 23').slice(0, 60),
      pphRate: Math.min(100, Math.max(0, Number(cfg.pphRate) || 0)),
      roundingEnabled: !!cfg.roundingEnabled,
      roundingStep: Number(cfg.roundingStep) || 100,
      allowStackDiscount: cfg.allowStackDiscount !== false,
      enableOrderStatus: cfg.enableOrderStatus !== false,
      enableInvoices: cfg.enableInvoices !== false,
      enableShifts: cfg.enableShifts !== false,
      enablePassThrough: !!cfg.enablePassThrough,
      orderStatuses: orderStatuses.length > 0 ? orderStatuses : ['Masuk', 'Proses', 'Selesai'],
      prefixSale: ((cfg.prefixSale || '').trim() || 'SL').slice(0, 24),
      prefixOrder: ((cfg.prefixOrder || '').trim() || 'ORD').slice(0, 24),
      prefixInvoice: ((cfg.prefixInvoice || '').trim() || 'INV').slice(0, 24),
      prefixQuotation: ((cfg.prefixQuotation || '').trim() || 'QUO').slice(0, 24),
      qrisFeeEnabled: !!cfg.qrisFeeEnabled,
      qrisFeeType: cfg.qrisFeeType === 'percentage' ? 'percentage' : 'fixed',
      qrisFeeValue: Math.max(0, Number(cfg.qrisFeeValue) || 0),
      publicCatalogEnabled: !!cfg.publicCatalogEnabled,
      publicCatalogWhatsapp: (cfg.publicCatalogWhatsapp || '').trim().slice(0, 60),
      publicCatalogTagline: (cfg.publicCatalogTagline || '').trim().slice(0, 240),
      publicCatalogAllowDelivery:
        (cfg.publicCatalogAllowDelivery ?? true) || !(cfg.publicCatalogAllowPickup ?? true),
      publicCatalogAllowPickup: cfg.publicCatalogAllowPickup ?? true,
    };
    const rawQris = (cfg.qrisStaticPayload || '').trim();
    if (rawQris) {
      const check = validateQRIS(rawQris);
      if (!check.valid) {
        onToast(check.errors[0] || 'Format QRIS statis tidak valid.', 'error');
        return;
      }
      patch.qrisStaticPayload = rawQris.slice(0, 4096);
      patch.qrisMerchantName = (check.parsed?.merchantName || cfg.name).slice(0, 120);
      patch.qrisMerchantCity = (check.parsed?.merchantCity || '').slice(0, 80);
    } else {
      patch.qrisStaticPayload = '';
      patch.qrisMerchantName = '';
      patch.qrisMerchantCity = '';
    }
    setSavingSettings(true);
    setSaveErrorDetail('');
    try {
      if (newPin.trim().length >= 4) {
        patch.managerPinHash = await hashPin(newPin.trim());
        setNewPin('');
      }
      await onUpdateBusiness(patch);
      setSaveErrorDetail('');
    } catch (err) {
      const msg = await buildLiveSaveDiagnostic(err, 'Gagal menyimpan pengaturan usaha.', patch);
      setSaveErrorDetail(msg);
      onToast(msg, 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const buildLiveSaveDiagnostic = async (
    err: unknown,
    fallback: string,
    attemptedPatch?: Partial<Omit<Business, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
  ): Promise<string> => {
    const baseMsg = formatSettingsError(err, fallback, attemptedPatch);
    const extras: string[] = [];
    try {
      const user = auth.currentUser;
      if (user) {
        const token = await user.getIdTokenResult(false);
        const claimVerified = token.claims.email_verified;
        const provider = token.signInProvider || 'unknown';
        if (claimVerified !== true) {
          extras.push(`token.email_verified=${String(claimVerified)}`);
        }
        extras.push(`prov=${provider}`);
      } else {
        extras.push('auth=null');
      }
    } catch {
      extras.push('token=err');
    }
    try {
      const snap = await getDocFromServer(doc(db, 'businesses', business.id));
      if (!snap.exists()) {
        extras.push('srvDoc=missing');
      } else {
        const srv = snap.data() as Record<string, unknown>;
        const uid = auth.currentUser?.uid || '';
        if (srv.ownerId !== uid) {
          extras.push(`srvOwner=${String(srv.ownerId || '').slice(0, 6)}!=${uid.slice(0, 6)}`);
        }
        const merged: Record<string, unknown> = { ...srv, ...(attemptedPatch || {}) };
        const strLimits: Record<string, number> = {
          name: 120,
          category: 120,
          address: 500,
          phone: 60,
          npwp: 60,
          bankInfo: 500,
          receiptFooter: 500,
          taxLabel: 60,
          serviceLabel: 60,
          pphLabel: 60,
          prefixSale: 24,
          prefixOrder: 24,
          prefixInvoice: 24,
          prefixQuotation: 24,
          managerPinHash: 128,
          qrisStaticPayload: 4096,
          qrisMerchantName: 120,
          qrisMerchantCity: 80,
          publicCatalogWhatsapp: 60,
          publicCatalogTagline: 240,
        };
        for (const [k, maxLen] of Object.entries(strLimits)) {
          const v = merged[k];
          if (v !== undefined && v !== null && (typeof v !== 'string' || v.length > maxLen)) {
            extras.push(`srv.${k}=${typeof v}:${typeof v === 'string' ? v.length : ''}`);
          }
        }
        const numKeys = ['taxRate', 'serviceRate', 'pphRate', 'roundingStep', 'nextSequence', 'qrisFeeValue'];
        for (const k of numKeys) {
          const v = merged[k];
          if (v !== undefined && v !== null && (typeof v !== 'number' || Number.isNaN(v))) {
            extras.push(`srv.${k}=${typeof v}:${String(v)}`);
          }
        }
        const boolKeys = [
          'taxEnabled', 'serviceEnabled', 'serviceTaxable', 'pphEnabled',
          'roundingEnabled', 'allowStackDiscount', 'enableOrderStatus',
          'enableInvoices', 'enableShifts', 'enablePassThrough', 'qrisFeeEnabled',
          'publicCatalogEnabled', 'publicCatalogAllowDelivery', 'publicCatalogAllowPickup',
        ];
        for (const k of boolKeys) {
          const v = merged[k];
          if (v !== undefined && v !== null && typeof v !== 'boolean') {
            extras.push(`srv.${k}=${typeof v}`);
          }
        }
        if (merged.orderStatuses !== undefined && merged.orderStatuses !== null && (!Array.isArray(merged.orderStatuses) || merged.orderStatuses.length > 20)) {
          extras.push(`srv.orderStatuses=${Array.isArray(merged.orderStatuses) ? merged.orderStatuses.length : typeof merged.orderStatuses}`);
        }
        if (typeof srv.businessCode === 'string' && srv.businessCode !== '' && !isValidBusinessCode(srv.businessCode)) {
          extras.push(`srv.code=${srv.businessCode}`);
        }
        const allowedKeys = new Set([
          'businessCode', 'name', 'category', 'address', 'phone', 'npwp', 'bankInfo', 'receiptFooter',
          'timezone', 'taxEnabled', 'taxLabel', 'taxRate', 'taxMode',
          'serviceEnabled', 'serviceLabel', 'serviceRate', 'serviceTaxable',
          'pphEnabled', 'pphLabel', 'pphRate',
          'roundingEnabled', 'roundingStep', 'allowStackDiscount',
          'enableOrderStatus', 'enableInvoices', 'enableShifts', 'enablePassThrough', 'orderStatuses',
          'prefixSale', 'prefixOrder', 'prefixInvoice', 'prefixQuotation', 'nextSequence',
          'managerPinHash',
          'qrisStaticPayload', 'qrisMerchantName', 'qrisMerchantCity',
          'qrisFeeEnabled', 'qrisFeeType', 'qrisFeeValue',
          'publicCatalogEnabled', 'publicCatalogWhatsapp', 'publicCatalogTagline',
          'publicCatalogAllowDelivery', 'publicCatalogAllowPickup',
          'updatedAt',
        ]);
        const badPatchKeys = Object.keys(attemptedPatch || {}).filter((k) => !allowedKeys.has(k));
        if (badPatchKeys.length > 0) {
          extras.push(`badKeys=${badPatchKeys.join('|')}`);
        }
        const srvCreatedType =
          srv.createdAt === undefined
            ? 'undef'
            : srv.createdAt === null
              ? 'null'
              : typeof srv.createdAt === 'object' && 'toDate' in (srv.createdAt as object)
                ? 'ts'
                : typeof srv.createdAt;
        extras.push(`srv.created=${srvCreatedType}`);
      }
    } catch (readErr) {
      extras.push(`srvRead=${readErr instanceof Error ? readErr.message.slice(0, 24) : 'err'}`);
    }
    const finalMsg = extras.length > 0 ? `${baseMsg} (${extras.join(', ')})` : baseMsg;
    console.error('Save Business Diagnostic:', finalMsg);
    return finalMsg;
  };

  const formatSettingsError = (
    err: unknown,
    fallback: string,
    attemptedPatch?: Partial<Omit<Business, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
  ): string => {
    const raw = err instanceof Error ? err.message : fallback;
    if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw) as {
          error?: string;
          path?: string;
          authInfo?: { userId?: string | null; emailVerified?: boolean | null };
        };
        if (parsed.error) {
          const merged: Business = { ...business, ...(attemptedPatch || {}) };
          const checks: string[] = [];
          const uid = auth.currentUser?.uid || parsed.authInfo?.userId || '';
          const verified = Boolean(auth.currentUser?.emailVerified ?? parsed.authInfo?.emailVerified);
          if (!uid || uid !== business.ownerId) {
            checks.push(`uid!=owner(${uid.slice(0, 6)}/${String(business.ownerId).slice(0, 6)})`);
          }
          if (!verified) {
            checks.push('emailVerified=false');
          }
          if (!/^[a-zA-Z0-9_-]{1,128}$/.test(business.id)) {
            checks.push(`bizId=${business.id}`);
          }
          if (!/^[a-zA-Z0-9_-]{1,128}$/.test(String(merged.ownerId || ''))) {
            checks.push(`ownerId=${String(merged.ownerId)}`);
          }
          if (!merged.name?.trim() || merged.name.trim().length > 120) {
            checks.push(`name=${String(merged.name).length}`);
          }
          if (merged.businessCode !== undefined && merged.businessCode !== null && merged.businessCode !== '') {
            const normCode = normalizeBusinessCode(String(merged.businessCode));
            if (!isValidBusinessCode(normCode) || String(merged.businessCode) !== normCode) {
              checks.push(`code=${String(merged.businessCode)}`);
            }
          }
          const checkOptStr = (key: keyof Business, maxLen: number) => {
            const v = merged[key];
            if (v !== undefined && v !== null && (typeof v !== 'string' || v.length > maxLen)) {
              checks.push(`${String(key)}=${typeof v}:${typeof v === 'string' ? v.length : ''}`);
            }
          };
          const checkOptNum = (key: keyof Business) => {
            const v = merged[key];
            if (v !== undefined && v !== null && (typeof v !== 'number' || Number.isNaN(v))) {
              checks.push(`${String(key)}=${String(v)}`);
            }
          };
          const checkOptBool = (key: keyof Business) => {
            const v = merged[key];
            if (v !== undefined && v !== null && typeof v !== 'boolean') {
              checks.push(`${String(key)}=${typeof v}`);
            }
          };
          checkOptStr('category', 120);
          checkOptStr('address', 500);
          checkOptStr('phone', 60);
          checkOptStr('npwp', 60);
          checkOptStr('bankInfo', 500);
          checkOptStr('receiptFooter', 500);
          checkOptStr('taxLabel', 60);
          checkOptStr('serviceLabel', 60);
          checkOptStr('pphLabel', 60);
          checkOptStr('prefixSale', 24);
          checkOptStr('prefixOrder', 24);
          checkOptStr('prefixInvoice', 24);
          checkOptStr('prefixQuotation', 24);
          checkOptStr('managerPinHash', 128);
          checkOptStr('qrisStaticPayload', 4096);
          checkOptStr('qrisMerchantName', 120);
          checkOptStr('qrisMerchantCity', 80);
          checkOptStr('publicCatalogWhatsapp', 60);
          checkOptStr('publicCatalogTagline', 240);
          checkOptBool('taxEnabled');
          checkOptBool('serviceEnabled');
          checkOptBool('serviceTaxable');
          checkOptBool('pphEnabled');
          checkOptBool('roundingEnabled');
          checkOptBool('allowStackDiscount');
          checkOptBool('enableOrderStatus');
          checkOptBool('enableInvoices');
          checkOptBool('enableShifts');
          checkOptBool('enablePassThrough');
          checkOptBool('qrisFeeEnabled');
          checkOptBool('publicCatalogEnabled');
          checkOptBool('publicCatalogAllowDelivery');
          checkOptBool('publicCatalogAllowPickup');
          checkOptNum('serviceRate');
          checkOptNum('pphRate');
          checkOptNum('roundingStep');
          checkOptNum('nextSequence');
          checkOptNum('qrisFeeValue');
          if (merged.taxRate !== undefined && merged.taxRate !== null && (typeof merged.taxRate !== 'number' || Number.isNaN(merged.taxRate) || merged.taxRate < 0 || merged.taxRate > 100)) {
            checks.push(`taxRate=${String(merged.taxRate)}`);
          }
          if (merged.taxMode !== undefined && merged.taxMode !== null && merged.taxMode !== 'exclusive' && merged.taxMode !== 'inclusive') {
            checks.push(`taxMode=${String(merged.taxMode)}`);
          }
          if (merged.timezone !== undefined && merged.timezone !== null && String(merged.timezone) !== '' && !['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'].includes(String(merged.timezone))) {
            checks.push(`tz=${String(merged.timezone)}`);
          }
          if (merged.qrisFeeType !== undefined && merged.qrisFeeType !== null && (merged.qrisFeeType as string) !== '' && !['fixed', 'percentage'].includes(String(merged.qrisFeeType))) {
            checks.push(`qrisFeeType=${String(merged.qrisFeeType)}`);
          }
          if (merged.orderStatuses !== undefined && merged.orderStatuses !== null && (!Array.isArray(merged.orderStatuses) || merged.orderStatuses.length > 20)) {
            checks.push(`statuses=${Array.isArray(merged.orderStatuses) ? merged.orderStatuses.length : typeof merged.orderStatuses}`);
          }
          const dbSuffix = String(firebaseConfig.firestoreDatabaseId || '').slice(-6);
          if (!uid || uid !== business.ownerId) {
            return `Akun aktif (${auth.currentUser?.email || uid || 'kosong'}) bukan pemilik dokumen ${parsed.path || 'usaha'} ini.`;
          }
          if (!verified) {
            return `Email akun (${auth.currentUser?.email || uid}) belum terverifikasi untuk menulis ke database.`;
          }
          const diag = checks.length > 0 ? checks.join(', ') : `rule-reject(${dbSuffix})|${parsed.error.slice(0, 60)}`;
          return `Database menolak penyimpanan (${parsed.path || 'businesses'}) [${diag}].`;
        }
      } catch {
        // keep raw message
      }
    }
    return raw || fallback;
  };

  const handleConfirmDeleteBusiness = async () => {
    setDeletingBiz(true);
    try {
      await onDeleteBusiness(business.id);
      setDeleteBizOpen(false);
    } catch {
      onToast('Gagal menghapus usaha. Periksa koneksi lalu coba lagi.', 'error');
    } finally {
      setDeletingBiz(false);
    }
  };

  const handleUploadQrisImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setQrisScanBusy(true);
    try {
      const decoded = await decodeQRFromImageFile(file);
      const check = validateQRIS(decoded);
      if (!check.valid) {
        onToast(check.errors[0] || 'Gambar QR bukan format QRIS valid.', 'error');
        return;
      }
      setCfg((prev) => ({
        ...prev,
        qrisStaticPayload: decoded,
        qrisMerchantName: check.parsed?.merchantName || prev.name,
        qrisMerchantCity: check.parsed?.merchantCity || '',
      }));
      onToast(`QRIS terbaca: ${check.parsed?.merchantName || 'Merchant'}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal membaca gambar QRIS.', 'error');
    } finally {
      setQrisScanBusy(false);
    }
  };

  const handleCopyCode = async () => {
    const codeToCopy = normalizeBusinessCode(cfg.businessCode || effectiveDefaultCode);
    try {
      await navigator.clipboard.writeText(codeToCopy);
      setCopiedCode(true);
      onToast(`Kode Toko "${codeToCopy}" disalin.`, 'info');
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      onToast(`Kode Toko: ${codeToCopy}`, 'info');
    }
  };

  const publicCatalogSlug = normalizeBusinessCode(cfg.businessCode || effectiveDefaultCode);
  const publicCatalogUrl = `${window.location.origin}/?toko=${publicCatalogSlug}`;

  const handleCopyPublicUrl = async () => {
    try {
      await navigator.clipboard.writeText(publicCatalogUrl);
      setCopiedPublicUrl(true);
      onToast('Link Katalog Publik disalin.', 'info');
      window.setTimeout(() => setCopiedPublicUrl(false), 2000);
    } catch {
      onToast(publicCatalogUrl, 'info');
    }
  };

  const handleOpenPublicQr = async () => {
    try {
      const dataUrl = await renderQRDataUrl(publicCatalogUrl);
      setPublicQrDataUrl(dataUrl);
      setPublicQrOpen(true);
    } catch {
      onToast('Gagal membuat QR Code link katalog.', 'error');
    }
  };

  const handleStaffRoleChange = (nextRole: 'admin' | 'cashier' | 'staff') => {
    setStRole(nextRole);
    setStCanViewHpp(nextRole === 'admin');
    setStMaxDisc(nextRole === 'admin' ? '100' : nextRole === 'cashier' ? '10' : '0');
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = stName.trim();
    const cleanUser = normalizeStaffUsername(stUsername);
    const cleanCode = normalizeBusinessCode(cfg.businessCode || effectiveDefaultCode);
    if (!cleanName) return;
    if (!isValidBusinessCode(cleanCode)) {
      onToast('Kode Toko belum valid. Perbaiki Kode Toko di atas terlebih dahulu.', 'error');
      return;
    }
    if (!isValidStaffUsername(cleanUser)) {
      onToast('User ID harus 3–32 karakter (huruf kecil, angka, titik, atau garis bawah).', 'error');
      return;
    }
    if (stPassword.length < 6) {
      onToast('Password tim minimal 6 karakter.', 'error');
      return;
    }
    const duplicate = staff.some((s) => (s.username || '').toLowerCase() === cleanUser);
    if (duplicate) {
      onToast(`User ID "${cleanUser}" sudah dipakai di usaha ini.`, 'error');
      return;
    }
    setCreatingStaff(true);
    try {
      // Ensure businessCode is persisted on the business doc first if it changed or was missing
      if (!business.businessCode || normalizeBusinessCode(business.businessCode) !== cleanCode) {
        await onUpdateBusiness({ businessCode: cleanCode });
      }
      await onCreateStaffAccount({
        name: cleanName,
        username: cleanUser,
        password: stPassword,
        role: stRole,
        maxDiscountPercent: Math.min(100, Math.max(0, Number(stMaxDisc) || 0)),
        canViewHpp: stCanViewHpp,
        businessCode: cleanCode,
      });
      setStName('');
      setStUsername('');
      setStPassword('');
    } catch (err) {
      const msg = await buildLiveSaveDiagnostic(err, 'Gagal membuat akun tim.', { businessCode: cleanCode });
      setSaveErrorDetail(msg);
      onToast(msg, 'error');
    } finally {
      setCreatingStaff(false);
    }
  };

  if (!isOwnerSession) {
    return (
      <div className="space-y-6">
        <div className="hidden md:block">
          <h1 className="text-2xl font-bold tracking-tight text-[#102120]">Akun &amp; Sesi</h1>
          <p className="text-xs text-[#556b68] mt-1">
            Informasi akun aktif di usaha {business.name}.
          </p>
        </div>

        <div className="solid-card rounded-2xl p-4 sm:p-6 space-y-4 max-w-xl">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#102120]">
                {sessionActorName || 'Anggota Tim'}
              </h3>
              <p className="text-xs text-[#556b68] mt-1">
                {sessionUsername ? `User ID: @${sessionUsername} · ` : ''}Role: {ROLE_LABELS[activeRole]}
              </p>
            </div>
            <span className="px-3 py-1 rounded-lg text-xs font-semibold bg-[#0F766E]/10 text-[#0F766E]">
              {ROLE_LABELS[activeRole]}
            </span>
          </div>
          <div className="inset-surface rounded-xl p-4 text-xs text-[#556b68] space-y-1">
            <div className="font-semibold text-[#102120]">{business.name}</div>
            <div>Kode Toko: {effectiveDefaultCode}</div>
            <div>Pengaturan inti usaha dan manajemen login tim hanya bisa diubah oleh Pemilik usaha.</div>
          </div>
          <button type="button" onClick={onSignOut} className={dangerBtnCls}>
            <LogOut className="w-4 h-4" strokeWidth={1.75} />
            <span>Keluar Akun</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-end md:justify-between gap-3">
        <div className="hidden md:block">
          <h1 className="text-2xl font-bold tracking-tight text-[#102120]">Pengaturan</h1>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setNewBizModal(true)} className={secondaryBtnCls}>
            <Store className="w-4 h-4 text-[#556b68]" strokeWidth={1.75} />
            <span>Usaha Baru</span>
          </button>
          <button type="button" onClick={onSignOut} className={secondaryBtnCls}>
            <LogOut className="w-4 h-4 text-[#556b68]" strokeWidth={1.75} />
            <span>Keluar</span>
          </button>
        </div>
      </div>

      {/* Sub-tab navigasi compact */}
      <div className="overflow-x-auto pb-1">
        <div className="inline-flex items-center p-1 rounded-xl bg-[#102120]/6 gap-1 min-w-max">
          {(
            [
              ['business', 'Usaha'],
              ['payment', 'QRIS & Etalase'],
              ['tax', 'Pajak & Modul'],
              ['team', 'Tim & Lainnya'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => handleChangeSettingsTab(key)}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                settingsTab === key
                  ? 'bg-white text-[#102120] shadow-xs'
                  : 'text-[#556b68] hover:text-[#102120]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Shared form across Usaha / QRIS & Etalase / Pajak & Modul */}
      <form
        onSubmit={handleSaveSettings}
        className={settingsTab === 'team' ? 'hidden' : 'solid-card rounded-2xl p-4 sm:p-6 space-y-4'}
      >
        {settingsTab === 'business' && (
          <div className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Usaha Aktif">
                <SearchableSelect
                  value={business.id}
                  onChange={onSwitchBusiness}
                  options={businesses.map((b) => ({
                    value: b.id,
                    label: b.name,
                    sublabel: b.category || undefined,
                  }))}
                  searchPlaceholder="Cari usaha..."
                  ariaLabel="Pindah usaha aktif"
                />
              </Field>
              <Field label="Kode Toko" hint="Untuk login tim & link katalog.">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    required
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={cfg.businessCode || ''}
                    onChange={(e) => setCfg({ ...cfg, businessCode: e.target.value })}
                    onBlur={() =>
                      setCfg((prev) => ({
                        ...prev,
                        businessCode: normalizeBusinessCode(prev.businessCode || effectiveDefaultCode),
                      }))
                    }
                    placeholder="kopi-senja-a1b2"
                    className={inputCls}
                  />
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    title="Salin Kode Toko"
                    className={secondaryBtnCls}
                  >
                    {copiedCode ? (
                      <Check className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
                    ) : (
                      <Copy className="w-4 h-4" strokeWidth={1.75} />
                    )}
                    <span className="hidden sm:inline">{copiedCode ? 'Tersalin' : 'Salin'}</span>
                  </button>
                </div>
                {staff.some((m) => !!m.authUid) &&
                  normalizeBusinessCode(cfg.businessCode || '') !== normalizeBusinessCode(business.businessCode || '') && (
                    <div className="mt-2 rounded-xl px-3 py-2 bg-amber-50 border border-amber-200 text-xs text-amber-800">
                      Akun tim lama tetap pakai kode lama. Buat ulang akun jika ingin login dengan kode baru.
                    </div>
                  )}
              </Field>
            </div>

            <div className="pt-4 border-t border-[#102120]/8 grid sm:grid-cols-2 gap-4">
              <Field label="Nama Usaha">
                <input type="text" required value={cfg.name} onChange={(e) => setCfg({ ...cfg, name: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Kategori Usaha">
                <input type="text" value={cfg.category || ''} onChange={(e) => setCfg({ ...cfg, category: e.target.value })} placeholder="F&B, Retail, Jasa" className={inputCls} />
              </Field>
              <Field label="Telepon">
                <input type="text" value={cfg.phone || ''} onChange={(e) => setCfg({ ...cfg, phone: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Zona Waktu">
                <select value={cfg.timezone || 'Asia/Jakarta'} onChange={(e) => setCfg({ ...cfg, timezone: e.target.value as Business['timezone'] })} className={selectCls}>
                  <option value="Asia/Jakarta">WIB (Asia/Jakarta)</option>
                  <option value="Asia/Makassar">WITA (Asia/Makassar)</option>
                  <option value="Asia/Jayapura">WIT (Asia/Jayapura)</option>
                </select>
              </Field>
              <Field label="Alamat">
                <input type="text" value={cfg.address || ''} onChange={(e) => setCfg({ ...cfg, address: e.target.value })} className={inputCls} />
              </Field>
              <Field label="NPWP">
                <input type="text" value={cfg.npwp || ''} onChange={(e) => setCfg({ ...cfg, npwp: e.target.value })} placeholder="Opsional" className={inputCls} />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Footer Struk">
                  <input type="text" value={cfg.receiptFooter || ''} onChange={(e) => setCfg({ ...cfg, receiptFooter: e.target.value })} placeholder="Terima kasih sudah berbelanja" className={inputCls} />
                </Field>
              </div>
            </div>
          </div>
        )}

        {settingsTab === 'payment' && (
          <div className="space-y-4">
            {/* QRIS Statis */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#102120] flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
                  <span>QRIS Statis</span>
                </h3>
                <div className="flex items-center gap-2">
                  <label
                    title={qrisScanBusy ? 'Membaca gambar QRIS...' : 'Unggah Gambar QRIS'}
                    aria-label={qrisScanBusy ? 'Membaca gambar QRIS...' : 'Unggah Gambar QRIS'}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-3 rounded-xl bg-white border border-[#102120]/12 text-xs font-medium text-[#102120] hover:bg-[#f4f8f7] transition-all shrink-0 cursor-pointer"
                  >
                    {qrisScanBusy ? (
                      <RefreshCw className="w-4 h-4 animate-spin text-[#0F766E]" strokeWidth={1.75} />
                    ) : (
                      <Upload className="w-4 h-4" strokeWidth={1.75} />
                    )}
                    <span>Scan Gambar</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleUploadQrisImage}
                      disabled={qrisScanBusy}
                      className="sr-only"
                    />
                  </label>
                  {qrisCheck?.valid && (
                    <button type="button" onClick={() => setQrisPreviewOpen(true)} className={secondaryBtnCls}>
                      <QrCode className="w-4 h-4" strokeWidth={1.75} />
                      <span>Uji 10rb</span>
                    </button>
                  )}
                </div>
              </div>

              <Field label="Payload QRIS">
                <textarea
                  rows={2}
                  value={cfg.qrisStaticPayload || ''}
                  onChange={(e) => setCfg({ ...cfg, qrisStaticPayload: e.target.value })}
                  placeholder="00020101021126..."
                  className={`${textareaCls} text-xs break-all`}
                />
              </Field>

              {qrisCheck && (
                <div
                  className={`rounded-xl px-3 py-2 text-xs border ${
                    qrisCheck.valid
                      ? 'inset-surface text-[#0F766E]'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}
                >
                  {qrisCheck.valid && qrisCheck.parsed ? (
                    <div className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
                      <span className="font-semibold">Valid ({qrisCheck.parsed.type === 'static' ? 'Statis' : 'Dinamis'})</span>
                      <span>{qrisCheck.parsed.merchantName}</span>
                      {qrisCheck.parsed.merchantCity && <span>· {qrisCheck.parsed.merchantCity}</span>}
                      {qrisCheck.parsed.nmid && <span>· {qrisCheck.parsed.nmid}</span>}
                    </div>
                  ) : (
                    <span>{qrisCheck.errors.join(' ')}</span>
                  )}
                </div>
              )}

              <SwitchRow
                label="Biaya Layanan QRIS"
                checked={!!cfg.qrisFeeEnabled}
                onChange={(v) => setCfg({ ...cfg, qrisFeeEnabled: v })}
              />
              {cfg.qrisFeeEnabled && (
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Tipe Biaya">
                    <select
                      value={cfg.qrisFeeType || 'fixed'}
                      onChange={(e) => setCfg({ ...cfg, qrisFeeType: e.target.value as 'fixed' | 'percentage' })}
                      className={selectCls}
                    >
                      <option value="fixed">Nominal (Rp)</option>
                      <option value="percentage">Persen (%)</option>
                    </select>
                  </Field>
                  <Field label={cfg.qrisFeeType === 'percentage' ? 'Nilai (%)' : 'Nilai (Rp)'}>
                    <NumericInput
                      allowDecimal={cfg.qrisFeeType === 'percentage'}
                      maxDecimals={2}
                      min={0}
                      value={cfg.qrisFeeValue ?? 0}
                      onValueChange={(num) => setCfg({ ...cfg, qrisFeeValue: num })}
                      calcTitle={cfg.qrisFeeType === 'percentage' ? 'Biaya QRIS (%)' : 'Biaya QRIS (Rp)'}
                    />
                  </Field>
                </div>
              )}
            </div>

            {/* Katalog Publik */}
            <div className="pt-4 border-t border-[#102120]/10 space-y-3">
              <h3 className="text-sm font-semibold text-[#102120] flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
                <span>Katalog Publik</span>
              </h3>

              <SwitchRow
                label="Aktifkan Katalog Publik"
                checked={!!cfg.publicCatalogEnabled}
                onChange={(v) => setCfg({ ...cfg, publicCatalogEnabled: v })}
              />

              {cfg.publicCatalogEnabled && (
                <div className="space-y-3">
                  <div className="grid sm:grid-cols-2 gap-3">
                    <Field label="WhatsApp Toko">
                      <input
                        type="tel"
                        value={cfg.publicCatalogWhatsapp || ''}
                        onChange={(e) => setCfg({ ...cfg, publicCatalogWhatsapp: e.target.value })}
                        placeholder={cfg.phone || '0812xxxxxxxx'}
                        className={inputCls}
                      />
                    </Field>
                    <Field label="Tagline Toko">
                      <input
                        type="text"
                        maxLength={240}
                        value={cfg.publicCatalogTagline || ''}
                        onChange={(e) => setCfg({ ...cfg, publicCatalogTagline: e.target.value })}
                        placeholder="Buka 08.00–21.00 · Area kota"
                        className={inputCls}
                      />
                    </Field>
                  </div>

                  <div className="inset-surface rounded-xl px-4 divide-y divide-[#102120]/7">
                    <SwitchRow
                      label="Diantar ke Alamat"
                      checked={cfg.publicCatalogAllowDelivery ?? true}
                      onChange={(v) =>
                        setCfg((prev) => ({
                          ...prev,
                          publicCatalogAllowDelivery: v,
                          publicCatalogAllowPickup:
                            !v && !(prev.publicCatalogAllowPickup ?? true)
                              ? true
                              : (prev.publicCatalogAllowPickup ?? true),
                        }))
                      }
                    />
                    <SwitchRow
                      label="Ambil di Toko"
                      checked={cfg.publicCatalogAllowPickup ?? true}
                      onChange={(v) =>
                        setCfg((prev) => ({
                          ...prev,
                          publicCatalogAllowPickup: v,
                          publicCatalogAllowDelivery:
                            !v && !(prev.publicCatalogAllowDelivery ?? true)
                              ? true
                              : (prev.publicCatalogAllowDelivery ?? true),
                        }))
                      }
                    />
                  </div>

                  <div className="inset-surface rounded-xl p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-[#102120]">Link &amp; QR</div>
                      <div className="text-xs text-[#556b68]">Domain diatur admin platform.</div>
                    </div>
                    <div className="bg-white border border-[#102120]/10 rounded-xl px-3 py-2 text-xs font-medium text-[#102120] break-all">
                      {publicCatalogUrl}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" onClick={handleCopyPublicUrl} className={secondaryBtnCls}>
                        {copiedPublicUrl ? (
                          <Check className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
                        ) : (
                          <Copy className="w-4 h-4" strokeWidth={1.75} />
                        )}
                        <span>{copiedPublicUrl ? 'Disalin' : 'Salin Link'}</span>
                      </button>
                      <button type="button" onClick={handleOpenPublicQr} className={secondaryBtnCls}>
                        <QrCode className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
                        <span>QR Code</span>
                      </button>
                      {onOpenPublicPreview && (
                        <button type="button" onClick={onOpenPublicPreview} className={secondaryBtnCls}>
                          <ExternalLink className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
                          <span>Pratinjau</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {settingsTab === 'tax' && (
          <div className="space-y-4">
            <div className="inset-surface rounded-xl px-4 divide-y divide-[#102120]/7">
              <SwitchRow label="Pajak Default" checked={cfg.taxEnabled} onChange={(v) => setCfg({ ...cfg, taxEnabled: v })} />
              <SwitchRow label="Biaya Layanan" checked={!!cfg.serviceEnabled} onChange={(v) => setCfg({ ...cfg, serviceEnabled: v })} />
              {cfg.serviceEnabled && cfg.taxEnabled && (
                <SwitchRow label="Biaya Layanan Kena Pajak" checked={!!cfg.serviceTaxable} onChange={(v) => setCfg({ ...cfg, serviceTaxable: v })} />
              )}
              <SwitchRow label="Potongan PPh" checked={!!cfg.pphEnabled} onChange={(v) => setCfg({ ...cfg, pphEnabled: v })} />
              <SwitchRow label="Pembulatan Struk" checked={!!cfg.roundingEnabled} onChange={(v) => setCfg({ ...cfg, roundingEnabled: v })} />
              <SwitchRow label="Biaya Titipan / Non-Omzet" checked={!!cfg.enablePassThrough} onChange={(v) => setCfg({ ...cfg, enablePassThrough: v })} />
              <SwitchRow label="Order Berstatus" checked={!!cfg.enableOrderStatus} onChange={(v) => setCfg({ ...cfg, enableOrderStatus: v })} />
              <SwitchRow label="Invoice & Termin" checked={!!cfg.enableInvoices} onChange={(v) => setCfg({ ...cfg, enableInvoices: v })} />
              <SwitchRow label="Shift & Kas Kasir" checked={!!cfg.enableShifts} onChange={(v) => setCfg({ ...cfg, enableShifts: v })} />
            </div>

            {(cfg.taxEnabled || cfg.serviceEnabled || cfg.pphEnabled) && (
              <div className="grid sm:grid-cols-3 gap-3">
                {cfg.taxEnabled && (
                  <>
                    <Field label="Label Pajak">
                      <input type="text" value={cfg.taxLabel} onChange={(e) => setCfg({ ...cfg, taxLabel: e.target.value })} className={inputCls} />
                    </Field>
                    <Field label="Tarif Pajak (%)">
                      <NumericInput
                        allowDecimal
                        maxDecimals={2}
                        min={0}
                        max={100}
                        value={cfg.taxRate}
                        onValueChange={(num) => setCfg({ ...cfg, taxRate: num })}
                        calcTitle="Tarif Pajak (%)"
                      />
                    </Field>
                    <Field label="Mode Pajak">
                      <select value={cfg.taxMode} onChange={(e) => setCfg({ ...cfg, taxMode: e.target.value as 'exclusive' | 'inclusive' })} className={selectCls}>
                        <option value="exclusive">Eksklusif</option>
                        <option value="inclusive">Inklusif</option>
                      </select>
                    </Field>
                  </>
                )}
                {cfg.serviceEnabled && (
                  <>
                    <Field label="Label Layanan">
                      <input type="text" value={cfg.serviceLabel || ''} onChange={(e) => setCfg({ ...cfg, serviceLabel: e.target.value })} className={inputCls} />
                    </Field>
                    <Field label="Tarif Layanan (%)">
                      <NumericInput
                        allowDecimal
                        maxDecimals={2}
                        min={0}
                        max={100}
                        value={cfg.serviceRate ?? 0}
                        onValueChange={(num) => setCfg({ ...cfg, serviceRate: num })}
                        calcTitle="Tarif Layanan (%)"
                      />
                    </Field>
                  </>
                )}
                {cfg.pphEnabled && (
                  <>
                    <Field label="Label PPh">
                      <input type="text" value={cfg.pphLabel || 'PPh 23'} onChange={(e) => setCfg({ ...cfg, pphLabel: e.target.value })} className={inputCls} />
                    </Field>
                    <Field label="Tarif PPh (%)">
                      <NumericInput
                        allowDecimal
                        maxDecimals={2}
                        min={0}
                        max={100}
                        value={cfg.pphRate ?? 2}
                        onValueChange={(num) => setCfg({ ...cfg, pphRate: num })}
                        calcTitle="Tarif PPh (%)"
                      />
                    </Field>
                  </>
                )}
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-3">
              {cfg.roundingEnabled && (
                <Field label="Kelipatan Pembulatan">
                  <select value={cfg.roundingStep ?? 100} onChange={(e) => setCfg({ ...cfg, roundingStep: Number(e.target.value) })} className={selectCls}>
                    <option value={100}>Rp 100</option>
                    <option value={500}>Rp 500</option>
                    <option value={1000}>Rp 1.000</option>
                  </select>
                </Field>
              )}
              {cfg.enableOrderStatus && (
                <Field label="Status Order (pisah koma)">
                  <input type="text" value={statusesText} onChange={(e) => setStatusesText(e.target.value)} className={inputCls} />
                </Field>
              )}
              <Field label="Prefix Nomor (Struk / Order / Inv / Quo)">
                <div className="grid grid-cols-4 gap-2">
                  <input type="text" value={cfg.prefixSale || 'SL'} onChange={(e) => setCfg({ ...cfg, prefixSale: e.target.value })} aria-label="Prefix Struk" className={inputCls} />
                  <input type="text" value={cfg.prefixOrder || 'ORD'} onChange={(e) => setCfg({ ...cfg, prefixOrder: e.target.value })} aria-label="Prefix Order" className={inputCls} />
                  <input type="text" value={cfg.prefixInvoice || 'INV'} onChange={(e) => setCfg({ ...cfg, prefixInvoice: e.target.value })} aria-label="Prefix Invoice" className={inputCls} />
                  <input type="text" value={cfg.prefixQuotation || 'QUO'} onChange={(e) => setCfg({ ...cfg, prefixQuotation: e.target.value })} aria-label="Prefix Quotation" className={inputCls} />
                </div>
              </Field>
              <Field label="PIN Otorisasi (min 4 digit)" hint={business.managerPinHash ? 'Aktif — isi untuk mengganti.' : undefined}>
                <input type="password" inputMode="numeric" value={newPin} onChange={(e) => setNewPin(e.target.value)} placeholder="****" className={inputCls} />
              </Field>
            </div>
          </div>
        )}

        {saveErrorDetail && (
          <div className="rounded-xl p-3 bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-2">
            <div className="break-words leading-relaxed">{saveErrorDetail}</div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(saveErrorDetail);
                  onToast('Detail error disalin.', 'info');
                } catch {
                  onToast('Gagal menyalin otomatis. Tahan teks di atas untuk menyalin.', 'info');
                }
              }}
              className="inline-flex items-center gap-2 min-h-[36px] px-3 rounded-lg bg-white border border-rose-200 text-rose-800 font-semibold hover:bg-rose-100 transition-colors"
            >
              <Copy className="w-4 h-4" strokeWidth={1.75} />
              <span>Salin Detail</span>
            </button>
          </div>
        )}

        <div className="pt-2 border-t border-[#102120]/8">
          <button type="submit" disabled={savingSettings} className={primaryBtnCls}>
            {savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </div>
      </form>

      <QRISModal
        open={qrisPreviewOpen}
        onClose={() => setQrisPreviewOpen(false)}
        business={cfg}
        amount={10000}
        title="Pratinjau QRIS Dinamis"
        isPreview
      />

      <Modal
        open={publicQrOpen}
        onClose={() => setPublicQrOpen(false)}
        title="QR Code Katalog Publik"
        subtitle={cfg.name}
        maxWidth="max-w-sm"
      >
        <div className="space-y-4 text-center">
          <div className="bg-white border border-[#102120]/10 rounded-2xl p-4 inline-flex items-center justify-center mx-auto">
            {publicQrDataUrl ? (
              <img
                src={publicQrDataUrl}
                alt={`QR Katalog ${cfg.name}`}
                className="w-56 h-56 object-contain"
              />
            ) : (
              <QrCode className="w-16 h-16 text-[#556b68]" strokeWidth={1.75} />
            )}
          </div>
          <p className="text-xs text-[#556b68] break-all">{publicCatalogUrl}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" onClick={handleCopyPublicUrl} className={secondaryBtnCls}>
              <Copy className="w-4 h-4" strokeWidth={1.75} />
              <span>Salin Link</span>
            </button>
            {publicQrDataUrl && (
              <a
                href={publicQrDataUrl}
                download={`qr-katalog-${publicCatalogSlug}.png`}
                className={primaryBtnCls}
              >
                Unduh PNG
              </a>
            )}
          </div>
        </div>
      </Modal>

      {/* Tab: Tim & Lainnya */}
      {settingsTab === 'team' && (
        <div className="space-y-4">
          <div className="solid-card rounded-2xl p-4 sm:p-6">
            <Field label="Simulasi Tampilan Role" hint={ROLE_PREVIEW_HINTS[activeRole]}>
              <div className="flex items-center gap-2">
                <select
                  value={SIMULABLE_ROLES.includes(activeRole as 'owner' | 'admin' | 'cashier' | 'staff') ? activeRole : 'owner'}
                  onChange={(e) => onChangeActiveRole(e.target.value as StaffRole)}
                  className={selectCls}
                >
                  {SIMULABLE_ROLES.map((r) => (
                    <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                  ))}
                </select>
                {activeRole !== 'owner' && onOpenRolePreview && (
                  <button
                    type="button"
                    onClick={() => onOpenRolePreview(activeRole)}
                    className={`${secondaryBtnCls} shrink-0 whitespace-nowrap`}
                  >
                    Lihat
                  </button>
                )}
              </div>
            </Field>
          </div>

          <div className="solid-card rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#102120] flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
                <span>Akun Tim</span>
              </h3>
              <div className="inset-surface rounded-xl px-3 py-2 flex items-center gap-2 text-xs">
                <span className="text-[#556b68]">Kode:</span>
                <span className="font-bold text-[#102120]">{normalizeBusinessCode(cfg.businessCode || effectiveDefaultCode)}</span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="text-[#0F766E] font-semibold hover:underline"
                >
                  Salin
                </button>
              </div>
            </div>

            <form onSubmit={handleCreateStaff} className="inset-surface rounded-2xl p-4 space-y-3">
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <Field label="Nama">
                  <input
                    type="text"
                    required
                    value={stName}
                    onChange={(e) => setStName(e.target.value)}
                    placeholder="Budi Santoso"
                    className={inputCls}
                  />
                </Field>
                <Field label="User ID" hint={stUsername ? `@${normalizeStaffUsername(stUsername) || '...'}` : undefined}>
                  <input
                    type="text"
                    required
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={stUsername}
                    onChange={(e) => setStUsername(e.target.value)}
                    onBlur={() => setStUsername((v) => normalizeStaffUsername(v))}
                    placeholder="kasir1"
                    className={inputCls}
                  />
                </Field>
                <Field label="Password (min 6)">
                  <div className="relative">
                    <input
                      type={stShowPassword ? 'text' : 'password'}
                      required
                      value={stPassword}
                      onChange={(e) => setStPassword(e.target.value)}
                      placeholder="••••••"
                      className={`${inputCls} pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setStShowPassword((v) => !v)}
                      aria-label={stShowPassword ? 'Sembunyikan password' : 'Lihat password'}
                      className="absolute right-0 top-0 h-[44px] w-[44px] flex items-center justify-center text-[#556b68] hover:text-[#102120]"
                    >
                      {stShowPassword ? (
                        <EyeOff className="w-4 h-4" strokeWidth={1.75} />
                      ) : (
                        <Eye className="w-4 h-4" strokeWidth={1.75} />
                      )}
                    </button>
                  </div>
                </Field>
                <Field label="Role">
                  <select
                    value={stRole}
                    onChange={(e) => handleStaffRoleChange(e.target.value as 'admin' | 'cashier' | 'staff')}
                    className={selectCls}
                  >
                    {ASSIGNABLE_STAFF_ROLES.map((r) => (
                      <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Maks Diskon (%)">
                  <NumericInput
                    allowDecimal
                    maxDecimals={2}
                    min={0}
                    max={100}
                    value={stMaxDisc}
                    onValueChange={(_, raw) => setStMaxDisc(raw)}
                    calcTitle="Batas Diskon (%)"
                  />
                </Field>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={creatingStaff || !stName.trim() || !stUsername.trim() || stPassword.length < 6}
                    className={`${primaryBtnCls} w-full`}
                  >
                    {creatingStaff ? 'Membuat...' : 'Tambah Akun'}
                  </button>
                </div>
              </div>

              <SwitchRow
                label="Izinkan lihat HPP & Modal"
                checked={stCanViewHpp}
                onChange={setStCanViewHpp}
              />
            </form>

            <div className="divide-y divide-[#102120]/7">
              {staff.length === 0 ? (
                <div className="py-3 text-xs text-[#556b68]">Belum ada akun tim tambahan.</div>
              ) : (
                staff.map((m) => {
                  const isRowBusy = busyStaffId === m.id;
                  return (
                    <div key={m.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#102120]">{m.name}</span>
                          {m.username && (
                            <span className="px-2 py-1 rounded-lg bg-[#f4f8f7] border border-[#102120]/10 text-xs font-medium text-[#102120]">
                              @{m.username}
                            </span>
                          )}
                          <span
                            className={`px-2 py-1 rounded-lg text-xs font-semibold ${
                              m.active
                                ? 'bg-[#0F766E]/10 text-[#0F766E]'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {m.active ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </div>
                        <div className="text-xs text-[#556b68]">
                          {ROLE_LABELS[m.role]} · Diskon {m.maxDiscountPercent}% · {m.canViewHpp ? 'HPP' : 'Tanpa HPP'}
                        </div>
                      </div>
                      {m.role !== 'owner' && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isRowBusy}
                            onClick={async () => {
                              setBusyStaffId(m.id);
                              try {
                                await onUpdateStaffAccount(m, { active: !m.active });
                              } finally {
                                setBusyStaffId('');
                              }
                            }}
                            className={secondaryBtnCls}
                            title={m.active ? 'Nonaktifkan akses login staf' : 'Aktifkan kembali akses login staf'}
                          >
                            {m.active ? (
                              <>
                                <UserX className="w-4 h-4 text-amber-700" strokeWidth={1.75} />
                                <span>Nonaktifkan</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
                                <span>Aktifkan</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isRowBusy}
                            onClick={async () => {
                              setBusyStaffId(m.id);
                              try {
                                await onDeleteStaffAccount(m);
                              } finally {
                                setBusyStaffId('');
                              }
                            }}
                            aria-label={`Hapus ${m.name}`}
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-rose-600 rounded-xl hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="solid-card rounded-2xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-[#102120]">Hapus Usaha</h3>
              <p className="text-xs text-[#556b68]">
                Hapus permanen <span className="font-semibold text-[#102120]">{business.name}</span> dan seluruh datanya.
              </p>
            </div>
            <button type="button" onClick={() => setDeleteBizOpen(true)} className={dangerBtnCls}>
              <Trash2 className="w-4 h-4" strokeWidth={1.75} />
              <span>Hapus Usaha</span>
            </button>
          </div>
        </div>
      )}

      {/* Delete Business Confirmation Modal */}
      <Modal
        open={deleteBizOpen}
        onClose={() => !deletingBiz && setDeleteBizOpen(false)}
        title="Konfirmasi Hapus Usaha"
        subtitle={business.name}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-xl p-4 bg-rose-50 border border-rose-200 text-xs text-rose-800 leading-relaxed">
            Seluruh item, kontak, pengeluaran, draft, dan tim di usaha <span className="font-semibold">{business.name}</span> akan dihapus permanen.
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" disabled={deletingBiz} onClick={() => setDeleteBizOpen(false)} className={secondaryBtnCls}>
              Batal
            </button>
            <button type="button" disabled={deletingBiz} onClick={handleConfirmDeleteBusiness} className={dangerBtnCls}>
              <Trash2 className="w-4 h-4" strokeWidth={1.75} />
              <span>{deletingBiz ? 'Menghapus...' : 'Ya, Hapus Usaha'}</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* Create New Business Modal */}
      <Modal
        open={newBizModal}
        onClose={() => {
          setNewBizModal(false);
          setSelectedTpl(null);
          setNewBizErr('');
          setTplErr('');
        }}
        title={selectedTpl ? `Sesuaikan ${selectedTpl.label}` : 'Tambah Usaha Baru'}
        maxWidth="max-w-lg"
      >
        {selectedTpl ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setTplErr('');
              const cleanCode = tplCode.trim() ? normalizeBusinessCode(tplCode) : '';
              if (cleanCode && !isValidBusinessCode(cleanCode)) {
                setTplErr('Kode Toko harus 3–32 karakter (huruf kecil, angka, atau tanda hubung).');
                return;
              }
              await onLoadTemplate(
                selectedTpl,
                tplName.trim() || selectedTpl.business.name,
                tplCat.trim() || selectedTpl.business.category,
                cleanCode || undefined
              );
              setSelectedTpl(null);
              setTplCode('');
              setTplErr('');
              setNewBizModal(false);
            }}
            className="space-y-4"
          >
            <Field label="Nama Usaha">
              <input type="text" required value={tplName} onChange={(e) => setTplName(e.target.value)} className={inputCls} />
            </Field>
            <Field
              label="Kode Toko (Opsional)"
              hint="Buat sendiri agar mudah diingat tim saat login (3–32 karakter)."
            >
              <input
                type="text"
                autoCapitalize="none"
                autoCorrect="off"
                value={tplCode}
                onChange={(e) => setTplCode(e.target.value)}
                onBlur={() => setTplCode((v) => (v.trim() ? normalizeBusinessCode(v) : ''))}
                placeholder="Misal: kopi-senja"
                className={inputCls}
              />
            </Field>
            <Field label="Bidang / Kategori Usaha">
              <input type="text" value={tplCat} onChange={(e) => setTplCat(e.target.value)} className={inputCls} />
            </Field>
            {tplErr && <p className="text-xs text-rose-700">{tplErr}</p>}
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button type="button" onClick={() => { setSelectedTpl(null); setTplErr(''); }} className={secondaryBtnCls}>
                Kembali
              </button>
              <button type="submit" disabled={!tplName.trim()} className={primaryBtnCls}>
                Buat dari Template
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newBizName.trim()) return;
                setNewBizErr('');
                const cleanCode = newBizCode.trim() ? normalizeBusinessCode(newBizCode) : '';
                if (cleanCode && !isValidBusinessCode(cleanCode)) {
                  setNewBizErr('Kode Toko harus 3–32 karakter (huruf kecil, angka, atau tanda hubung).');
                  return;
                }
                await onCreateBusiness(newBizName.trim(), newBizCat.trim() || 'Umum', cleanCode || undefined);
                setNewBizName('');
                setNewBizCode('');
                setNewBizCat('');
                setNewBizErr('');
                setNewBizModal(false);
              }}
              className="space-y-3"
            >
              <Field label="Nama Usaha"><input type="text" required value={newBizName} onChange={(e) => setNewBizName(e.target.value)} className={inputCls} /></Field>
              <Field
                label="Kode Toko (Opsional)"
                hint="Buat sendiri agar mudah diingat tim saat login (3–32 karakter)."
              >
                <input
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  value={newBizCode}
                  onChange={(e) => setNewBizCode(e.target.value)}
                  onBlur={() => setNewBizCode((v) => (v.trim() ? normalizeBusinessCode(v) : ''))}
                  placeholder={newBizName.trim() ? normalizeBusinessCode(newBizName) || 'toko-baru' : 'Misal: cabang-kemang'}
                  className={inputCls}
                />
              </Field>
              <Field label="Bidang / Keterangan"><input type="text" value={newBizCat} onChange={(e) => setNewBizCat(e.target.value)} className={inputCls} /></Field>
              {newBizErr && <p className="text-xs text-rose-700">{newBizErr}</p>}
              <button type="submit" className={`${primaryBtnCls} w-full`}>Buat Usaha Kosong</button>
            </form>

            <div className="pt-3 border-t border-[#102120]/10 space-y-2">
              <div className="text-xs font-semibold text-[#59706d]">Atau Muat Contoh Usaha</div>
              <div className="grid grid-cols-2 gap-2">
                {SAMPLE_TEMPLATES.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => {
                      setSelectedTpl(t);
                      setTplName(t.business.name);
                      setTplCode(normalizeBusinessCode(t.business.name));
                      setTplCat(t.business.category || 'Umum');
                      setTplErr('');
                    }}
                    className="p-3 rounded-xl border border-[#102120]/10 text-left text-xs font-medium text-[#102120] hover:border-[#0F766E] bg-white"
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
