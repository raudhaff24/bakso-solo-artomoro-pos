import React from 'react';
import { CloudCheck, WifiOff } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';

export const OfflineIndicator: React.FC = () => {
  const { isOnline, justReconnected } = useOnlineStatus();

  return (
    <AnimatePresence>
      {!isOnline && (
        <motion.div
          key="offline-banner"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          role="status"
          className="fixed bottom-[70px] lg:bottom-5 left-4 right-4 sm:right-auto sm:max-w-md z-40 flex items-center gap-2.5 rounded-xl bg-amber-950 text-amber-50 border border-amber-700/60 px-4 py-2.5 text-xs font-medium shadow-lg"
        >
          <WifiOff className="w-4 h-4 text-amber-300 shrink-0" />
          <span>
            Mode Offline — Data tersimpan di perangkat dan otomatis sinkron saat internet aktif.
          </span>
        </motion.div>
      )}

      {isOnline && justReconnected && (
        <motion.div
          key="reconnected-banner"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          role="status"
          className="fixed bottom-[70px] lg:bottom-5 left-4 right-4 sm:right-auto sm:max-w-md z-40 flex items-center gap-2.5 rounded-xl bg-emerald-900 text-emerald-50 border border-emerald-700 px-4 py-2.5 text-xs font-medium shadow-lg"
        >
          <CloudCheck className="w-4 h-4 text-emerald-300 shrink-0" />
          <span>Koneksi kembali online — data disinkronkan ke Firebase Cloud.</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
