import type { ReactNode } from 'react';

export type IconName =
  | 'screenShare'
  | 'screenStop'
  | 'up'
  | 'down'
  | 'first'
  | 'close'
  | 'sun'
  | 'moon'
  | 'list'
  | 'back'
  | 'open'
  | 'download'
  | 'map'
  | 'mic'
  | 'micOff'
  | 'camera'
  | 'cameraOff'
  | 'volume'
  | 'mute'
  | 'settings'
  | 'link'
  | 'copy'
  | 'check'
  | 'userPlus'
  | 'userMinus'
  | 'play'
  | 'pause'
  | 'refresh'
  | 'fullscreen'
  | 'send'
  | 'leave';

const glyphs: Record<IconName, ReactNode> = {
  screenShare: (
    <path d="M7 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-3M12 21V8m-4 4 4-4 4 4" />
  ),
  screenStop: (
    <>
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M8 21h8M12 17v4M9 7h6v6H9Z" fill="currentColor" />
    </>
  ),
  up: <path d="M12 20V4m-7 7 7-7 7 7" />,
  down: <path d="M12 4v16m-7-7 7 7 7-7" />,
  first: <path d="M5 4h14M12 21V8m-6 6 6-6 6 6" />,
  close: <path d="m6 6 12 12M6 18 18 6" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1" />
    </>
  ),
  moon: <path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z" />,
  list: <path d="M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11" />,
  back: <path d="M21 12H3m7-7-7 7 7 7" />,
  open: <path d="M5 19 19 5M6 5h13v13" />,
  download: <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" />,
  map: (
    <path d="M9 3h6v6H9ZM9 15h6v6H9ZM2 9h4v6H2ZM18 9h4v6h-4ZM6 12h12m-6-3v6" />
  ),
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" />
    </>
  ),
  micOff: (
    <>
      <path d="M9 6a3 3 0 0 1 6 0v5M9 9v2a3 3 0 0 0 4.6 2.5" />
      <path d="M5 11a7 7 0 0 0 11.7 5.2M19 11a7 7 0 0 1-.4 2.4M12 18v3M8 21h8M3 3l18 18" />
    </>
  ),
  camera: (
    <>
      <rect x="3" y="6" width="13" height="12" rx="2" />
      <path d="m16 10 5-3v10l-5-3" />
    </>
  ),
  cameraOff: (
    <>
      <path d="M10 6h4a2 2 0 0 1 2 2v5M16 16a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2M16 10l5-3v10l-3-1.8M3 3l18 18" />
    </>
  ),
  volume: (
    <>
      <path d="M11 5 6 9H3v6h3l5 4Z" />
      <path d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12" />
    </>
  ),
  mute: (
    <>
      <path d="M11 5 6 9H3v6h3l5 4Z" />
      <path d="m16 9 5 6M21 9l-5 6" />
    </>
  ),
  settings: (
    <>
      <path d="M4 6h16M4 12h16M4 18h16" />
      <circle cx="9" cy="6" r="2" />
      <circle cx="15" cy="12" r="2" />
      <circle cx="8" cy="18" r="2" />
    </>
  ),
  link: (
    <>
      <path d="m10 13 4-4" />
      <path d="M7 16H6a4 4 0 0 1 0-8h4M13 8h5a4 4 0 0 1 0 8h-4" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M15 9V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h4" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  userPlus: (
    <>
      <circle cx="9" cy="7" r="4" />
      <path d="M3 21v-2a6 6 0 0 1 12 0v2M19 8v6M16 11h6" />
    </>
  ),
  userMinus: (
    <>
      <circle cx="9" cy="7" r="4" />
      <path d="M3 21v-2a6 6 0 0 1 12 0v2M16 11h6" />
    </>
  ),
  play: <path d="m8 5 11 7-11 7Z" />,
  pause: <path d="M9 5v14M15 5v14" />,
  refresh: (
    <>
      <path d="M20 7v5h-5" />
      <path d="M18.4 16a8 8 0 1 1 .8-9L20 12" />
    </>
  ),
  fullscreen: <path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5" />,
  send: (
    <>
      <path d="m22 2-7 20-4-9-9-4Z" />
      <path d="M22 2 11 13" />
    </>
  ),
  leave: (
    <>
      <path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M14 8l4 4-4 4M8 12h10" />
    </>
  ),
};

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      className="sl-icon"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {glyphs[name]}
    </svg>
  );
}
