import { useState, type ReactNode } from 'react';
import { EFFECTS, type EffectConfig, type EffectSettings, type NumberParam } from '../engine';
import { CompressorGraph, type ReductionEngine } from './CompressorGraph';
import { Dial } from '../ui/SoundPanel';
import { FLAT, FOCUS, LCD } from '../ui/styles';
import {
  EFFECT_NAMES,
  EQ_BANDS,
  formatFrequency,
  formatGain,
  formatPercent,
  formatRatio,
  formatTime,
  formatWidth,
  fromPosition,
  toPosition,
} from './effectControls';
import { EqGraph } from './EqGraph';

type Change = (settings: Record<string, number | string>) => void;

interface EffectPanelProps {
  engine: ReductionEngine;
  channelId: string;
  effect: EffectConfig;
  /** Its place in the chain. */
  index: number;
  count: number;
  onMove: (to: number) => void;
  onChange: Change;
}

/** The selected effect's controls: the ones everybody needs, and the rest under More. */
export function EffectPanel({ engine, channelId, effect, index, count, onMove, onChange }: EffectPanelProps) {
  const name = EFFECT_NAMES[effect.type];
  return (
    <aside aria-label={`${name} settings`} className="flex w-[326px] shrink-0 flex-col gap-3 overflow-y-auto border-l-2 border-edge bg-[#3b464e] p-3">
      <div className="flex items-center">
        <h3 className="mr-auto text-[15px] font-semibold">
          {name}
          {!effect.enabled && <span className="ml-2 text-xs font-normal text-quiet">off</span>}
        </h3>
        <button type="button" className={`${FLAT} ${FOCUS}`} disabled={index === 0} title="Before the effect above it" onClick={() => onMove(index - 1)}>
          Move up
        </button>
        <button type="button" className={`${FLAT} ${FOCUS}`} disabled={index === count - 1} title="After the effect below it" onClick={() => onMove(index + 1)}>
          Move down
        </button>
      </div>
      {effect.type === 'eq' && <EqControls settings={effect.settings} onChange={onChange} />}
      {effect.type === 'compressor' && (
        <>
          <CompressorGraph engine={engine} channelId={channelId} effectId={effect.id} settings={effect.settings} />
          <CompressorControls settings={effect.settings} onChange={onChange} />
        </>
      )}
      {effect.type === 'distortion' && <DistortionControls settings={effect.settings} onChange={onChange} />}
      {effect.type === 'delay' && <DelayControls settings={effect.settings} onChange={onChange} />}
      {effect.type === 'reverb' && <ReverbControls settings={effect.settings} onChange={onChange} />}
    </aside>
  );
}

function More({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`-ml-2 ${FLAT} ${FOCUS}`}>
        {open ? '▾' : '▸'} More
      </button>
      {open && <div className="mt-1.5 flex flex-wrap items-end gap-x-5 gap-y-3">{children}</div>}
    </div>
  );
}

interface ParamDialProps {
  label: string;
  /** Accessible name, if the label alone isn't clear. */
  name?: string;
  param: NumberParam;
  value: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
}

function ParamDial({ label, name, param, value, format, onChange }: ParamDialProps) {
  return (
    <div className="flex w-14 flex-col items-center">
      <Dial
        label={label}
        name={name}
        value={toPosition(param, value)}
        text={format(value)}
        onChange={(position) => onChange(fromPosition(param, position))}
        onReset={() => onChange(param.initial)}
        fromCentre={param.scale === 'linear' && param.min === -param.max}
      />
      <span aria-hidden className="font-lcd text-xs whitespace-nowrap">
        {format(value)}
      </span>
    </div>
  );
}

