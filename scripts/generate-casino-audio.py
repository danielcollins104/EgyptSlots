#!/usr/bin/env python3
"""
Studio-Grade Casino Audio Synthesis & Mastering Pipeline
Generates original, copyright-free, Las Vegas luxury meets Egyptian Temple audio
assets for Egypt Slots: Pharaoh's Chakra Dynasty, then masters & normalizes them
via ffmpeg to compact, universally compatible MP3 files (Chrome/Firefox/Safari/iOS/Android/Electron).
"""

import math
import os
import random
import struct
import subprocess
import sys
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

# C-Major / D-Dorian / Egyptian Phrygian Dominant Luxury Palette (Hz)
NOTES = {
    'C2': 65.41, 'D2': 73.42, 'E2': 82.41, 'F2': 87.31, 'G2': 98.00, 'A2': 110.00, 'B2': 123.47,
    'C3': 130.81, 'D3': 146.83, 'Eb3': 155.56, 'E3': 164.81, 'F3': 174.61, 'G3': 196.00, 'Ab3': 207.65, 'A3': 220.00, 'Bb3': 233.08, 'B3': 246.94,
    'C4': 261.63, 'Db4': 277.18, 'D4': 293.66, 'Eb4': 311.13, 'E4': 329.63, 'F4': 349.23, 'Fs4': 369.99, 'G4': 392.00, 'Ab4': 415.30, 'A4': 440.00, 'Bb4': 466.16, 'B4': 493.88,
    'C5': 523.25, 'S528': 528.00, 'Db5': 554.37, 'D5': 587.33, 'Eb5': 622.25, 'E5': 659.25, 'F5': 698.46, 'Fs5': 739.99, 'G5': 783.99, 'Ab5': 830.61, 'A5': 880.00, 'Bb5': 932.33, 'B5': 987.77,
    'C6': 1046.50, 'D6': 1174.66, 'E6': 1318.51, 'F6': 1396.91, 'G6': 1567.98, 'A6': 1760.00, 'C7': 2093.00,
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
        # Constant-power pan law (-1 left .. +1 right)
        p = max(-1.0, min(1.0, pan))
        angle = (p + 1.0) * math.pi * 0.25
        left[idx] += val * math.cos(angle)
        right[idx] += val * math.sin(angle)


def mix_bell(left, right, start_s, dur_s, freq, amp=0.35, pan=0.0, brightness=1.0, shimmer=0.0):
    """FM + modal celesta / luxury metallic bell with warm decay and zero harshness."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    if n <= 0:
        return
    partials = [
        (1.0, 1.0, 1.0),
        (2.0, 0.34 * brightness, 1.5),
        (2.998, 0.16 * brightness, 2.2),
        (4.005, 0.08 * brightness, 3.0),
        (5.40, 0.035 * brightness, 4.2),
    ]
    attack_s = min(0.006, dur_s * 0.12)
    attack_n = max(1, int(attack_s * SAMPLE_RATE))
    two_pi = 2.0 * math.pi
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        t = i / SAMPLE_RATE
        env_atk = min(1.0, i / attack_n)
        val = 0.0
        for ratio, weight, decay_mul in partials:
            f = freq * ratio
            if f > 9000:
                continue
            env = math.exp(-t * (4.2 * decay_mul) / max(0.08, dur_s))
            mod = shimmer * math.sin(two_pi * 5.8 * t) * 0.004 * f if shimmer else 0.0
            val += weight * env * math.sin(two_pi * (f + mod) * t)
        # Subtle mallet woody strike transient
        if t < 0.012:
            strike = math.sin(two_pi * freq * 1.5 * t) * math.exp(-t * 280.0) * 0.18
            val += strike
        add_stereo_sample(left, right, idx, val * amp * env_atk, pan)


def mix_harp_pluck(left, right, start_s, dur_s, freq, amp=0.32, pan=0.0, damping=0.996):
    """Warm Karplus-Strong / additive hybrid concert harp pluck."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    if n <= 0 or freq < 30:
        return
    period = max(2, int(round(SAMPLE_RATE / freq)))
    rng = random.Random(int(freq * 1000) ^ s0)
    # Warm filtered pluck excitation (no harsh white noise buzz)
    buf = [0.0] * period
    prev = 0.0
    for j in range(period):
        raw = (rng.random() * 2.0 - 1.0) * 0.45 + 0.55 * math.sin(2.0 * math.pi * j / period)
        prev = prev * 0.55 + raw * 0.45
        buf[j] = prev
    # Remove DC
    mean = sum(buf) / period
    buf = [x - mean for x in buf]

    attack_n = max(1, int(0.0035 * SAMPLE_RATE))
    ptr = 0
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        nxt = (ptr + 1) % period
        sample = buf[ptr]
        buf[ptr] = 0.5 * (buf[ptr] + buf[nxt]) * damping
        ptr = nxt
        env = min(1.0, i / attack_n) * math.exp(-i / (SAMPLE_RATE * max(0.15, dur_s * 0.55)))
        add_stereo_sample(left, right, idx, sample * amp * env, pan)


def mix_warm_pad_chord(left, right, start_s, dur_s, freqs, amp=0.22, pan=0.0, lfo_hz=0.22):
    """Lush velvet electric-piano / Rhodes + string pad chord."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    if n <= 0:
        return
    atk = max(1, int(min(0.45, dur_s * 0.25) * SAMPLE_RATE))
    rel = max(1, int(min(0.55, dur_s * 0.28) * SAMPLE_RATE))
    two_pi = 2.0 * math.pi
    per_voice = amp / max(1.0, math.sqrt(len(freqs)))
    for v_idx, f in enumerate(freqs):
        v_pan = max(-0.7, min(0.7, pan + (v_idx - (len(freqs) - 1) * 0.5) * 0.18))
        det = 1.0 + (0.0018 if v_idx % 2 == 0 else -0.0018)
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
            trem = 0.88 + 0.12 * math.sin(two_pi * lfo_hz * t + v_idx)
            s = (
                0.68 * math.sin(two_pi * f * t)
                + 0.22 * math.sin(two_pi * f * det * t + 0.4)
                + 0.10 * math.sin(two_pi * f * 2.0 * t) * math.exp(-t * 0.9)
            )
            add_stereo_sample(left, right, idx, s * per_voice * env * trem, v_pan)


def mix_velvet_kick(left, right, start_s, dur_s=0.18, f_start=118.0, f_end=42.0, amp=0.45, pan=0.0):
    """Warm tactile sub-bass thump (Vegas cabinet feel, zero harsh click)."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    phase = 0.0
    two_pi = 2.0 * math.pi
    atk = max(1, int(0.004 * SAMPLE_RATE))
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        u = i / max(1, n - 1)
        freq = f_end + (f_start - f_end) * math.exp(-u * 6.5)
        phase += two_pi * freq / SAMPLE_RATE
        env = min(1.0, i / atk) * math.exp(-u * 4.8)
        body = math.sin(phase) + 0.16 * math.sin(phase * 2.0) * math.exp(-u * 9.0)
        add_stereo_sample(left, right, idx, body * amp * env, pan)


def mix_wood_click(left, right, start_s, dur_s=0.055, freq=420.0, amp=0.35, pan=0.0, metallic=0.15):
    """Tactile luxury bezel / marble-and-gold click with subtle metallic body."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    two_pi = 2.0 * math.pi
    atk = max(1, int(0.002 * SAMPLE_RATE))
    rng = random.Random(int(freq * 97) ^ s0)
    lp = 0.0
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        t = i / SAMPLE_RATE
        u = i / max(1, n - 1)
        f_inst = freq * (1.0 - 0.28 * u)
        env = min(1.0, i / atk) * math.exp(-t * (55.0 / max(0.03, dur_s) * 0.06))
        tone = math.sin(two_pi * f_inst * t)
        over = metallic * math.sin(two_pi * f_inst * 2.71 * t) * math.exp(-t * 90.0)
        noise = (rng.random() * 2.0 - 1.0)
        lp = lp * 0.72 + noise * 0.28
        trans = lp * math.exp(-t * 210.0) * 0.25
        add_stereo_sample(left, right, idx, (tone + over + trans) * amp * env, pan)


def mix_coin_clink(left, right, start_s, dur_s=0.36, base_freq=2150.0, amp=0.28, pan=0.0):
    """Modal synthesis 24k gold coin clink with realistic inharmonic ringing."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    two_pi = 2.0 * math.pi
    modes = [
        (1.000, 1.00, 9.0),
        (1.524, 0.58, 13.0),
        (2.190, 0.34, 18.0),
        (2.895, 0.16, 25.0),
    ]
    atk = max(1, int(0.0018 * SAMPLE_RATE))
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        t = i / SAMPLE_RATE
        e_atk = min(1.0, i / atk)
        val = 0.0
        for ratio, w, dec in modes:
            f = base_freq * ratio
            if f < 8500:
                val += w * math.exp(-t * dec) * math.sin(two_pi * f * t)
        add_stereo_sample(left, right, idx, val * amp * e_atk * 0.6, pan)


def mix_shaker(left, right, start_s, dur_s=0.048, amp=0.12, pan=0.0, seed=1):
    """Silky band-passed velvet shaker."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    rng = random.Random(seed ^ s0)
    lp1 = 0.0
    lp2 = 0.0
    atk = max(1, int(0.005 * SAMPLE_RATE))
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        u = i / max(1, n - 1)
        x = rng.random() * 2.0 - 1.0
        lp1 = lp1 * 0.55 + x * 0.45
        lp2 = lp2 * 0.86 + lp1 * 0.14
        hp = lp1 - lp2  # gentle bandpass around 1.8 - 4.5 kHz
        env = min(1.0, i / atk) * math.exp(-u * 5.2)
        add_stereo_sample(left, right, idx, hp * amp * env, pan)


def mix_brass_swell(left, right, start_s, dur_s, freq, amp=0.25, pan=0.0):
    """Warm luxury Vegas horn/brass swell (bandlimited additive saw-triangle blend)."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    two_pi = 2.0 * math.pi
    atk = max(1, int(min(0.08, dur_s * 0.25) * SAMPLE_RATE))
    rel = max(1, int(min(0.16, dur_s * 0.35) * SAMPLE_RATE))
    harmonics = [(1, 1.0), (2, 0.58), (3, 0.36), (4, 0.20), (5, 0.11), (6, 0.06)]
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        t = i / SAMPLE_RATE
        env = 1.0
        if i < atk:
            env = i / atk
        elif i > n - rel:
            env = (n - i) / rel
        bright = 0.55 + 0.45 * min(1.0, t / max(0.06, dur_s * 0.35))
        vib = 1.0 + 0.003 * math.sin(two_pi * 5.2 * t)
        val = 0.0
        for h, w in harmonics:
            f = freq * h * vib
            if f < 6000:
                val += (w * (bright ** (h - 1))) * math.sin(two_pi * f * t)
        add_stereo_sample(left, right, idx, val * amp * env * 0.5, pan)


def mix_sweep_whoosh(left, right, start_s, dur_s, f_start=260.0, f_end=1400.0, amp=0.18, pan_start=-0.35, pan_end=0.35):
    """Silky filtered air + harmonic shimmer transition sweep."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    rng = random.Random(s0 + int(f_start))
    two_pi = 2.0 * math.pi
    phase = 0.0
    lp = 0.0
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        u = i / max(1, n - 1)
        env = math.sin(math.pi * u) ** 1.4
        freq = f_start * ((f_end / max(20.0, f_start)) ** u)
        phase += two_pi * freq / SAMPLE_RATE
        alpha = min(0.85, max(0.04, freq / 5000.0))
        noise = rng.random() * 2.0 - 1.0
        lp = lp + alpha * (noise - lp)
        val = 0.55 * lp + 0.45 * math.sin(phase)
        pan = pan_start + (pan_end - pan_start) * u
        add_stereo_sample(left, right, idx, val * amp * env, pan)


def apply_stereo_reverb(left, right, wet=0.22, decay=0.45):
    """Lightweight studio Schroeder multi-tap stereo reverb with warm damping."""
    n = len(left)
    out_l = list(left)
    out_r = list(right)
    # Prime-length delay taps in samples (left/right decorrelated for lush stereo image)
    taps_l = [(1117, 0.42), (1693, 0.34), (2411, 0.26), (3329, 0.19), (4481, 0.13)]
    taps_r = [(1231, 0.42), (1823, 0.34), (2579, 0.26), (3517, 0.19), (4679, 0.13)]
    for delay, gain in taps_l:
        g = gain * wet * decay * 1.8
        prev = 0.0
        for i in range(delay, n):
            prev = prev * 0.42 + left[i - delay] * 0.58
            out_l[i] += prev * g
            out_r[i] += prev * g * 0.35
    for delay, gain in taps_r:
        g = gain * wet * decay * 1.8
        prev = 0.0
        for i in range(delay, n):
            prev = prev * 0.42 + right[i - delay] * 0.58
            out_r[i] += prev * g
            out_l[i] += prev * g * 0.35
    return out_l, out_r


def make_seamless_loop(left, right, xfade_sec=0.6):
    """Crossfades the tail into the head so looping is 100% click-free & seamless."""
    xf = min(int(xfade_sec * SAMPLE_RATE), len(left) // 4)
    if xf <= 10:
        return left, right
    out_len = len(left) - xf
    out_l = left[:out_len]
    out_r = right[:out_len]
    for i in range(xf):
        # Equal-power cosine crossfade
        u = i / xf
        w_head = math.sin(u * math.pi * 0.5)
        w_tail = math.cos(u * math.pi * 0.5)
        out_l[i] = out_l[i] * w_head + left[out_len + i] * w_tail
        out_r[i] = out_r[i] * w_head + right[out_len + i] * w_tail
    return out_l, out_r


def write_and_master(left, right, out_mp3, target_peak_db=-1.5, bitrate='128k', lowpass_hz=14000, is_loop=False):
    """Writes 16-bit PCM WAV and masters to MP3 via ffmpeg with soft limiting & EQ warmth."""
    # Normalize internal headroom gently before ffmpeg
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

    # ffmpeg mastering chain: warm lowpass, subtle highpass DC removal, soft limiter
    af = f'highpass=f=28,lowpass=f={lowpass_hz},alimiter=limit=0.92:attack=3:release=40'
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
# 1. INTERACTION & UI SOUNDS (MULTI-VARIATION ANTI-FATIGUE)
# ============================================================================
def build_ui_and_spin_sfx():
    print('\n--- Generating Interaction, UI & Spin Mechanics SFX ---')

    # 5 UI Button Click Variations (luxury tactile bezel clicks)
    ui_specs = [
        (430.0, 0.048, 0.14),
        (465.0, 0.045, 0.18),
        (398.0, 0.052, 0.12),
        (492.0, 0.044, 0.20),
        (448.0, 0.050, 0.15),
    ]
    for i, (f, d, met) in enumerate(ui_specs, 1):
        l, r = make_stereo(d + 0.03)
        mix_wood_click(l, r, 0.0, d, f, amp=0.52, metallic=met)
        mix_bell(l, r, 0.004, d * 0.9, f * 2.0, amp=0.08, brightness=0.5)
        write_and_master(l, r, os.path.join(SFX_DIR, f'ui_click_0{i}.mp3'), target_peak_db=-3.0, bitrate='96k', lowpass_hz=6500)

    # 3 Weighted Spin Button Press Variations
    spin_click_specs = [(290.0, 96.0), (312.0, 102.0), (275.0, 92.0)]
    for i, (click_f, sub_f) in enumerate(spin_click_specs, 1):
        l, r = make_stereo(0.14)
        mix_velvet_kick(l, r, 0.0, 0.095, f_start=sub_f, f_end=44.0, amp=0.55)
        mix_wood_click(l, r, 0.002, 0.055, click_f, amp=0.38, metallic=0.22)
        mix_bell(l, r, 0.008, 0.11, NOTES['C5'] * (0.98 + i * 0.015), amp=0.14, brightness=0.65)
        write_and_master(l, r, os.path.join(SFX_DIR, f'spin_click_0{i}.mp3'), target_peak_db=-2.5, bitrate='96k', lowpass_hz=7200)

    # Bet Increase (2 variations) & Bet Decrease (2 variations)
    for i, base_pair in enumerate([(NOTES['E5'], NOTES['G5']), (NOTES['G5'], NOTES['C6'])], 1):
        l, r = make_stereo(0.22)
        mix_wood_click(l, r, 0.0, 0.04, 520.0, amp=0.28, metallic=0.3)
        mix_bell(l, r, 0.004, 0.12, base_pair[0], amp=0.30, pan=-0.1, brightness=0.8)
        mix_bell(l, r, 0.048, 0.15, base_pair[1], amp=0.34, pan=0.1, brightness=0.9)
        l, r = apply_stereo_reverb(l, r, wet=0.14, decay=0.35)
        write_and_master(l, r, os.path.join(SFX_DIR, f'bet_up_0{i}.mp3'), target_peak_db=-2.5, bitrate='96k', lowpass_hz=8500)

    for i, base_pair in enumerate([(NOTES['G5'], NOTES['E5']), (NOTES['E5'], NOTES['C5'])], 1):
        l, r = make_stereo(0.22)
        mix_wood_click(l, r, 0.0, 0.04, 380.0, amp=0.26, metallic=0.2)
        mix_bell(l, r, 0.004, 0.12, base_pair[0], amp=0.28, pan=0.1, brightness=0.65)
        mix_bell(l, r, 0.048, 0.15, base_pair[1], amp=0.26, pan=-0.1, brightness=0.55)
        l, r = apply_stereo_reverb(l, r, wet=0.12, decay=0.32)
        write_and_master(l, r, os.path.join(SFX_DIR, f'bet_down_0{i}.mp3'), target_peak_db=-3.0, bitrate='96k', lowpass_hz=7500)

    # Menu Navigation (2 variations) & Settings Toggle (2 variations)
    for i, (f1, f2) in enumerate([(340.0, 740.0), (420.0, 880.0)], 1):
        l, r = make_stereo(0.18)
        mix_sweep_whoosh(l, r, 0.0, 0.13, f_start=f1, f_end=f2, amp=0.24, pan_start=-0.25, pan_end=0.25)
        mix_bell(l, r, 0.02, 0.14, NOTES['G4'] if i == 1 else NOTES['A4'], amp=0.18, brightness=0.6)
        write_and_master(l, r, os.path.join(SFX_DIR, f'menu_nav_0{i}.mp3'), target_peak_db=-3.5, bitrate='96k', lowpass_hz=7000)

    for i, freq in enumerate([560.0, 440.0], 1):
        l, r = make_stereo(0.12)
        mix_wood_click(l, r, 0.0, 0.036, freq, amp=0.42, metallic=0.28)
        mix_wood_click(l, r, 0.028, 0.04, freq * (1.25 if i == 1 else 0.8), amp=0.30, metallic=0.22)
        write_and_master(l, r, os.path.join(SFX_DIR, f'settings_toggle_0{i}.mp3'), target_peak_db=-3.0, bitrate='96k', lowpass_hz=7200)

    # Spin Initiation (3 variations)
    for i, root in enumerate([NOTES['C4'], NOTES['D4'], NOTES['E4']], 1):
        l, r = make_stereo(0.32)
        mix_velvet_kick(l, r, 0.0, 0.13, f_start=86.0 + i * 4, f_end=40.0, amp=0.52)
        mix_sweep_whoosh(l, r, 0.01, 0.24, f_start=210.0, f_end=680.0, amp=0.20, pan_start=-0.3, pan_end=0.3)
        mix_harp_pluck(l, r, 0.015, 0.26, root, amp=0.22, pan=-0.15)
        mix_harp_pluck(l, r, 0.055, 0.24, root * 1.5, amp=0.20, pan=0.15)
        l, r = apply_stereo_reverb(l, r, wet=0.18, decay=0.4)
        write_and_master(l, r, os.path.join(SFX_DIR, f'spin_init_0{i}.mp3'), target_peak_db=-2.5, bitrate='112k', lowpass_hz=6800)

    # Reel Acceleration (2 variations)
    for i, f_hi in enumerate([480.0, 540.0], 1):
        l, r = make_stereo(0.38)
        mix_sweep_whoosh(l, r, 0.0, 0.34, f_start=120.0, f_end=f_hi, amp=0.26, pan_start=-0.4, pan_end=0.4)
        for k in range(4):
            mix_wood_click(l, r, 0.04 + k * 0.068, 0.025, 190.0 + k * 25, amp=0.12, pan=-0.3 + k * 0.2, metallic=0.1)
        write_and_master(l, r, os.path.join(SFX_DIR, f'reel_accel_0{i}.mp3'), target_peak_db=-4.0, bitrate='96k', lowpass_hz=4500)

    # Continuous Reel Spinning Seamless Loop (silky, low-fatigue luxury servo purr + gentle escapement)
    loop_raw_dur = 2.4
    l, r = make_stereo(loop_raw_dur)
    two_pi = 2.0 * math.pi
    rng = random.Random(2026)
    lp_l = 0.0
    lp_r = 0.0
    # Silky warm low-frequency velvet hum + rhythmic soft felt pulses (16 pulses per loop = smooth motion)
    for i in range(len(l)):
        t = i / SAMPLE_RATE
        hum = (
            0.16 * math.sin(two_pi * 65.41 * t)
            + 0.09 * math.sin(two_pi * 130.81 * t + 0.5)
            + 0.04 * math.sin(two_pi * 196.00 * t)
        )
        # Soft felt flutter modulation (smooth 8.33 Hz reel rotation)
        mod = 0.72 + 0.28 * math.sin(two_pi * (20.0 / loop_raw_dur) * t)
        nl = rng.random() * 2.0 - 1.0
        nr = rng.random() * 2.0 - 1.0
        lp_l = lp_l * 0.94 + nl * 0.06
        lp_r = lp_r * 0.94 + nr * 0.06
        l[i] = (hum + lp_l * 0.22) * mod
        r[i] = (hum + lp_r * 0.22) * mod
    # Add ultra-soft dampened wooden escapement ticks at exact integer subdivisions
    num_ticks = 24
    step_s = (loop_raw_dur - 0.4) / num_ticks
    for k in range(num_ticks + 4):
        t_pos = k * step_s
        if t_pos < loop_raw_dur - 0.05:
            pan = math.sin(k * 0.7) * 0.28
            mix_wood_click(l, r, t_pos, 0.022, 165.0 + (k % 4) * 14.0, amp=0.14, pan=pan, metallic=0.05)
    l, r = make_seamless_loop(l, r, xfade_sec=0.4)
    write_and_master(l, r, os.path.join(SFX_DIR, 'reel_spin_loop.mp3'), target_peak_db=-6.0, bitrate='112k', lowpass_hz=2600, is_loop=True)

    # 5 Individual Reel Stopping Variations (ascending C-Major Pentatonic velvet mechanical locks)
    reel_notes = [NOTES['C3'], NOTES['D3'], NOTES['E3'], NOTES['G3'], NOTES['A3']]
    for i, f_bass in enumerate(reel_notes, 1):
        l, r = make_stereo(0.20)
        mix_velvet_kick(l, r, 0.0, 0.125, f_start=f_bass * 0.85, f_end=44.0, amp=0.58)
        mix_wood_click(l, r, 0.002, 0.062, f_bass * 1.95, amp=0.40, metallic=0.18)
        mix_harp_pluck(l, r, 0.008, 0.16, f_bass * 2.0, amp=0.16, damping=0.988)
        write_and_master(l, r, os.path.join(SFX_DIR, f'reel_stop_0{i}.mp3'), target_peak_db=-2.0, bitrate='96k', lowpass_hz=5500)

    # 3 Special Symbol Landing Accents (Scatter / Wild / Awakener crystalline gold chimes)
    special_notes = [
        (NOTES['C5'], NOTES['G5']),
        (NOTES['E5'], NOTES['B5']),
        (NOTES['G5'], NOTES['C6']),
    ]
    for i, (n1, n2) in enumerate(special_notes, 1):
        l, r = make_stereo(0.55)
        mix_velvet_kick(l, r, 0.0, 0.16, f_start=110.0 + i * 12, f_end=36.0, amp=0.52)
        mix_bell(l, r, 0.008, 0.44, n1, amp=0.42, pan=-0.12, brightness=1.05, shimmer=0.8)
        mix_bell(l, r, 0.035, 0.48, n2, amp=0.38, pan=0.12, brightness=1.1, shimmer=1.0)
        l, r = apply_stereo_reverb(l, r, wet=0.26, decay=0.48)
        write_and_master(l, r, os.path.join(SFX_DIR, f'symbol_land_special_0{i}.mp3'), target_peak_db=-1.8, bitrate='128k', lowpass_hz=9500)

    # Neutral Outcomes (strictly non-celebratory!)
    # 1) Net loss subtle grounded settle
    l, r = make_stereo(0.22)
    mix_velvet_kick(l, r, 0.0, 0.11, f_start=82.0, f_end=48.0, amp=0.25)
    mix_wood_click(l, r, 0.01, 0.06, 220.0, amp=0.14, metallic=0.05)
    write_and_master(l, r, os.path.join(SFX_DIR, 'outcome_loss_neutral.mp3'), target_peak_db=-9.0, bitrate='96k', lowpass_hz=1800)

    # 2) Break-even neutral balanced chime
    l, r = make_stereo(0.36)
    mix_bell(l, r, 0.0, 0.24, NOTES['G4'], amp=0.26, pan=-0.08, brightness=0.55)
    mix_bell(l, r, 0.08, 0.26, NOTES['G4'], amp=0.22, pan=0.08, brightness=0.5)
    l, r = apply_stereo_reverb(l, r, wet=0.14, decay=0.35)
    write_and_master(l, r, os.path.join(SFX_DIR, 'outcome_breakeven.mp3'), target_peak_db=-5.5, bitrate='96k', lowpass_hz=4200)

    # 3) Anti-LDW partial return (0 < payout < wager): understated soft wooden pluck, NEVER fanfare
    l, r = make_stereo(0.34)
    mix_harp_pluck(l, r, 0.0, 0.22, NOTES['G4'], amp=0.24, pan=-0.1, damping=0.985)
    mix_harp_pluck(l, r, 0.08, 0.22, NOTES['D4'], amp=0.20, pan=0.1, damping=0.985)
    write_and_master(l, r, os.path.join(SFX_DIR, 'outcome_partial_return.mp3'), target_peak_db=-6.5, bitrate='96k', lowpass_hz=3600)


# ============================================================================
# 2. REWARD, WIN TIER & EVENT SOUNDS
# ============================================================================
def build_reward_sfx():
    print('\n--- Generating Reward, Win Tier & Celebration SFX ---')

    # Small Net Win (3 distinct C-Major luxury motifs)
    small_motifs = [
        [NOTES['C5'], NOTES['E5'], NOTES['G5']],
        [NOTES['D5'], NOTES['G5'], NOTES['C6']],
        [NOTES['E5'], NOTES['G5'], NOTES['C6']],
    ]
    for i, notes in enumerate(small_motifs, 1):
        l, r = make_stereo(0.95)
        mix_warm_pad_chord(l, r, 0.0, 0.72, [NOTES['C4'], NOTES['G4']], amp=0.18)
        for k, f in enumerate(notes):
            t0 = k * 0.085
            pan = (k - 1) * 0.22
            mix_harp_pluck(l, r, t0, 0.45, f, amp=0.34, pan=pan)
            mix_bell(l, r, t0 + 0.008, 0.48, f, amp=0.30, pan=-pan * 0.5, brightness=0.85, shimmer=0.4)
        mix_coin_clink(l, r, 0.20, 0.28, 2240.0 + i * 110, amp=0.18, pan=0.25)
        l, r = apply_stereo_reverb(l, r, wet=0.24, decay=0.45)
        write_and_master(l, r, os.path.join(SFX_DIR, f'win_small_0{i}.mp3'), target_peak_db=-2.0, bitrate='128k', lowpass_hz=11000)

    # Medium Net Win (3 richer ascending arpeggios + coin flourish)
    med_motifs = [
        [NOTES['C4'], NOTES['E4'], NOTES['G4'], NOTES['C5'], NOTES['E5'], NOTES['G5']],
        [NOTES['C4'], NOTES['G4'], NOTES['B4'], NOTES['C5'], NOTES['D5'], NOTES['G5']],
        [NOTES['E4'], NOTES['G4'], NOTES['C5'], NOTES['D5'], NOTES['E5'], NOTES['C6']],
    ]
    for i, notes in enumerate(med_motifs, 1):
        l, r = make_stereo(1.65)
        mix_velvet_kick(l, r, 0.0, 0.22, f_start=98.0, f_end=48.0, amp=0.38)
        mix_warm_pad_chord(l, r, 0.02, 1.35, [NOTES['C3'], NOTES['G3'], NOTES['E4'], NOTES['B4']], amp=0.24)
        for k, f in enumerate(notes):
            t0 = 0.02 + k * 0.08
            pan = -0.35 + (k / max(1, len(notes) - 1)) * 0.7
            mix_harp_pluck(l, r, t0, 0.55, f, amp=0.34, pan=pan)
            mix_bell(l, r, t0 + 0.01, 0.62, f, amp=0.30, pan=pan * 0.6, brightness=0.95, shimmer=0.6)
        for c in range(3):
            mix_coin_clink(l, r, 0.42 + c * 0.09, 0.30, 2100.0 + c * 260 + i * 80, amp=0.20, pan=-0.3 + c * 0.3)
        l, r = apply_stereo_reverb(l, r, wet=0.28, decay=0.52)
        write_and_master(l, r, os.path.join(SFX_DIR, f'win_medium_0{i}.mp3'), target_peak_db=-1.5, bitrate='128k', lowpass_hz=12000)

    # Large Net Win (2 grand Vegas brass + harp cascade + gold rain celebrations)
    large_chords = [
        ([NOTES['C4'], NOTES['E4'], NOTES['G4'], NOTES['B4'], NOTES['C5'], NOTES['D5'], NOTES['E5'], NOTES['G5'], NOTES['C6']], [NOTES['C3'], NOTES['G3'], NOTES['E4'], NOTES['B4'], NOTES['D5']]),
        ([NOTES['G4'], NOTES['C5'], NOTES['D5'], NOTES['E5'], NOTES['G5'], NOTES['A5'], NOTES['B5'], NOTES['C6'], NOTES['E6']], [NOTES['C3'], NOTES['E3'], NOTES['G3'], NOTES['C4'], NOTES['G4']]),
    ]
    for i, (arp, chord) in enumerate(large_chords, 1):
        l, r = make_stereo(2.8)
        mix_velvet_kick(l, r, 0.0, 0.28, f_start=115.0, f_end=42.0, amp=0.52)
        mix_velvet_kick(l, r, 0.42, 0.24, f_start=105.0, f_end=45.0, amp=0.40)
        mix_warm_pad_chord(l, r, 0.0, 2.4, chord, amp=0.28)
        mix_brass_swell(l, r, 0.04, 0.95, NOTES['C4'], amp=0.22, pan=-0.28)
        mix_brass_swell(l, r, 0.06, 0.95, NOTES['G4'], amp=0.22, pan=0.28)
        mix_brass_swell(l, r, 0.55, 1.45, NOTES['C5'], amp=0.24, pan=0.0)
        for k, f in enumerate(arp):
            t0 = 0.03 + k * 0.085
            pan = -0.45 + (k / (len(arp) - 1)) * 0.9
            mix_harp_pluck(l, r, t0, 0.72, f, amp=0.34, pan=pan)
            mix_bell(l, r, t0 + 0.015, 0.85, f, amp=0.32, pan=-pan * 0.5, brightness=1.05, shimmer=0.9)
        for c in range(6):
            mix_coin_clink(l, r, 0.52 + c * 0.11, 0.34, 2000.0 + (c % 4) * 320, amp=0.22, pan=-0.45 + c * 0.18)
        l, r = apply_stereo_reverb(l, r, wet=0.32, decay=0.58)
        write_and_master(l, r, os.path.join(SFX_DIR, f'win_large_0{i}.mp3'), target_peak_db=-1.2, bitrate='128k', lowpass_hz=13000)

    # Major Jackpot Fanfare (unmistakable royal casino fanfare — ONLY for genuine jackpots!)
    l, r = make_stereo(4.2)
    mix_velvet_kick(l, r, 0.0, 0.32, f_start=128.0, f_end=38.0, amp=0.60)
    mix_velvet_kick(l, r, 0.45, 0.28, f_start=115.0, f_end=40.0, amp=0.48)
    mix_velvet_kick(l, r, 0.90, 0.34, f_start=128.0, f_end=38.0, amp=0.62)
    mix_sweep_whoosh(l, r, 0.0, 0.48, f_start=260.0, f_end=2400.0, amp=0.24)
    # Triumphant royal fanfare cadence: C5 -> G4 -> C5 -> E5 -> G5 -> C6!
    fanfare = [
        (0.06, 0.36, NOTES['C5']),
        (0.28, 0.24, NOTES['G4']),
        (0.46, 0.42, NOTES['C5']),
        (0.70, 0.42, NOTES['E5']),
        (0.92, 0.65, NOTES['G5']),
        (1.22, 1.95, NOTES['C6']),
    ]
    for t0, dur, f in fanfare:
        mix_brass_swell(l, r, t0, dur, f * 0.5, amp=0.28, pan=-0.25)
        mix_brass_swell(l, r, t0 + 0.01, dur, f, amp=0.26, pan=0.25)
        mix_bell(l, r, t0, dur + 0.35, f, amp=0.34, brightness=1.15, shimmer=1.0)
    mix_warm_pad_chord(l, r, 0.90, 2.9, [NOTES['C3'], NOTES['G3'], NOTES['C4'], NOTES['E4'], NOTES['G4'], NOTES['B4'], NOTES['D5']], amp=0.34)
    # Shimmering harp glissando + gold rain cascade
    gliss = [NOTES['C4'], NOTES['D4'], NOTES['E4'], NOTES['G4'], NOTES['A4'], NOTES['C5'], NOTES['D5'], NOTES['E5'], NOTES['G5'], NOTES['A5'], NOTES['C6'], NOTES['E6']]
    for k, f in enumerate(gliss):
        mix_harp_pluck(l, r, 1.18 + k * 0.055, 0.9, f, amp=0.30, pan=-0.55 + (k / len(gliss)) * 1.1)
    for c in range(10):
        mix_coin_clink(l, r, 1.15 + c * 0.14, 0.38, 1980.0 + (c % 5) * 290, amp=0.22, pan=math.sin(c * 1.3) * 0.55)
    l, r = apply_stereo_reverb(l, r, wet=0.35, decay=0.62)
    write_and_master(l, r, os.path.join(SFX_DIR, 'jackpot_major.mp3'), target_peak_db=-1.0, bitrate='160k', lowpass_hz=14000)

    # Bonus Activation (mystical Egyptian portal opening + royal chord)
    l, r = make_stereo(2.2)
    mix_velvet_kick(l, r, 0.0, 0.32, f_start=120.0, f_end=34.0, amp=0.58)
    mix_sweep_whoosh(l, r, 0.0, 0.72, f_start=180.0, f_end=1950.0, amp=0.26, pan_start=-0.5, pan_end=0.5)
    portal_notes = [NOTES['D4'], NOTES['F4'], NOTES['A4'], NOTES['C5'], NOTES['E5'], NOTES['A5']]
    mix_warm_pad_chord(l, r, 0.12, 1.85, [NOTES['D3'], NOTES['A3'], NOTES['F4'], NOTES['C5']], amp=0.28)
    for k, f in enumerate(portal_notes):
        mix_harp_pluck(l, r, 0.14 + k * 0.09, 0.85, f, amp=0.34, pan=-0.4 + k * 0.16)
        mix_bell(l, r, 0.16 + k * 0.09, 0.90, f, amp=0.28, pan=0.4 - k * 0.16, brightness=1.0, shimmer=0.8)
    l, r = apply_stereo_reverb(l, r, wet=0.34, decay=0.6)
    write_and_master(l, r, os.path.join(SFX_DIR, 'bonus_activate.mp3'), target_peak_db=-1.4, bitrate='128k', lowpass_hz=13000)

    # Free Spins Activation (high-energy ascending solar ignition)
    l, r = make_stereo(2.1)
    for k in range(3):
        mix_velvet_kick(l, r, k * 0.16, 0.18, f_start=110.0 + k * 15, f_end=42.0, amp=0.48)
    mix_sweep_whoosh(l, r, 0.05, 0.65, f_start=320.0, f_end=2600.0, amp=0.24)
    fs_notes = [NOTES['C4'], NOTES['E4'], NOTES['G4'], NOTES['C5'], NOTES['D5'], NOTES['E5'], NOTES['G5'], NOTES['C6']]
    for k, f in enumerate(fs_notes):
        mix_bell(l, r, 0.10 + k * 0.075, 0.72, f, amp=0.34, pan=-0.45 + k * 0.13, brightness=1.1, shimmer=0.9)
    mix_brass_swell(l, r, 0.55, 1.25, NOTES['C5'], amp=0.25, pan=-0.2)
    mix_brass_swell(l, r, 0.58, 1.25, NOTES['G5'], amp=0.22, pan=0.2)
    l, r = apply_stereo_reverb(l, r, wet=0.30, decay=0.55)
    write_and_master(l, r, os.path.join(SFX_DIR, 'free_spins_activate.mp3'), target_peak_db=-1.4, bitrate='128k', lowpass_hz=13500)

    # Multiplier Activation (energetic crystalline power-up)
    l, r = make_stereo(0.95)
    mix_sweep_whoosh(l, r, 0.0, 0.28, f_start=400.0, f_end=2200.0, amp=0.18)
    for k, f in enumerate([NOTES['E5'], NOTES['G5'], NOTES['B5'], NOTES['E6']]):
        mix_bell(l, r, 0.03 + k * 0.065, 0.45, f, amp=0.34, pan=-0.3 + k * 0.2, brightness=1.15, shimmer=1.0)
    l, r = apply_stereo_reverb(l, r, wet=0.25, decay=0.45)
    write_and_master(l, r, os.path.join(SFX_DIR, 'multiplier_activate.mp3'), target_peak_db=-2.0, bitrate='128k', lowpass_hz=12500)

    # Achievement Unlocked (distinctive noble luxury badge chime)
    l, r = make_stereo(1.45)
    mix_warm_pad_chord(l, r, 0.0, 1.15, [NOTES['F3'], NOTES['C4'], NOTES['A4']], amp=0.20)
    for k, (t0, f) in enumerate([(0.0, NOTES['F4']), (0.11, NOTES['A4']), (0.22, NOTES['C5']), (0.36, NOTES['F5'])]):
        mix_bell(l, r, t0, 0.65, f, amp=0.36, pan=-0.25 + k * 0.17, brightness=0.95, shimmer=0.6)
        mix_harp_pluck(l, r, t0 + 0.01, 0.52, f, amp=0.24, pan=0.25 - k * 0.17)
    l, r = apply_stereo_reverb(l, r, wet=0.28, decay=0.52)
    write_and_master(l, r, os.path.join(SFX_DIR, 'achievement_unlocked.mp3'), target_peak_db=-1.8, bitrate='128k', lowpass_hz=12000)

    # Collection Completed (sacred temple relic completion cadence)
    l, r = make_stereo(2.0)
    mix_velvet_kick(l, r, 0.0, 0.24, f_start=108.0, f_end=42.0, amp=0.44)
    mix_warm_pad_chord(l, r, 0.05, 1.75, [NOTES['C3'], NOTES['G3'], NOTES['C4'], NOTES['E4'], NOTES['G4']], amp=0.26)
    col_notes = [NOTES['G4'], NOTES['A4'], NOTES['C5'], NOTES['D5'], NOTES['E5'], NOTES['G5'], NOTES['C6']]
    for k, f in enumerate(col_notes):
        mix_harp_pluck(l, r, 0.05 + k * 0.095, 0.72, f, amp=0.34, pan=-0.42 + k * 0.14)
        mix_bell(l, r, 0.07 + k * 0.095, 0.78, f, amp=0.28, brightness=1.0, shimmer=0.7)
    l, r = apply_stereo_reverb(l, r, wet=0.32, decay=0.56)
    write_and_master(l, r, os.path.join(SFX_DIR, 'collection_completed.mp3'), target_peak_db=-1.6, bitrate='128k', lowpass_hz=12500)

    # Special Event Completed (triumphant brass + sparkle resolution)
    l, r = make_stereo(2.1)
    mix_velvet_kick(l, r, 0.0, 0.26, f_start=116.0, f_end=40.0, amp=0.48)
    mix_brass_swell(l, r, 0.04, 0.65, NOTES['G4'], amp=0.22, pan=-0.2)
    mix_brass_swell(l, r, 0.32, 1.45, NOTES['C5'], amp=0.26, pan=0.0)
    mix_brass_swell(l, r, 0.34, 1.45, NOTES['E5'], amp=0.22, pan=0.25)
    for k, f in enumerate([NOTES['C5'], NOTES['E5'], NOTES['G5'], NOTES['B5'], NOTES['C6']]):
        mix_bell(l, r, 0.18 + k * 0.09, 0.85, f, amp=0.32, pan=-0.35 + k * 0.18, brightness=1.05, shimmer=0.8)
    for c in range(4):
        mix_coin_clink(l, r, 0.72 + c * 0.11, 0.32, 2150.0 + c * 240, amp=0.20, pan=-0.3 + c * 0.2)
    l, r = apply_stereo_reverb(l, r, wet=0.30, decay=0.55)
    write_and_master(l, r, os.path.join(SFX_DIR, 'special_event_completed.mp3'), target_peak_db=-1.5, bitrate='128k', lowpass_hz=13000)


# ============================================================================
# 3. ADDITIONAL LUXURY EFFECTS (COINS, CHIMES, SPARKLES, TRANSITIONS)
# ============================================================================
def build_extra_effects():
    print('\n--- Generating Coin, Chime, Sparkle & Transition Effects ---')

    # 4 Coin Collection Variations
    coin_freqs = [2080.0, 2290.0, 2480.0, 2670.0]
    for i, bf in enumerate(coin_freqs, 1):
        l, r = make_stereo(0.40)
        mix_coin_clink(l, r, 0.0, 0.32, bf, amp=0.42, pan=-0.08 if i % 2 else 0.08)
        mix_bell(l, r, 0.008, 0.24, NOTES['C6'] if i > 2 else NOTES['G5'], amp=0.14, brightness=0.8)
        l, r = apply_stereo_reverb(l, r, wet=0.16, decay=0.38)
        write_and_master(l, r, os.path.join(SFX_DIR, f'coin_collect_0{i}.mp3'), target_peak_db=-2.5, bitrate='96k', lowpass_hz=10500)

    # 2 Metallic Chimes
    for i, chord in enumerate([(NOTES['G5'], NOTES['C6'], NOTES['E6']), (NOTES['A5'], NOTES['D6'], NOTES['G6'])], 1):
        l, r = make_stereo(0.95)
        for k, f in enumerate(chord):
            mix_bell(l, r, k * 0.045, 0.78, f, amp=0.30, pan=-0.25 + k * 0.25, brightness=1.1, shimmer=1.0)
        l, r = apply_stereo_reverb(l, r, wet=0.30, decay=0.55)
        write_and_master(l, r, os.path.join(SFX_DIR, f'metallic_chime_0{i}.mp3'), target_peak_db=-2.5, bitrate='112k', lowpass_hz=12000)

    # 2 Gold Sparkle Effects
    for i, seq in enumerate([
        [NOTES['C6'], NOTES['D6'], NOTES['E6'], NOTES['G6'], NOTES['C7']],
        [NOTES['G5'], NOTES['A5'], NOTES['C6'], NOTES['E6'], NOTES['G6']],
    ], 1):
        l, r = make_stereo(0.85)
        for k, f in enumerate(seq):
            mix_bell(l, r, k * 0.055, 0.42, f, amp=0.26, pan=-0.45 + k * 0.22, brightness=1.05, shimmer=1.2)
        l, r = apply_stereo_reverb(l, r, wet=0.32, decay=0.55)
        write_and_master(l, r, os.path.join(SFX_DIR, f'gold_sparkle_0{i}.mp3'), target_peak_db=-3.0, bitrate='112k', lowpass_hz=13000)

    # Celebration Burst
    l, r = make_stereo(1.35)
    mix_velvet_kick(l, r, 0.0, 0.24, f_start=122.0, f_end=42.0, amp=0.50)
    mix_sweep_whoosh(l, r, 0.0, 0.45, f_start=300.0, f_end=2600.0, amp=0.22)
    for k in range(6):
        mix_coin_clink(l, r, 0.12 + k * 0.08, 0.34, 2040.0 + k * 190, amp=0.24, pan=-0.4 + k * 0.16)
    for k, f in enumerate([NOTES['C5'], NOTES['E5'], NOTES['G5'], NOTES['C6']]):
        mix_bell(l, r, 0.08 + k * 0.06, 0.70, f, amp=0.28, brightness=1.1, shimmer=0.9)
    l, r = apply_stereo_reverb(l, r, wet=0.30, decay=0.55)
    write_and_master(l, r, os.path.join(SFX_DIR, 'celebration_burst.mp3'), target_peak_db=-1.5, bitrate='128k', lowpass_hz=13000)

    # Reward Reveal
    l, r = make_stereo(1.05)
    mix_sweep_whoosh(l, r, 0.0, 0.36, f_start=260.0, f_end=1500.0, amp=0.20)
    for k, f in enumerate([NOTES['G4'], NOTES['B4'], NOTES['D5'], NOTES['G5']]):
        mix_harp_pluck(l, r, 0.14 + k * 0.06, 0.62, f, amp=0.32, pan=-0.3 + k * 0.2)
    mix_bell(l, r, 0.34, 0.62, NOTES['C6'], amp=0.30, brightness=1.0, shimmer=0.8)
    l, r = apply_stereo_reverb(l, r, wet=0.28, decay=0.5)
    write_and_master(l, r, os.path.join(SFX_DIR, 'reward_reveal.mp3'), target_peak_db=-2.0, bitrate='128k', lowpass_hz=12000)

    # Musical Transition
    l, r = make_stereo(1.20)
    mix_sweep_whoosh(l, r, 0.0, 0.85, f_start=180.0, f_end=1650.0, amp=0.24, pan_start=-0.5, pan_end=0.5)
    mix_warm_pad_chord(l, r, 0.12, 0.95, [NOTES['C4'], NOTES['G4'], NOTES['D5']], amp=0.24)
    mix_harp_pluck(l, r, 0.22, 0.65, NOTES['E5'], amp=0.24, pan=-0.2)
    mix_harp_pluck(l, r, 0.36, 0.65, NOTES['G5'], amp=0.24, pan=0.2)
    l, r = apply_stereo_reverb(l, r, wet=0.32, decay=0.55)
    write_and_master(l, r, os.path.join(SFX_DIR, 'music_transition.mp3'), target_peak_db=-2.5, bitrate='128k', lowpass_hz=11500)


# ============================================================================
# 4. SEAMLESS LOOPING MUSIC & CASINO AMBIENCE TRACKS
# ============================================================================
def build_music_and_ambience():
    print('\n--- Generating Seamless Looping Music & Casino Ambience ---')

    # A. Bonus-Round Background Music (16-bar / 108 BPM luxury Egyptian lounge groove, seamless loop)
    bpm = 108.0
    beat = 60.0 / bpm
    bars = 8
    xfade = beat * 2.0
    total_raw = bars * 4 * beat + xfade
    l, r = make_stereo(total_raw)
    prog = [
        ([NOTES['D3'], NOTES['A3'], NOTES['F4'], NOTES['C5']], NOTES['D2'], [NOTES['D5'], NOTES['F5'], NOTES['A5'], NOTES['G5']]),
        ([NOTES['Bb3'], NOTES['F4'], NOTES['A4'], NOTES['D5']], NOTES['Bb2'] if 'Bb2' in NOTES else NOTES['A2'], [NOTES['F5'], NOTES['E5'], NOTES['D5'], NOTES['C5']]),
        ([NOTES['G3'], NOTES['D4'], NOTES['F4'], NOTES['A4']], NOTES['G2'], [NOTES['D5'], NOTES['E5'], NOTES['F5'], NOTES['A5']]),
        ([NOTES['A3'], NOTES['E4'], NOTES['G4'], NOTES['C5']], NOTES['A2'], [NOTES['E5'], NOTES['G5'], NOTES['A5'], NOTES['E5']]),
    ]
    for bar in range(bars + 1):
        ch_notes, bass_f, arp = prog[bar % len(prog)]
        t_bar = bar * 4 * beat
        if t_bar >= total_raw - 0.1:
            break
        mix_warm_pad_chord(l, r, t_bar, 4.1 * beat, ch_notes, amp=0.22, lfo_hz=0.28)
        for b in range(4):
            tb = t_bar + b * beat
            if tb >= total_raw - 0.05:
                break
            if b in (0, 2):
                mix_velvet_kick(l, r, tb, 0.22, f_start=98.0, f_end=42.0, amp=0.34)
            if b == 0:
                mix_harp_pluck(l, r, tb, 1.4 * beat, bass_f * 2.0, amp=0.24, pan=-0.15)
            mix_shaker(l, r, tb + 0.5 * beat, 0.045, amp=0.10, pan=0.28 if b % 2 == 0 else -0.28, seed=bar * 10 + b)
            # Luxury celesta / harp rhythmic motif
            mix_harp_pluck(l, r, tb, 0.85 * beat, arp[b], amp=0.19, pan=-0.3 + b * 0.2)
            if b in (1, 3):
                mix_bell(l, r, tb + 0.5 * beat, 0.55 * beat, arp[(b + 1) % 4], amp=0.12, pan=0.25 - b * 0.15, brightness=0.8)
    l, r = apply_stereo_reverb(l, r, wet=0.26, decay=0.52)
    l, r = make_seamless_loop(l, r, xfade_sec=xfade)
    write_and_master(l, r, os.path.join(MUSIC_DIR, 'bonus_chamber_loop.mp3'), target_peak_db=-2.5, bitrate='128k', lowpass_hz=12500, is_loop=True)

    # B. High-Energy Free-Spins Background Music (8-bar / 124 BPM kinetic Vegas pulse, seamless loop)
    bpm = 124.0
    beat = 60.0 / bpm
    bars = 8
    xfade = beat * 2.0
    total_raw = bars * 4 * beat + xfade
    l, r = make_stereo(total_raw)
    fs_prog = [
        ([NOTES['C3'], NOTES['G3'], NOTES['E4'], NOTES['B4']], NOTES['C2'], [NOTES['C5'], NOTES['E5'], NOTES['G5'], NOTES['B5'], NOTES['C6'], NOTES['G5'], NOTES['E5'], NOTES['D5']]),
        ([NOTES['A2'], NOTES['E3'], NOTES['C4'], NOTES['G4']], NOTES['A2'], [NOTES['A4'], NOTES['C5'], NOTES['E5'], NOTES['G5'], NOTES['A5'], NOTES['E5'], NOTES['C5'], NOTES['E5']]),
        ([NOTES['F2'], NOTES['C3'], NOTES['A3'], NOTES['E4']], NOTES['F2'], [NOTES['F4'], NOTES['A4'], NOTES['C5'], NOTES['E5'], NOTES['G5'], NOTES['E5'], NOTES['C5'], NOTES['A4']]),
        ([NOTES['G2'], NOTES['D3'], NOTES['B3'], NOTES['F4']], NOTES['G2'], [NOTES['G4'], NOTES['B4'], NOTES['D5'], NOTES['G5'], NOTES['B5'], NOTES['G5'], NOTES['D5'], NOTES['B4']]),
    ]
    for bar in range(bars + 1):
        ch_notes, bass_f, arp8 = fs_prog[bar % len(fs_prog)]
        t_bar = bar * 4 * beat
        if t_bar >= total_raw - 0.1:
            break
        mix_warm_pad_chord(l, r, t_bar, 4.05 * beat, ch_notes, amp=0.21, lfo_hz=0.45)
        for b in range(4):
            tb = t_bar + b * beat
            if tb >= total_raw - 0.05:
                break
            # Four-on-the-floor warm casino pulse kick
            mix_velvet_kick(l, r, tb, 0.17, f_start=112.0, f_end=44.0, amp=0.42 if b in (0, 2) else 0.32)
            # Off-beat silky shaker & rim
            mix_shaker(l, r, tb + 0.5 * beat, 0.042, amp=0.14, pan=-0.35 if b % 2 == 0 else 0.35, seed=100 + bar * 8 + b)
            if b in (1, 3):
                mix_wood_click(l, r, tb, 0.04, 520.0, amp=0.16, pan=0.22 if b == 1 else -0.22, metallic=0.25)
            # 8th-note kinetic harp + sparkle arpeggio
            for sub in range(2):
                ts = tb + sub * 0.5 * beat
                if ts >= total_raw - 0.05:
                    break
                f_note = arp8[(b * 2 + sub) % len(arp8)]
                pan = -0.38 + ((b * 2 + sub) / 7.0) * 0.76
                mix_harp_pluck(l, r, ts, 0.52 * beat, f_note, amp=0.21, pan=pan)
                if sub == 0:
                    mix_bell(l, r, ts, 0.45 * beat, f_note, amp=0.13, pan=-pan * 0.5, brightness=0.95)
    l, r = apply_stereo_reverb(l, r, wet=0.24, decay=0.48)
    l, r = make_seamless_loop(l, r, xfade_sec=xfade)
    write_and_master(l, r, os.path.join(MUSIC_DIR, 'free_spins_energy_loop.mp3'), target_peak_db=-2.0, bitrate='128k', lowpass_hz=13500, is_loop=True)

    # C. Jackpot Celebration Music (4-bar / 128 BPM jubilant golden casino celebration loop)
    bpm = 128.0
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
        mix_warm_pad_chord(l, r, t_bar, 4.0 * beat, ch_notes, amp=0.24, lfo_hz=0.5)
        mix_brass_swell(l, r, t_bar, 1.8 * beat, br1, amp=0.22, pan=-0.26)
        mix_brass_swell(l, r, t_bar + 2.0 * beat, 1.9 * beat, br2, amp=0.22, pan=0.26)
        for b in range(4):
            tb = t_bar + b * beat
            if tb >= total_raw - 0.05:
                break
            mix_velvet_kick(l, r, tb, 0.16, f_start=118.0, f_end=42.0, amp=0.45)
            mix_shaker(l, r, tb + 0.5 * beat, 0.04, amp=0.14, pan=0.3 if b % 2 else -0.3, seed=300 + bar * 4 + b)
            mix_bell(l, r, tb, 0.65 * beat, ch_notes[b % len(ch_notes)] * 2.0, amp=0.22, pan=-0.3 + b * 0.2, brightness=1.1, shimmer=0.8)
            mix_coin_clink(l, r, tb + 0.5 * beat, 0.25, 2150.0 + ((bar * 4 + b) % 4) * 230, amp=0.11, pan=0.35 - b * 0.22)
    l, r = apply_stereo_reverb(l, r, wet=0.28, decay=0.52)
    l, r = make_seamless_loop(l, r, xfade_sec=xfade)
    write_and_master(l, r, os.path.join(MUSIC_DIR, 'jackpot_celebration_loop.mp3'), target_peak_db=-1.8, bitrate='128k', lowpass_hz=13500, is_loop=True)

    # D. Subtle Casino Lounge Ambience (14-second seamless luxury room tone + distant crystalline shimmer)
    amb_raw = 14.0
    xfade_amb = 2.0
    l, r = make_stereo(amb_raw)
    rng = random.Random(777)
    two_pi = 2.0 * math.pi
    # Pink-ish warm luxury casino floor murmur (heavily low-passed brown/pink room air — calming & velvety)
    b0 = b1 = b2 = 0.0
    c0 = c1 = c2 = 0.0
    for i in range(len(l)):
        t = i / SAMPLE_RATE
        wl = rng.random() * 2.0 - 1.0
        wr = rng.random() * 2.0 - 1.0
        b0 = 0.996 * b0 + wl * 0.015
        b1 = 0.985 * b1 + wl * 0.025
        b2 = 0.940 * b2 + wl * 0.030
        c0 = 0.996 * c0 + wr * 0.015
        c1 = 0.985 * c1 + wr * 0.025
        c2 = 0.940 * c2 + wr * 0.030
        swell = 0.78 + 0.22 * math.sin(two_pi * (1.0 / (amb_raw - xfade_amb)) * t)
        # Ultra-subtle temple hall C2/G2 airy room resonance
        room = 0.035 * math.sin(two_pi * 65.41 * t) + 0.02 * math.sin(two_pi * 98.0 * t + 1.1)
        l[i] = (b0 + b1 * 0.6 + b2 * 0.25 + room) * swell
        r[i] = (c0 + c1 * 0.6 + c2 * 0.25 + room) * swell
    # Distant soft luxury floor sparkles / muffled glass-and-chime echoes
    amb_events = [
        (1.4, NOTES['C5'], -0.55),
        (3.6, NOTES['G5'], 0.50),
        (5.9, NOTES['E5'], -0.35),
        (8.2, NOTES['D5'], 0.45),
        (10.5, NOTES['G5'], -0.45),
    ]
    for t0, f, pan in amb_events:
        mix_bell(l, r, t0, 1.6, f, amp=0.055, pan=pan, brightness=0.45, shimmer=0.4)
    mix_coin_clink(l, r, 4.8, 0.35, 2200.0, amp=0.028, pan=0.65)
    mix_coin_clink(l, r, 9.7, 0.35, 2450.0, amp=0.025, pan=-0.65)
    l, r = apply_stereo_reverb(l, r, wet=0.42, decay=0.65)
    l, r = make_seamless_loop(l, r, xfade_sec=xfade_amb)
    write_and_master(l, r, os.path.join(AMBIENCE_DIR, 'casino_lounge_ambience.mp3'), target_peak_db=-8.0, bitrate='96k', lowpass_hz=3200, is_loop=True)


if __name__ == '__main__':
    print('============================================================')
    print('  CASINO AUDIO LIBRARY GENERATOR & FFMPEG MASTERING SUITE   ')
    print('============================================================')
    build_ui_and_spin_sfx()
    build_reward_sfx()
    build_extra_effects()
    build_music_and_ambience()
    try:
        os.rmdir(TMP_DIR)
    except OSError:
        pass
    print('\nDone! All audio assets generated and mastered successfully.')
