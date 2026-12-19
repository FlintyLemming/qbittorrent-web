/**
 * Deterministic randomness for the simulation: the same torrent always gets the same peers, speeds and piece order,
 * so a page reload (or a test) sees a world that evolved, not one that was re-rolled.
 */
import { createHash } from 'node:crypto'

/** 32-bit FNV-1a of a string: a stable seed for anything keyed by name or hash. */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** A small seeded PRNG (mulberry32) returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type Rng = () => number

export const randInt = (rnd: Rng, min: number, max: number): number => min + Math.floor(rnd() * (max - min + 1))

export function pick<T>(rnd: Rng, items: readonly T[]): T {
  const v = items[Math.floor(rnd() * items.length)]
  if (v === undefined) throw new Error('pick from an empty list')
  return v
}

export const frac = (x: number): number => x - Math.floor(x)

/**
 * A smooth value in [0, 1] that drifts with time `t` (seconds): three sine waves with periods and phases taken from
 * `seed`. Speeds follow it, so they rise and fall like real transfers instead of jumping at every poll.
 */
export function wave(t: number, seed: number): number {
  const r = mulberry32(seed)
  const p1 = 40 + r() * 80
  const p2 = 9 + r() * 12
  const p3 = 2.5 + r() * 3
  const v =
    0.5 +
    0.28 * Math.sin((2 * Math.PI * t) / p1 + r() * 6.283) +
    0.14 * Math.sin((2 * Math.PI * t) / p2 + r() * 6.283) +
    0.08 * Math.sin((2 * Math.PI * t) / p3 + r() * 6.283)
  return Math.min(1, Math.max(0, v))
}

export const sha1hex = (data: string | Uint8Array): string => createHash('sha1').update(data).digest('hex')
export const sha256hex = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex')

/** Pseudo-random bytes from a seed (fake piece hashes): fast, and the same on every start. */
export function seededBytes(seed: string, length: number): Uint8Array {
  const out = new Uint8Array(length)
  let x = fnv1a(seed) || 1
  for (let i = 0; i < length; i++) {
    // xorshift32
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    out[i] = x & 0xff
  }
  return out
}

/** A UUID-looking id in qBittorrent's brace style ("{1b4e28ba-…}"), stable for the same input. */
export function braceUuid(seed: string): string {
  const h = sha1hex(seed)
  return `{${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}}`
}
