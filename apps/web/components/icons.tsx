import type { ReactNode } from 'react';

const base = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false } as const;
const icon = (children: ReactNode, fill = false) =>
  function Icon({ size = 22 }: { size?: number }) {
    return (
      <svg {...base} width={size} height={size} fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'}>
        {children}
      </svg>
    );
  };

export const HomeIcon = icon(<path d="M3 11.5 12 4l9 7.5M5.5 10v9.5h4.5v-5h4v5h4.5V10" />);
export const DiscIcon = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="2.5" />
  </>,
);
export const HeartIcon = icon(<path d="M12 20.5s-7.5-4.6-9-9.6C2 7.500 4 5 6.800 5c1.900 0 3.400 1 5.200 3 1.800-2 3.300-3 5.200-3C20 5 22 7.500 21 10.900c-1.500 5-9 9.600-9 9.600Z" />);
export const HeartFilledIcon = icon(<path d="M12 21s-8-4.900-9.600-10.300C1.300 7 3.500 4.200 6.700 4.200c2 0 3.600 1 5.300 3 1.700-2 3.300-3 5.300-3 3.200 0 5.400 2.800 4.300 6.500C20 16.100 12 21 12 21Z" />, true);
export const ListIcon = icon(<path d="M4 7h12M4 12h12M4 17h8M19 14.500v-6l3-1" />);
export const ClockIcon = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </>,
);
export const QueueIcon = icon(<path d="M4 6h16M4 11h16M4 16h9M17 15l4 2.500-4 2.500Z" />);
export const UploadIcon = icon(<path d="M12 16V4m0 0L7 9m5-5 5 5M5 20h14" />);
export const SearchIcon = icon(
  <>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.500-3.500" />
  </>,
);
export const PlayIcon = icon(<path d="M7 4.500v15a1 1 0 0 0 1.500.9l12-7.500a1 1 0 0 0 0-1.700l-12-7.500A1 1 0 0 0 7 4.500Z" />, true);
export const PauseIcon = icon(
  <>
    <rect x="6" y="4" width="4.500" height="16" rx="1.500" />
    <rect x="13.500" y="4" width="4.500" height="16" rx="1.500" />
  </>,
  true,
);
export const NextIcon = icon(<path d="M5 5v14l10-7ZM17.500 5v14" strokeWidth="2.500" />, false);
export const PrevIcon = icon(<path d="M19 5v14L9 12ZM6.500 5v14" strokeWidth="2.500" />, false);
export const ShuffleIcon = icon(<path d="M3 7h3c4 0 5 10 9 10h6M3 17h3c1.500 0 2.600-1.200 3.500-2.800M21 7h-6c-1.500 0-2.600 1.200-3.500 2.800M18 4l3 3-3 3M18 14l3 3-3 3" />);
export const RepeatIcon = icon(<path d="M17 3l4 4-4 4M3 11V9a2 2 0 0 1 2-2h16M7 21l-4-4 4-4M21 13v2a2 2 0 0 1-2 2H3" />);
export const RadioIcon = icon(
  <>
    <circle cx="12" cy="12" r="2" />
    <path d="M7.500 7.500a6 6 0 0 0 0 9M16.500 7.500a6 6 0 0 1 0 9M4.500 4.500a10 10 0 0 0 0 15M19.500 4.500a10 10 0 0 1 0 15" />
  </>,
);
export const MoreIcon = icon(
  <>
    <circle cx="5" cy="12" r="1.600" fill="currentColor" />
    <circle cx="12" cy="12" r="1.600" fill="currentColor" />
    <circle cx="19" cy="12" r="1.600" fill="currentColor" />
  </>,
);
export const CloseIcon = icon(<path d="M6 6l12 12M18 6 6 18" />);
export const ChevronDownIcon = icon(<path d="m6 9 6 6 6-6" />);
export const UpIcon = icon(<path d="m6 15 6-6 6 6" />);
export const DownIcon = icon(<path d="m6 9 6 6 6-6" />);
export const SparkIcon = icon(<path d="M12 3l1.800 5.200L19 10l-5.200 1.800L12 17l-1.800-5.200L5 10l5.200-1.800ZM19 16l.8 2.200L22 19l-2.200.8L19 22l-.8-2.200L16 19l2.200-.8Z" />, true);
export const SignOutIcon = icon(<path d="M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M16 8l4 4-4 4M20 12H9" />);
export const DevicesIcon = icon(
  <>
    <rect x="3" y="4" width="14" height="10" rx="2" />
    <path d="M7 18h6M10 14v4" />
    <rect x="15" y="9" width="6" height="11" rx="1.500" />
    <circle cx="18" cy="16" r="1" />
  </>,
);
