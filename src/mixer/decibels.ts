import { MAX_CHANNEL_VOLUME } from '../engine';

/** Between linear levels and what the mixer shows. Pure functions. */

/** How far up a fader 0 dB is. */
export const UNITY_POSITION = 0.75;
/** Makes 0 dB land there, and gives the loud part, where precision matters, most of the way. */
const TAPER = Math.log(MAX_CHANNEL_VOLUME) / -Math.log(UNITY_POSITION);

/** Fader position, 0 to 1. */
export const volumeToPosition = (volume: number) => (volume / MAX_CHANNEL_VOLUME) ** (1 / TAPER);

export function positionToVolume(position: number): number {
  // Exactly 0 dB, not a rounding error next to it.
  if (Math.abs(position - UNITY_POSITION) < 0.005) return 1;
  return MAX_CHANNEL_VOLUME * position ** TAPER;
}

export const toDecibels = (level: number) => 20 * Math.log10(level);

export function formatDecibels(level: number): string {
  const db = toDecibels(level);
  if (db < -99) return '-∞ dB';
  const rounded = Math.round(db * 10) / 10 || 0; // never "-0"
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)} dB`;
}

const METER_FLOOR_DB = -60;
const METER_TOP_DB = 6;

/** How much of a meter to fill, 0 to 1. Even steps in dB, as ears hear it. */
export function meterFill(level: number): number {
  return Math.min(1, Math.max(0, (toDecibels(level) - METER_FLOOR_DB) / (METER_TOP_DB - METER_FLOOR_DB)));
}

export function formatPan(pan: number): string {
  const amount = Math.round(Math.abs(pan) * 100);
  if (amount === 0) return 'Centre';
  return `${amount}% ${pan < 0 ? 'left' : 'right'}`;
}
