/**
 * Guardian Choreography & Progressive Sequence Catalog
 * ----------------------------------------------------
 * Defines rhythmic, hypnotic Tai Chi, liquid dancing, NYC urban street dance,
 * Apex elemental overdrive, and synchronized unison ("BAD TIMES") sequences
 * for Lord Anubis (left) and Queen Bastet (right).
 *
 * Every sequence incorporates each guardian's elemental fire, electricity, and
 * luminous energy directly inside the character's movement — keeping the view
 * of the characters completely unobstructed by legacy static fireball overlays.
 */

export const GUARDIAN_SEQUENCES = {
  anubis: {
    martial_flow: {
      id: 'martial_flow',
      label: 'SPIRIT FLAME FLOW',
      minStage: 1,
      webm: '/assets/videos/anubis_martial_flow.webm',
      mp4: '/assets/videos/anubis_martial_flow.mp4',
      tempoBase: 0.94,
    },
    taichi_liquid: {
      id: 'taichi_liquid',
      label: 'TAI CHI LIQUID WAVE',
      minStage: 2,
      webm: '/assets/videos/anubis_taichi_liquid.webm',
      mp4: '/assets/videos/anubis_taichi_liquid.mp4',
      tempoBase: 0.98,
    },
    street_flow: {
      id: 'street_flow',
      label: 'URBAN GLIDE & FREEZE',
      minStage: 3,
      webm: '/assets/videos/anubis_street_flow.webm',
      mp4: '/assets/videos/anubis_street_flow.mp4',
      tempoBase: 1.0,
    },
    apex_overdrive: {
      id: 'apex_overdrive',
      label: 'APEX PLASMA LIQUID',
      minStage: 4,
      webm: '/assets/videos/anubis_apex_overdrive.webm',
      mp4: '/assets/videos/anubis_apex_overdrive.mp4',
      tempoBase: 1.04,
    },
    unison_badtimes: {
      id: 'unison_badtimes',
      label: 'UNISON JACKPOT GROOVE',
      minStage: 1,
      isUnison: true,
      webm: '/assets/videos/anubis_unison_badtimes.webm',
      mp4: '/assets/videos/anubis_unison_badtimes.mp4',
      tempoBase: 1.0,
    },
  },
  bastet: {
    dance_flow: {
      id: 'dance_flow',
      label: 'LOTUS DANCE FLOW',
      minStage: 1,
      webm: '/assets/videos/bastet_dance_flow.webm',
      mp4: '/assets/videos/bastet_dance_flow.mp4',
      tempoBase: 0.94,
    },
    taichi_liquid: {
      id: 'taichi_liquid',
      label: 'SOLAR TAI CHI LIQUID',
      minStage: 2,
      webm: '/assets/videos/bastet_taichi_liquid.webm',
      mp4: '/assets/videos/bastet_taichi_liquid.mp4',
      tempoBase: 0.98,
    },
    street_flow: {
      id: 'street_flow',
      label: 'URBAN GLIDE & FREEZE',
      minStage: 3,
      webm: '/assets/videos/bastet_street_flow.webm',
      mp4: '/assets/videos/bastet_street_flow.mp4',
      tempoBase: 1.0,
    },
    apex_overdrive: {
      id: 'apex_overdrive',
      label: 'APEX SOLAR LIQUID',
      minStage: 4,
      webm: '/assets/videos/bastet_apex_overdrive.webm',
      mp4: '/assets/videos/bastet_apex_overdrive.mp4',
      tempoBase: 1.04,
    },
    unison_badtimes: {
      id: 'unison_badtimes',
      label: 'UNISON JACKPOT GROOVE',
      minStage: 1,
      isUnison: true,
      webm: '/assets/videos/bastet_unison_badtimes.webm',
      mp4: '/assets/videos/bastet_unison_badtimes.mp4',
      tempoBase: 1.0,
    },
  },
};

/**
 * Progressive playlists by guardian power-up stage (1..4).
 * Index 0 is always the signature sequence debuted immediately on power-up!
 */
export const STAGE_PLAYLISTS = {
  anubis: {
    1: ['martial_flow'],
    2: ['taichi_liquid', 'martial_flow'],
    3: ['street_flow', 'taichi_liquid', 'martial_flow'],
    4: ['apex_overdrive', 'street_flow', 'taichi_liquid', 'martial_flow'],
  },
  bastet: {
    1: ['dance_flow'],
    2: ['taichi_liquid', 'dance_flow'],
    3: ['street_flow', 'taichi_liquid', 'dance_flow'],
    4: ['apex_overdrive', 'street_flow', 'taichi_liquid', 'dance_flow'],
  },
};

/**
 * Synchronized unison dance modes played in exact lockstep by both guardians.
 */
export const UNISON_DANCE_MODES = {
  badtimes: {
    id: 'badtimes',
    label: 'UNISON JACKPOT GROOVE',
    anubisSequence: 'unison_badtimes',
    bastetSequence: 'unison_badtimes',
    defaultDurationMs: 16500,
    playbackRate: 1.0,
  },
  street: {
    id: 'street',
    label: 'UNISON STREET FLOW',
    anubisSequence: 'street_flow',
    bastetSequence: 'street_flow',
    defaultDurationMs: 12000,
    playbackRate: 1.0,
  },
  taichi: {
    id: 'taichi',
    label: 'UNISON TAI CHI LIQUID',
    anubisSequence: 'taichi_liquid',
    bastetSequence: 'taichi_liquid',
    defaultDurationMs: 12000,
    playbackRate: 0.98,
  },
};

export function getStagePlaylist(guardian = 'anubis', stage = 1) {
  const key = guardian === 'bastet' ? 'bastet' : 'anubis';
  const clamped = Math.max(1, Math.min(4, Number(stage) || 1));
  const ids = STAGE_PLAYLISTS[key][clamped] || STAGE_PLAYLISTS[key][1];
  const catalog = GUARDIAN_SEQUENCES[key];
  return ids.map((id) => catalog[id]).filter(Boolean);
}

export function getSequenceById(guardian = 'anubis', sequenceId) {
  const key = guardian === 'bastet' ? 'bastet' : 'anubis';
  const catalog = GUARDIAN_SEQUENCES[key];
  if (sequenceId && catalog[sequenceId]) return catalog[sequenceId];
  return getStagePlaylist(key, 1)[0];
}

export function getUnisonSequence(guardian = 'anubis', unisonMode = 'badtimes') {
  const key = guardian === 'bastet' ? 'bastet' : 'anubis';
  const cfg = UNISON_DANCE_MODES[unisonMode] || UNISON_DANCE_MODES.badtimes;
  const seqId = key === 'bastet' ? cfg.bastetSequence : cfg.anubisSequence;
  return {
    sequence: getSequenceById(key, seqId),
    playbackRate: cfg.playbackRate,
    label: cfg.label,
  };
}
