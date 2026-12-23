#!/usr/bin/env python3
"""
Warm Luxury Casino Audio Synthesis & Mastering Pipeline (Zero-Twang Edition)
Generates smooth, velvety, copyright-free audio assets for Egypt Slots:
Pharaoh's Chakra Dynasty — inspired by modern penthouse Vegas cabinets:
  - Warm Rhodes electric piano & velvet string pads (zero Karplus-Strong twang)
  - Pure felt-mallet marimba & concert celesta (strictly harmonic overtones)
  - Soft cushioned mechanical tactile taps (zero pitch-drop boing or harsh buzz)
  - Warm French-horn / cinematic chord swells (zero nasal sawtooth brass)
  - Mastered with ffmpeg warm low-pass EQ & soft peak limiting.
"""

import math
import os
import random
import struct
import subprocess
import wave

SAMPLE_RATE = 44100
ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUDIO_DIR = os.path.join(ROOT_DIR, 'public', 'assets', 'audio')
SFX_DIR = os.path.join(AUDIO_DIR, 'sfx')
MUSIC_DIR = os.path.join(AUDIO_DIR, 'music')
AMBIENCE_DIR = os.path.join(AUDIO_DIR, 'ambience')
TMP_DIR = os.path.join(ROOT_DIR, '.work', 'audio_build_tmp')

os.makedirs(SFX_DIR, exist_ok=True)
os.makedirs(MUSIC_DIR, exist_ok=True)
os.makedirs(AMBIENCE_DIR, exist_ok=True)
os.makedirs(TMP_DIR, exist_ok=True)

# Warm C-Major / Pentatonic / Lush Maj9 Luxury Palette (Hz)
NOTES = {
    'C2': 65.41, 'D2': 73.42, 'E2': 82.41, 'F2': 87.31, 'G2': 98.00, 'A2': 110.00, 'Bb2': 116.54, 'B2': 123.47,
    'C3': 130.81, 'D3': 146.83, 'Eb3': 155.56, 'E3': 164.81, 'F3': 174.61, 'G3': 196.00, 'A3': 220.00, 'Bb3': 233.08, 'B3': 246.94,
    'C4': 261.63, 'D4': 293.66, 'E4': 329.63, 'F4': 349.23, 'G4': 392.00, 'A4': 440.00, 'Bb4': 466.16, 'B4': 493.88,
    'C5': 523.25, 'S528': 528.00, 'D5': 587.33, 'E5': 659.25, 'F5': 698.46, 'G5': 783.99, 'A5': 880.00, 'B5': 987.77,
    'C6': 1046.50, 'D6': 1174.66, 'E6': 1318.51, 'G6': 1567.98,
}


def make_stereo(duration_sec):
    n = max(1, int(round(duration_sec * SAMPLE_RATE)))
    return [0.0] * n, [0.0] * n


def soft_clip(x, drive=1.0):
    v = x * drive
    if v > 3.0:
        return 1.0
    if v < -3.0:
        return -1.0
    return math.tanh(v)


def add_stereo_sample(left, right, idx, val, pan=0.0):
    if 0 <= idx < len(left):
        p = max(-1.0, min(1.0, pan))
        angle = (p + 1.0) * math.pi * 0.25
        left[idx] += val * math.cos(angle)
        right[idx] += val * math.sin(angle)


def mix_velvet_marimba(left, right, start_s, dur_s, freq, amp=0.35, pan=0.0, warmth=1.0):
    """Pure felt-mallet concert marimba / soft Rhodes key — zero string twang, zero buzz."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    if n <= 0 or freq < 30:
        return
    two_pi = 2.0 * math.pi
    atk = max(1, int(min(0.010, dur_s * 0.14) * SAMPLE_RATE))
    # Strictly pure harmonic ratios (fundamental + soft octave + whisper 3rd)
    p2 = 0.20 / max(0.6, warmth)
    p3 = 0.05 / max(0.6, warmth)
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        t = i / SAMPLE_RATE
        env_atk = 0.5 - 0.5 * math.cos(math.pi * min(1.0, i / atk))
        e1 = math.exp(-t * (4.6 / max(0.10, dur_s)))
        e2 = math.exp(-t * (11.0 / max(0.10, dur_s)))
        e3 = math.exp(-t * (18.0 / max(0.10, dur_s)))
        val = (
            math.sin(two_pi * freq * t) * e1
            + p2 * math.sin(two_pi * freq * 2.0 * t) * e2
            + p3 * math.sin(two_pi * freq * 3.0 * t) * e3
        )
        add_stereo_sample(left, right, idx, val * amp * env_atk, pan)


def mix_celesta(left, right, start_s, dur_s, freq, amp=0.30, pan=0.0, brightness=0.8):
    """Silky concert celesta / glass vibraphone — pure harmonic partials, zero metallic twang."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    if n <= 0:
        return
    two_pi = 2.0 * math.pi
    atk = max(1, int(min(0.012, dur_s * 0.12) * SAMPLE_RATE))
    # Pure harmonic overtones only (1x, 2x, 3x) — zero inharmonic rattle
    partials = [
        (1.0, 1.00, 1.0),
        (2.0, 0.24 * brightness, 1.8),
        (3.0, 0.06 * brightness, 3.0),
    ]
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        t = i / SAMPLE_RATE
        env_atk = 0.5 - 0.5 * math.cos(math.pi * min(1.0, i / atk))
        val = 0.0
        for ratio, weight, dec_mul in partials:
            f = freq * ratio
            if f > 5200:
                continue
            env = math.exp(-t * (3.8 * dec_mul) / max(0.12, dur_s))
            val += weight * env * math.sin(two_pi * f * t)
        add_stereo_sample(left, right, idx, val * amp * env_atk, pan)


def mix_warm_pad_chord(left, right, start_s, dur_s, freqs, amp=0.22, pan=0.0, lfo_hz=0.20):
    """Lush velvet Rhodes / warm silk string pad chord."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    if n <= 0:
        return
    atk = max(1, int(min(0.45, dur_s * 0.28) * SAMPLE_RATE))
    rel = max(1, int(min(0.55, dur_s * 0.30) * SAMPLE_RATE))
    two_pi = 2.0 * math.pi
    per_voice = amp / max(1.0, math.sqrt(len(freqs)))
    for v_idx, f in enumerate(freqs):
        v_pan = max(-0.6, min(0.6, pan + (v_idx - (len(freqs) - 1) * 0.5) * 0.16))
        det = 1.0 + (0.0012 if v_idx % 2 == 0 else -0.0012)
        for i in range(n):
            idx = s0 + i
            if idx >= len(left):
                break
            t = i / SAMPLE_RATE
            env = 1.0
            if i < atk:
                env = 0.5 - 0.5 * math.cos(math.pi * i / atk)
            elif i > n - rel:
                env = 0.5 - 0.5 * math.cos(math.pi * (n - i) / rel)
            trem = 0.90 + 0.10 * math.sin(two_pi * lfo_hz * t + v_idx)
            s = (
                0.76 * math.sin(two_pi * f * t)
                + 0.18 * math.sin(two_pi * f * det * t + 0.4)
                + 0.06 * math.sin(two_pi * f * 2.0 * t) * math.exp(-t * 1.1)
            )
            add_stereo_sample(left, right, idx, s * per_voice * env * trem, v_pan)


def mix_velvet_thump(left, right, start_s, dur_s=0.14, f_start=92.0, f_end=44.0, amp=0.45, pan=0.0):
    """Warm cushioned sub-bass felt thump (zero click, zero pitch-drop boing)."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    phase = 0.0
    two_pi = 2.0 * math.pi
    atk = max(1, int(0.007 * SAMPLE_RATE))
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        u = i / max(1, n - 1)
        freq = f_end + (f_start - f_end) * math.exp(-u * 5.0)
        phase += two_pi * freq / SAMPLE_RATE
        env = (0.5 - 0.5 * math.cos(math.pi * min(1.0, i / atk))) * math.exp(-u * 5.2)
        body = math.sin(phase)
        add_stereo_sample(left, right, idx, body * amp * env, pan)


