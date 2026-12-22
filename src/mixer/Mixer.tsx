import { useRef, useState, type ReactNode } from 'react';
import { MASTER_ID, type EffectType } from '../engine';
import type { ProjectDispatch } from '../history/useProjectHistory';
import type { ProjectState } from '../project/projectState';
import { Knob } from '../ui/Knob';
import { MuteLight } from '../ui/MuteLight';
import { FOCUS, RAISED } from '../ui/styles';
import { ChannelPanel } from './ChannelPanel';
import type { ReductionEngine } from './CompressorGraph';
import { UNITY_POSITION, formatDecibels, formatPan, positionToVolume, volumeToPosition } from './decibels';
import { EFFECT_NAMES } from './effectControls';
import { EffectList } from './EffectList';
import { EffectPanel } from './EffectPanel';
import { LevelMeter, type MeterEngine } from './LevelMeter';
import {
  CHANNEL_COLORS,
  MAX_CHANNELS,
  MAX_SENDS,
  effectsOf,
  newChannelId,
  newEffectId,
  newSendId,
  type ChannelChange,
  type MixerAction,
  type MixerChannel,
  type MixerSend,
} from './mixerState';

/** What a new send can start with. Others can be added to it. */
const SEND_EFFECTS = ['reverb', 'delay'] as const satisfies readonly EffectType[];

interface MixerProps {
  engine: MeterEngine & ReductionEngine;
  project: ProjectState;
  dispatch: ProjectDispatch;
}

