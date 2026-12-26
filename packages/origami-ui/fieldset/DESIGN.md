# Fieldset design map

Ownership and read timing. Usage is in the [README](README.md); the contract is SPEC section 44.

## Ownership

| Fact                                               | Owner                                                                                                                                             | Readers                                                                                                                   |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Group value, validation, touched, disabled, errors | Angular's `FieldState` of the tree the effective `OrigamiFieldsetOptions.field` names                                                             | `FieldsetContext` → State, root `data-*`; member controls read their own children's state through their own `[formField]` |
| `field`                                            | `OrigamiFieldsetOptions` (the root's input through `provideExisting`, or a composer's whole replacement)                                          | `FieldsetContext`, deferred with `injectDeferred`, at render                                                              |
| Legend, Description and Error IDs                  | each part's Options; `FieldsetContext` lists, set by each part's registration in `ngOnInit` and removed on destroy, an Error's only while mounted | root `aria-labelledby` (Legends); the root's `ɵOrigamiDescribedBy` registration (Descriptions, then Errors)               |
| The fieldset's `aria-describedby`                  | `ɵOrigamiDescribedBy` (`/utils`) on the root: every registration's IDs in registration order, else the static value                               | the element                                                                                                               |
| Static `aria-labelledby`                           | the root's template, read with `HostAttributeToken` at construction                                                                               | root `aria-labelledby` while no Legend is registered                                                                      |
| Member controls' disabled                          | Signal Forms: a disabled group disables the `FieldState` of its children, which each control binds through its own `[formField]`                  | each control's own native or ARIA disabled; the Fieldset reflects only `data-disabled`                                    |

## Read timing

| Read                                     | Reader                                             | Phase        | Platform | If the owner isn't initialized                                                                                                                                                                                                                                                |
| ---------------------------------------- | -------------------------------------------------- | ------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Effective `field()` and its `FieldState` | `FieldsetContext` → State, `data-*`                | render       | both     | The root's own input is set before its first render; a replacement Options' signal is the composer's own. Unset: every State signal false, `errors` empty.                                                                                                                    |
| Registered Legend IDs                    | root `[attr.aria-labelledby]`                      | render       | both     | A Legend in a later sibling view or a child component isn't registered yet: the template static (or nothing), filled in when it registers, in the same change detection, so server HTML is complete. A Legend dehydrated in another `@defer` block: absent until it hydrates. |
| Registered Description and Error IDs     | the root's registration with `ɵOrigamiDescribedBy` | render       | both     | As Legends; the shared description's [snapshot rule](../utils/DESIGN.md#read-timing) decides the static fallback under hydration.                                                                                                                                             |
| Template static `aria-labelledby`        | root                                               | construction | both     | Safe: the template's constant; never the server's bound value.                                                                                                                                                                                                                |

## Refresh dependencies

- The root's `aria-labelledby` and `aria-describedby` depend on the render that follows each part's registration; a part in a later sibling view or a child component marks the root's host bindings dirty and Angular refreshes them in the same change detection, on the server too.
- State and `data-*` depend on the render that follows a Signal Forms change (blur, `submit()`, a rule).
