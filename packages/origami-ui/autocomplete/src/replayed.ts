import { EventPhase } from "@angular/core/primitives/event-dispatch";

/**
 * Whether Angular is replaying `event` after hydration: eager hydration's replay marks it
 * `EventPhase.REPLAY`; incremental hydration's calls the listener after the browser's dispatch
 * ended, when its phase is `NONE`.
 */
export function replayed(event: Event): boolean {
  return event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;
}

/** The `<input>` types that edit text, which a press must be able to focus. */
const textInputTypes = new Set([
  "text",
  "search",
  "email",
  "url",
  "tel",
  "password",
  "number",
  "date",
  "datetime-local",
  "month",
  "time",
  "week",
]);

/**
 * Whether a press inside a list keeps focus in the input: a press that Angular replays after
 * hydration already moved focus, and preventing it then throws under eager replay; a press on a
 * text field inside the list (a text `<input>`, `<textarea>`, `<select>` or an editing host), such
 * as a nested Autocomplete's input, needs focus to work. Buttons, also `<input type="button">`,
 * work without focus, so a press on them keeps it.
 */
export function keepsFocus(event: MouseEvent, list: HTMLElement): boolean {
  return !replayed(event) && !textField(event.target, list);
}

function textField(target: EventTarget | null, list: HTMLElement): boolean {
  if (!(target instanceof HTMLElement) || target === list || !list.contains(target)) {
    return false;
  }

  // A control decides before editability: a button inside an editing host is still a button.
  const control = target.closest("button, input, textarea, select");

  if (control !== null && control !== list && list.contains(control)) {
    return (
      !(control instanceof HTMLButtonElement) &&
      (!(control instanceof HTMLInputElement) || textInputTypes.has(control.type))
    );
  }

  return target.isContentEditable && !list.isContentEditable;
}