function EqControls({ settings, onChange }: { settings: EffectSettings<'eq'>; onChange: Change }) {
  const [selected, setSelected] = useState(0);
  const { label, frequency, gain } = EQ_BANDS[selected]!;
  const { lowCut, highCut } = EFFECTS.eq;
  return (
    <>
      <EqGraph settings={settings} band={selected} onSelectBand={setSelected} onChange={onChange} />
      <div className="flex items-start gap-5">
        <p className="w-12 pt-3 font-semibold">{label}</p>
        <ParamDial label="Frequency" name={`${label} frequency`} param={EFFECTS.eq[frequency]} value={settings[frequency]} format={formatFrequency} onChange={(v) => onChange({ [frequency]: v })} />
        <ParamDial label="Gain" name={`${label} gain`} param={EFFECTS.eq[gain]} value={settings[gain]} format={formatGain} onChange={(v) => onChange({ [gain]: v })} />
      </div>
      <More>
        {EQ_BANDS.map(
          ({ label: of, q }) =>
            q && (
              <ParamDial key={q} label={`${of} width`} param={EFFECTS.eq[q]} value={settings[q]} format={formatWidth} onChange={(v) => onChange({ [q]: v })} />
            ),
        )}
        <ParamDial label="Low cut" param={lowCut} value={settings.lowCut} format={(v) => (v <= lowCut.min ? 'Off' : formatFrequency(v))} onChange={(v) => onChange({ lowCut: v })} />
        <ParamDial label="High cut" param={highCut} value={settings.highCut} format={(v) => (v >= highCut.max ? 'Off' : formatFrequency(v))} onChange={(v) => onChange({ highCut: v })} />
      </More>
    </>
  );
}

const SHAPE_NAMES: Record<EffectSettings<'distortion'>['shape'], string> = { soft: 'Soft', tape: 'Tape', hard: 'Hard' };

function DistortionControls({ settings, onChange }: { settings: EffectSettings<'distortion'>; onChange: Change }) {
  const { drive, mix, shape, tone, output } = EFFECTS.distortion;
  return (
    <>
      <div className="flex gap-5">
        <ParamDial label="Drive" param={drive} value={settings.drive} format={formatGain} onChange={(v) => onChange({ drive: v })} />
        <ParamDial label="Mix" param={mix} value={settings.mix} format={formatPercent} onChange={(v) => onChange({ mix: v })} />
      </div>
      <More>
        <label className="flex flex-col gap-1 text-xs text-quiet" title="Soft rounds peaks off, Tape is warmer, Hard cuts them flat">
          Shape
          <select value={settings.shape} onChange={(e) => onChange({ shape: e.target.value })} className={`h-7 px-1.5 ${LCD} ${FOCUS}`}>
            {shape.options.map((option) => (
              <option key={option} value={option}>
                {SHAPE_NAMES[option]}
              </option>
            ))}
          </select>
        </label>
        <ParamDial label="Tone" param={tone} value={settings.tone} format={(v) => (v >= tone.max ? 'Off' : formatFrequency(v))} onChange={(v) => onChange({ tone: v })} />
        <ParamDial label="Output" param={output} value={settings.output} format={formatGain} onChange={(v) => onChange({ output: v })} />
      </More>
    </>
  );
}

function CompressorControls({ settings, onChange }: { settings: EffectSettings<'compressor'>; onChange: Change }) {
  const { threshold, ratio, output, attack, release, knee } = EFFECTS.compressor;
  return (
    <>
      <div className="flex gap-5">
        <ParamDial label="Threshold" param={threshold} value={settings.threshold} format={formatGain} onChange={(v) => onChange({ threshold: v })} />
        <ParamDial label="Ratio" param={ratio} value={settings.ratio} format={formatRatio} onChange={(v) => onChange({ ratio: v })} />
        <ParamDial label="Output" param={output} value={settings.output} format={formatGain} onChange={(v) => onChange({ output: v })} />
      </div>
      <More>
        <ParamDial label="Attack" param={attack} value={settings.attack} format={formatTime} onChange={(v) => onChange({ attack: v })} />
        <ParamDial label="Release" param={release} value={settings.release} format={formatTime} onChange={(v) => onChange({ release: v })} />
        <ParamDial label="Knee" param={knee} value={settings.knee} format={formatGain} onChange={(v) => onChange({ knee: v })} />
      </More>
    </>
  );
}

