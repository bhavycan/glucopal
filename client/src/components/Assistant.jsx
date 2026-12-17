import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';

const SUGGESTIONS = ['My sugar is 142 after lunch', 'Will I go low today?', 'Why?', 'What if I eat pizza?', 'I took my metformin', 'How am I doing this week?'];
const pct = (v) => `${Math.round(v * 100)}%`;

/** The browser's speech recogniser, if it has one (Chrome, Edge, Safari). */
export function speechRecognition() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function speak(text) {
  try {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.03;
    window.speechSynthesis.speak(u);
  } catch { /* no speech output */ }
}

/** Tell open screens (Today, History) to reload after the assistant changed something. */
export const REFRESH_EVENT = 'glucopal:refresh';

/** "Ask GlucoPal": type or talk; an NLP model works out what you mean and does it. */
export default function Assistant() {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState([{ from: 'bot', text: 'Hi! Tell me a reading, a dose you took, or ask "will I go low?". Tap 🎙️ to talk.' }]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voice, setVoice] = useState(true);
  const navigate = useNavigate();
  const endRef = useRef(null);
  const recRef = useRef(null);
  const Rec = speechRecognition();

  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'end' }); }, [msgs, open]);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('glucopal:assistant', show);
    return () => window.removeEventListener('glucopal:assistant', show);
  }, []);

  async function send(raw) {
    const q = raw.trim();
    if (!q || busy) return;
    setText('');
    setMsgs((m) => [...m, { from: 'me', text: q }]);
    setBusy(true);
    try {
      const r = await api('/api/assistant', { method: 'POST', body: { text: q } });
      setMsgs((m) => [...m, { from: 'bot', text: r.reply, nlp: r, urgent: r.urgent }]);
      if (voice) speak(r.reply);
      if (r.refresh) window.dispatchEvent(new Event(REFRESH_EVENT));
      if (r.action?.type === 'navigate') setTimeout(() => { navigate(r.action.to); setOpen(false); }, 1400);
    } catch (e) {
      setMsgs((m) => [...m, { from: 'bot', text: e.message }]);
    } finally {
      setBusy(false);
    }
  }

  function listen() {
    if (!Rec) return;
    if (listening) { recRef.current?.stop(); return; }
    const rec = new Rec();
    rec.lang = 'en-IN';
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let finalText = '';
    rec.onresult = (e) => {
      const t = Array.from(e.results).map((r) => r[0].transcript).join(' ');
      setText(t);
      if (e.results[e.results.length - 1].isFinal) finalText = t;
    };
    rec.onend = () => { setListening(false); if (finalText) send(finalText); };
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  }

  return (
    <>
      <button className="assistant-fab" aria-label="Ask GlucoPal" onClick={() => setOpen(true)}>
        <span aria-hidden="true">✨</span>
      </button>
      {open && (
        <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="sheet assistant" role="dialog" aria-label="Ask GlucoPal">
            <div className="row">
              <h2 className="grow">Ask GlucoPal</h2>
              <button className={`pill-toggle ${voice ? 'on' : ''}`} onClick={() => setVoice((v) => !v)} aria-pressed={voice}>🔊 Voice</button>
              <button className="link-btn" onClick={() => setOpen(false)} aria-label="Close">✕</button>
            </div>
            <div className="chat" aria-live="polite">
              {msgs.map((m, i) => (
                <div key={i} className={`bubble ${m.from} ${m.urgent ? 'urgent' : ''}`}>
                  {m.text}
                  {m.nlp && (
                    <div className="nlp-tag" title={m.nlp.top.map((t) => `${t.label} ${pct(t.prob)}`).join('\n')}>
                      🧠 {m.nlp.label} · {pct(m.nlp.confidence)}
                      {m.nlp.entities?.medicine && <> · 💊 {m.nlp.entities.medicine.name}</>}
                      {m.nlp.entities?.glucose && <> · 🩸 {m.nlp.entities.glucose.mgDl}</>}
                      {m.nlp.entities?.food && <> · 🍽️ {m.nlp.entities.food.carbs} g</>}
                    </div>
                  )}
                </div>
              ))}
              {busy && <div className="bubble bot typing"><span /><span /><span /></div>}
              <div ref={endRef} />
            </div>
            <div className="suggest-row">
              {SUGGESTIONS.map((s) => <button key={s} className="pill-toggle" onClick={() => send(s)} disabled={busy}>{s}</button>)}
            </div>
            <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); send(text); }}>
              {Rec && (
                <button type="button" className={`btn mic ${listening ? 'live' : 'ghost'}`} onClick={listen} aria-label={listening ? 'Stop listening' : 'Talk'}>
                  🎙️
                </button>
              )}
              <input className="input grow" value={text} onChange={(e) => setText(e.target.value)} placeholder={listening ? 'Listening…' : 'Type or talk…'} aria-label="Message" />
              <button className="btn" type="submit" disabled={busy || !text.trim()}>Send</button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