def mix_soft_tap(left, right, start_s, dur_s=0.038, freq=280.0, amp=0.32, pan=0.0):
    """Refined damped felt-on-marble mechanical tap — stationary pitch, zero twang."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    two_pi = 2.0 * math.pi
    atk = max(1, int(0.003 * SAMPLE_RATE))
    rng = random.Random(int(freq * 73) ^ s0)
    lp = 0.0
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        t = i / SAMPLE_RATE
        env = min(1.0, i / atk) * math.exp(-t * (6.2 / max(0.025, dur_s)))
        tone = 0.78 * math.sin(two_pi * freq * t) + 0.14 * math.sin(two_pi * freq * 2.0 * t) * math.exp(-t * 140.0)
        noise = rng.random() * 2.0 - 1.0
        lp = lp * 0.86 + noise * 0.14
        trans = lp * math.exp(-t * 240.0) * 0.15
        add_stereo_sample(left, right, idx, (tone + trans) * amp * env, pan)


def mix_gold_chip_chime(left, right, start_s, dur_s=0.18, freq=1046.5, amp=0.22, pan=0.0):
    """Warm, clean crystalline coin/chip sparkle — strictly harmonic, never shrill or clangy."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    two_pi = 2.0 * math.pi
    atk = max(1, int(0.004 * SAMPLE_RATE))
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        t = i / SAMPLE_RATE
        e_atk = min(1.0, i / atk)
        val = (
            0.74 * math.exp(-t * 15.0) * math.sin(two_pi * freq * t)
            + 0.20 * math.exp(-t * 24.0) * math.sin(two_pi * freq * 2.0 * t)
            + 0.06 * math.exp(-t * 36.0) * math.sin(two_pi * freq * 3.0 * t)
        )
        add_stereo_sample(left, right, idx, val * amp * e_atk, pan)


def mix_velvet_shaker(left, right, start_s, dur_s=0.045, amp=0.09, pan=0.0, seed=1):
    """Whisper-soft brushed velvet percussion pulse."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    rng = random.Random(seed ^ s0)
    lp1 = 0.0
    lp2 = 0.0
    atk = max(1, int(0.008 * SAMPLE_RATE))
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        u = i / max(1, n - 1)
        x = rng.random() * 2.0 - 1.0
        lp1 = lp1 * 0.72 + x * 0.28
        lp2 = lp2 * 0.92 + lp1 * 0.08
        bp = lp1 - lp2
        env = min(1.0, i / atk) * math.exp(-u * 5.6)
        add_stereo_sample(left, right, idx, bp * amp * env, pan)


def mix_warm_horn_swell(left, right, start_s, dur_s, freq, amp=0.22, pan=0.0):
    """Warm orchestral French-horn / mellow pad swell — zero nasal sawtooth buzz."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    two_pi = 2.0 * math.pi
    atk = max(1, int(min(0.14, dur_s * 0.30) * SAMPLE_RATE))
    rel = max(1, int(min(0.22, dur_s * 0.36) * SAMPLE_RATE))
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        t = i / SAMPLE_RATE
        env = 1.0
        if i < atk:
            env = 0.5 - 0.5 * math.cos(math.pi * i / atk)
        elif i > n - rel:
            env = 0.5 - 0.5 * math.cos(math.pi * (n - i) / rel)
        bloom = 0.45 + 0.55 * min(1.0, t / max(0.10, dur_s * 0.4))
        val = (
            0.72 * math.sin(two_pi * freq * t)
            + 0.22 * bloom * math.sin(two_pi * freq * 2.0 * t)
            + 0.06 * bloom * math.sin(two_pi * freq * 3.0 * t)
        )
        add_stereo_sample(left, right, idx, val * amp * env, pan)


