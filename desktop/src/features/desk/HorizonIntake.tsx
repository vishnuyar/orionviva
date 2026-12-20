import { useState, type FormEvent } from "react";
import { Mic, Paperclip } from "lucide-react";

export function HorizonIntake({ askAvailable, voiceAvailable, voiceListening, working, attachAvailable, onAsk, onVoice, onAttach }: {
  askAvailable: boolean;
  voiceAvailable: boolean;
  voiceListening: boolean;
  working: boolean;
  attachAvailable: boolean;
  onAsk: (question: string) => void;
  onVoice: () => void;
  onAttach: () => void;
}) {
  const [question, setQuestion] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    const said = question.trim();
    if (!said || working) return;
    onAsk(said);
    setQuestion("");
  }
  return <div className="horizon-intake">
    <form className="horizon-intake-form" onSubmit={submit}>
      <label className="visually-hidden" htmlFor="horizon-question">Ask about this vault</label>
      <button className="horizon-attach" type="button" aria-label="Attach a statement" title="Attach a statement" aria-disabled={!attachAvailable || working} onClick={() => { if (!attachAvailable || working) return; onAttach(); }}><Paperclip className="horizon-attach-icon" /></button>
      <input id="horizon-question" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask about this vault, or drop a statement anywhere" autoComplete="off" />
      <button className="horizon-voice" type="button" aria-label={voiceAvailable ? (voiceListening ? "Listening" : "Ask by voice") : "Voice intake is unavailable in this runtime"} title={voiceAvailable ? "Ask by voice" : "Voice intake is unavailable in this runtime"} aria-disabled={!voiceAvailable || working} onClick={() => { if (!voiceAvailable || working) return; onVoice(); }}><Mic className="horizon-voice-icon" /></button>
      <button className="horizon-ask" type="submit" aria-disabled={working || !question.trim() || (!askAvailable && !question.trim())}>Send</button>
    </form>
    {voiceListening ? <span className="horizon-status" role="status">Listening for a question.</span> : null}
  </div>;
}
