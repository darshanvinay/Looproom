import { FOCUS } from './styles';

/** A track's on/off light: green when it's heard, dark when it's muted. */
export function MuteLight({ name, muted, onChange }: { name: string; muted: boolean; onChange: (muted: boolean) => void }) {
  return (
    <button
      type="button"
      aria-label={`Mute ${name}`}
      aria-pressed={muted}
      title={muted ? `Unmute ${name}` : `Mute ${name}`}
      onClick={() => onChange(!muted)}
      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded ${FOCUS}`}
    >
      <span className={`h-2.5 w-2.5 rounded-full border border-edge ${muted ? 'bg-lcd' : 'bg-go'}`} />
    </button>
  );
}