def mix_silk_air_sweep(left, right, start_s, dur_s, f_start=180.0, f_end=640.0, amp=0.14, pan_start=-0.3, pan_end=0.3):
    """Soft, warm velvet air whoosh — zero whistling or harsh high frequencies."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    rng = random.Random(s0 + int(f_start))
    lp = 0.0
    lp2 = 0.0
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        u = i / max(1, n - 1)
        env = math.sin(math.pi * u) ** 1.6
        cutoff = f_start + (f_end - f_start) * u
        alpha = min(0.22, max(0.015, cutoff / 7000.0))
        noise = rng.random() * 2.0 - 1.0
        lp = lp + alpha * (noise - lp)
        lp2 = lp2 + alpha * (lp - lp2)
        pan = pan_start + (pan_end - pan_start) * u
        add_stereo_sample(left, right, idx, lp2 * amp * env * 2.2, pan)


def apply_stereo_reverb(left, right, wet=0.22, decay=0.45):
    """Warm, dark studio hall reverb (damped high frequencies so tails stay silky)."""
    n = len(left)
    out_l = list(left)
    out_r = list(right)
    taps_l = [(1117, 0.42), (1693, 0.34), (2411, 0.26), (3329, 0.19), (4481, 0.13)]
    taps_r = [(1231, 0.42), (1823, 0.34), (2579, 0.26), (3517, 0.19), (4679, 0.13)]
    for delay, gain in taps_l:
        g = gain * wet * decay * 1.65
        prev = 0.0
        for i in range(delay, n):
            prev = prev * 0.62 + left[i - delay] * 0.38
            out_l[i] += prev * g
            out_r[i] += prev * g * 0.38
    for delay, gain in taps_r:
        g = gain * wet * decay * 1.65
        prev = 0.0
        for i in range(delay, n):
            prev = prev * 0.62 + right[i - delay] * 0.38
            out_r[i] += prev * g
            out_l[i] += prev * g * 0.38
    return out_l, out_r


def make_seamless_loop(left, right, xfade_sec=0.6):
    """Equal-power cosine crossfade from tail into head for click-free looping."""
    xf = min(int(xfade_sec * SAMPLE_RATE), len(left) // 4)
    if xf <= 10:
        return left, right
    out_len = len(left) - xf
    out_l = left[:out_len]
    out_r = right[:out_len]
    for i in range(xf):
        u = i / xf
        w_head = math.sin(u * math.pi * 0.5)
        w_tail = math.cos(u * math.pi * 0.5)
        out_l[i] = out_l[i] * w_head + left[out_len + i] * w_tail
        out_r[i] = out_r[i] * w_head + right[out_len + i] * w_tail
    return out_l, out_r


def write_and_master(left, right, out_mp3, target_peak_db=-2.0, bitrate='128k', lowpass_hz=4800):
    """Writes 16-bit PCM WAV and masters to MP3 via ffmpeg with warm low-pass & soft limiter."""
    peak = max(1e-6, max(max(abs(x) for x in left), max(abs(x) for x in right)))
    target_lin = 10.0 ** (target_peak_db / 20.0)
    scale = min(1.8, target_lin / peak)

    base = os.path.basename(out_mp3).replace('.mp3', '')
    tmp_wav = os.path.join(TMP_DIR, f'{base}.wav')

    n = len(left)
    pcm = bytearray(n * 4)
    pack = struct.pack_into
    for i in range(n):
        sl = max(-0.98, min(0.98, soft_clip(left[i] * scale, 1.0)))
        sr = max(-0.98, min(0.98, soft_clip(right[i] * scale, 1.0)))
        pack('<hh', pcm, i * 4, int(sl * 32767), int(sr * 32767))

    with wave.open(tmp_wav, 'wb') as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm)

    # Warm mastering filter: clean sub-30Hz cut, silky high-frequency warmth, gentle peak limiter
    af = f'highpass=f=30,lowpass=f={lowpass_hz},alimiter=limit=0.90:attack=4:release=50'
    cmd = [
        'ffmpeg', '-y', '-loglevel', 'error',
        '-i', tmp_wav,
        '-af', af,
        '-c:a', 'libmp3lame', '-b:a', bitrate, '-ar', str(SAMPLE_RATE), '-ac', '2',
        out_mp3,
    ]
    subprocess.run(cmd, check=True)
    os.remove(tmp_wav)
    size_kb = os.path.getsize(out_mp3) / 1024.0
    print(f'  [OK] {os.path.relpath(out_mp3, ROOT_DIR)} ({size_kb:.1f} KB)')


# ============================================================================
# 1. INTERACTION & SPIN MECHANICS SOUNDS (SMOOTH VELVET, ZERO TWANG)
# ============================================================================
def build_ui_and_spin_sfx():
    print('\n--- Generating Warm Velvet UI & Spin Mechanics SFX ---')

    # 5 Soft Tactile Button Click Variations (warm felt-on-slate taps)
    ui_specs = [
        (290.0, 0.036),
        (312.0, 0.034),
        (272.0, 0.038),
        (328.0, 0.033),
        (300.0, 0.036),
    ]
    for i, (f, d) in enumerate(ui_specs, 1):
        l, r = make_stereo(d + 0.025)
        mix_soft_tap(l, r, 0.0, d, f, amp=0.45)
        write_and_master(l, r, os.path.join(SFX_DIR, f'ui_click_0{i}.mp3'), target_peak_db=-5.0, bitrate='96k', lowpass_hz=2200)

    # 3 Weighted Luxury Spin Button Presses (soft sub cushion + subtle velvet tap)
    spin_click_specs = [(240.0, 78.0), (255.0, 82.0), (228.0, 74.0)]
    for i, (click_f, sub_f) in enumerate(spin_click_specs, 1):
        l, r = make_stereo(0.11)
        mix_velvet_thump(l, r, 0.0, 0.085, f_start=sub_f, f_end=44.0, amp=0.48)
        mix_soft_tap(l, r, 0.002, 0.038, click_f, amp=0.26)
        write_and_master(l, r, os.path.join(SFX_DIR, f'spin_click_0{i}.mp3'), target_peak_db=-4.5, bitrate='96k', lowpass_hz=2000)

    # Bet Increase (2 warm rising marimba double-notes) & Bet Decrease (2 warm falling)
    for i, pair in enumerate([(NOTES['C5'], NOTES['E5']), (NOTES['E5'], NOTES['G5'])], 1):
        l, r = make_stereo(0.20)
        mix_velvet_marimba(l, r, 0.0, 0.11, pair[0], amp=0.28, pan=-0.08, warmth=1.2)
        mix_velvet_marimba(l, r, 0.05, 0.13, pair[1], amp=0.32, pan=0.08, warmth=1.1)
        l, r = apply_stereo_reverb(l, r, wet=0.12, decay=0.32)
        write_and_master(l, r, os.path.join(SFX_DIR, f'bet_up_0{i}.mp3'), target_peak_db=-4.0, bitrate='96k', lowpass_hz=3200)

    for i, pair in enumerate([(NOTES['G4'], NOTES['E4']), (NOTES['E4'], NOTES['C4'])], 1):
        l, r = make_stereo(0.20)
        mix_velvet_marimba(l, r, 0.0, 0.11, pair[0], amp=0.26, pan=0.08, warmth=1.3)
        mix_velvet_marimba(l, r, 0.05, 0.13, pair[1], amp=0.26, pan=-0.08, warmth=1.3)
        l, r = apply_stereo_reverb(l, r, wet=0.10, decay=0.30)
        write_and_master(l, r, os.path.join(SFX_DIR, f'bet_down_0{i}.mp3'), target_peak_db=-4.5, bitrate='96k', lowpass_hz=2800)

    # Menu Navigation (2 soft silky air + warm marimba notes) & Settings Toggle (2 clean toggles)
    for i, note in enumerate([NOTES['E4'], NOTES['G4']], 1):
        l, r = make_stereo(0.16)
        mix_silk_air_sweep(l, r, 0.0, 0.11, f_start=160.0, f_end=480.0, amp=0.14)
        mix_velvet_marimba(l, r, 0.015, 0.12, note, amp=0.22, warmth=1.3)
        write_and_master(l, r, os.path.join(SFX_DIR, f'menu_nav_0{i}.mp3'), target_peak_db=-5.0, bitrate='96k', lowpass_hz=2600)

    for i, freq in enumerate([340.0, 270.0], 1):
        l, r = make_stereo(0.09)
        mix_soft_tap(l, r, 0.0, 0.030, freq, amp=0.36)
        mix_soft_tap(l, r, 0.025, 0.032, freq * (1.15 if i == 1 else 0.88), amp=0.24)
        write_and_master(l, r, os.path.join(SFX_DIR, f'settings_toggle_0{i}.mp3'), target_peak_db=-5.0, bitrate='96k', lowpass_hz=2200)

    # Spin Initiation (3 whisper-soft velvet sub-thump + warm silk breath — ZERO twang!)
    for i, root in enumerate([NOTES['C4'], NOTES['D4'], NOTES['E4']], 1):
        l, r = make_stereo(0.24)
        mix_velvet_thump(l, r, 0.0, 0.11, f_start=76.0 + i * 3, f_end=42.0, amp=0.45)
        mix_silk_air_sweep(l, r, 0.01, 0.19, f_start=140.0, f_end=420.0, amp=0.12)
        mix_velvet_marimba(l, r, 0.015, 0.17, root, amp=0.14, pan=-0.10, warmth=1.5)
        l, r = apply_stereo_reverb(l, r, wet=0.12, decay=0.32)
        write_and_master(l, r, os.path.join(SFX_DIR, f'spin_init_0{i}.mp3'), target_peak_db=-4.5, bitrate='112k', lowpass_hz=2200)

    # Reel Acceleration (2 whisper-soft silky low-passed air swells)
    for i, f_hi in enumerate([340.0, 390.0], 1):
        l, r = make_stereo(0.28)
        mix_silk_air_sweep(l, r, 0.0, 0.25, f_start=110.0, f_end=f_hi, amp=0.16, pan_start=-0.35, pan_end=0.35)
        write_and_master(l, r, os.path.join(SFX_DIR, f'reel_accel_0{i}.mp3'), target_peak_db=-7.0, bitrate='96k', lowpass_hz=1800)

    # Continuous Reel Spinning Seamless Loop (ultra-silky low-passed warm velvet hum — zero annoying ticks!)
    loop_raw_dur = 2.4
    l, r = make_stereo(loop_raw_dur)
    two_pi = 2.0 * math.pi
    rng = random.Random(2026)
    lp_l = 0.0
    lp_r = 0.0
    for i in range(len(l)):
        t = i / SAMPLE_RATE
        hum = (
            0.14 * math.sin(two_pi * 65.41 * t)
            + 0.06 * math.sin(two_pi * 130.81 * t + 0.5)
        )
        mod = 0.80 + 0.20 * math.sin(two_pi * (12.0 / loop_raw_dur) * t)
        nl = rng.random() * 2.0 - 1.0
        nr = rng.random() * 2.0 - 1.0
        lp_l = lp_l * 0.965 + nl * 0.035
        lp_r = lp_r * 0.965 + nr * 0.035
        l[i] = (hum + lp_l * 0.24) * mod
        r[i] = (hum + lp_r * 0.24) * mod
    l, r = make_seamless_loop(l, r, xfade_sec=0.45)
    write_and_master(l, r, os.path.join(SFX_DIR, 'reel_spin_loop.mp3'), target_peak_db=-10.0, bitrate='96k', lowpass_hz=900)

    # 5 Individual Reel Stops (warm, cushioned velvet cabinet locks ascending softly in C3 pentatonic)
    reel_notes = [NOTES['C3'], NOTES['D3'], NOTES['E3'], NOTES['G3'], NOTES['A3']]
    for i, f_bass in enumerate(reel_notes, 1):
        l, r = make_stereo(0.15)
        mix_velvet_thump(l, r, 0.0, 0.11, f_start=max(72.0, f_bass * 0.65), f_end=44.0, amp=0.52)
        mix_velvet_marimba(l, r, 0.004, 0.11, f_bass, amp=0.22, warmth=1.6)
        write_and_master(l, r, os.path.join(SFX_DIR, f'reel_stop_0{i}.mp3'), target_peak_db=-3.5, bitrate='96k', lowpass_hz=1500)

    # 3 Special Symbol Landing Accents (warm velvet sub + pure stationary celesta bell — zero screech/twang!)
    special_notes = [
        (NOTES['C5'], NOTES['G5']),
        (NOTES['E5'], NOTES['G5']),
        (NOTES['G5'], NOTES['C6']),
    ]
    for i, (n1, n2) in enumerate(special_notes, 1):
        l, r = make_stereo(0.50)
        mix_velvet_thump(l, r, 0.0, 0.15, f_start=96.0 + i * 8, f_end=40.0, amp=0.48)
        mix_celesta(l, r, 0.008, 0.42, n1, amp=0.34, pan=-0.10, brightness=0.75)
        mix_celesta(l, r, 0.032, 0.44, n2, amp=0.28, pan=0.10, brightness=0.70)
        l, r = apply_stereo_reverb(l, r, wet=0.22, decay=0.45)
        write_and_master(l, r, os.path.join(SFX_DIR, f'symbol_land_special_0{i}.mp3'), target_peak_db=-2.5, bitrate='128k', lowpass_hz=4200)

    # Neutral Outcomes (soft, grounded, non-celebratory)
    l, r = make_stereo(0.18)
    mix_velvet_thump(l, r, 0.0, 0.10, f_start=74.0, f_end=48.0, amp=0.22)
    write_and_master(l, r, os.path.join(SFX_DIR, 'outcome_loss_neutral.mp3'), target_peak_db=-10.0, bitrate='96k', lowpass_hz=1200)

    l, r = make_stereo(0.32)
    mix_velvet_marimba(l, r, 0.0, 0.22, NOTES['G4'], amp=0.24, pan=-0.06, warmth=1.3)
    mix_velvet_marimba(l, r, 0.09, 0.22, NOTES['G4'], amp=0.20, pan=0.06, warmth=1.3)
    l, r = apply_stereo_reverb(l, r, wet=0.12, decay=0.32)
    write_and_master(l, r, os.path.join(SFX_DIR, 'outcome_breakeven.mp3'), target_peak_db=-6.0, bitrate='96k', lowpass_hz=2400)

    # Anti-LDW partial return (soft two-note warm marimba settle — zero twang, zero fake win hype)
    l, r = make_stereo(0.30)
    mix_velvet_marimba(l, r, 0.0, 0.18, NOTES['G4'], amp=0.22, pan=-0.08, warmth=1.4)
    mix_velvet_marimba(l, r, 0.08, 0.20, NOTES['E4'], amp=0.18, pan=0.08, warmth=1.4)
    write_and_master(l, r, os.path.join(SFX_DIR, 'outcome_partial_return.mp3'), target_peak_db=-7.0, bitrate='96k', lowpass_hz=2200)


# ============================================================================
# 2. REWARD, WIN TIER & CELEBRATION SOUNDS (LUSH RHODES & CELESTA)
# ============================================================================
def build_reward_sfx():
    print('\n--- Generating Lush Luxury Reward & Celebration SFX ---')

    # Small Net Win (3 warm Rhodes + celesta C-Major motifs)
    small_motifs = [
        [NOTES['C5'], NOTES['E5'], NOTES['G5']],
        [NOTES['D5'], NOTES['G5'], NOTES['C6']],
        [NOTES['E5'], NOTES['G5'], NOTES['C6']],
    ]
    for i, notes in enumerate(small_motifs, 1):
        l, r = make_stereo(0.88)
        mix_warm_pad_chord(l, r, 0.0, 0.68, [NOTES['C4'], NOTES['G4']], amp=0.18)
        for k, f in enumerate(notes):
            t0 = k * 0.082
            pan = (k - 1) * 0.18
            mix_velvet_marimba(l, r, t0, 0.42, f, amp=0.30, pan=pan, warmth=1.1)
            mix_celesta(l, r, t0 + 0.008, 0.45, f, amp=0.24, pan=-pan * 0.5, brightness=0.75)
        l, r = apply_stereo_reverb(l, r, wet=0.22, decay=0.44)
        write_and_master(l, r, os.path.join(SFX_DIR, f'win_small_0{i}.mp3'), target_peak_db=-2.5, bitrate='128k', lowpass_hz=4800)

    # Medium Net Win (3 rich warm ascending Rhodes/celesta cascades)
    med_motifs = [
        [NOTES['C4'], NOTES['E4'], NOTES['G4'], NOTES['C5'], NOTES['E5'], NOTES['G5']],
        [NOTES['C4'], NOTES['G4'], NOTES['B4'], NOTES['C5'], NOTES['D5'], NOTES['G5']],
        [NOTES['E4'], NOTES['G4'], NOTES['C5'], NOTES['D5'], NOTES['E5'], NOTES['C6']],
    ]
    for i, notes in enumerate(med_motifs, 1):
        l, r = make_stereo(1.55)
        mix_velvet_thump(l, r, 0.0, 0.20, f_start=88.0, f_end=46.0, amp=0.35)
        mix_warm_pad_chord(l, r, 0.02, 1.30, [NOTES['C3'], NOTES['G3'], NOTES['E4'], NOTES['B4']], amp=0.24)
        for k, f in enumerate(notes):
            t0 = 0.02 + k * 0.078
            pan = -0.30 + (k / max(1, len(notes) - 1)) * 0.60
            mix_velvet_marimba(l, r, t0, 0.50, f, amp=0.30, pan=pan, warmth=1.05)
            mix_celesta(l, r, t0 + 0.01, 0.58, f, amp=0.26, pan=pan * 0.5, brightness=0.82)
        for c in range(3):
            mix_gold_chip_chime(l, r, 0.44 + c * 0.09, 0.22, [NOTES['C6'], NOTES['D6'], NOTES['E6']][c], amp=0.14, pan=-0.25 + c * 0.25)
        l, r = apply_stereo_reverb(l, r, wet=0.26, decay=0.50)
        write_and_master(l, r, os.path.join(SFX_DIR, f'win_medium_0{i}.mp3'), target_peak_db=-2.0, bitrate='128k', lowpass_hz=5200)

    # Large Net Win (2 grand warm orchestral pad + celesta cascade celebrations)
    large_chords = [
        ([NOTES['C4'], NOTES['E4'], NOTES['G4'], NOTES['B4'], NOTES['C5'], NOTES['D5'], NOTES['E5'], NOTES['G5'], NOTES['C6']], [NOTES['C3'], NOTES['G3'], NOTES['E4'], NOTES['B4'], NOTES['D5']]),
        ([NOTES['G4'], NOTES['C5'], NOTES['D5'], NOTES['E5'], NOTES['G5'], NOTES['A5'], NOTES['B5'], NOTES['C6'], NOTES['E6']], [NOTES['C3'], NOTES['E3'], NOTES['G3'], NOTES['C4'], NOTES['G4']]),
    ]
    for i, (arp, chord) in enumerate(large_chords, 1):
        l, r = make_stereo(2.7)
        mix_velvet_thump(l, r, 0.0, 0.26, f_start=98.0, f_end=42.0, amp=0.46)
        mix_velvet_thump(l, r, 0.44, 0.22, f_start=92.0, f_end=44.0, amp=0.36)
        mix_warm_pad_chord(l, r, 0.0, 2.35, chord, amp=0.30)
        mix_warm_horn_swell(l, r, 0.04, 1.0, NOTES['C4'], amp=0.22, pan=-0.24)
        mix_warm_horn_swell(l, r, 0.06, 1.0, NOTES['G4'], amp=0.22, pan=0.24)
        mix_warm_horn_swell(l, r, 0.52, 1.5, NOTES['C5'], amp=0.22, pan=0.0)
        for k, f in enumerate(arp):
            t0 = 0.03 + k * 0.082
            pan = -0.40 + (k / (len(arp) - 1)) * 0.80
            mix_velvet_marimba(l, r, t0, 0.65, f, amp=0.28, pan=pan, warmth=1.0)
            mix_celesta(l, r, t0 + 0.015, 0.78, f, amp=0.28, pan=-pan * 0.5, brightness=0.88)
        for c in range(5):
            mix_gold_chip_chime(l, r, 0.56 + c * 0.12, 0.26, [NOTES['G5'], NOTES['A5'], NOTES['C6'], NOTES['D6'], NOTES['E6']][c], amp=0.16, pan=-0.36 + c * 0.18)
        l, r = apply_stereo_reverb(l, r, wet=0.30, decay=0.55)
        write_and_master(l, r, os.path.join(SFX_DIR, f'win_large_0{i}.mp3'), target_peak_db=-1.6, bitrate='128k', lowpass_hz=5600)

    # Major Jackpot Fanfare (majestic warm cinematic horn + lush Maj9 + celesta fanfare)
    l, r = make_stereo(4.0)
    mix_velvet_thump(l, r, 0.0, 0.30, f_start=106.0, f_end=38.0, amp=0.52)
    mix_velvet_thump(l, r, 0.45, 0.25, f_start=98.0, f_end=40.0, amp=0.42)
    mix_velvet_thump(l, r, 0.90, 0.32, f_start=108.0, f_end=38.0, amp=0.54)
    mix_silk_air_sweep(l, r, 0.0, 0.45, f_start=180.0, f_end=900.0, amp=0.18)
    fanfare = [
        (0.06, 0.36, NOTES['C5']),
        (0.28, 0.24, NOTES['G4']),
        (0.46, 0.42, NOTES['C5']),
        (0.70, 0.42, NOTES['E5']),
        (0.92, 0.65, NOTES['G5']),
        (1.22, 1.95, NOTES['C6']),
    ]
    for t0, dur, f in fanfare:
        mix_warm_horn_swell(l, r, t0, dur, f * 0.5, amp=0.26, pan=-0.22)
        mix_warm_horn_swell(l, r, t0 + 0.01, dur, f, amp=0.24, pan=0.22)
        mix_celesta(l, r, t0, dur + 0.35, f, amp=0.30, brightness=0.90)
    mix_warm_pad_chord(l, r, 0.88, 2.8, [NOTES['C3'], NOTES['G3'], NOTES['C4'], NOTES['E4'], NOTES['G4'], NOTES['B4'], NOTES['D5']], amp=0.34)
    gliss = [NOTES['C4'], NOTES['D4'], NOTES['E4'], NOTES['G4'], NOTES['A4'], NOTES['C5'], NOTES['D5'], NOTES['E5'], NOTES['G5'], NOTES['A5'], NOTES['C6'], NOTES['E6']]
    for k, f in enumerate(gliss):
        mix_celesta(l, r, 1.18 + k * 0.055, 0.85, f, amp=0.24, pan=-0.48 + (k / len(gliss)) * 0.96, brightness=0.85)
    l, r = apply_stereo_reverb(l, r, wet=0.32, decay=0.60)
    write_and_master(l, r, os.path.join(SFX_DIR, 'jackpot_major.mp3'), target_peak_db=-1.4, bitrate='160k', lowpass_hz=6000)

    # Bonus Activation (warm regal portal bloom — lush chords + pure celesta)
    l, r = make_stereo(2.1)
    mix_velvet_thump(l, r, 0.0, 0.30, f_start=98.0, f_end=36.0, amp=0.50)
    mix_silk_air_sweep(l, r, 0.0, 0.65, f_start=150.0, f_end=780.0, amp=0.18, pan_start=-0.45, pan_end=0.45)
    portal_notes = [NOTES['D4'], NOTES['F4'], NOTES['A4'], NOTES['C5'], NOTES['E5'], NOTES['A5']]
    mix_warm_pad_chord(l, r, 0.10, 1.80, [NOTES['D3'], NOTES['A3'], NOTES['F4'], NOTES['C5']], amp=0.28)
    for k, f in enumerate(portal_notes):
        mix_velvet_marimba(l, r, 0.14 + k * 0.088, 0.72, f, amp=0.28, pan=-0.35 + k * 0.14, warmth=1.1)
        mix_celesta(l, r, 0.16 + k * 0.088, 0.82, f, amp=0.24, pan=0.35 - k * 0.14, brightness=0.85)
    l, r = apply_stereo_reverb(l, r, wet=0.30, decay=0.56)
    write_and_master(l, r, os.path.join(SFX_DIR, 'bonus_activate.mp3'), target_peak_db=-1.8, bitrate='128k', lowpass_hz=5200)

    # Free Spins Activation (uplifting solar chord ascent)
    l, r = make_stereo(2.0)
    for k in range(3):
        mix_velvet_thump(l, r, k * 0.16, 0.16, f_start=92.0 + k * 10, f_end=42.0, amp=0.42)
    mix_silk_air_sweep(l, r, 0.05, 0.58, f_start=200.0, f_end=920.0, amp=0.18)
    fs_notes = [NOTES['C4'], NOTES['E4'], NOTES['G4'], NOTES['C5'], NOTES['D5'], NOTES['E5'], NOTES['G5'], NOTES['C6']]
    for k, f in enumerate(fs_notes):
        mix_celesta(l, r, 0.10 + k * 0.072, 0.68, f, amp=0.30, pan=-0.40 + k * 0.11, brightness=0.88)
    mix_warm_horn_swell(l, r, 0.52, 1.25, NOTES['C5'], amp=0.24, pan=-0.18)
    mix_warm_horn_swell(l, r, 0.55, 1.25, NOTES['G5'], amp=0.20, pan=0.18)
    l, r = apply_stereo_reverb(l, r, wet=0.28, decay=0.52)
    write_and_master(l, r, os.path.join(SFX_DIR, 'free_spins_activate.mp3'), target_peak_db=-1.8, bitrate='128k', lowpass_hz=5500)

    # Multiplier Activation (clean ascending celesta shimmer)
    l, r = make_stereo(0.88)
    mix_silk_air_sweep(l, r, 0.0, 0.24, f_start=240.0, f_end=820.0, amp=0.14)
    for k, f in enumerate([NOTES['E5'], NOTES['G5'], NOTES['B5'], NOTES['E6']]):
        mix_celesta(l, r, 0.03 + k * 0.062, 0.42, f, amp=0.30, pan=-0.28 + k * 0.18, brightness=0.90)
    l, r = apply_stereo_reverb(l, r, wet=0.22, decay=0.44)
    write_and_master(l, r, os.path.join(SFX_DIR, 'multiplier_activate.mp3'), target_peak_db=-2.2, bitrate='128k', lowpass_hz=5400)

    # Achievement Unlocked (noble luxury F-Major badge chord)
    l, r = make_stereo(1.40)
    mix_warm_pad_chord(l, r, 0.0, 1.10, [NOTES['F3'], NOTES['C4'], NOTES['A4']], amp=0.22)
    for k, (t0, f) in enumerate([(0.0, NOTES['F4']), (0.11, NOTES['A4']), (0.22, NOTES['C5']), (0.35, NOTES['F5'])]):
        mix_velvet_marimba(l, r, t0, 0.55, f, amp=0.28, pan=-0.22 + k * 0.15, warmth=1.05)
        mix_celesta(l, r, t0 + 0.01, 0.62, f, amp=0.26, pan=0.22 - k * 0.15, brightness=0.82)
    l, r = apply_stereo_reverb(l, r, wet=0.26, decay=0.50)
    write_and_master(l, r, os.path.join(SFX_DIR, 'achievement_unlocked.mp3'), target_peak_db=-2.0, bitrate='128k', lowpass_hz=5000)

    # Collection Completed
    l, r = make_stereo(1.90)
    mix_velvet_thump(l, r, 0.0, 0.22, f_start=92.0, f_end=42.0, amp=0.40)
    mix_warm_pad_chord(l, r, 0.05, 1.65, [NOTES['C3'], NOTES['G3'], NOTES['C4'], NOTES['E4'], NOTES['G4']], amp=0.26)
    col_notes = [NOTES['G4'], NOTES['A4'], NOTES['C5'], NOTES['D5'], NOTES['E5'], NOTES['G5'], NOTES['C6']]
    for k, f in enumerate(col_notes):
        mix_velvet_marimba(l, r, 0.05 + k * 0.092, 0.65, f, amp=0.28, pan=-0.38 + k * 0.12, warmth=1.05)
        mix_celesta(l, r, 0.07 + k * 0.092, 0.72, f, amp=0.24, brightness=0.85)
    l, r = apply_stereo_reverb(l, r, wet=0.28, decay=0.54)
    write_and_master(l, r, os.path.join(SFX_DIR, 'collection_completed.mp3'), target_peak_db=-1.8, bitrate='128k', lowpass_hz=5200)

    # Special Event Completed
    l, r = make_stereo(2.0)
    mix_velvet_thump(l, r, 0.0, 0.24, f_start=98.0, f_end=40.0, amp=0.42)
    mix_warm_horn_swell(l, r, 0.04, 0.65, NOTES['G4'], amp=0.22, pan=-0.20)
    mix_warm_horn_swell(l, r, 0.32, 1.40, NOTES['C5'], amp=0.24, pan=0.0)
    mix_warm_horn_swell(l, r, 0.34, 1.40, NOTES['E5'], amp=0.20, pan=0.22)
    for k, f in enumerate([NOTES['C5'], NOTES['E5'], NOTES['G5'], NOTES['B5'], NOTES['C6']]):
        mix_celesta(l, r, 0.18 + k * 0.088, 0.80, f, amp=0.28, pan=-0.32 + k * 0.16, brightness=0.88)
    l, r = apply_stereo_reverb(l, r, wet=0.28, decay=0.52)
    write_and_master(l, r, os.path.join(SFX_DIR, 'special_event_completed.mp3'), target_peak_db=-1.8, bitrate='128k', lowpass_hz=5400)


# ============================================================================
# 3. ADDITIONAL LUXURY EFFECTS (WARM COINS, CHIMES, SPARKLES, TRANSITIONS)
# ============================================================================
def build_extra_effects():
    print('\n--- Generating Silky Coin, Chime, Sparkle & Transition Effects ---')

    # 4 Warm Pentatonic Gold Chip/Coin Collection Variations (zero shrill clanging)
    coin_notes = [NOTES['C5'], NOTES['E5'], NOTES['G5'], NOTES['C6']]
    for i, cf in enumerate(coin_notes, 1):
        l, r = make_stereo(0.24)
        mix_gold_chip_chime(l, r, 0.0, 0.20, cf, amp=0.34, pan=-0.06 if i % 2 else 0.06)
        l, r = apply_stereo_reverb(l, r, wet=0.14, decay=0.35)
        write_and_master(l, r, os.path.join(SFX_DIR, f'coin_collect_0{i}.mp3'), target_peak_db=-4.0, bitrate='96k', lowpass_hz=4200)

    # 2 Warm Concert Chimes
    for i, chord in enumerate([(NOTES['G5'], NOTES['C6'], NOTES['E6']), (NOTES['A5'], NOTES['D6'], NOTES['G6'])], 1):
        l, r = make_stereo(0.90)
        for k, f in enumerate(chord):
            mix_celesta(l, r, k * 0.045, 0.72, f, amp=0.26, pan=-0.22 + k * 0.22, brightness=0.82)
        l, r = apply_stereo_reverb(l, r, wet=0.26, decay=0.50)
        write_and_master(l, r, os.path.join(SFX_DIR, f'metallic_chime_0{i}.mp3'), target_peak_db=-3.0, bitrate='112k', lowpass_hz=5000)

    # 2 Soft Gold Sparkle Shimmers
    for i, seq in enumerate([
        [NOTES['C5'], NOTES['E5'], NOTES['G5'], NOTES['C6'], NOTES['E6']],
        [NOTES['G5'], NOTES['A5'], NOTES['C6'], NOTES['D6'], NOTES['E6']],
    ], 1):
        l, r = make_stereo(0.80)
        for k, f in enumerate(seq):
            mix_celesta(l, r, k * 0.055, 0.40, f, amp=0.22, pan=-0.38 + k * 0.19, brightness=0.82)
        l, r = apply_stereo_reverb(l, r, wet=0.28, decay=0.52)
        write_and_master(l, r, os.path.join(SFX_DIR, f'gold_sparkle_0{i}.mp3'), target_peak_db=-3.5, bitrate='112k', lowpass_hz=5200)

    # Celebration Burst
    l, r = make_stereo(1.25)
    mix_velvet_thump(l, r, 0.0, 0.22, f_start=98.0, f_end=42.0, amp=0.44)
    mix_silk_air_sweep(l, r, 0.0, 0.42, f_start=200.0, f_end=880.0, amp=0.16)
    for k, f in enumerate([NOTES['C5'], NOTES['E5'], NOTES['G5'], NOTES['C6']]):
        mix_celesta(l, r, 0.07 + k * 0.058, 0.65, f, amp=0.26, pan=-0.30 + k * 0.20, brightness=0.88)
    for k in range(4):
        mix_gold_chip_chime(l, r, 0.18 + k * 0.09, 0.24, [NOTES['G5'], NOTES['A5'], NOTES['C6'], NOTES['E6']][k], amp=0.18, pan=-0.30 + k * 0.20)
    l, r = apply_stereo_reverb(l, r, wet=0.28, decay=0.52)
    write_and_master(l, r, os.path.join(SFX_DIR, 'celebration_burst.mp3'), target_peak_db=-2.0, bitrate='128k', lowpass_hz=5200)

    # Reward Reveal (warm welcoming Rhodes + celesta bloom)
    l, r = make_stereo(0.95)
    mix_silk_air_sweep(l, r, 0.0, 0.30, f_start=180.0, f_end=640.0, amp=0.14)
    for k, f in enumerate([NOTES['C4'], NOTES['E4'], NOTES['G4'], NOTES['C5']]):
        mix_velvet_marimba(l, r, 0.08 + k * 0.055, 0.52, f, amp=0.26, pan=-0.24 + k * 0.16, warmth=1.15)
    mix_celesta(l, r, 0.28, 0.56, NOTES['G5'], amp=0.24, brightness=0.80)
    l, r = apply_stereo_reverb(l, r, wet=0.24, decay=0.48)
    write_and_master(l, r, os.path.join(SFX_DIR, 'reward_reveal.mp3'), target_peak_db=-2.8, bitrate='128k', lowpass_hz=4600)

    # Musical Transition
    l, r = make_stereo(1.10)
    mix_silk_air_sweep(l, r, 0.0, 0.72, f_start=150.0, f_end=720.0, amp=0.18, pan_start=-0.45, pan_end=0.45)
    mix_warm_pad_chord(l, r, 0.10, 0.88, [NOTES['C4'], NOTES['G4'], NOTES['D5']], amp=0.24)
    mix_celesta(l, r, 0.20, 0.58, NOTES['E5'], amp=0.20, pan=-0.18, brightness=0.78)
    mix_celesta(l, r, 0.34, 0.58, NOTES['G5'], amp=0.20, pan=0.18, brightness=0.78)
    l, r = apply_stereo_reverb(l, r, wet=0.28, decay=0.52)
    write_and_master(l, r, os.path.join(SFX_DIR, 'music_transition.mp3'), target_peak_db=-3.0, bitrate='128k', lowpass_hz=4500)


# ============================================================================
# 4. SEAMLESS LOOPING MUSIC & CASINO AMBIENCE (WARM RHODES LOUNGE, ZERO TWANG)
# ============================================================================
def build_music_and_ambience():
    print('\n--- Generating Warm Seamless Looping Music & Casino Ambience ---')

    # A. Bonus-Round Background Music (8-bar / 104 BPM smooth velvet Rhodes lounge groove)
    bpm = 104.0
    beat = 60.0 / bpm
    bars = 8
    xfade = beat * 2.0
    total_raw = bars * 4 * beat + xfade
    l, r = make_stereo(total_raw)
    prog = [
        ([NOTES['D3'], NOTES['A3'], NOTES['F4'], NOTES['C5']], NOTES['D2'], [NOTES['F4'], NOTES['A4'], NOTES['C5'], NOTES['A4']]),
        ([NOTES['Bb3'], NOTES['F4'], NOTES['A4'], NOTES['D5']], NOTES['Bb2'], [NOTES['F4'], NOTES['A4'], NOTES['D5'], NOTES['C5']]),
        ([NOTES['G3'], NOTES['D4'], NOTES['F4'], NOTES['A4']], NOTES['G2'], [NOTES['D4'], NOTES['F4'], NOTES['A4'], NOTES['G4']]),
        ([NOTES['A3'], NOTES['E4'], NOTES['G4'], NOTES['C5']], NOTES['A2'], [NOTES['E4'], NOTES['G4'], NOTES['C5'], NOTES['G4']]),
    ]
    for bar in range(bars + 1):
        ch_notes, bass_f, melody = prog[bar % len(prog)]
        t_bar = bar * 4 * beat
        if t_bar >= total_raw - 0.1:
            break
        mix_warm_pad_chord(l, r, t_bar, 4.15 * beat, ch_notes, amp=0.24, lfo_hz=0.24)
        mix_warm_pad_chord(l, r, t_bar, 3.8 * beat, [bass_f * 2.0], amp=0.14, lfo_hz=0.15)
        for b in range(4):
            tb = t_bar + b * beat
            if tb >= total_raw - 0.05:
                break
            if b in (0, 2):
                mix_velvet_thump(l, r, tb, 0.20, f_start=86.0, f_end=42.0, amp=0.30)
            mix_velvet_shaker(l, r, tb + 0.5 * beat, 0.042, amp=0.08, pan=0.24 if b % 2 == 0 else -0.24, seed=bar * 10 + b)
            mix_velvet_marimba(l, r, tb, 0.90 * beat, melody[b], amp=0.16, pan=-0.22 + b * 0.15, warmth=1.25)
            if b in (1, 3):
                mix_celesta(l, r, tb + 0.5 * beat, 0.65 * beat, melody[(b + 1) % 4] * 2.0, amp=0.09, pan=0.22 - b * 0.14, brightness=0.72)
    l, r = apply_stereo_reverb(l, r, wet=0.26, decay=0.52)
    l, r = make_seamless_loop(l, r, xfade_sec=xfade)
    write_and_master(l, r, os.path.join(MUSIC_DIR, 'bonus_chamber_loop.mp3'), target_peak_db=-2.8, bitrate='128k', lowpass_hz=4600)

    # B. High-Energy Free-Spins Background Music (8-bar / 120 BPM warm kinetic Vegas pulse)
    bpm = 120.0
    beat = 60.0 / bpm
    bars = 8
    xfade = beat * 2.0
    total_raw = bars * 4 * beat + xfade
    l, r = make_stereo(total_raw)
    fs_prog = [
        ([NOTES['C3'], NOTES['G3'], NOTES['E4'], NOTES['B4']], [NOTES['C5'], NOTES['E5'], NOTES['G5'], NOTES['E5']]),
        ([NOTES['A2'], NOTES['E3'], NOTES['C4'], NOTES['G4']], [NOTES['A4'], NOTES['C5'], NOTES['E5'], NOTES['C5']]),
        ([NOTES['F2'], NOTES['C3'], NOTES['A3'], NOTES['E4']], [NOTES['F4'], NOTES['A4'], NOTES['C5'], NOTES['A4']]),
        ([NOTES['G2'], NOTES['D3'], NOTES['B3'], NOTES['F4']], [NOTES['G4'], NOTES['B4'], NOTES['D5'], NOTES['B4']]),
    ]
    for bar in range(bars + 1):
        ch_notes, arp4 = fs_prog[bar % len(fs_prog)]
        t_bar = bar * 4 * beat
        if t_bar >= total_raw - 0.1:
            break
        mix_warm_pad_chord(l, r, t_bar, 4.10 * beat, ch_notes, amp=0.24, lfo_hz=0.40)
        for b in range(4):
            tb = t_bar + b * beat
            if tb >= total_raw - 0.05:
                break
            mix_velvet_thump(l, r, tb, 0.16, f_start=96.0, f_end=44.0, amp=0.38 if b in (0, 2) else 0.28)
            mix_velvet_shaker(l, r, tb + 0.5 * beat, 0.040, amp=0.10, pan=-0.30 if b % 2 == 0 else 0.30, seed=100 + bar * 8 + b)
            mix_velvet_marimba(l, r, tb, 0.65 * beat, arp4[b], amp=0.18, pan=-0.28 + b * 0.18, warmth=1.15)
            mix_celesta(l, r, tb + 0.5 * beat, 0.55 * beat, arp4[(b + 1) % 4], amp=0.11, pan=0.28 - b * 0.18, brightness=0.78)
    l, r = apply_stereo_reverb(l, r, wet=0.24, decay=0.48)
    l, r = make_seamless_loop(l, r, xfade_sec=xfade)
    write_and_master(l, r, os.path.join(MUSIC_DIR, 'free_spins_energy_loop.mp3'), target_peak_db=-2.4, bitrate='128k', lowpass_hz=5000)

    # C. Jackpot Celebration Music (4-bar / 124 BPM triumphant warm casino celebration loop)
    bpm = 124.0
    beat = 60.0 / bpm
    bars = 4
    xfade = beat * 1.5
    total_raw = bars * 4 * beat + xfade
    l, r = make_stereo(total_raw)
    jp_prog = [
        ([NOTES['C3'], NOTES['G3'], NOTES['E4'], NOTES['B4']], NOTES['C5'], NOTES['G5']),
        ([NOTES['F3'], NOTES['C4'], NOTES['A4'], NOTES['E5']], NOTES['A4'], NOTES['F5']),
        ([NOTES['G3'], NOTES['D4'], NOTES['B4'], NOTES['F5']], NOTES['B4'], NOTES['G5']),
        ([NOTES['C3'], NOTES['G3'], NOTES['E4'], NOTES['C5']], NOTES['C5'], NOTES['C6']),
    ]
    for bar in range(bars + 1):
        ch_notes, br1, br2 = jp_prog[bar % len(jp_prog)]
        t_bar = bar * 4 * beat
        if t_bar >= total_raw - 0.1:
            break
        mix_warm_pad_chord(l, r, t_bar, 4.05 * beat, ch_notes, amp=0.26, lfo_hz=0.45)
        mix_warm_horn_swell(l, r, t_bar, 1.85 * beat, br1, amp=0.20, pan=-0.24)
        mix_warm_horn_swell(l, r, t_bar + 2.0 * beat, 1.90 * beat, br2, amp=0.20, pan=0.24)
        for b in range(4):
            tb = t_bar + b * beat
            if tb >= total_raw - 0.05:
                break
            mix_velvet_thump(l, r, tb, 0.16, f_start=102.0, f_end=42.0, amp=0.40)
            mix_velvet_shaker(l, r, tb + 0.5 * beat, 0.038, amp=0.10, pan=0.26 if b % 2 else -0.26, seed=300 + bar * 4 + b)
            mix_celesta(l, r, tb, 0.65 * beat, ch_notes[b % len(ch_notes)] * 2.0, amp=0.18, pan=-0.26 + b * 0.18, brightness=0.82)
    l, r = apply_stereo_reverb(l, r, wet=0.28, decay=0.52)
    l, r = make_seamless_loop(l, r, xfade_sec=xfade)
    write_and_master(l, r, os.path.join(MUSIC_DIR, 'jackpot_celebration_loop.mp3'), target_peak_db=-2.2, bitrate='128k', lowpass_hz=5400)

    # D. Subtle Casino Lounge Ambience (14-second warm room air + distant soft celesta shimmer)
    amb_raw = 14.0
    xfade_amb = 2.0
    l, r = make_stereo(amb_raw)
    rng = random.Random(777)
    two_pi = 2.0 * math.pi
    b0 = b1 = b2 = 0.0
    c0 = c1 = c2 = 0.0
    for i in range(len(l)):
        t = i / SAMPLE_RATE
        wl = rng.random() * 2.0 - 1.0
        wr = rng.random() * 2.0 - 1.0
        b0 = 0.996 * b0 + wl * 0.015
        b1 = 0.986 * b1 + wl * 0.022
        b2 = 0.945 * b2 + wl * 0.024
        c0 = 0.996 * c0 + wr * 0.015
        c1 = 0.986 * c1 + wr * 0.022
        c2 = 0.945 * c2 + wr * 0.024
        swell = 0.80 + 0.20 * math.sin(two_pi * (1.0 / (amb_raw - xfade_amb)) * t)
        room = 0.030 * math.sin(two_pi * 65.41 * t) + 0.018 * math.sin(two_pi * 98.0 * t + 1.1)
        l[i] = (b0 + b1 * 0.55 + b2 * 0.20 + room) * swell
        r[i] = (c0 + c1 * 0.55 + c2 * 0.20 + room) * swell
    amb_events = [
        (1.6, NOTES['C5'], -0.50),
        (4.2, NOTES['G5'], 0.45),
        (7.1, NOTES['E5'], -0.35),
        (10.0, NOTES['G5'], 0.40),
    ]
    for t0, f, pan in amb_events:
        mix_celesta(l, r, t0, 1.5, f, amp=0.045, pan=pan, brightness=0.45)
    l, r = apply_stereo_reverb(l, r, wet=0.40, decay=0.62)
    l, r = make_seamless_loop(l, r, xfade_sec=xfade_amb)
    write_and_master(l, r, os.path.join(AMBIENCE_DIR, 'casino_lounge_ambience.mp3'), target_peak_db=-9.0, bitrate='96k', lowpass_hz=2200)


if __name__ == '__main__':
    print('============================================================')
    print('  WARM LUXURY CASINO AUDIO GENERATOR (ZERO-TWANG EDITION)   ')
    print('============================================================')
    build_ui_and_spin_sfx()
    build_reward_sfx()
    build_extra_effects()
    build_music_and_ambience()
    try:
        os.rmdir(TMP_DIR)
    except OSError:
        pass
    print('\nDone! All warm luxury audio assets generated and mastered.')
