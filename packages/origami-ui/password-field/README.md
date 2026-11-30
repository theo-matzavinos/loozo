# Password field

A password input whose text a button shows and hides. You draw the input, the eye icon and the label; Origami flips the input's `type` between `password` and `text`, keeps focus and the caret in the input when the button is clicked while typing, marks the button pressed, and hides the password again when its form submits or resets and when the page is put away.

[src/password-field/sign-in.ts](../snippets/src/password-field/sign-in.ts "playground")

| Directive                       | Configuration                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `ogPasswordField`               | `visible` model (default `false`), `disabled` (default `false`, disables the Toggles); exposes `state` |
| `input[ogPasswordFieldInput]`   | none; the Field's control, `type` from the root                                                        |
| `button[ogPasswordFieldToggle]` | none; flips the root's `visible`                                                                       |

```html
<div ogField>
  <label ogFieldLabel>Password</label>
  <div ogPasswordField #pw="ogPasswordField">
    <input ogPasswordFieldInput autocomplete="current-password" [formField]="login.password" />
    <button ogPasswordFieldToggle aria-label="Show password">
      @if (pw.state.visible()) {
      <svg aria-hidden="true">…eye-off…</svg>
      } @else {
      <svg aria-hidden="true">…eye…</svg>
      }
    </button>
  </div>
  <p ogFieldDescription>At least 12 characters.</p>
</div>
```

The root is usually the row around the Input and its Toggle. It supports one Input; a second one fails when it registers. Every Toggle under the root controls that Input. The value is never Origami's: it is the input's own, or its `[formField]`'s.

## The Input

- Don't write a `type` on it. The server always renders `password`, and in the browser Origami writes `password` or `text` after each render in which the visibility changed. An authored `type` is unsupported: Angular re-applies it for one pass when the page hydrates, and a `type="number"` drops a password typed before then.
- Always set `autocomplete`, `current-password` or `new-password`, so browsers and password managers have a stable token. Origami keeps the same input element throughout and changes only its `type`; how a browser, a password manager or an extension classifies or saves it isn't Origami's to promise (Safari's generated-password UI, for one, is dismissed by the type change while the value stays). Manager opt-out attributes (`data-1p-ignore` and the like) are yours to write.
- It renders `spellcheck="false"`, `autocapitalize="off"` and `autocorrect="off"`, so a revealed password isn't sent to a spellcheck service or changed by the keyboard.
- Inside an `ogField` it is the Field's control, like the number field Input: don't add `ogFieldControl` (two Origami input parts on one element are unsupported). The Label names it, its Descriptions and shown Errors describe it, and it carries `aria-invalid="true"` while the Field shows its errors. `[formField]` sets the native `required`, `readonly` and `disabled`.
- Bind a string model. Signal Forms reads a `type="text"` input with a `null` model as a number.

## The Toggle

Give it a name that stays the same, such as `aria-label="Show password"`. Its `aria-pressed` says whether the password is shown ("Show password, toggle button, pressed"), so don't swap the name too. If iOS VoiceOver users need to hear the change, add your own polite status. Origami renders no text.

- A click, Enter or Space flips the visibility once.
- Clicking it while typing keeps focus and the selection in the Input, so typing continues and a soft keyboard stays up. Clicking it with the Input unfocused focuses the button, like any button.
- It is natively disabled while the root's `disabled` is true or the Input's `[formField]` is disabled. A readonly field doesn't disable it: revealing a generated key to copy it is what readonly is for. A `<fieldset disabled>` around it disables it natively.
- Keep it out of the Input's `<label>`: a click there also focuses the input through the label.
- Without a registered Input (behind an `@if`, or not yet hydrated) there is no field disabled state: the Toggle is enabled unless the root's `disabled` is true, and a press writes the visibility, which an Input that mounts later renders.

`aria-controls` names the Input, and an empty `data-visible` marks the root, the Input and every Toggle while the password shows, for styling.

## When it hides on its own

The password goes back to hidden: Origami sets `type="password"` synchronously, then writes `visible` false.

- When the Input's form submits (a submit button, Enter in the Input or `requestSubmit()`): Origami listens on `document` in the capture phase, so the type changes before the form's own listeners, yours and Signal Forms' `[formRoot]` included, also when one of them cancels the submit. A listener that runs earlier (a `window` capture listener) still sees `text`, and a later handler that shows the password again keeps it shown.
- When its form resets, canceled or not, the same way.
- When the page is hidden: Origami's own `pagehide` listener on `window` (bubble phase, not capture) hides it, so a password shown when the user leaves comes back hidden from the back/forward cache. Capture-phase `pagehide` listeners on `window`, and bubble-phase ones added before the Input mounted, run first and still see `text`.

The Input's form is read at the event, so a `form` attribute or a moved Input is followed. An Input that stops being the registered one (destroyed, also while a leave animation such as `animate.leave` keeps its node on screen) is set to `type="password"` at that moment. What isn't covered:

- `form.submit()` dispatches no `submit` event. Hide first (`visible.set(false)` and wait for a render) or use `requestSubmit()`.
- A window capture listener that stops a submit's propagation, and a `requestSubmit()` that fails validation, send no event to the remask.
- A form inside a shadow root: `submit` and `reset` don't cross the shadow boundary, so the `document` listener never sees them and the password stays shown (a fringe case Origami doesn't handle).
- A Signal Forms `reset()` dispatches no DOM `reset` and keeps the value unless you pass one. To clear and hide, call `login.password().reset("")` and set `visible` false. A native reset restores the input's default value while `[formField]` may keep the old model value; that's Angular's.
- An Input still dehydrated in a `@defer` block hasn't registered, so its form's submit and `pagehide` don't hide it. Keep the Input, its form and the root in one hydration unit.
- Browser and manager reveal buttons (Edge's, Safari's strong-password preview) show text without a `type` change.

