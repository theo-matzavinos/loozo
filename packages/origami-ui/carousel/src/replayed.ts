import { EventPhase } from "@angular/core/primitives/event-dispatch";

/**
 * Whether Angular is replaying `event` after hydration: eager hydration's replay marks it
 * `EventPhase.REPLAY`; incremental hydration's calls the listener after the browser's dispatch
 * ended, when its phase is `NONE`.
 */
export function replayed(event: Event): boolean {
  return event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;
}
