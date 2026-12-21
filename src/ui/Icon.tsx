const PATHS = {
  playlist: 'M3 5h10v4H3zM9 10h12v4H9zM3 15h8v4H3z',
  pianoRoll: 'M4 4h16v16H4zM9 4v9M15 4v9M9 13v7M15 13v7',
  channelRack: 'M3 6h4M10 6h4M17 6h4M3 12h4M10 12h4M17 12h4M3 18h4M10 18h4M17 18h4',
  mixer: 'M6 3v18M12 3v18M18 3v18M4 8h4M10 15h4M16 10h4',
  metronome: 'M9 3h6l4 18H5zM12 15l5-9',
  expand: 'M5 5h14v14H5z',
  shrink: 'M5 12h14v7H5z',
  close: 'M6 6l12 12M18 6L6 18',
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
