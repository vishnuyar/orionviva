// Voice intake talks to the browser speech API when the runtime exposes one.
// The lookup uses globalThis so this module stays inside the host boundary.
type SpeechResultLike = { transcript: string; isFinal?: boolean };
type SpeechResultListLike = ArrayLike<ArrayLike<SpeechResultLike> & { isFinal?: boolean }>;

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: SpeechResultListLike }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

type SpeechHost = {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

export type SpeechListenHandlers = {
  onInterim: (said: string) => void;
  onFinal: (said: string) => void;
  onError: (reason: "denied" | "unavailable" | "failed") => void;
  onDone: () => void;
};

export type SpeechSession = { stop: () => void; cancel: () => void };

function recognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const host = globalThis as SpeechHost;
  return host.SpeechRecognition ?? host.webkitSpeechRecognition ?? null;
}

export function speechIntakeAvailable(): boolean {
  return recognitionCtor() !== null;
}

function spokenText(results: SpeechResultListLike): { said: string; final: boolean } {
  let said = "";
  let final = false;
  for (let index = 0; index < results.length; index += 1) {
    const piece = results[index];
    const transcript = piece?.[0]?.transcript ?? "";
    said = `${said}${transcript}`;
    if (piece?.isFinal || piece?.[0]?.isFinal) final = true;
  }
  return { said: said.trim(), final };
}

function errorReason(error: string | undefined): "denied" | "unavailable" | "failed" {
  if (error === "not-allowed" || error === "service-not-allowed") return "denied";
  if (error === "audio-capture" || error === "network") return "unavailable";
  return "failed";
}

export function listenForSpeech(handlers: SpeechListenHandlers): SpeechSession | null {
  const Ctor = recognitionCtor();
  if (!Ctor) return null;
  const recognition = new Ctor();
  let cancelled = false;
  recognition.lang = "en-US";
  recognition.interimResults = true;
  recognition.continuous = true;
  recognition.maxAlternatives = 1;
  recognition.onresult = (event) => {
    if (cancelled) return;
    const heard = spokenText(event.results);
    if (!heard.said) return;
    if (heard.final) handlers.onFinal(heard.said);
    else handlers.onInterim(heard.said);
  };
  recognition.onerror = (event) => {
    if (cancelled) return;
    handlers.onError(errorReason(event.error));
  };
  recognition.onend = () => { if (!cancelled) handlers.onDone(); };
  try { recognition.start(); }
  catch { handlers.onError("unavailable"); handlers.onDone(); return null; }
  return {
    stop() { recognition.stop(); },
    cancel() { cancelled = true; recognition.stop(); },
  };
}
