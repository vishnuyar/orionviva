// Voice intake talks to the browser speech API when the runtime exposes one.
// The lookup uses globalThis so this module stays inside the host boundary.
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

type SpeechHost = {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

function recognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const host = globalThis as SpeechHost;
  return host.SpeechRecognition ?? host.webkitSpeechRecognition ?? null;
}

export function speechIntakeAvailable(): boolean {
  return recognitionCtor() !== null;
}

export function listenForSpeech(onTranscript: (said: string) => void, onDone: () => void): (() => void) | null {
  const Ctor = recognitionCtor();
  if (!Ctor) return null;
  const recognition = new Ctor();
  recognition.lang = "en-US";
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  recognition.onresult = (event) => {
    const said = event.results[0]?.[0]?.transcript?.trim() ?? "";
    if (said) onTranscript(said);
  };
  recognition.onerror = () => onDone();
  recognition.onend = () => onDone();
  recognition.start();
  return () => recognition.stop();
}
