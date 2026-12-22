import type { ReactNode } from 'react';
import { Knob } from './Knob';
import { LCD } from './styles';

interface SoundPanelProps {
  name: string;
  /** Tailwind background class of the track the sound is on. */
  colorClass: string;
  /** What it plays: a name, or a control for choosing another one. */
  sound: ReactNode;
  /** A problem with the sound. */
  message?: string | null;
  volumeLabel: string;
  volume: number;
  onVolumeChange: (volume: number) => void;
  /** Settings that aren't dials. */
  options?: ReactNode;
  /** Where it goes in the mixer. */
  channel?: ReactNode;
  /** More dials, after the volume. */
  children?: ReactNode;
}

/** The sound being edited, on the left of the piano roll and channel rack. */
export function SoundPanel(props: SoundPanelProps) {
  const { name, colorClass, sound, message, volumeLabel, volume, onVolumeChange, options, channel, children } = props;
  return (
    <div
      className="flex w-44 shrink-0 flex-col gap-4 overflow-y-auto border-r-2 border-edge bg-[#3b464e] p-3"
      role="group"
      aria-label="Sound"
    >
      <p className="flex items-center gap-2 text-[15px] font-semibold">
        <span className={`h-2.5 w-2.5 ${colorClass}`} />
        {name}
      </p>
      <div>
        <p className="mb-1 text-xs text-quiet">Sound</p>
        {typeof sound === 'string' ? <p className={`flex h-8 items-center px-2.5 ${LCD}`}>{sound}</p> : sound}
        {message && (
          <p role="alert" className="mt-1.5 text-xs leading-4 break-words text-red-300">
            {message}
          </p>
        )}
      </div>
      {options}
      <div className="grid grid-cols-3 gap-y-3">
        <Dial label="Volume" name={volumeLabel} value={volume} onChange={onVolumeChange} />
        {children}
      </div>
      {channel}
    </div>
  );
}

interface DialProps {
  label: string;
  /** Accessible name, if the label alone isn't clear. */
  name?: string;
  /** 0..1 */
  value: number;
  /** The value in its own unit. */
  text?: string;
  onChange: (value: number) => void;
  /** Double-click. */
  onReset?: () => void;
  fromCentre?: boolean;
}

/** A knob with its label under it. */
export function Dial({ label, name = label, value, text, onChange, onReset, fromCentre }: DialProps) {
  return (
    <div className="flex w-fit flex-col items-center gap-1 text-xs text-quiet">
      <Knob label={name} value={value} text={text} onChange={onChange} onReset={onReset} fromCentre={fromCentre} size={38} />
      <span aria-hidden>{label}</span>
    </div>
  );
}
