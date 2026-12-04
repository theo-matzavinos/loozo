import { EventPhase } from "@angular/core/primitives/event-dispatch";

/**
 * Whether Angular replays the event: one that reached the server-rendered button before it
 * hydrated. Eager hydration's replay marks it `EventPhase.REPLAY`; incremental hydration's calls
 * the listener with `Event.NONE`.
 */
export function replayed(event: Event): boolean {
  return event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;
}
