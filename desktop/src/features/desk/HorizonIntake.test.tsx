import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HorizonIntake } from "./HorizonIntake";

const base = {
  askAvailable: true,
  voiceAvailable: true,
  voiceListening: false,
  voiceTranscript: "",
  voiceNote: "",
  working: false,
  attachAvailable: true,
  onAsk: vi.fn(),
  onVoice: vi.fn(),
  onVoiceStop: vi.fn(),
  onVoiceCancel: vi.fn(),
  onAttach: vi.fn(),
};

describe("HorizonIntake", () => {
  it("streams the interim transcript into the question field while listening", () => {
    const view = render(<HorizonIntake {...base} voiceListening voiceTranscript="What is my net worth" />);
    expect(view.getByLabelText("Ask about this vault")).toHaveValue("What is my net worth");
    expect(view.container.querySelector(".horizon-intake-form-listening")).not.toBeNull();
    expect(view.getByRole("status")).toHaveTextContent("Listening. Enter sends, Esc cancels.");
  });

  it("submits the heard question when listening stops", () => {
    const onAsk = vi.fn();
    const onVoiceStop = vi.fn();
    const view = render(<HorizonIntake {...base} onAsk={onAsk} onVoiceStop={onVoiceStop} voiceListening voiceTranscript="What is my net worth" />);
    fireEvent.click(view.getByRole("button", { name: "Stop listening" }));
    expect(onVoiceStop).toHaveBeenCalled();
    expect(onAsk).toHaveBeenCalledWith("What is my net worth");
  });

  it("cancels listening on Escape without asking", () => {
    const onAsk = vi.fn();
    const onVoiceCancel = vi.fn();
    const view = render(<HorizonIntake {...base} onAsk={onAsk} onVoiceCancel={onVoiceCancel} voiceListening voiceTranscript="What is my net worth" />);
    fireEvent.keyDown(view.getByLabelText("Ask about this vault"), { key: "Escape" });
    expect(onVoiceCancel).toHaveBeenCalled();
    expect(onAsk).not.toHaveBeenCalled();
  });

  it("keeps the microphone usable and shows a terse note when voice is unavailable", () => {
    const onVoice = vi.fn();
    const view = render(<HorizonIntake {...base} voiceAvailable={false} voiceNote="Voice intake is unavailable in this runtime." onVoice={onVoice} />);
    const mic = view.getByRole("button", { name: "Ask by voice" });
    expect(mic).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.click(mic);
    expect(onVoice).toHaveBeenCalled();
    expect(view.getByText("Voice intake is unavailable in this runtime.")).toBeInTheDocument();
  });
});
