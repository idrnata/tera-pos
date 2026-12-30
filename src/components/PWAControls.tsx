import React, { useState } from 'react';
import { Download, Share, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { APP_BRAND } from '../types/models';
import { Modal, secondaryBtnCls } from './UI';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`${secondaryBtnCls} ${compact ? 'px-3 text-xs' : ''}`}
      >
        <Download className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
        <span>Install Aplikasi</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`${secondaryBtnCls} ${compact ? 'px-3 text-xs' : ''}`}
        >
          <Share className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
          <span>Pasang di iOS</span>
        </button>

        <Modal
          open={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          title={`Pasang ${APP_BRAND} di iPhone / iPad`}
          maxWidth="max-w-sm"
        >
          <ol className="space-y-3 text-sm text-[#3c524f] list-decimal list-inside leading-relaxed">
            <li>
              Ketuk tombol <strong>Bagikan (Share)</strong> pada bilah Safari.
            </li>
            <li>
              Gulir ke bawah lalu pilih <strong>Tambahkan ke Layar Utama</strong>.
            </li>
            <li>
              Ketuk <strong>Tambah</strong> agar {APP_BRAND} terbuka penuh tanpa bilah browser.
            </li>
          </ol>
          <button
            type="button"
            onClick={() => setShowIOSGuide(false)}
            className="mt-5 w-full min-h-[44px] rounded-xl bg-[#0F766E] text-white text-sm font-medium hover:bg-[#0D625C]"
          >
            Mengerti
          </button>
        </Modal>
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;
  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[70] no-print pt-safe">
      <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-amber-600 text-white text-xs font-medium shadow-lg whitespace-nowrap">
        <WifiOff className="w-3.5 h-3.5" strokeWidth={1.75} />
        <span>Koneksi terputus — perubahan cloud menunggu online</span>
      </div>
    </div>
  );
};
