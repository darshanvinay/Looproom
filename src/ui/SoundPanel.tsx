import { Knob } from './Knob';
import { LCD } from './styles';

interface SoundPanelProps {
  name: string;
  /** Tailwind background class of the track the sound is on. */
  colorClass: string;
  /** What it plays. Fixed for now; this is where choosing another sound will go. */
  sound: string;
  volumeLabel: string;
  volume: number;
  onVolumeChange: (volume: number) => void;
}

/** The sound being edited, on the left of the piano roll and channel rack. */
export function SoundPanel({ name, colorClass, sound, volumeLabel, volume, onVolumeChange }: SoundPanelProps) {
  return (
    <div className="flex w-44 shrink-0 flex-col gap-4 border-r-2 border-edge bg-[#3b464e] p-3" role="group" aria-label="Sound">
      <p className="flex items-center gap-2 text-[15px] font-semibold">
        <span className={`h-2.5 w-2.5 ${colorClass}`} />
        {name}
      </p>
      <div>
        <p className="mb-1 text-xs text-quiet">Sound</p>
        <p className={`flex h-8 items-center px-2.5 ${LCD}`}>{sound}</p>
      </div>
      <div className="flex w-fit flex-col items-center gap-1 text-xs text-quiet">
        <Knob label={volumeLabel} value={volume} onChange={onVolumeChange} size={38} />
        <span aria-hidden>Volume</span>
      </div>
    </div>
  );
}
