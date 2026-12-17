import asyncio, json, sys, edge_tts
VOICE = sys.argv[1] if len(sys.argv) > 1 else 'en-US-JennyNeural'
async def main():
    for i, (key, text) in enumerate(json.load(open('narration/script.json', encoding='utf8'))):
        await edge_tts.Communicate(text, VOICE, rate='+4%').save(f'narration/{i:02d}-{key}.mp3')
        print('ok', key)
asyncio.run(main())
