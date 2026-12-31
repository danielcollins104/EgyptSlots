#!/usr/bin/env python3
"""
Acoustic Felt & Warm Concert Piano Casino Audio Pipeline (Zero Pitch-Glide / Zero Twang)
- Zero frequency sweeps / pitch drops (eliminates all synthetic 'twang' / 'boing')
- Mechanical actions (clicks, spin, reel stops) use real damped felt/wood acoustic
  impulses with subtle stationary low-end warmth — never musical twang notes
- Musical rewards use pure stationary-pitch concert Rhodes / warm pad chords (<= 523 Hz)
- Mastered via ffmpeg with warm 2-pole low-pass EQ & gentle peak limiting.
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

NOTES = {
    'C2': 65.41, 'D2': 73.42, 'E2': 82.41, 'F2': 87.31, 'G2': 98.00, 'A2': 110.00, 'Bb2': 116.54, 'B2': 123.47,
    'C3': 130.81, 'D3': 146.83, 'Eb3': 155.56, 'E3': 164.81, 'F3': 174.61, 'G3': 196.00, 'A3': 220.00, 'Bb3': 233.08, 'B3': 246.94,
    'C4': 261.63, 'D4': 293.66, 'E4': 329.63, 'F4': 349.23, 'G4': 392.00, 'A4': 440.00, 'B4': 493.88,
    'C5': 523.25,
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


def mix_felt_thud(left, right, start_s, dur_s=0.055, body_hz=68.0, cutoff_alpha=0.045, amp=0.45, pan=0.0, seed=1):
    """Acoustic damped felt/wood cabinet thud — ZERO pitch sweep, ZERO synthetic twang/boing."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    if n <= 0:
        return
    two_pi = 2.0 * math.pi
    rng = random.Random(seed ^ (s0 + 17))
    atk = max(1, int(0.0035 * SAMPLE_RATE))
    lp1 = 0.0
    lp2 = 0.0
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        t = i / SAMPLE_RATE
        u = i / max(1, n - 1)
        env_atk = 0.5 - 0.5 * math.cos(math.pi * min(1.0, i / atk))
        # Damped organic noise impulse (wooden/felt contact)
        raw = rng.random() * 2.0 - 1.0
        lp1 += cutoff_alpha * (raw - lp1)
        lp2 += cutoff_alpha * (lp1 - lp2)
        wood_imp = lp2 * 3.8 * math.exp(-u * 8.5)
        # Soft stationary sub-body cushion (constant frequency — zero glide!)
        sub_body = math.sin(two_pi * body_hz * t) * 0.42 * math.exp(-u * 6.5)
        add_stereo_sample(left, right, idx, (wood_imp + sub_body) * amp * env_atk, pan)


def mix_warm_tone(left, right, start_s, dur_s, freq, amp=0.34, pan=0.0, overtone=0.08):
    """Stationary-pitch warm concert Rhodes / mellow sine tone (<= 523 Hz, zero glide)."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    if n <= 0 or freq < 30:
        return
    two_pi = 2.0 * math.pi
    atk = max(1, int(min(0.018, dur_s * 0.18) * SAMPLE_RATE))
    safe_f = min(524.0, freq)
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        t = i / SAMPLE_RATE
        env_atk = 0.5 - 0.5 * math.cos(math.pi * min(1.0, i / atk))
        e1 = math.exp(-t * (4.2 / max(0.12, dur_s)))
        e2 = math.exp(-t * (12.0 / max(0.12, dur_s)))
        val = math.sin(two_pi * safe_f * t) * e1
        if safe_f * 2.0 <= 800.0 and overtone > 0:
            val += overtone * math.sin(two_pi * safe_f * 2.0 * t) * e2
        add_stereo_sample(left, right, idx, val * amp * env_atk, pan)


def mix_warm_pad_chord(left, right, start_s, dur_s, freqs, amp=0.24, pan=0.0, lfo_hz=0.18):
    """Lush velvet low-mid Rhodes / cello-pad chord (pure stationary sine voices)."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    if n <= 0:
        return
    atk = max(1, int(min(0.45, dur_s * 0.28) * SAMPLE_RATE))
    rel = max(1, int(min(0.55, dur_s * 0.30) * SAMPLE_RATE))
    two_pi = 2.0 * math.pi
    per_voice = amp / max(1.0, math.sqrt(len(freqs)))
    for v_idx, f in enumerate(freqs):
        safe_f = min(440.0, f)
        v_pan = max(-0.55, min(0.55, pan + (v_idx - (len(freqs) - 1) * 0.5) * 0.15))
        det = 1.0 + (0.0008 if v_idx % 2 == 0 else -0.0008)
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
            trem = 0.93 + 0.07 * math.sin(two_pi * lfo_hz * t + v_idx)
            s = 0.82 * math.sin(two_pi * safe_f * t) + 0.18 * math.sin(two_pi * safe_f * det * t + 0.35)
            add_stereo_sample(left, right, idx, s * per_voice * env * trem, v_pan)


