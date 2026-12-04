# Origami's colour area has one ordinary slider per axis, each its own tab stop

`ogColorArea` is a pointer surface without keyboard semantics. Its keyboard and assistive-technology controls are two `ogColorAreaSlider` parts, one for x (saturation) and one for y (brightness or lightness), and each is its own tab stop. Each is an ordinary APG slider on its own axis: ArrowRight and ArrowUp raise its channel, ArrowLeft and ArrowDown lower it, PageUp and PageDown move it 10, rounded to a whole value and clamped, and Home and End set 0 and 100. No key edits the other axis, and no adjustment key moves focus. The axes are physical in right-to-left text, matching the plane. A screen reader that passes an arrow key through to the focused slider, as NVDA does in focus mode, therefore changes only the channel it announces.

## Considered options

- **One tab stop with spatial arrows (React Aria's model):** both sliders sit behind one tab stop, Up and Down edit y and Left and Right edit x, and focus moves to the slider of the edited axis. In NVDA's focus mode the reader passes the user's arrow through unchanged, so Up on Saturation changes brightness and moves focus to Brightness: the reader announced one channel and another changed (research-5, certain for NVDA when Up is passed through). The model also needed a Screen reader workflow gate whose VoiceOver delivery on CI was unproven.
- **One `role="slider"` for both axes:** ARIA's slider has one value, so a reader could announce and adjust only one channel.
- **Spatial arrows with no focus hand-off:** a key on one slider would change the other axis while the focused slider's value stays put, which a reader announces as no change.

## Consequences

The area takes two Tab presses to cross. ArrowUp on Saturation raises saturation rather than moving the colour up the plane. The readme says so and gives each axis its own focus cue, a guide line along the axis the arrows move. A press keeps focus on the axis slider that has it, or else focuses x, or y while there's no x slider. A browser that receives an increment accessibility action on a horizontal custom slider sends an arrow key that swaps in right-to-left: by the browser interface's direction in Safari (WebKit source) and by the slider's text direction in Chrome (Chromium source); VoiceOver's delivery of the action was not run in either. Where it swaps, increment sends ArrowLeft, which lowers saturation on the physical x axis. That and touch screen readers' adjust gestures are documented as unqualified, not designed for. The area's keys, pointer and commits live in `ColorAreaContext`, not in `ogSlider` (ADR 0021).

Evidence: research-5.md (NVDA focus-mode pass-through, VoiceOver's increment as trusted arrow keys from the WebKit source) and prototype-1.md (Q1: plain ArrowUp on Saturation changed brightness and handed focus off in three engines) in the 058a097e work evidence; loozo's decision for D4-C on 2026-12-03, superseding D4-A gated.
