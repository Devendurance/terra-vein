#!/usr/bin/env python3
"""Generate TERRAVEIN audio via ElevenLabs (music, sfx, one voice line).
Key read from ~/.hermes/.env (same method as ~/chog-royale-demo render_all.py). Never printed."""
import json, os, sys, urllib.request, urllib.error

KEY = open(os.path.expanduser('~/.hermes/.env')).read().split('ELEVENLABS_API_KEY=')[1].split()[0].strip().strip('"').strip("'")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def post(path, payload, out):
    data = json.dumps(payload).encode()
    req = urllib.request.Request('https://api.elevenlabs.io' + path, data=data, method='POST',
        headers={'xi-api-key': KEY, 'Content-Type': 'application/json', 'Accept': 'audio/mpeg'})
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            blob = r.read()
        if len(blob) < 2000 or blob[:3] not in (b'ID3', b'\xff\xfb', b'\xff\xf3', b'\xff\xf2'):
            print(f'WARN {out}: suspicious {len(blob)}B head={blob[:60]!r}'); return False
        open(os.path.join(ROOT, out), 'wb').write(blob)
        print(f'OK {out} {len(blob)//1024} KiB'); return True
    except urllib.error.HTTPError as e:
        print(f'FAIL {out} HTTP {e.code}: {e.read()[:300]!r}'); return False
    except Exception as e:
        print(f'FAIL {out}: {type(e).__name__} {e}'); return False

jobs = [
    ('/v1/music/compose', {
        'prompt': 'Enchanting fantasy-adventure video game menu music, warm orchestral strings, gentle harp arpeggios, soft flute melody, hopeful magical dawn feeling, instrumental, loopable, no vocals, no drums',
        'music_length_ms': 30000, 'force_instrumental': True, 'model_id': 'music_v1'},
     'assets/music/menu-day.mp3'),
    ('/v1/music/compose', {
        'prompt': 'Dark mysterious fantasy video game night ambience, low string drone, sparse music-box notes, deep cavern mood, slow tension, instrumental, loopable, no vocals, no drums',
        'music_length_ms': 30000, 'force_instrumental': True, 'model_id': 'music_v1'},
     'assets/music/night.mp3'),
    ('/v1/sound-generation', {
        'text': 'A huge terrifying underground golem monster roaring and slamming stone fists, deep gravelly roar with crumbling rocks, video game boss intro',
        'duration_seconds': 4, 'prompt_influence': 0.6},
     'assets/sfx/boss-roar.mp3'),
    ('/v1/sound-generation', {
        'text': 'Short triumphant fantasy victory sting, bright harp glissando and warm brass chord, video game win fanfare',
        'duration_seconds': 3, 'prompt_influence': 0.5},
     'assets/sfx/victory.mp3'),
    ('/v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb', {
        'text': "Wanderer. The vein runs deep, and night is coming. Chop wood, raise a shelter, carry light down below... and whatever you summon down there, summon it ready.",
        'model_id': 'eleven_multilingual_v2',
        'voice_settings': {'stability': 0.45, 'similarity_boost': 0.8}},
     'assets/sfx/wren-greeting.mp3'),
]
for path, payload, out in jobs:
    post(path, payload, out)
print('done')
