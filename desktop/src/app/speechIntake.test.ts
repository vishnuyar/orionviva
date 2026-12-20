import { afterEach, describe, expect, it } from "vitest";
import { speechIntakeAvailable } from "./speechIntake";

const host = globalThis as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };

afterEach(() => {
  delete host.SpeechRecognition;
  delete host.webkitSpeechRecognition;
});

describe("speechIntake", () => {
  it("reports voice intake unavailable when the runtime exposes no speech API", () => {
    expect(speechIntakeAvailable()).toBe(false);
  });

  it("reports voice intake available when the runtime exposes SpeechRecognition", () => {
    host.SpeechRecognition = class { start() {} stop() {} };
    expect(speechIntakeAvailable()).toBe(true);
  });
});