To keep the password shown after a client-side submit (a save-and-continue form), set it visible again in the submit handler; the Input follows after the render. Do that through replacement Options, below: a two-way `[(visible)]` binding can't, because the root already wrote false and Angular doesn't push an unchanged parent value again.

## State

`state.visible()` is whether the password shows: always false on the server, the root's `visible` in the browser. `state.disabled()` is whether the Toggles are disabled. Read State late: in a template inside or after the root, a lazy `computed`, `ngOnInit` or later.

`visibleChange` emits once per Toggle press and once per remask that changes the visibility, and nothing for a write of the value it already holds. A new value through `[visible]` emits nothing.

## Composition

A composer through `hostDirectives` that must own the visibility, or override a press or a remask synchronously, replaces the Options as a whole:

```ts
@Directive({
  selector: "[appPassword]",
  hostDirectives: [OrigamiPasswordField],
  providers: [
    OrigamiPasswordFieldOptions.provideFactory(() => ({
      visible: inject(Prefs).revealPasswords, // WritableSignal<boolean>
      disabled: signal(false).asReadonly(),
    })),
  ],
})
export class AppPassword {}
```

A Toggle's and the remask's writes to a plain signal emit nothing from the unused `visibleChange`; observe your signal. A custom `equal` on it is your policy. Nested roots are independent: each part finds its nearest root.

## Server rendering and hydration

The server always renders the password hidden: `type="password"`, `aria-pressed="false"` and no `data-visible`, also when `visible` starts true. A root that starts visible shows dots until it hydrates, then text; Origami's own parts keep their nodes, but a branch on `state.visible()` renders its hidden case on the server and re-renders at hydration, so style a start-visible icon pair from the marker instead, and never put the Input itself inside such a branch (a re-rendered Input loses text typed before hydration):

```html
<label for="new-password">New password</label>
<div ogPasswordField [visible]="true">
  <input ogPasswordFieldInput id="new-password" autocomplete="new-password" />
  <button ogPasswordFieldToggle aria-label="Show password">
    <svg class="eye" aria-hidden="true">…</svg>
    <svg class="eye-off" aria-hidden="true">…</svg>
  </button>
</div>
```

```css
[ogPasswordFieldToggle] .eye-off,
[ogPasswordFieldToggle][data-visible] .eye {
  display: none;
}
[ogPasswordFieldToggle][data-visible] .eye-off {
  display: inline;
}
```

A visible start inside a held `@defer` block shows the text when the block hydrates, even if a submit or reset happened while it was dormant.

A press on a Toggle made before it hydrates does nothing: Angular's replayed `mousedown` and click are ignored, so a reveal never lands late or against state the user no longer sees, and the user presses again. A press whose `mousedown` hydrates the Toggle's block and whose click arrives after it hydrated is a live click and acts.

Signal Forms' `[formField]` writes a native `name` on the Input, so a form submitted before the page hydrates is submitted natively, password included, before `[formRoot]` can cancel it. Give a server-rendered password form `method="post"` (with an `action` your server accepts), never the default GET, which puts the password in the URL.

Text typed into the Input before it hydrates stays, on the same node, without `[formField]`; with it, Signal Forms writes its model's value (`""`) into the input when the page hydrates, as for every native control.

Under incremental hydration, removing the view around a block that hasn't hydrated yet (an `@if` around a `@defer`) leaves Angular's server DOM in place: the dormant Input's server node stays connected where it was (in the layouts tested), never registers and stays `type="password"`. Like any native input, it is part of a submission only when it is a successful control of that form: it has a `name` (Signal Forms' `[formField]` writes one, such as `ng.form0.password`), isn't disabled, and that form is its form owner.

Keep the Input and its Toggles in one template. A Toggle in a parent view of an Input in a child component renders `aria-controls` and its disabled state in server HTML, but on hydration its first pass removes them and puts them back before paint.

## Platform notes

- Chromium resets a long password's horizontal scroll on the type change; the caret may be off-screen until the next keystroke.
- Native mobile secure-entry keyboards haven't been verified; only desktop engines with emulated touch were measured.
- Safari's generated-password UI is dismissed by a type change, the value stays.
- An IME composition open in the Input may end at the type change.

## Not included

A strength meter, a caps-lock warning, password generation or a copy button; built-in "Show"/"Hide" text or an announcement; a default `autocomplete`; hiding on blur, `visibilitychange` or a timer; several Inputs per root or a confirm-password pair.
