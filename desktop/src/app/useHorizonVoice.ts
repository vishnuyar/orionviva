import { useEffect, useRef, useState } from "react";
import { listenForSpeech, speechIntakeAvailable, type SpeechSession } from "./speechIntake";

const UNAVAILABLE = "Voice intake is unavailable in this runtime.";
const DENIED = "Microphone permission was denied.";
const STOPPED = "Voice intake stopped.";

export function useHorizonVoice(blocked: boolean) {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [note, setNote] = useState("");
  const sessionRef = useRef<SpeechSession | null>(null);
  const available = speechIntakeAvailable();

  function halt() {
    sessionRef.current = null;
    setListening(false);
  }

  function cancel() {
    sessionRef.current?.cancel();
    halt();
    setTranscript("");
  }

  function stop() {
    sessionRef.current?.stop();
    halt();
  }

  function start() {
    if (blocked || listening) return;
    setNote("");
    if (!available) {
      setNote(UNAVAILABLE);
      return;
    }
    setTranscript("");
    setListening(true);
    const session = listenForSpeech({
      onInterim: setTranscript,
      onFinal: setTranscript,
      onError: (reason) => {
        halt();
        setNote(reason === "denied" ? DENIED : reason === "unavailable" ? UNAVAILABLE : STOPPED);
      },
      onDone: halt,
    });
    if (!session) {
      halt();
      setNote(UNAVAILABLE);
      return;
    }
    sessionRef.current = session;
  }

  useEffect(() => {
    if (!listening) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel();
    };
    globalThis.addEventListener("keydown", onKey, true);
    return () => globalThis.removeEventListener("keydown", onKey, true);
  }, [listening]);

  useEffect(() => () => { sessionRef.current?.cancel(); }, []);

  return { available, listening, transcript, note, start, stop, cancel };
}
