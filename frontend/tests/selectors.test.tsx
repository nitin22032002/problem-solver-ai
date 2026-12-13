import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { describe, expect, it, vi } from "vitest";

import { CustomSelect } from "@/components/ui/CustomSelect";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import {
  MicButton,
  SpeakButton,
  detectSpeechLanguage,
  mapLanguageToSttLocale,
  pickVoice,
  splitSpeechChunks,
  transliterateHinglishForSpeech,
} from "@/components/VoiceControls";
import {
  REFLECTION_CATEGORIES,
  getReflectionCategory,
  getReflectionPrompt,
} from "@/lib/constants";

describe("Interactive selectors", () => {
  it("filters and selects options in CustomSelect", () => {
    const onChange = vi.fn();
    render(
      <CustomSelect
        id="chapter"
        value="ch1"
        searchable
        options={[
          { value: "ch1", label: "Chapter 1 · Arjuna's Dilemma", badge: "47 v." },
          { value: "ch2", label: "Chapter 2 · Sankhya Yoga", badge: "72 v." },
        ]}
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Chapter 1/i }));
    const search = screen.getByPlaceholderText("Filter options…");
    fireEvent.change(search, { target: { value: "Sankhya" } });

    expect(screen.queryByRole("option", { name: /Chapter 1/i })).toBeNull();
    fireEvent.click(screen.getByRole("option", { name: /Chapter 2/i }));
    expect(onChange).toHaveBeenCalledWith("ch2");
  });

  it("changes selected option in SegmentedControl and toggles ToggleSwitch", () => {
    const onSegChange = vi.fn();
    const onToggle = vi.fn();
    render(
      <div>
        <SegmentedControl
          ariaLabel="Language"
          value="en"
          options={[
            { value: "en", label: "English" },
            { value: "hinglish", label: "Hinglish" },
          ]}
          onChange={onSegChange}
        />
        <ToggleSwitch
          id="mem"
          checked={false}
          onChange={onToggle}
          label="Enable personal memory"
        />
      </div>,
    );

    fireEvent.click(screen.getByRole("radio", { name: "Hinglish" }));
    expect(onSegChange).toHaveBeenCalledWith("hinglish");

    fireEvent.click(screen.getByRole("switch"));
    expect(onToggle).toHaveBeenCalledWith(true);
  });

  it("renders crisp SVG SpeakButton and MicButton controls", () => {
    render(
      <div>
        <SpeakButton
          text="कर्मण्येवाधिकारस्ते मा फलेषु कदाचन"
          language="sa"
          label="Listen Shloka"
        />
        <MicButton language="en" onTranscript={vi.fn()} />
      </div>,
    );

    const speakBtn = screen.getByRole("button", { name: "Listen Shloka" });
    expect(speakBtn.querySelector("svg")).not.toBeNull();

    const micBtn = screen.getByRole("button", { name: "Speak question" });
    expect(micBtn.querySelector("svg")).not.toBeNull();

    expect(mapLanguageToSttLocale("hinglish")).toBe("hi-IN");
    expect(mapLanguageToSttLocale("hi")).toBe("hi-IN");
    expect(mapLanguageToSttLocale("en")).toBe("en-IN");

    const switchBtn = screen.getByRole("button", {
      name: /Switch mic listening language/i,
    });
    expect(switchBtn.textContent).toBe("EN");
    fireEvent.click(switchBtn);
    expect(switchBtn.textContent).toBe("HI");

    const speedBtn = screen.getByRole("button", { name: /Speech speed/i });
    expect(speedBtn.textContent).toBe("0.85x");
    fireEvent.click(speedBtn);
    expect(speedBtn.textContent).toBe("1x");
    fireEvent.click(speedBtn);
    expect(speedBtn.textContent).toBe("0.75x");

    const voices = [
      { name: "Microsoft David - English (United States)", lang: "en-US", localService: true },
      { name: "Google US English", lang: "en-US", localService: false },
      { name: "Microsoft Neerja Online (Natural) - English (India)", lang: "en-IN", localService: false },
      { name: "Microsoft Hemant - Hindi (India)", lang: "hi-IN", localService: true },
      { name: "Microsoft Swara Online (Natural) - Hindi (India)", lang: "hi-IN", localService: false },
    ] as SpeechSynthesisVoice[];

    expect(pickVoice(voices, "en")?.name).toContain("Neerja");
    expect(pickVoice(voices, "hi")?.name).toContain("Swara");
    expect(pickVoice(voices, "hinglish")?.name).toContain("Swara");
    expect(pickVoice([voices[0]], "hi")).toBeNull();

    expect(
      detectSpeechLanguage("Aapka yeh dukh samajhna bilkul swabhavik hai.", "en"),
    ).toBe("hinglish");
    expect(detectSpeechLanguage("कर्मण्येवाधिकारस्ते", "en")).toBe("hi");
    expect(transliterateHinglishForSpeech("Aapka yeh dukh samajhna hai")).toBe(
      "आपका यह दुख समझना है",
    );

    const chunks = splitSpeechChunks(
      "First sentence about calm action. Second sentence explaining Bhagavad Gita 2.47 in depth with practical steps for daily life and focus.",
      70,
    );
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0]).toBe("First sentence about calm action.");

    expect(REFLECTION_CATEGORIES).toHaveLength(6);
    const fear = getReflectionCategory("fear");
    expect(fear?.label).toBe("Fear & Uncertainty");
    expect(getReflectionPrompt(fear!, "hinglish")).toContain("uncertainty");
    expect(getReflectionCategory("unknown")).toBeNull();
  });
});