def mix_warm_horn_swell(left, right, start_s, dur_s, freq, amp=0.22, pan=0.0):
    """Mellow orchestral horn swell (stationary pitch, warm 1x + gentle 2x)."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    two_pi = 2.0 * math.pi
    atk = max(1, int(min(0.18, dur_s * 0.34) * SAMPLE_RATE))
    rel = max(1, int(min(0.24, dur_s * 0.36) * SAMPLE_RATE))
    safe_f = min(392.0, freq)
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
        bloom = 0.30 + 0.70 * min(1.0, t / max(0.14, dur_s * 0.45))
        val = 0.86 * math.sin(two_pi * safe_f * t) + 0.14 * bloom * math.sin(two_pi * safe_f * 2.0 * t)
        add_stereo_sample(left, right, idx, val * amp * env, pan)


def mix_silk_air_sweep(left, right, start_s, dur_s, amp=0.14, pan_start=-0.25, pan_end=0.25, seed=7):
    """Soft stationary-cutoff dark velvet air breath (no resonant whistle)."""
    s0 = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    rng = random.Random(s0 + seed)
    lp = lp2 = 0.0
    alpha = 0.035
    for i in range(n):
        idx = s0 + i
        if idx >= len(left):
            break
        u = i / max(1, n - 1)
        env = math.sin(math.pi * u) ** 1.7
        noise = rng.random() * 2.0 - 1.0
        lp += alpha * (noise - lp)
        lp2 += alpha * (lp - lp2)
        pan = pan_start + (pan_end - pan_start) * u
        add_stereo_sample(left, right, idx, lp2 * amp * env * 2.8, pan)


def apply_stereo_reverb(left, right, wet=0.20, decay=0.42):
    n = len(left)
    out_l = list(left)
    out_r = list(right)
    taps_l = [(1117, 0.42), (1693, 0.34), (2411, 0.26), (3329, 0.18)]
    taps_r = [(1231, 0.42), (1823, 0.34), (2579, 0.26), (3517, 0.18)]
    for delay, gain in taps_l:
        g = gain * wet * decay * 1.5
        prev = 0.0
        for i in range(delay, n):
            prev = prev * 0.74 + left[i - delay] * 0.26
            out_l[i] += prev * g
            out_r[i] += prev * g * 0.36
    for delay, gain in taps_r:
        g = gain * wet * decay * 1.5
        prev = 0.0
        for i in range(delay, n):
            prev = prev * 0.74 + right[i - delay] * 0.26
            out_r[i] += prev * g
            out_l[i] += prev * g * 0.36
    return out_l, out_r


def make_seamless_loop(left, right, xfade_sec=0.6):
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


def write_and_master(left, right, out_mp3, target_peak_db=-3.0, bitrate='128k', lowpass_hz=1200):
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

    af = f'highpass=f=34,lowpass=f={lowpass_hz}:poles=2,alimiter=limit=0.86:attack=5:release=60'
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
# 1. PURE ACOUSTIC FELT MECHANICAL INTERACTION & SPIN SFX (ZERO TWANG!)
# ============================================================================
def build_ui_and_spin_sfx():
    print('\n--- Generating Pure Acoustic Felt UI & Spin Mechanics SFX ---')

    # 5 Crisp Damped Felt UI Taps (pure acoustic impulse, zero pitched twang)
    for i, alpha in enumerate([0.055, 0.062, 0.048, 0.066, 0.052], 1):
        l, r = make_stereo(0.055)
        mix_felt_thud(l, r, 0.0, dur_s=0.034, body_hz=72.0 + i * 2, cutoff_alpha=alpha, amp=0.45, seed=10 + i)
        write_and_master(l, r, os.path.join(SFX_DIR, f'ui_click_0{i}.mp3'), target_peak_db=-7.0, bitrate='96k', lowpass_hz=750)

    # 3 Weighted Velvet Spin Button Presses (soft mechanical press, zero pitch drop)
    for i in range(1, 4):
        l, r = make_stereo(0.095)
        mix_felt_thud(l, r, 0.0, dur_s=0.068, body_hz=64.0 + i * 2, cutoff_alpha=0.042, amp=0.52, seed=20 + i)
        write_and_master(l, r, os.path.join(SFX_DIR, f'spin_click_0{i}.mp3'), target_peak_db=-5.5, bitrate='96k', lowpass_hz=650)

    # Bet Increase / Decrease (clean single warm tactile pulse, zero double-twang)
    for i, hz in enumerate([NOTES['C4'], NOTES['D4']], 1):
        l, r = make_stereo(0.14)
        mix_felt_thud(l, r, 0.0, dur_s=0.032, body_hz=74.0, cutoff_alpha=0.05, amp=0.28, seed=30 + i)
        mix_warm_tone(l, r, 0.004, 0.11, hz, amp=0.22, overtone=0.04)
        write_and_master(l, r, os.path.join(SFX_DIR, f'bet_up_0{i}.mp3'), target_peak_db=-6.0, bitrate='96k', lowpass_hz=900)

    for i, hz in enumerate([NOTES['A3'], NOTES['G3']], 1):
        l, r = make_stereo(0.14)
        mix_felt_thud(l, r, 0.0, dur_s=0.032, body_hz=66.0, cutoff_alpha=0.045, amp=0.28, seed=40 + i)
        mix_warm_tone(l, r, 0.004, 0.11, hz, amp=0.20, overtone=0.04)
        write_and_master(l, r, os.path.join(SFX_DIR, f'bet_down_0{i}.mp3'), target_peak_db=-6.5, bitrate='96k', lowpass_hz=850)

    # Menu Nav (4 soft velvet air / damped click variations) & Settings Toggle
    for i in range(1, 5):
        l, r = make_stereo(0.13)
        mix_silk_air_sweep(
            l, r, 0.0, 0.095 + (i % 2) * 0.012,
            amp=0.18,
            pan_start=-0.18 if i % 2 else 0.18,
            pan_end=0.18 if i % 2 else -0.18,
            seed=50 + i,
        )
        mix_felt_thud(l, r, 0.008, dur_s=0.035, body_hz=68.0 + i * 2.0, cutoff_alpha=0.048 + i * 0.003, amp=0.24, seed=55 + i)
        write_and_master(l, r, os.path.join(SFX_DIR, f'menu_nav_0{i}.mp3'), target_peak_db=-7.0, bitrate='96k', lowpass_hz=800)

    for i in range(1, 3):
        l, r = make_stereo(0.065)
        mix_felt_thud(l, r, 0.0, dur_s=0.036, body_hz=72.0 + i * 4, cutoff_alpha=0.058, amp=0.40, seed=60 + i)
        write_and_master(l, r, os.path.join(SFX_DIR, f'settings_toggle_0{i}.mp3'), target_peak_db=-7.0, bitrate='96k', lowpass_hz=750)

    # Spin Init (4 cushioned cabinet release + silk air variations — ZERO pitched twang!)
    for i in range(1, 5):
        l, r = make_stereo(0.20)
        mix_felt_thud(l, r, 0.0, dur_s=0.072 + (i % 2) * 0.006, body_hz=60.0 + i * 1.8, cutoff_alpha=0.036 + i * 0.002, amp=0.46, seed=70 + i)
        mix_silk_air_sweep(l, r, 0.015, 0.16, amp=0.16, pan_start=-0.20 if i % 2 else 0.16, pan_end=0.20 if i % 2 else -0.16, seed=75 + i)
        write_and_master(l, r, os.path.join(SFX_DIR, f'spin_init_0{i}.mp3'), target_peak_db=-6.5, bitrate='112k', lowpass_hz=680)

    # Reel Acceleration (whisper silk air)
    for i in range(1, 3):
        l, r = make_stereo(0.24)
        mix_silk_air_sweep(l, r, 0.0, 0.21, amp=0.16, seed=80 + i)
        write_and_master(l, r, os.path.join(SFX_DIR, f'reel_accel_0{i}.mp3'), target_peak_db=-8.5, bitrate='96k', lowpass_hz=650)

    # 3 Continuous Reel Spin Loops (silky soft velvet hum textures — zero ticks, zero pitch wobble)
    reel_loop_specs = [
        ('reel_spin_loop.mp3', 65.41, 8.0, 0.978, 2026),
        ('reel_spin_loop_02.mp3', 73.42, 9.0, 0.976, 2027),
        ('reel_spin_loop_03.mp3', 61.74, 7.0, 0.980, 2028),
    ]
    for fname, hum_hz, cycles, smooth, seed_val in reel_loop_specs:
        loop_raw_dur = 2.4
        l, r = make_stereo(loop_raw_dur)
        two_pi = 2.0 * math.pi
        rng = random.Random(seed_val)
        lp_l = lp_r = 0.0
        alpha_l = 1.0 - smooth
        for i in range(len(l)):
            t = i / SAMPLE_RATE
            hum = 0.12 * math.sin(two_pi * hum_hz * t)
            mod = 0.86 + 0.14 * math.sin(two_pi * (cycles / loop_raw_dur) * t)
            lp_l = lp_l * smooth + (rng.random() * 2.0 - 1.0) * alpha_l
            lp_r = lp_r * smooth + (rng.random() * 2.0 - 1.0) * alpha_l
            l[i] = (hum + lp_l * 0.22) * mod
            r[i] = (hum + lp_r * 0.22) * mod
        l, r = make_seamless_loop(l, r, xfade_sec=0.45)
        write_and_master(l, r, os.path.join(SFX_DIR, fname), target_peak_db=-12.0, bitrate='96k', lowpass_hz=520)

    # 8 Reel Stops (pure, satisfying damped wood-and-felt mechanical locks — NO pitched twang notes!)
    for i in range(1, 9):
        l, r = make_stereo(0.085)
        mix_felt_thud(
            l, r, 0.0, dur_s=0.060 + (i % 3) * 0.003,
            body_hz=58.0 + i * 2.1,
            cutoff_alpha=0.034 + i * 0.0032,
            amp=0.52,
            seed=90 + i,
        )
        write_and_master(l, r, os.path.join(SFX_DIR, f'reel_stop_0{i}.mp3'), target_peak_db=-5.0, bitrate='96k', lowpass_hz=580)

    # 2 High-Value / Wild Symbol Landings (warm bronze low-mid resonance layered over cabinet lock)
    for i, chord in enumerate([(NOTES['G3'], NOTES['D4']), (NOTES['A3'], NOTES['E4'])], 1):
        l, r = make_stereo(0.28)
        mix_felt_thud(l, r, 0.0, dur_s=0.068, body_hz=64.0, cutoff_alpha=0.042, amp=0.46, seed=96 + i)
        mix_warm_tone(l, r, 0.008, 0.22, chord[0], amp=0.22, pan=-0.08, overtone=0.06)
        mix_warm_tone(l, r, 0.022, 0.24, chord[1], amp=0.20, pan=0.08, overtone=0.06)
        l, r = apply_stereo_reverb(l, r, wet=0.14, decay=0.34)
        write_and_master(l, r, os.path.join(SFX_DIR, f'symbol_land_high_0{i}.mp3'), target_peak_db=-5.5, bitrate='112k', lowpass_hz=1050)

    # 3 Special Symbol Landings (soft damped thud + ONE single lush stationary chord bloom — NO two-note twang!)
    special_chords = [
        [NOTES['C3'], NOTES['G3'], NOTES['C4']],
        [NOTES['C3'], NOTES['G3'], NOTES['E4']],
        [NOTES['C3'], NOTES['G3'], NOTES['G4']],
    ]
    for i, ch in enumerate(special_chords, 1):
        l, r = make_stereo(0.45)
        mix_felt_thud(l, r, 0.0, dur_s=0.075, body_hz=62.0, cutoff_alpha=0.04, amp=0.46, seed=100 + i)
        mix_warm_pad_chord(l, r, 0.005, 0.40, ch, amp=0.26, lfo_hz=0.15)
        l, r = apply_stereo_reverb(l, r, wet=0.18, decay=0.38)
        write_and_master(l, r, os.path.join(SFX_DIR, f'symbol_land_special_0{i}.mp3'), target_peak_db=-4.0, bitrate='128k', lowpass_hz=1100)

    # Neutral Outcomes (single ultra-soft damped felt settle — NEVER two twangy notes)
    l, r = make_stereo(0.10)
    mix_felt_thud(l, r, 0.0, dur_s=0.055, body_hz=58.0, cutoff_alpha=0.032, amp=0.25, seed=110)
    write_and_master(l, r, os.path.join(SFX_DIR, 'outcome_loss_neutral.mp3'), target_peak_db=-11.0, bitrate='96k', lowpass_hz=500)

    l, r = make_stereo(0.26)
    mix_warm_pad_chord(l, r, 0.0, 0.24, [NOTES['C3'], NOTES['G3']], amp=0.22)
    write_and_master(l, r, os.path.join(SFX_DIR, 'outcome_breakeven.mp3'), target_peak_db=-7.5, bitrate='96k', lowpass_hz=850)

    l, r = make_stereo(0.24)
    mix_warm_pad_chord(l, r, 0.0, 0.22, [NOTES['C3'], NOTES['E3']], amp=0.20)
    write_and_master(l, r, os.path.join(SFX_DIR, 'outcome_partial_return.mp3'), target_peak_db=-8.5, bitrate='96k', lowpass_hz=800)


# ============================================================================
# 2. REWARD, WIN TIER & CELEBRATION SOUNDS (WARM STATIONARY RHODES CHORDS)
# ============================================================================
def build_reward_sfx():
    print('\n--- Generating Warm Concert Rhodes Reward & Celebration SFX ---')

    # Small Net Win (4 warm C4..C5 Rhodes motifs)
    small_motifs = [
        [NOTES['C4'], NOTES['E4'], NOTES['G4']],
        [NOTES['D4'], NOTES['E4'], NOTES['G4']],
        [NOTES['C4'], NOTES['D4'], NOTES['G4']],
        [NOTES['E4'], NOTES['G4'], NOTES['C5']],
    ]
    for i, notes in enumerate(small_motifs, 1):
        l, r = make_stereo(0.85)
        mix_warm_pad_chord(l, r, 0.0, 0.65, [NOTES['C3'], NOTES['G3']], amp=0.22)
        for k, f in enumerate(notes):
            mix_warm_tone(l, r, k * 0.085, 0.42, f, amp=0.28, pan=(k - 1) * 0.16, overtone=0.07)
        l, r = apply_stereo_reverb(l, r, wet=0.22, decay=0.42)
        write_and_master(l, r, os.path.join(SFX_DIR, f'win_small_0{i}.mp3'), target_peak_db=-5.2, bitrate='128k', lowpass_hz=1300)

    # Medium Net Win (4 warm layered Rhodes motifs)
    med_motifs = [
        [NOTES['C3'], NOTES['E3'], NOTES['G3'], NOTES['C4'], NOTES['E4'], NOTES['G4']],
        [NOTES['C3'], NOTES['G3'], NOTES['B3'], NOTES['C4'], NOTES['D4'], NOTES['G4']],
        [NOTES['E3'], NOTES['G3'], NOTES['C4'], NOTES['D4'], NOTES['E4'], NOTES['G4']],
        [NOTES['C3'], NOTES['D3'], NOTES['G3'], NOTES['B3'], NOTES['E4'], NOTES['C5']],
    ]
    for i, notes in enumerate(med_motifs, 1):
        l, r = make_stereo(1.50)
        mix_felt_thud(l, r, 0.0, dur_s=0.09, body_hz=65.41, cutoff_alpha=0.04, amp=0.38, seed=120 + i)
        mix_warm_pad_chord(l, r, 0.02, 1.25, [NOTES['C3'], NOTES['G3'], NOTES['E4'], NOTES['G4']], amp=0.24)
        for k, f in enumerate(notes):
            mix_warm_tone(l, r, 0.02 + k * 0.080, 0.52, f, amp=0.25, pan=-0.24 + (k / 5.0) * 0.48, overtone=0.08)
        l, r = apply_stereo_reverb(l, r, wet=0.24, decay=0.46)
        write_and_master(l, r, os.path.join(SFX_DIR, f'win_medium_0{i}.mp3'), target_peak_db=-3.8, bitrate='128k', lowpass_hz=1450)

    # Large Net Win (3 dramatic flourishes calibrated louder & richer than Medium Win)
    large_chords = [
        ([NOTES['C3'], NOTES['E3'], NOTES['G3'], NOTES['B3'], NOTES['C4'], NOTES['D4'], NOTES['E4'], NOTES['G4'], NOTES['C5']], [NOTES['C2'], NOTES['G2'], NOTES['C3'], NOTES['E3'], NOTES['G3'], NOTES['B3']]),
        ([NOTES['G3'], NOTES['C4'], NOTES['D4'], NOTES['E4'], NOTES['G4'], NOTES['A4'], NOTES['B4'], NOTES['C5']], [NOTES['C2'], NOTES['E2'], NOTES['G2'], NOTES['C3'], NOTES['G3']]),
        ([NOTES['C3'], NOTES['G3'], NOTES['A3'], NOTES['C4'], NOTES['E4'], NOTES['G4'], NOTES['A4'], NOTES['C5']], [NOTES['C2'], NOTES['F2'], NOTES['G2'], NOTES['C3'], NOTES['E3'], NOTES['G3']]),
    ]
    for i, (arp, chord) in enumerate(large_chords, 1):
        l, r = make_stereo(2.6)
        mix_felt_thud(l, r, 0.0, dur_s=0.11, body_hz=65.41, cutoff_alpha=0.042, amp=0.50, seed=130 + i)
        mix_felt_thud(l, r, 0.45, dur_s=0.10, body_hz=65.41, cutoff_alpha=0.040, amp=0.42, seed=135 + i)
        mix_warm_pad_chord(l, r, 0.0, 2.35, chord, amp=0.42)
        mix_warm_horn_swell(l, r, 0.04, 1.15, NOTES['C3'], amp=0.32, pan=-0.22)
        mix_warm_horn_swell(l, r, 0.06, 1.15, NOTES['G3'], amp=0.30, pan=0.22)
        mix_warm_horn_swell(l, r, 0.48, 1.65, NOTES['C4'], amp=0.32, pan=0.0)
        for k, f in enumerate(arp):
            mix_warm_tone(l, r, 0.03 + k * 0.084, 0.72, f, amp=0.30, pan=-0.34 + (k / max(1, len(arp) - 1)) * 0.68, overtone=0.09)
        l, r = apply_stereo_reverb(l, r, wet=0.28, decay=0.50)
        write_and_master(l, r, os.path.join(SFX_DIR, f'win_large_0{i}.mp3'), target_peak_db=-1.9, bitrate='128k', lowpass_hz=1600)

    # Mini Jackpot Fanfare (Emerald 20x — refined 1.85s luxury chime & warm horn bloom)
    l, r = make_stereo(1.85)
    mix_felt_thud(l, r, 0.0, dur_s=0.10, body_hz=65.41, cutoff_alpha=0.042, amp=0.44, seed=138)
    mix_warm_pad_chord(l, r, 0.04, 1.60, [NOTES['C3'], NOTES['G3'], NOTES['E4']], amp=0.30)
    mix_warm_horn_swell(l, r, 0.16, 1.25, NOTES['G3'], amp=0.24, pan=-0.16)
    mix_warm_horn_swell(l, r, 0.28, 1.25, NOTES['C4'], amp=0.24, pan=0.16)
    for k, f in enumerate([NOTES['C4'], NOTES['E4'], NOTES['G4'], NOTES['C5']]):
        mix_warm_tone(l, r, 0.06 + k * 0.11, 0.72, f, amp=0.28, pan=-0.26 + k * 0.17, overtone=0.08)
    l, r = apply_stereo_reverb(l, r, wet=0.26, decay=0.46)
    write_and_master(l, r, os.path.join(SFX_DIR, 'jackpot_mini.mp3'), target_peak_db=-2.4, bitrate='128k', lowpass_hz=1550)

    # Minor Jackpot Fanfare (Sapphire 50x — richer 2.55s regal brass ascent & arpeggio)
    l, r = make_stereo(2.55)
    mix_felt_thud(l, r, 0.0, dur_s=0.11, body_hz=65.41, cutoff_alpha=0.044, amp=0.48, seed=139)
    mix_felt_thud(l, r, 0.42, dur_s=0.10, body_hz=65.41, cutoff_alpha=0.042, amp=0.42, seed=143)
    mix_warm_pad_chord(l, r, 0.05, 2.25, [NOTES['C2'], NOTES['G2'], NOTES['C3'], NOTES['E3'], NOTES['G3'], NOTES['B3']], amp=0.34)
    for t0, dur, f in [(0.08, 0.42, NOTES['G3']), (0.34, 0.48, NOTES['C4']), (0.62, 0.65, NOTES['E4']), (0.92, 1.25, NOTES['G4'])]:
        mix_warm_horn_swell(l, r, t0, dur, f * 0.5, amp=0.25, pan=-0.20)
        mix_warm_horn_swell(l, r, t0 + 0.01, dur, f, amp=0.22, pan=0.20)
    for k, f in enumerate([NOTES['C4'], NOTES['D4'], NOTES['E4'], NOTES['G4'], NOTES['A4'], NOTES['C5']]):
        mix_warm_tone(l, r, 0.45 + k * 0.085, 0.78, f, amp=0.26, pan=-0.32 + k * 0.13, overtone=0.08)
    l, r = apply_stereo_reverb(l, r, wet=0.28, decay=0.50)
    write_and_master(l, r, os.path.join(SFX_DIR, 'jackpot_minor.mp3'), target_peak_db=-2.0, bitrate='160k', lowpass_hz=1600)

    # Major Jackpot Fanfare (Amethyst 150x+ — 3.8s regal suite)
    l, r = make_stereo(3.8)
    mix_felt_thud(l, r, 0.0, dur_s=0.12, body_hz=65.41, cutoff_alpha=0.045, amp=0.52, seed=140)
    mix_felt_thud(l, r, 0.45, dur_s=0.10, body_hz=65.41, cutoff_alpha=0.042, amp=0.44, seed=141)
    mix_felt_thud(l, r, 0.90, dur_s=0.12, body_hz=65.41, cutoff_alpha=0.045, amp=0.54, seed=142)
    fanfare = [
        (0.06, 0.36, NOTES['C4']),
        (0.28, 0.24, NOTES['G3']),
        (0.46, 0.42, NOTES['C4']),
        (0.70, 0.42, NOTES['E4']),
        (0.92, 0.65, NOTES['G4']),
        (1.22, 1.90, NOTES['C5']),
    ]
    for t0, dur, f in fanfare:
        mix_warm_horn_swell(l, r, t0, dur, f * 0.5, amp=0.28, pan=-0.22)
        mix_warm_horn_swell(l, r, t0 + 0.01, dur, f, amp=0.24, pan=0.22)
        mix_warm_tone(l, r, t0, dur + 0.35, f, amp=0.24, overtone=0.08)
    mix_warm_pad_chord(l, r, 0.85, 2.7, [NOTES['C2'], NOTES['G2'], NOTES['C3'], NOTES['E3'], NOTES['G3'], NOTES['B3'], NOTES['D4']], amp=0.36)
    gliss = [NOTES['C3'], NOTES['D3'], NOTES['E3'], NOTES['G3'], NOTES['A3'], NOTES['C4'], NOTES['D4'], NOTES['E4'], NOTES['G4'], NOTES['C5']]
    for k, f in enumerate(gliss):
        mix_warm_tone(l, r, 1.18 + k * 0.060, 0.80, f, amp=0.20, pan=-0.38 + (k / len(gliss)) * 0.76, overtone=0.07)
    l, r = apply_stereo_reverb(l, r, wet=0.30, decay=0.54)
    write_and_master(l, r, os.path.join(SFX_DIR, 'jackpot_major.mp3'), target_peak_db=-1.8, bitrate='160k', lowpass_hz=1650)

    # Grand Jackpot Composition (Ruby Crown 500x+ — monumental 5.2s multi-movement royal fanfare)
    l, r = make_stereo(5.2)
    for k, t_hit in enumerate([0.0, 0.42, 0.84, 1.26, 2.10]):
        mix_felt_thud(l, r, t_hit, dur_s=0.14, body_hz=65.41, cutoff_alpha=0.046, amp=0.56, seed=144 + k)
    mix_silk_air_sweep(l, r, 0.0, 0.90, amp=0.16, pan_start=-0.45, pan_end=0.45, seed=149)
    # Movement 1: Royal Call (C -> F -> G -> Cmaj9)
    grand_fanfare = [
        (0.06, 0.42, NOTES['C4']),
        (0.42, 0.42, NOTES['G3']),
        (0.82, 0.50, NOTES['C4']),
        (1.24, 0.58, NOTES['E4']),
        (1.66, 0.65, NOTES['G4']),
        (2.12, 2.55, NOTES['C5']),
    ]
    for t0, dur, f in grand_fanfare:
        mix_warm_horn_swell(l, r, t0, dur, f * 0.5, amp=0.32, pan=-0.28)
        mix_warm_horn_swell(l, r, t0 + 0.012, dur, f, amp=0.28, pan=0.28)
        mix_warm_tone(l, r, t0, dur + 0.45, f, amp=0.26, overtone=0.09)
    # Movement 2: Full Majestic Pad & Double Stereo Harp Cascade
    mix_warm_pad_chord(l, r, 0.80, 2.10, [NOTES['F2'], NOTES['C3'], NOTES['A3'], NOTES['E4']], amp=0.32)
    mix_warm_pad_chord(l, r, 2.05, 2.95, [NOTES['C2'], NOTES['G2'], NOTES['C3'], NOTES['E3'], NOTES['G3'], NOTES['B3'], NOTES['D4']], amp=0.42)
    grand_gliss = [NOTES['C3'], NOTES['D3'], NOTES['E3'], NOTES['G3'], NOTES['A3'], NOTES['C4'], NOTES['D4'], NOTES['E4'], NOTES['G4'], NOTES['A4'], NOTES['B4'], NOTES['C5']]
    for k, f in enumerate(grand_gliss):
        pan_l = -0.45 + (k / max(1, len(grand_gliss) - 1)) * 0.90
        mix_warm_tone(l, r, 1.85 + k * 0.065, 0.95, f, amp=0.22, pan=pan_l, overtone=0.08)
        mix_warm_tone(l, r, 2.90 + k * 0.055, 0.90, f, amp=0.18, pan=-pan_l * 0.8, overtone=0.07)
    l, r = apply_stereo_reverb(l, r, wet=0.34, decay=0.58)
    write_and_master(l, r, os.path.join(SFX_DIR, 'jackpot_grand.mp3'), target_peak_db=-1.6, bitrate='160k', lowpass_hz=1750)

    # Bonus Activation (3 distinctive D-minor / E-minor / Dorian chamber entry cues)
    bonus_act_specs = [
        ('bonus_activate.mp3', [NOTES['D2'], NOTES['A2'], NOTES['F3'], NOTES['C4']], [NOTES['D3'], NOTES['F3'], NOTES['A3'], NOTES['C4'], NOTES['E4'], NOTES['A4']], 150),
        ('bonus_activate_02.mp3', [NOTES['E2'], NOTES['B2'], NOTES['G3'], NOTES['D4']], [NOTES['E3'], NOTES['G3'], NOTES['B3'], NOTES['D4'], NOTES['E4'], NOTES['G4']], 152),
        ('bonus_activate_03.mp3', [NOTES['D2'], NOTES['A2'], NOTES['E3'], NOTES['C4']], [NOTES['D3'], NOTES['A3'], NOTES['C4'], NOTES['D4'], NOTES['F4'], NOTES['A4']], 154),
    ]
    for fname, pad_ch, arp_seq, seed_val in bonus_act_specs:
        l, r = make_stereo(2.0)
        mix_felt_thud(l, r, 0.0, dur_s=0.12, body_hz=62.0, cutoff_alpha=0.04, amp=0.50, seed=seed_val)
        mix_silk_air_sweep(l, r, 0.0, 0.55, amp=0.16, seed=seed_val + 1)
        mix_warm_pad_chord(l, r, 0.10, 1.70, pad_ch, amp=0.30)
        for k, f in enumerate(arp_seq):
            mix_warm_tone(l, r, 0.14 + k * 0.09, 0.72, f, amp=0.26, pan=-0.28 + k * 0.11, overtone=0.08)
        l, r = apply_stereo_reverb(l, r, wet=0.28, decay=0.50)
        write_and_master(l, r, os.path.join(SFX_DIR, fname), target_peak_db=-2.2, bitrate='128k', lowpass_hz=1450)

    # Free Spins Activation (2 high-energy royal transition suites)
    fs_act_specs = [
        ('free_spins_activate.mp3', [NOTES['C3'], NOTES['E3'], NOTES['G3'], NOTES['C4'], NOTES['D4'], NOTES['E4'], NOTES['G4'], NOTES['C5']], NOTES['C4'], NOTES['G4'], 160),
        ('free_spins_activate_02.mp3', [NOTES['G3'], NOTES['A3'], NOTES['C4'], NOTES['D4'], NOTES['E4'], NOTES['G4'], NOTES['A4'], NOTES['C5']], NOTES['E4'], NOTES['G4'], 165),
    ]
    for fname, fs_arp, h1, h2, seed_val in fs_act_specs:
        l, r = make_stereo(1.9)
        for k in range(3):
            mix_felt_thud(l, r, k * 0.16, dur_s=0.09, body_hz=65.41, cutoff_alpha=0.04, amp=0.42, seed=seed_val + k)
        for k, f in enumerate(fs_arp):
            mix_warm_tone(l, r, 0.10 + k * 0.072, 0.65, f, amp=0.26, pan=-0.32 + k * 0.09, overtone=0.08)
        mix_warm_horn_swell(l, r, 0.50, 1.20, h1, amp=0.24, pan=-0.16)
        mix_warm_horn_swell(l, r, 0.53, 1.20, h2, amp=0.20, pan=0.16)
        l, r = apply_stereo_reverb(l, r, wet=0.26, decay=0.48)
        write_and_master(l, r, os.path.join(SFX_DIR, fname), target_peak_db=-2.2, bitrate='128k', lowpass_hz=1500)

    # Multiplier Activation
    l, r = make_stereo(0.85)
    for k, f in enumerate([NOTES['C4'], NOTES['E4'], NOTES['G4'], NOTES['C5']]):
        mix_warm_tone(l, r, 0.02 + k * 0.065, 0.42, f, amp=0.26, pan=-0.22 + k * 0.15, overtone=0.08)
    l, r = apply_stereo_reverb(l, r, wet=0.22, decay=0.42)
    write_and_master(l, r, os.path.join(SFX_DIR, 'multiplier_activate.mp3'), target_peak_db=-2.8, bitrate='128k', lowpass_hz=1450)

    # Achievement Unlocked (3 warm celebratory completion variations in F / C / G major)
    ach_specs = [
        ('achievement_unlocked.mp3', [NOTES['F2'], NOTES['C3'], NOTES['A3']], [(0.0, NOTES['F3']), (0.11, NOTES['A3']), (0.22, NOTES['C4']), (0.35, NOTES['F4'])]),
        ('achievement_unlocked_02.mp3', [NOTES['C2'], NOTES['G2'], NOTES['E3']], [(0.0, NOTES['C3']), (0.11, NOTES['E3']), (0.22, NOTES['G3']), (0.35, NOTES['C4'])]),
        ('achievement_unlocked_03.mp3', [NOTES['G2'], NOTES['D3'], NOTES['B3']], [(0.0, NOTES['G3']), (0.11, NOTES['B3']), (0.22, NOTES['D4']), (0.35, NOTES['G4'])]),
    ]
    for fname, pad_ch, seq in ach_specs:
        l, r = make_stereo(1.35)
        mix_warm_pad_chord(l, r, 0.0, 1.05, pad_ch, amp=0.24)
        for k, (t0, f) in enumerate(seq):
            mix_warm_tone(l, r, t0, 0.58, f, amp=0.26, pan=-0.20 + k * 0.14, overtone=0.08)
        l, r = apply_stereo_reverb(l, r, wet=0.24, decay=0.46)
        write_and_master(l, r, os.path.join(SFX_DIR, fname), target_peak_db=-2.6, bitrate='128k', lowpass_hz=1350)

    # Collection Completed
    l, r = make_stereo(1.85)
    mix_felt_thud(l, r, 0.0, dur_s=0.10, body_hz=65.41, cutoff_alpha=0.04, amp=0.40, seed=170)
    mix_warm_pad_chord(l, r, 0.05, 1.60, [NOTES['C2'], NOTES['G2'], NOTES['C3'], NOTES['E3'], NOTES['G3']], amp=0.28)
    for k, f in enumerate([NOTES['G3'], NOTES['A3'], NOTES['C4'], NOTES['D4'], NOTES['E4'], NOTES['G4'], NOTES['C5']]):
        mix_warm_tone(l, r, 0.05 + k * 0.09, 0.68, f, amp=0.26, pan=-0.30 + k * 0.10, overtone=0.08)
    l, r = apply_stereo_reverb(l, r, wet=0.26, decay=0.48)
    write_and_master(l, r, os.path.join(SFX_DIR, 'collection_completed.mp3'), target_peak_db=-2.4, bitrate='128k', lowpass_hz=1450)

    # Special Event Completed
    l, r = make_stereo(1.95)
    mix_felt_thud(l, r, 0.0, dur_s=0.10, body_hz=65.41, cutoff_alpha=0.04, amp=0.42, seed=180)
    mix_warm_horn_swell(l, r, 0.04, 0.65, NOTES['G3'], amp=0.22, pan=-0.18)
    mix_warm_horn_swell(l, r, 0.30, 1.35, NOTES['C4'], amp=0.24, pan=0.0)
    mix_warm_horn_swell(l, r, 0.32, 1.35, NOTES['E4'], amp=0.20, pan=0.20)
    for k, f in enumerate([NOTES['C4'], NOTES['E4'], NOTES['G4'], NOTES['C5']]):
        mix_warm_tone(l, r, 0.16 + k * 0.09, 0.78, f, amp=0.24, pan=-0.26 + k * 0.17, overtone=0.07)
    l, r = apply_stereo_reverb(l, r, wet=0.26, decay=0.48)
    write_and_master(l, r, os.path.join(SFX_DIR, 'special_event_completed.mp3'), target_peak_db=-2.4, bitrate='128k', lowpass_hz=1500)


# ============================================================================
# 3. ADDITIONAL EFFECTS (SOFT, STATIONARY, ZERO TWANG)
# ============================================================================
def build_extra_effects():
    print('\n--- Generating Soft Warm Coin, Chime, Sparkle & Transition Effects ---')

    # 8 Warm Coin Collection Variations (pentatonic gold shimmer across subtle stereo micro-positions)
    coin_notes = [
        NOTES['C4'], NOTES['D4'], NOTES['E4'], NOTES['G4'],
        NOTES['A4'], NOTES['C5'], NOTES['E4'] * 1.003, NOTES['G4'] * 0.997,
    ]
    for i, cf in enumerate(coin_notes, 1):
        l, r = make_stereo(0.14)
        mix_warm_tone(l, r, 0.0, 0.105 + (i % 3) * 0.008, cf, amp=0.24, pan=-0.10 + ((i - 1) % 5) * 0.05, overtone=0.045)
        write_and_master(l, r, os.path.join(SFX_DIR, f'coin_collect_0{i}.mp3'), target_peak_db=-6.5, bitrate='96k', lowpass_hz=1000)

    for i, chord in enumerate([(NOTES['C4'], NOTES['E4'], NOTES['G4']), (NOTES['D4'], NOTES['G4'], NOTES['B4'])], 1):
        l, r = make_stereo(0.85)
        for k, f in enumerate(chord):
            mix_warm_tone(l, r, k * 0.05, 0.68, f, amp=0.24, pan=-0.16 + k * 0.16, overtone=0.07)
        l, r = apply_stereo_reverb(l, r, wet=0.24, decay=0.44)
        write_and_master(l, r, os.path.join(SFX_DIR, f'metallic_chime_0{i}.mp3'), target_peak_db=-4.0, bitrate='112k', lowpass_hz=1300)

    for i, seq in enumerate([
        [NOTES['C4'], NOTES['E4'], NOTES['G4'], NOTES['C5']],
        [NOTES['D4'], NOTES['E4'], NOTES['G4'], NOTES['B4']],
    ], 1):
        l, r = make_stereo(0.75)
        for k, f in enumerate(seq):
            mix_warm_tone(l, r, k * 0.06, 0.42, f, amp=0.20, pan=-0.24 + k * 0.16, overtone=0.06)
        l, r = apply_stereo_reverb(l, r, wet=0.24, decay=0.44)
        write_and_master(l, r, os.path.join(SFX_DIR, f'gold_sparkle_0{i}.mp3'), target_peak_db=-4.5, bitrate='112k', lowpass_hz=1350)

    l, r = make_stereo(1.20)
    mix_felt_thud(l, r, 0.0, dur_s=0.10, body_hz=65.41, cutoff_alpha=0.04, amp=0.44, seed=190)
    mix_silk_air_sweep(l, r, 0.0, 0.36, amp=0.14, seed=191)
    for k, f in enumerate([NOTES['C4'], NOTES['E4'], NOTES['G4'], NOTES['C5']]):
        mix_warm_tone(l, r, 0.06 + k * 0.06, 0.65, f, amp=0.24, pan=-0.22 + k * 0.15, overtone=0.08)
    l, r = apply_stereo_reverb(l, r, wet=0.26, decay=0.46)
    write_and_master(l, r, os.path.join(SFX_DIR, 'celebration_burst.mp3'), target_peak_db=-2.8, bitrate='128k', lowpass_hz=1450)

    l, r = make_stereo(0.90)
    mix_silk_air_sweep(l, r, 0.0, 0.28, amp=0.12, seed=192)
    mix_warm_pad_chord(l, r, 0.04, 0.78, [NOTES['C3'], NOTES['G3'], NOTES['C4'], NOTES['E4']], amp=0.26)
    l, r = apply_stereo_reverb(l, r, wet=0.22, decay=0.42)
    write_and_master(l, r, os.path.join(SFX_DIR, 'reward_reveal.mp3'), target_peak_db=-3.8, bitrate='128k', lowpass_hz=1250)

    l, r = make_stereo(1.05)
    mix_silk_air_sweep(l, r, 0.0, 0.65, amp=0.16, pan_start=-0.38, pan_end=0.38, seed=193)
    mix_warm_pad_chord(l, r, 0.08, 0.85, [NOTES['C3'], NOTES['G3'], NOTES['D4']], amp=0.26)
    l, r = apply_stereo_reverb(l, r, wet=0.26, decay=0.46)
    write_and_master(l, r, os.path.join(SFX_DIR, 'music_transition.mp3'), target_peak_db=-3.8, bitrate='128k', lowpass_hz=1200)


# ============================================================================
# 4. SEAMLESS LOOPING MUSIC & AMBIENCE (ZERO PITCH-SWEEP DRUMS / ZERO TWANG)
# ============================================================================
def build_music_and_ambience():
    print('\n--- Generating Deep Warm Seamless Music & Ambience ---')

    # A. Bonus-Round Background Music
    bpm = 104.0
    beat = 60.0 / bpm
    bars = 8
    xfade = beat * 2.0
    total_raw = bars * 4 * beat + xfade
    l, r = make_stereo(total_raw)
    prog = [
        ([NOTES['D2'], NOTES['A2'], NOTES['F3'], NOTES['C4']], [NOTES['D3'], NOTES['F3'], NOTES['A3'], NOTES['G3']]),
        ([NOTES['Bb2'], NOTES['F3'], NOTES['A3'], NOTES['D4']], [NOTES['F3'], NOTES['A3'], NOTES['D4'], NOTES['C4']]),
        ([NOTES['G2'], NOTES['D3'], NOTES['F3'], NOTES['A3']], [NOTES['D3'], NOTES['F3'], NOTES['A3'], NOTES['G3']]),
        ([NOTES['A2'], NOTES['E3'], NOTES['G3'], NOTES['C4']], [NOTES['E3'], NOTES['G3'], NOTES['C4'], NOTES['G3']]),
    ]
    for bar in range(bars + 1):
        ch_notes, melody = prog[bar % len(prog)]
        t_bar = bar * 4 * beat
        if t_bar >= total_raw - 0.1:
            break
        mix_warm_pad_chord(l, r, t_bar, 4.15 * beat, ch_notes, amp=0.28, lfo_hz=0.22)
        for b in range(4):
            tb = t_bar + b * beat
            if tb >= total_raw - 0.05:
                break
            if b in (0, 2):
                mix_felt_thud(l, r, tb, dur_s=0.09, body_hz=58.0, cutoff_alpha=0.032, amp=0.34, seed=200 + bar * 4 + b)
            mix_warm_tone(l, r, tb, 0.88 * beat, melody[b], amp=0.16, pan=-0.18 + b * 0.12, overtone=0.05)
    l, r = apply_stereo_reverb(l, r, wet=0.24, decay=0.46)
    l, r = make_seamless_loop(l, r, xfade_sec=xfade)
    write_and_master(l, r, os.path.join(MUSIC_DIR, 'bonus_chamber_loop.mp3'), target_peak_db=-3.2, bitrate='128k', lowpass_hz=1350)

    # A2. Celestial Temple / Guardian Bonus Background Music (2nd distinct bonus soundtrack in E Minor)
    bpm = 112.0
    beat = 60.0 / bpm
    bars = 8
    xfade = beat * 2.0
    total_raw = bars * 4 * beat + xfade
    l, r = make_stereo(total_raw)
    cel_prog = [
        ([NOTES['E2'], NOTES['B2'], NOTES['G3'], NOTES['D4']], [NOTES['E3'], NOTES['G3'], NOTES['B3'], NOTES['A3']]),
        ([NOTES['C2'], NOTES['G2'], NOTES['E3'], NOTES['B3']], [NOTES['G3'], NOTES['B3'], NOTES['D4'], NOTES['B3']]),
        ([NOTES['A2'], NOTES['E3'], NOTES['G3'], NOTES['C4']], [NOTES['E3'], NOTES['A3'], NOTES['C4'], NOTES['B3']]),
        ([NOTES['B2'], NOTES['G3'], NOTES['A3'], NOTES['D4']], [NOTES['G3'], NOTES['A3'], NOTES['B3'], NOTES['D4']]),
    ]
    for bar in range(bars + 1):
        ch_notes, melody = cel_prog[bar % len(cel_prog)]
        t_bar = bar * 4 * beat
        if t_bar >= total_raw - 0.1:
            break
        mix_warm_pad_chord(l, r, t_bar, 4.15 * beat, ch_notes, amp=0.27, lfo_hz=0.28)
        if bar % 2 == 0:
            mix_warm_horn_swell(l, r, t_bar, 2.2 * beat, ch_notes[1], amp=0.16, pan=-0.20)
        for b in range(4):
            tb = t_bar + b * beat
            if tb >= total_raw - 0.05:
                break
            mix_felt_thud(l, r, tb, dur_s=0.085, body_hz=60.0, cutoff_alpha=0.035, amp=0.36 if b in (0, 2) else 0.22, seed=250 + bar * 4 + b)
            mix_warm_tone(l, r, tb, 0.80 * beat, melody[b], amp=0.16, pan=-0.20 + b * 0.13, overtone=0.06)
    l, r = apply_stereo_reverb(l, r, wet=0.25, decay=0.47)
    l, r = make_seamless_loop(l, r, xfade_sec=xfade)
    write_and_master(l, r, os.path.join(MUSIC_DIR, 'bonus_celestial_overdrive_loop.mp3'), target_peak_db=-3.0, bitrate='128k', lowpass_hz=1400)

    # B. Free-Spins Background Music
    bpm = 120.0
    beat = 60.0 / bpm
    bars = 8
    xfade = beat * 2.0
    total_raw = bars * 4 * beat + xfade
    l, r = make_stereo(total_raw)
    fs_prog = [
        ([NOTES['C2'], NOTES['G2'], NOTES['E3'], NOTES['B3']], [NOTES['C4'], NOTES['E4'], NOTES['G4'], NOTES['E4']]),
        ([NOTES['A2'], NOTES['E3'], NOTES['C4'], NOTES['G4']], [NOTES['A3'], NOTES['C4'], NOTES['E4'], NOTES['C4']]),
        ([NOTES['F2'], NOTES['C3'], NOTES['A3'], NOTES['E4']], [NOTES['F3'], NOTES['A3'], NOTES['C4'], NOTES['A3']]),
        ([NOTES['G2'], NOTES['D3'], NOTES['B3'], NOTES['F4']], [NOTES['G3'], NOTES['B3'], NOTES['D4'], NOTES['B3']]),
    ]
    for bar in range(bars + 1):
        ch_notes, arp4 = fs_prog[bar % len(fs_prog)]
        t_bar = bar * 4 * beat
        if t_bar >= total_raw - 0.1:
            break
        mix_warm_pad_chord(l, r, t_bar, 4.10 * beat, ch_notes, amp=0.28, lfo_hz=0.34)
        for b in range(4):
            tb = t_bar + b * beat
            if tb >= total_raw - 0.05:
                break
            mix_felt_thud(l, r, tb, dur_s=0.08, body_hz=60.0, cutoff_alpha=0.036, amp=0.38 if b in (0, 2) else 0.28, seed=300 + bar * 4 + b)
            mix_warm_tone(l, r, tb, 0.65 * beat, arp4[b], amp=0.17, pan=-0.22 + b * 0.14, overtone=0.06)
    l, r = apply_stereo_reverb(l, r, wet=0.24, decay=0.46)
    l, r = make_seamless_loop(l, r, xfade_sec=xfade)
    write_and_master(l, r, os.path.join(MUSIC_DIR, 'free_spins_energy_loop.mp3'), target_peak_db=-2.8, bitrate='128k', lowpass_hz=1450)

    # C. Jackpot Celebration Music
    bpm = 124.0
    beat = 60.0 / bpm
    bars = 4
    xfade = beat * 1.5
    total_raw = bars * 4 * beat + xfade
    l, r = make_stereo(total_raw)
    jp_prog = [
        ([NOTES['C2'], NOTES['G2'], NOTES['E3'], NOTES['B3']], NOTES['C4'], NOTES['G4']),
        ([NOTES['F2'], NOTES['C3'], NOTES['A3'], NOTES['E4']], NOTES['A3'], NOTES['F4']),
        ([NOTES['G2'], NOTES['D3'], NOTES['B3'], NOTES['F4']], NOTES['B3'], NOTES['G4']),
        ([NOTES['C2'], NOTES['G2'], NOTES['E3'], NOTES['C4']], NOTES['C4'], NOTES['G4']),
    ]
    for bar in range(bars + 1):
        ch_notes, br1, br2 = jp_prog[bar % len(jp_prog)]
        t_bar = bar * 4 * beat
        if t_bar >= total_raw - 0.1:
            break
        mix_warm_pad_chord(l, r, t_bar, 4.05 * beat, ch_notes, amp=0.28, lfo_hz=0.38)
        mix_warm_horn_swell(l, r, t_bar, 1.85 * beat, br1, amp=0.22, pan=-0.22)
        mix_warm_horn_swell(l, r, t_bar + 2.0 * beat, 1.90 * beat, br2, amp=0.22, pan=0.22)
        for b in range(4):
            tb = t_bar + b * beat
            if tb >= total_raw - 0.05:
                break
            mix_felt_thud(l, r, tb, dur_s=0.08, body_hz=62.0, cutoff_alpha=0.038, amp=0.40, seed=400 + bar * 4 + b)
            mix_warm_tone(l, r, tb, 0.60 * beat, ch_notes[b % len(ch_notes)] * 2.0, amp=0.14, pan=-0.20 + b * 0.14, overtone=0.05)
    l, r = apply_stereo_reverb(l, r, wet=0.26, decay=0.48)
    l, r = make_seamless_loop(l, r, xfade_sec=xfade)
    write_and_master(l, r, os.path.join(MUSIC_DIR, 'jackpot_celebration_loop.mp3'), target_peak_db=-2.6, bitrate='128k', lowpass_hz=1550)

    # D. Subtle Casino Lounge Ambience (pure velvety warm room air)
    amb_raw = 14.0
    xfade_amb = 2.0
    l, r = make_stereo(amb_raw)
    rng = random.Random(777)
    two_pi = 2.0 * math.pi
    b0 = b1 = b2 = c0 = c1 = c2 = 0.0
    for i in range(len(l)):
        t = i / SAMPLE_RATE
        wl = rng.random() * 2.0 - 1.0
        wr = rng.random() * 2.0 - 1.0
        b0 = 0.996 * b0 + wl * 0.015
        b1 = 0.988 * b1 + wl * 0.020
        b2 = 0.960 * b2 + wl * 0.018
        c0 = 0.996 * c0 + wr * 0.015
        c1 = 0.988 * c1 + wr * 0.020
        c2 = 0.960 * c2 + wr * 0.018
        swell = 0.84 + 0.16 * math.sin(two_pi * (1.0 / (amb_raw - xfade_amb)) * t)
        room = 0.025 * math.sin(two_pi * 65.41 * t) + 0.015 * math.sin(two_pi * 98.0 * t + 1.1)
        l[i] = (b0 + b1 * 0.50 + b2 * 0.15 + room) * swell
        r[i] = (c0 + c1 * 0.50 + c2 * 0.15 + room) * swell
    l, r = make_seamless_loop(l, r, xfade_sec=xfade_amb)
    write_and_master(l, r, os.path.join(AMBIENCE_DIR, 'casino_lounge_ambience.mp3'), target_peak_db=-11.0, bitrate='96k', lowpass_hz=680)


if __name__ == '__main__':
    print('============================================================')
    print('  ACOUSTIC FELT & WARM PIANO AUDIO GENERATOR (ZERO TWANG)   ')
    print('============================================================')
    build_ui_and_spin_sfx()
    build_reward_sfx()
    build_extra_effects()
    build_music_and_ambience()
    try:
        os.rmdir(TMP_DIR)
    except OSError:
        pass
    print('\nDone! All zero-twang acoustic felt & warm piano assets generated.')
