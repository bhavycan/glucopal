"""Assemble the GlucoPal ad: the papercraft film + voice-over + ducked music + title overlays -> GlucoPal-AI-film.mp4.

Run from docs/video/:  python assemble.py
Needs ffmpeg. Inputs: film/frames/film.mp4 (rendered by the papercraft capture with --audio: picture + score + paper
sounds), narration/NN-*.mp3 (edge-tts voice-over, one per shot), overlays/*.png (make-overlays.mjs).
The shot timing below is the same formula as film/scene.js, from the narration lengths.
"""
import json, os, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
os.chdir(HERE)

def dur(path):
    return float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]).decode().strip())

script = json.load(open('narration/script.json', encoding='utf8'))
voices = [f'narration/{i:02d}-{key}.mp3' for i, (key, _) in enumerate(script)]
narr = [dur(v) for v in voices]

shots, t = [], 0.0
for i, d in enumerate(narr):
    lead = 2.2 if i == 0 else 0.6
    end = t + lead + d + 0.7 + (3.5 if i == len(narr) - 1 else 0)
    shots.append({'start': t, 'voice': t + lead, 'end': end})
    t = end
FILM = shots[-1]['end']

# overlays: (png, start, end)
over = [('overlays/title.png', shots[0]['voice'] + narr[0] - 1.9, shots[0]['end'] - 0.15)]
for i in range(1, 10):
    s = shots[i]
    over.append((f'overlays/lower-{i:02d}.png', s['voice'] + 0.25, min(s['end'] - 0.35, s['voice'] + 6.8)))
over.append(('overlays/end.png', shots[9]['voice'] + 9.3, FILM + 1))

cmd = ['ffmpeg', '-y', '-v', 'error', '-i', 'film/frames/film.mp4']
for v in voices: cmd += ['-i', v]
for png, _, _ in over: cmd += ['-loop', '1', '-t', f'{FILM:.2f}', '-i', png]

nv, f = len(voices), []
# video: overlays fade and slide in like a card laid down
base = '[0:v]fade=t=in:st=0:d=0.6'
f.append(f'{base}[v0]')
for k, (_, a, b) in enumerate(over):
    idx = 1 + nv + k
    f.append(f'[{idx}:v]format=rgba,fade=t=in:st={a:.2f}:d=0.45:alpha=1,fade=t=out:st={b - 0.45:.2f}:d=0.45:alpha=1[o{k}]')
    x = f"-90*pow(1-min(1\\,max(0\\,(t-{a:.2f})/0.6))\\,3)"
    f.append(f"[v{k}][o{k}]overlay=x='{x}':y=0:enable='between(t,{a:.2f},{b:.2f})'[v{k + 1}]")
f.append(f'[v{len(over)}]fade=t=out:st={FILM - 1.2:.2f}:d=1.2[vout]')
# audio: each line at its shot's voice cue; the score and paper ducked under the voice
for i in range(nv):
    ms = int(shots[i]['voice'] * 1000)
    f.append(f'[{i + 1}:a]aresample=48000,aformat=channel_layouts=stereo,adelay={ms}|{ms},volume=1.0[n{i}]')
f.append(''.join(f'[n{i}]' for i in range(nv)) + f'amix=inputs={nv}:normalize=0:duration=longest,apad,atrim=0:{FILM:.2f},asplit=2[nar][key]')
f.append('[0:a]aresample=48000,volume=0.9[bed]')
f.append('[bed][key]sidechaincompress=threshold=0.02:ratio=5:attack=25:release=450:makeup=1[duck]')
f.append(f'[duck][nar]amix=inputs=2:normalize=0:weights=1 1.6,afade=t=out:st={FILM - 1.5:.2f}:d=1.5,loudnorm=I=-16:TP=-1.5:LRA=11[aout]')

cmd += ['-filter_complex', ';'.join(f), '-map', '[vout]', '-map', '[aout]', '-t', f'{FILM:.2f}',
        '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
        '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', 'GlucoPal-AI-film.mp4']
print(f'film {FILM:.1f} s, {len(over)} overlays, {nv} voice lines')
subprocess.run(cmd, check=True)
print('wrote', os.path.join(HERE, 'GlucoPal-AI-film.mp4'))
