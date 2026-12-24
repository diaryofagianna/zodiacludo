import React from 'react';
import { I18N, type Lang } from '../i18n.ts';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

interface ConnectionStatusBadgeProps {
  lang: Lang;
  status: ConnectionStatus;
  compact?: boolean;
}

const STATUS_STYLES: Record<ConnectionStatus, { bg: string; dot: string }> = {
  connecting: { bg: 'bg-[#FAD282]/85', dot: 'bg-[#B56B14] animate-pulse' },
  connected: { bg: 'bg-[#C3DCCA]/90', dot: 'bg-[#227D6B]' },
  reconnecting: { bg: 'bg-[#FAD282]', dot: 'bg-[#C43C34] animate-pulse' },
  disconnected: { bg: 'bg-[#FAB4B4]', dot: 'bg-[#B22A25]' },
};

export const ConnectionStatusBadge: React.FC<ConnectionStatusBadgeProps> = ({
  lang,
  status,
  compact = false,
}) => {
  const t = I18N[lang];
  const label =
    status === 'connecting'
      ? t.connConnecting
      : status === 'connected'
        ? t.connConnected
        : status === 'reconnecting'
          ? t.connReconnecting
          : t.connDisconnected;
  const style = STATUS_STYLES[status];

  return (
    <span
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-1.5 border border-[#321E14]/35 text-[#321E14] font-bold whitespace-nowrap rounded-xl ${style.bg} ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
      }`}
    >
      <span className={`w-2 h-2 rounded-full shrink-0 ${style.dot}`} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
};
