import { useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import { Mic, Paperclip } from "lucide-react";

export function HorizonIntake({
  askAvailable, voiceAvailable, voiceListening, voiceTranscript, voiceNote, working, attachAvailable,
  onAsk, onVoice, onVoiceStop, onVoiceCancel, onAttach,
}: {
  askAvailable: boolean;
  voiceAvailable: boolean;
  voiceListening: boolean;
  voiceTranscript: string;
  voiceNote: string;
  working: boolean;
  attachAvailable: boolean;
  onAsk: (question: string) => void;
  onVoice: () => void;
  onVoiceStop: () => void;
  onVoiceCancel: () => void;
  onAttach: () => void;
}) {
  const [question, setQuestion] = useState("");
  useEffect(() => {
    if (voiceListening) setQuestion(voiceTranscript);
  }, [voiceListening, voiceTranscript]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const said = question.trim();
    if (!said || working) return;
    if (voiceListening) onVoiceStop();
    onAsk(said);
    setQuestion("");
  }

  function onMic() {
    if (working) return;
    if (voiceListening) {
      const said = question.trim();
      onVoiceStop();
      if (said) {
        onAsk(said);
        setQuestion("");
      }
      return;
    }
    onVoice();
  }

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Escape" || !voiceListening) return;
    event.preventDefault();
    onVoiceCancel();
    setQuestion("");
  }

  const micLabel = voiceListening ? "Stop listening" : voiceAvailable ? "Ask by voice" : "Ask by voice";
  return <div className={voiceListening ? "horizon-intake horizon-intake-listening" : "horizon-intake"}>
    <form className={voiceListening ? "horizon-intake-form horizon-intake-form-listening" : "horizon-intake-form"} onSubmit={submit}>
      <label className="visually-hidden" htmlFor="horizon-question">Ask about this vault</label>
      <button className="horizon-attach" type="button" aria-label="Attach a statement" title="Attach a statement" aria-disabled={!attachAvailable || working} onClick={() => { if (!attachAvailable || working) return; onAttach(); }}><Paperclip className="horizon-attach-icon" /></button>
      <input id="horizon-question" value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={onKey} placeholder="Ask about this vault, or drop a statement anywhere" autoComplete="off" />
      <button className="horizon-voice" type="button" aria-label={micLabel} title={voiceListening ? "Stop listening" : "Ask by voice"} aria-disabled={working} onClick={onMic}><Mic className="horizon-voice-icon" /></button>
      <button className="horizon-ask" type="submit" aria-disabled={working || !question.trim() || (!askAvailable && !question.trim())}>Send</button>
    </form>
    {voiceListening ? <span className="horizon-status" role="status">Listening. Enter sends, Esc cancels.</span> : null}
    {voiceNote.trim() ? <p className="horizon-voice-note" role="status">{voiceNote}</p> : null}
  </div>;
}
