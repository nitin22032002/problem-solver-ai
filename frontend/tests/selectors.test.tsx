import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { describe, expect, it, vi } from "vitest";

import { CustomSelect } from "@/components/ui/CustomSelect";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";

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
});