/** The Master, every channel and the sends side by side, and the settings of the selected one. */
export function Mixer({ engine, project, dispatch }: MixerProps) {
  const { master, channels, sends } = project.mixer;
  const [selectedId, setSelectedId] = useState<string>(channels[0]?.id ?? MASTER_ID);
  const nameField = useRef<HTMLInputElement>(null);
  // It may have been deleted, or undone.
  const selected = [...channels, ...sends].find((c) => c.id === selectedId);

  const channelId = selected?.id ?? MASTER_ID;
  const effects = effectsOf(project.mixer, channelId);
  /** The effect shown last on each channel. */
  const [shownEffects, setShownEffects] = useState<Readonly<Record<string, string>>>({});
  const effect = effects.find((e) => e.id === shownEffects[channelId]) ?? effects[0];
  const showEffect = (id: string) => setShownEffects((shown) => ({ ...shown, [channelId]: id }));
  const edit = (action: MixerAction) => dispatch({ type: 'mixer', action });
  const addEffect = (type: EffectType) => {
    const id = newEffectId();
    edit({ type: 'addEffect', channelId, id, effect: type });
    showEffect(id);
  };
  const moveEffect = (id: string, to: number) => edit({ type: 'moveEffect', channelId, id, to });

  const addChannel = () => {
    const id = newChannelId();
    dispatch({ type: 'mixer', action: { type: 'addChannel', id } });
    setSelectedId(id);
  };

  const addSend = (type: EffectType) => {
    const id = newSendId();
    edit({ type: 'addSend', id, name: EFFECT_NAMES[type], effect: { id: newEffectId(), type } });
    setSelectedId(id);
  };

  const strip = ({ id, name, color, volume, pan, muted, soloed }: MixerChannel | MixerSend) => {
    const change = (next: ChannelChange) => edit({ type: 'setChannel', id, change: next });
    return (
      <Strip
        key={id}
        engine={engine}
        id={id}
        name={name}
        color={CHANNEL_COLORS[color]}
        selected={id === selectedId}
        onSelect={() => setSelectedId(id)}
        onRename={() => {
          setSelectedId(id);
          // After the panel shows this channel.
          requestAnimationFrame(() => nameField.current?.select());
        }}
        volume={volume}
        onVolumeChange={(next) => change({ volume: next })}
        pan={
          <Knob
            label={`${name} pan`}
            value={(pan + 1) / 2}
            text={formatPan(pan)}
            onChange={(value) => change({ pan: value * 2 - 1 })}
            onReset={() => change({ pan: 0 })}
            fromCentre
          />
        }
      >
        <MuteLight name={`${name} channel`} muted={muted} onChange={(next) => change({ muted: next })} />
        <button
          type="button"
          aria-label={`Solo ${name}`}
          aria-pressed={soloed}
          title={`Solo ${name}`}
          onClick={() => change({ soloed: !soloed })}
          className={`h-5 w-6 rounded-sm text-xs font-bold ${FOCUS} ${
            soloed ? 'bg-solo text-on-accent' : 'bg-lcd text-quiet hover:text-ink'
          }`}
        >
          S
        </button>
      </Strip>
    );
  };

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 overflow-x-auto" role="group" aria-label="Mixer channels">
        <Strip
          engine={engine}
          id={MASTER_ID}
          name="Master"
          color="var(--color-accent)"
          selected={!selected}
          onSelect={() => setSelectedId(MASTER_ID)}
          volume={master.volume}
          onVolumeChange={(volume) => dispatch({ type: 'mixer', action: { type: 'setMasterVolume', volume } })}
        />
        <div className="w-1.5 shrink-0 bg-edge" />
        {channels.map(strip)}
        {sends.length > 0 && <div className="w-1.5 shrink-0 bg-edge" />}
        {sends.map(strip)}
        <div className="m-3 flex w-32 shrink-0 flex-col gap-2">
          <button
            type="button"
            disabled={channels.length >= MAX_CHANNELS}
            onClick={addChannel}
            className={`h-8 disabled:opacity-40 ${RAISED} ${FOCUS}`}
          >
            + Add channel
          </button>
          <select
            aria-label="Add send"
            title="A send is an effect that several channels share. Each one chooses how much of it to have."
            value=""
            disabled={sends.length >= MAX_SENDS}
            onChange={(e) => addSend(e.target.value as EffectType)}
            className={`h-8 px-2 disabled:opacity-40 ${RAISED} ${FOCUS}`}
          >
            <option value="">+ Add send…</option>
            {SEND_EFFECTS.map((type) => (
              <option key={type} value={type}>
                {EFFECT_NAMES[type]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <ChannelPanel project={project} dispatch={dispatch} channel={selected} nameField={nameField}>
        <EffectList
          key={channelId}
          effects={effects}
          selectedId={effect?.id}
          onSelect={showEffect}
          onAdd={addEffect}
          onRemove={(id) => edit({ type: 'removeEffect', channelId, id })}
          onMove={moveEffect}
          onEnabledChange={(id, enabled) => edit({ type: 'setEffectEnabled', channelId, id, enabled })}
        />
      </ChannelPanel>
      {effect && (
        <EffectPanel
          key={effect.id}
          engine={engine}
          channelId={channelId}
          effect={effect}
          index={effects.indexOf(effect)}
          count={effects.length}
          onMove={(to) => moveEffect(effect.id, to)}
          onChange={(settings) => edit({ type: 'setEffect', channelId, id: effect.id, settings })}
        />
      )}
    </div>
  );
}

interface StripProps {
  engine: MeterEngine;
  id: string;
  name: string;
  /** Any CSS colour. */
  color: string;
  selected: boolean;
  onSelect: () => void;
  onRename?: () => void;
  volume: number;
  onVolumeChange: (volume: number) => void;
  pan?: ReactNode;
  children?: ReactNode;
}

function Strip({ engine, id, name, color, selected, onSelect, onRename, volume, onVolumeChange, pan, children }: StripProps) {
  return (
    <div
      role="group"
      aria-label={`${name} strip`}
      onPointerDown={onSelect}
      className={`flex w-[88px] shrink-0 flex-col items-center gap-2 border-r border-edge pb-2 ${selected ? 'bg-raised' : 'bg-[#414d55]'}`}
    >
      <div className="h-1.5 w-full shrink-0" style={{ background: color }} />
      <button
        type="button"
        aria-pressed={selected}
        title={onRename ? `${name}. Double-click to rename.` : name}
        onClick={onSelect}
        onDoubleClick={onRename}
        className={`w-full shrink-0 truncate rounded px-1.5 text-center font-semibold ${FOCUS}`}
      >
        {name}
      </button>
      <div className="flex h-7 shrink-0 items-center">{pan}</div>
      <div className="flex min-h-0 flex-1 gap-2">
        <input
          type="range"
          min={0}
          max={1}
          step={0.005}
          aria-label={`${name} volume`}
          aria-valuetext={formatDecibels(volume)}
          title="Double-click for 0 dB"
          value={volumeToPosition(volume)}
          onChange={(e) => onVolumeChange(positionToVolume(Number(e.target.value)))}
          onDoubleClick={() => onVolumeChange(positionToVolume(UNITY_POSITION))}
          className={`fader h-full rounded ${FOCUS}`}
        />
        <LevelMeter engine={engine} channelId={id} clipLight={id === MASTER_ID} />
      </div>
      <span className="shrink-0 font-lcd text-sm whitespace-nowrap">{formatDecibels(volume)}</span>
      <div className="flex h-6 shrink-0 items-center gap-1">{children}</div>
    </div>
  );
}
