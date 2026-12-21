const PATHS = {
  playlist: 'M3 5h10v4H3zM9 10h12v4H9zM3 15h8v4H3z',
  pianoRoll: 'M4 4h16v16H4zM9 4v9M15 4v9M9 13v7M15 13v7',
  channelRack: 'M3 6h4M10 6h4M17 6h4M3 12h4M10 12h4M17 12h4M3 18h4M10 18h4M17 18h4',
  mixer: 'M6 3v18M12 3v18M18 3v18M4 8h4M10 15h4M16 10h4',
  metronome: 'M9 3h6l4 18H5zM12 15l5-9',
  expand: 'M5 5h14v14H5z',
  shrink: 'M5 12h14v7H5z',
  close: 'M6 6l12 12M18 6L6 18',
  select: 'M6 3l12 9-5.5 1L16 20l-3 1-3-7-4 4z',
  pencil: 'M4 20l1-5L16 4l4 4L9 19zM13 7l4 4',
  paint: 'M20 4l-9 9M11 13c-2-2-5-1-5 2 0 2-1 3-3 4 5 2 10 0 10-4 0-1-1-2-2-2z',
  slice: 'M12 3v18M4 8h4v8H4M20 8h-4v8h4',
  delete: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  mute: 'M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6',
  slip: 'M3 5v14M21 5v14M7 12h10M10 9l-3 3 3 3M14 9l3 3-3 3',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
