# Tabs design map

Usage is in the [README](README.md). The contract is SPEC section 13.

## Ownership

| Fact                                            | Owner                                                                                                                                                          | Readers                                                                                                                     |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Selection, orientation, activation mode         | Effective `OrigamiTabsOptions`. Zag requests a selection change through `onValueChange`, which writes the same signal.                                         | `TabsContext` supplies live props to Zag. `OrigamiTabsState` exposes only the value.                                        |
| Trigger key and disabled state, Panel key       | Each part's effective Options                                                                                                                                  | That part's computed props                                                                                                  |
| IDs and associations                            | Zag derives every ID from the root seed and part keys. Angular supplies the seed through `injectUniqueId` and strips the existing `tabs:` prefix on hydration. | Angular host bindings and Zag DOM queries                                                                                   |
| Focus, keyboard navigation and activation       | One controlled Zag machine per `TabsContext`                                                                                                                   | Angular leaves Up and Down to the browser on horizontal Lists. Moving directly to another List's tab also sends Zag a blur. |
| Tab stops                                       | Angular binds the focused key during manual navigation and the selected key otherwise. Each Panel supplies a static default that consumers can override.       | Triggers read Zag focus and Angular selection. The machine's syncTabIndex action is disabled to preserve Panel overrides.   |
| Direction                                       | The List's computed CSS direction, cached in `TabsContext`                                                                                                     | Zag navigation and placement                                                                                                |
| Indicator geometry, transitions and observation | The root machine                                                                                                                                               | The Indicator binds Zag's styles and hides at null selection. Angular sets `aria-hidden` and disables hit testing.          |

## Read timing

| Phase                                 | Reads and writes                                                                                                                                                                             |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server and browser render             | Deferred Options resolve after input binding. The first read creates the machine without tracking its constructor reads. Connected props depend on the live inputs and the machine revision. |
| First browser render complete         | Subscribe to notifications, start the machine and register its stop callback with the root's destroy scope. Zag measures the mounted Indicator and observes the List and Triggers.           |
| Selection or orientation rendered     | Notify the machine's prop watchers after Angular updates the DOM. Zag updates geometry.                                                                                                      |
| Horizontal arrow in a horizontal List | Read the List direction before forwarding the event to Zag.                                                                                                                                  |
| After each render with an Indicator   | Read the nearest List's direction. Notify Zag when it changes, even when no box resized.                                                                                                     |
| Root destruction                      | Stop the machine, releasing its observers, scroll listener and pending navigation and reveal frames.                                                                                         |
