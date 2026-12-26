import { afterEach, describe, expect, it } from "vitest";
import { listenForSpeech, speechIntakeAvailable } from "./speechIntake";

type FakeResult = { transcript: string; isFinal?: boolean }[] & { isFinal?: boolean };

class FakeRecognition {
  static last: FakeRecognition | null = null;
  lang = "";
  interimResults = false;
  continuous = false;
  maxAlternatives = 1;
  onresult: ((event: { results: FakeResult[] }) => void) | null = null;
  onerror: ((event: { error?: string }) => void) | null = null;
  onend: (() => void) | null = null;
  start() { FakeRecognition.last = this; }
  stop() { this.onend?.(); }
}

const host = globalThis as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };

afterEach(() => {
  delete host.SpeechRecognition;
  delete host.webkitSpeechRecognition;
  FakeRecognition.last = null;
});

describe("speechIntake", () => {
  it("reports voice intake unavailable when the runtime exposes no speech API", () => {
    expect(speechIntakeAvailable()).toBe(false);
    expect(listenForSpeech({ onInterim() {}, onFinal() {}, onError() {}, onDone() {} })).toBeNull();
  });

  it("reports voice intake available when the runtime exposes SpeechRecognition", () => {
    host.SpeechRecognition = FakeRecognition;
    expect(speechIntakeAvailable()).toBe(true);
  });

  it("streams interim speech and reports a final transcript", () => {
    host.SpeechRecognition = FakeRecognition;
    const interim: string[] = [];
    const finals: string[] = [];
    const session = listenForSpeech({
      onInterim: (said) => interim.push(said),
      onFinal: (said) => finals.push(said),
      onError() {},
      onDone() {},
    });
    expect(session).not.toBeNull();
    expect(FakeRecognition.last?.interimResults).toBe(true);
    FakeRecognition.last?.onresult?.({ results: [Object.assign([{ transcript: "What is my" }], { isFinal: false })] });
    FakeRecognition.last?.onresult?.({ results: [Object.assign([{ transcript: "What is my net worth" }], { isFinal: true })] });
    expect(interim).toEqual(["What is my"]);
    expect(finals).toEqual(["What is my net worth"]);
  });

  it("reports a denied microphone without throwing", () => {
    host.SpeechRecognition = FakeRecognition;
    const reasons: string[] = [];
    listenForSpeech({ onInterim() {}, onFinal() {}, onError: (reason) => reasons.push(reason), onDone() {} });
    FakeRecognition.last?.onerror?.({ error: "not-allowed" });
    expect(reasons).toEqual(["denied"]);
  });

  it("does not deliver speech after cancel", () => {
    host.SpeechRecognition = FakeRecognition;
    const heard: string[] = [];
    const session = listenForSpeech({
      onInterim: (said) => heard.push(said),
      onFinal: (said) => heard.push(said),
      onError() {},
      onDone() {},
    });
    session?.cancel();
    FakeRecognition.last?.onresult?.({ results: [Object.assign([{ transcript: "Ignore this" }], { isFinal: true })] });
    expect(heard).toEqual([]);
  });
});