const TIME_NAMES: Record<EffectSettings<'delay'>['time'], string> = {
  '1/32': '1/32',
  '1/16': '1/16',
  '1/8T': '1/8 triplet',
  '1/16D': '1/16 dotted',
  '1/8': '1/8',
  '1/4T': '1/4 triplet',
  '1/8D': '1/8 dotted',
  '1/4': '1/4',
  '1/4D': '1/4 dotted',
  '1/2': '1/2',
  free: 'Free',
};

function DelayControls({ settings, onChange }: { settings: EffectSettings<'delay'>; onChange: Change }) {
  const { time, feedback, mix, freeTime, lowCut, highCut } = EFFECTS.delay;
  return (
    <>
      <div className="flex items-start gap-5">
        <label className="flex flex-col gap-1 text-xs text-quiet" title="Time between echoes, as a note length. It follows the tempo.">
          Time
          <select value={settings.time} onChange={(e) => onChange({ time: e.target.value })} className={`h-7 px-1.5 ${LCD} ${FOCUS}`}>
            {time.options.map((option) => (
              <option key={option} value={option}>
                {TIME_NAMES[option]}
              </option>
            ))}
          </select>
        </label>
        {settings.time === 'free' && (
          <ParamDial label="Free time" param={freeTime} value={settings.freeTime} format={formatTime} onChange={(v) => onChange({ freeTime: v })} />
        )}
        <ParamDial label="Feedback" param={feedback} value={settings.feedback} format={formatPercent} onChange={(v) => onChange({ feedback: v })} />
        <ParamDial label="Mix" param={mix} value={settings.mix} format={formatPercent} onChange={(v) => onChange({ mix: v })} />
      </div>
      <More>
        <label className="flex h-7 items-center gap-2 text-xs" title="Echoes take turns on the left and the right">
          <input
            type="checkbox"
            checked={settings.pingPong === 'on'}
            onChange={(e) => onChange({ pingPong: e.target.checked ? 'on' : 'off' })}
            className="accent-accent"
          />
          Ping-pong
        </label>
        <ParamDial label="Low cut" param={lowCut} value={settings.lowCut} format={(v) => (v <= lowCut.min ? 'Off' : formatFrequency(v))} onChange={(v) => onChange({ lowCut: v })} />
        <ParamDial label="High cut" param={highCut} value={settings.highCut} format={(v) => (v >= highCut.max ? 'Off' : formatFrequency(v))} onChange={(v) => onChange({ highCut: v })} />
      </More>
    </>
  );
}

function ReverbControls({ settings, onChange }: { settings: EffectSettings<'reverb'>; onChange: Change }) {
  const { size, decay, mix, preDelay, damping, lowCut } = EFFECTS.reverb;
  return (
    <>
      <div className="flex gap-5">
        <ParamDial label="Size" param={size} value={settings.size} format={formatPercent} onChange={(v) => onChange({ size: v })} />
        <ParamDial label="Decay" param={decay} value={settings.decay} format={formatTime} onChange={(v) => onChange({ decay: v })} />
        <ParamDial label="Mix" param={mix} value={settings.mix} format={formatPercent} onChange={(v) => onChange({ mix: v })} />
      </div>
      <More>
        <ParamDial label="Pre-delay" param={preDelay} value={settings.preDelay} format={formatTime} onChange={(v) => onChange({ preDelay: v })} />
        <ParamDial label="Damping" param={damping} value={settings.damping} format={formatPercent} onChange={(v) => onChange({ damping: v })} />
        <ParamDial label="Low cut" param={lowCut} value={settings.lowCut} format={(v) => (v <= lowCut.min ? 'Off' : formatFrequency(v))} onChange={(v) => onChange({ lowCut: v })} />
      </More>
    </>
  );
}
