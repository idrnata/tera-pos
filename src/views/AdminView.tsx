import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { QrCode, RefreshCw, Search, ShieldCheck, Store, Users } from 'lucide-react';
import { formatDateTimeID } from '../lib/calculator';
import { fetchAllBusinessesAdmin, fetchAllUsersAdmin } from '../lib/store';
import type { Business, UserProfile } from '../types/models';
import { EmptyState, inputCls, secondaryBtnCls } from '../components/UI';
import { readStoredEnum, VIEW_STATE_KEYS, writeStoredValue } from '../lib/viewState';
import { useTabSwipe } from '../hooks/useTabSwipe';

export const AdminView: React.FC<{
  adminEmail: string;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}> = ({ adminEmail, onToast }) => {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<'businesses' | 'users'>(() =>
    readStoredEnum<'businesses' | 'users'>(
      VIEW_STATE_KEYS.adminSubTab,
      ['businesses', 'users'],
      'businesses'
    )
  );
  const handleChangeActiveTab = (next: 'businesses' | 'users') => {
    setActiveTab(next);
    writeStoredValue(VIEW_STATE_KEYS.adminSubTab, next);
  };
  const tabSwipeHandlers = useTabSwipe({
    tabs: ['businesses', 'users'] as const,
    activeTab,
    onChangeTab: handleChangeActiveTab,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [uList, bList] = await Promise.all([
        fetchAllUsersAdmin(),
        fetchAllBusinessesAdmin(),
      ]);
      setUsers(uList);
      setBusinesses(bList);
    } catch {
      setError('Gagal memuat data admin. Pastikan akun Google ini sudah terdaftar sebagai admin dan aturan Firestore terbaru aktif.');
      onToast('Gagal memuat data halaman admin.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const ownerByUid = useMemo(() => {
    const map = new Map<string, UserProfile>();
    users.forEach((u) => map.set(u.uid, u));
    return map;
  }, [users]);

  const q = search.trim().toLowerCase();

  const filteredUsers = useMemo(
    () =>
      users.filter(
        (u) =>
          !q ||
          u.displayName?.toLowerCase().includes(q) ||
          u.email?.toLowerCase().includes(q) ||
          u.uid.toLowerCase().includes(q)
      ),
    [users, q]
  );

  const filteredBusinesses = useMemo(
    () =>
      businesses.filter((b) => {
        if (!q) return true;
        const owner = ownerByUid.get(b.ownerId);
        return (
          b.name.toLowerCase().includes(q) ||
          (b.category || '').toLowerCase().includes(q) ||
          (owner?.email || '').toLowerCase().includes(q) ||
          (owner?.displayName || '').toLowerCase().includes(q)
        );
      }),
    [businesses, ownerByUid, q]
  );

  const qrisEnabledCount = useMemo(
    () => businesses.filter((b) => !!b.qrisStaticPayload).length,
    [businesses]
  );

  return (
    <div {...tabSwipeHandlers} className="space-y-6 min-h-[65dvh]">
      <div className="flex flex-wrap items-end justify-end md:justify-between gap-4">
        <div className="hidden md:block">
          <div className="flex items-center gap-2 text-[#0F766E]">
            <ShieldCheck className="w-5 h-5" strokeWidth={1.9} />
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#102120]">
              Halaman Admin
            </h1>
          </div>
          <p className="text-sm text-[#59706d] mt-1">
            Pantau akun dan usaha terdaftar ({adminEmail}).
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className={secondaryBtnCls}
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.75} />
          <span>Muat Ulang</span>
        </button>
      </div>

      {/* Ringkasan */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="solid-card rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs text-[#556b68]">
            <Users className="w-4 h-4 text-[#556b68]" strokeWidth={1.75} />
            <span>Akun Terdaftar</span>
          </div>
          <div className="text-2xl font-bold text-[#102120] tabular-nums mt-2">
            {loading ? '...' : users.length}
          </div>
        </div>
        <div className="solid-card rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs text-[#556b68]">
            <Store className="w-4 h-4 text-[#556b68]" strokeWidth={1.75} />
            <span>Total Usaha</span>
          </div>
          <div className="text-2xl font-bold text-[#102120] tabular-nums mt-2">
            {loading ? '...' : businesses.length}
          </div>
        </div>
        <div className="solid-card rounded-2xl p-4 col-span-2 lg:col-span-1">
          <div className="flex items-center gap-2 text-xs text-[#556b68]">
            <QrCode className="w-4 h-4 text-[#556b68]" strokeWidth={1.75} />
            <span>Usaha Pakai QRIS</span>
          </div>
          <div className="text-2xl font-bold text-[#102120] tabular-nums mt-2">
            {loading ? '...' : qrisEnabledCount}
          </div>
        </div>
      </div>

      {/* Filter & Switch Tab */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-xl bg-[#102120]/6 gap-1">
          <button
            type="button"
            data-tab-active={activeTab === 'businesses' ? 'true' : undefined}
            onClick={() => handleChangeActiveTab('businesses')}
            className={`min-h-[36px] px-4 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'businesses' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
            }`}
          >
            Daftar Usaha ({businesses.length})
          </button>
          <button
            type="button"
            data-tab-active={activeTab === 'users' ? 'true' : undefined}
            onClick={() => handleChangeActiveTab('users')}
            className={`min-h-[36px] px-4 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'users' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
            }`}
          >
            Daftar Pengguna ({users.length})
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-[#556b68] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.75} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, email, atau usaha..."
            className={`${inputCls} pl-10`}
          />
        </div>
      </div>

      {error ? (
        <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      ) : loading ? (
        <div className="solid-card rounded-2xl py-16 text-center text-sm text-[#556b68]">
          Memuat data dari server...
        </div>
      ) : activeTab === 'businesses' ? (
        filteredBusinesses.length === 0 ? (
          <EmptyState
            icon={<Store className="w-5 h-5" strokeWidth={1.75} />}
            title="Belum ada usaha ditemukan"
            description="Ubah kata kunci pencarian atau tunggu usaha baru dibuat."
          />
        ) : (
          <div className="solid-card rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#f4f8f7] border-b border-[#102120]/8 text-xs text-[#59706d]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Usaha</th>
                    <th className="px-4 py-3 font-semibold">Pemilik</th>
                    <th className="px-4 py-3 font-semibold">Pajak</th>
                    <th className="px-4 py-3 font-semibold">QRIS</th>
                    <th className="px-4 py-3 font-semibold">Dibuat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#102120]/6">
                  {filteredBusinesses.map((b) => {
                    const owner = ownerByUid.get(b.ownerId);
                    return (
                      <tr key={b.id} className="hover:bg-[#f4f8f7]/60">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#102120]">{b.name}</div>
                          <div className="text-xs text-[#697f7c]">{b.category || 'Umum'}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-[#102120]">{owner?.displayName || '-'}</div>
                          <div className="text-xs text-[#697f7c]">{owner?.email || b.ownerId}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-[#455b58] tabular-nums">
                          {b.taxEnabled ? `${b.taxLabel} ${b.taxRate}% (${b.taxMode === 'inclusive' ? 'Inklusif' : 'Eksklusif'})` : 'Nonaktif'}
                        </td>
                        <td className="px-4 py-3 text-xs font-medium text-[#455b58]">
                          {b.qrisStaticPayload ? 'Aktif' : 'Belum diatur'}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#697f7c] tabular-nums whitespace-nowrap">
                          {b.createdAt ? formatDateTimeID(b.createdAt, b.timezone) : '-'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : filteredUsers.length === 0 ? (
        <EmptyState
          icon={<Users className="w-5 h-5" strokeWidth={1.75} />}
          title="Belum ada pengguna ditemukan"
          description="Akun yang login Google akan muncul di sini."
        />
      ) : (
        <div className="solid-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f4f8f7] border-b border-[#102120]/8 text-xs text-[#59706d]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Nama</th>
                  <th className="px-4 py-3 font-semibold">Email</th>
                  <th className="px-4 py-3 font-semibold">Jumlah Usaha</th>
                  <th className="px-4 py-3 font-semibold">Bergabung</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#102120]/6">
                {filteredUsers.map((u) => {
                  const bizCount = businesses.filter((b) => b.ownerId === u.uid).length;
                  return (
                    <tr key={u.uid} className="hover:bg-[#f4f8f7]/60">
                      <td className="px-4 py-3 font-semibold text-[#102120]">{u.displayName}</td>
                      <td className="px-4 py-3 text-[#455b58]">{u.email || '-'}</td>
                      <td className="px-4 py-3 text-xs font-medium text-[#102120] tabular-nums">{bizCount}</td>
                      <td className="px-4 py-3 text-xs text-[#697f7c] tabular-nums whitespace-nowrap">
                        {u.createdAt ? formatDateTimeID(u.createdAt) : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
