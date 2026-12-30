import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Terjadi kendala saat menampilkan halaman.' };
  }

  componentDidCatch(error: Error): void {
    console.error('App ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh flex items-center justify-center p-6">
          <div className="glass-surface max-w-md w-full rounded-3xl p-6 text-center">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-rose-50 text-rose-700 flex items-center justify-center mb-4">
              <AlertTriangle className="w-6 h-6" strokeWidth={1.75} />
            </div>
            <h2 className="text-lg font-semibold text-[#102120]">Terjadi Kendala</h2>
            <p className="mt-2 text-sm text-[#556b68] break-words">
              {this.state.message.startsWith('{')
                ? 'Akses data ditolak atau koneksi bermasalah. Silakan muat ulang atau masuk kembali.'
                : this.state.message}
            </p>
            <button
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#0F766E] text-white text-sm font-medium hover:bg-[#0D625C] transition-colors"
            >
              <RotateCcw className="w-4 h-4" strokeWidth={1.75} />
              Muat Ulang
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
