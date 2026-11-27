import { useHealth } from '../lib/hooks.ts';
import { DICTATION_LANGUAGE, joinSpeech } from '../lib/dictation.ts';
import { dictationSupported, useDictation } from '../lib/useDictation.ts';

/**
 * Press to dictate into the text box beside it. Speech streams browser →
 * Deepgram; each settled segment is appended to `value` via `onChange`, and the
 * tentative words show beside the button until they settle.
 *
 * Renders nothing when DEEPGRAM_API_KEY isn't set or the page has no microphone.
 */
export function MicButton({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const { data: health } = useHealth();
  const dictation = useDictation({
    language: DICTATION_LANGUAGE,
    onFinal: (text) => onChange(joinSpeech(value, text)),
  });

  if (!health?.dictationConfigured || !dictationSupported()) return null;

  const busy = dictation.status === 'connecting' || dictation.status === 'stopping';
  return (
    <span className="mic">
      <button
        type="button"
        className={`btn ghost mic-button${dictation.listening ? ' live' : ''}`}
        onClick={dictation.toggle}
        disabled={busy}
        aria-label={dictation.listening ? 'Stop dictating' : 'Dictate'}
      >
        {dictation.listening ? '■ Stop' : busy ? '…' : '🎙 Speak'}
      </button>
      {dictation.interim && <span className="muted mic-interim">{dictation.interim}</span>}
      {dictation.error && <span className="error mic-error">{dictation.error}</span>}
    </span>
  );
}
