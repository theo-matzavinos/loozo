# Origami channel sliders compose `ogSlider`, while the colour area has its own engine

`ogColorSlider` is an `ogSlider` with replacement Options: its value is a write-through projection of one channel of the picker's colour, and its Track and Thumb are the Slider's own, so keys, pointer dragging, Page distances, RTL, commits (SPEC section 29) and hydration replay come from one engine. Inside an `ogColorPicker` a package-private `ɵOrigamiSliderPart` token from `/slider` carries the picker's readonly and invalid state to the composed Slider: its Thumb then joins no Field, since the picker is the Field's control, and its writable policy reads the picker's readonly. A standalone colour slider gets no token and keeps the Slider's own Field membership and form readonly. The two-dimensional `ogColorArea` (slice 2) has its own gesture engine in `/color`, because a press there writes two channels at once.

## Considered options

- **Copy the slider engine into `/color`**: about 1,400 lines of pointer, replay and commit rules duplicated, which would drift from section 29.
- **Map the picker's readonly to the Slider's `disabled`**: needs no `/slider` change, but readonly would remove the Thumb's tab stop and announce it disabled, and the Thumb would register with the surrounding Field as a second control next to the picker.
- **A `/slider` write-admission hook** so the Slider asks the picker before it commits (an 89-line prototype): commits already follow section 29's rule that a replacement which keeps the old value still commits once, so the hook isn't needed.
- **Compose `ogSliderMultiple` or two Sliders for the area**: one gesture would become two writes and two commits, and the Slider reads no second axis.

## Consequences

`/slider` gains a token and two readers: the Thumb's Field registration and its `aria-readonly` and `aria-invalid` read the token when it's present. Every Slider case (SL) reruns in three engines for each change to the seam. The Slider owns direction: it mirrors keys and the pointer in RTL and reads no direction before an event, so the gradient's direction is consumer CSS. A `valueChange` handler that restores the previous colour still gets one commit carrying the restored colour. Changing `channel` or `space` while a drag is live is unsupported.

Evidence: research-2.md (the Slider's composition points and the area's needs) and prototype-1.md (the 22-line seam, strict AOT in four builds, all 36 SL cases green in Chromium) and prototype-2.md (standalone Field naming kept, commit admission) in the 058a097e work evidence; loozo's approval of plan-3 on 2026-12-02.
