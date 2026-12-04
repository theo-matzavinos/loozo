# Origami Reorder list owns one value of item values and writes a move next to its mounted neighbour

`ogReorderList` owns one `value: readonly T[]` model of item values in order, `T` a string, number or boolean matched with `Object.is`. Each `ogReorderItem` names its value; the mounted order is the value's entries that have a registered item. A completed move, by drop, keyboard drop or Move button, writes one new array with one `set`: the moved value goes right after the mounted value that ends up before it, or right before the first one at slot 0, so values without an item keep their relative order, though their indices can shift by one where the moved value crosses them. Nothing is written during a drag or a grab. The model is named `value`, so `[formField]` binds it and the root is a Signal Forms `FormValueControl<readonly T[]>`. It's a new `/reorder` entry point.

## Considered options

- **A move event the consumer applies** (React Aria's `onReorder`, dnd-kit's drag end): every consumer applies the move itself, so every consumer writes the splice, positions in a filtered view don't address the full array, and Signal Forms can't bind an event.
- **Both a model and a move output:** two sources for one change, and a handler that sees the event before the model would see half a move.
- **Naming the model `order`:** reads well, but Angular 22.3 discovers a custom form control only by a `value` or `checked` model, so `[formField]` wouldn't bind.
- **Writing at the index in the full array:** a move in a filtered view would land among the hidden values, not beside the visible neighbour the user saw.

## Consequences

The consumer binds one array and renders the items from `state.value()`, in its order, keyed by value; filtering is supported, re-sorting isn't, and the list never reads the order it writes from the DOM, so a row rendered out of order or an element rebound to another value is a documented misuse, unguarded. Values should be distinct. A parent may answer `valueChange` with another array; once the move renders, Status reads the moved row's position in DOM order and announces where it settled: the drop at that position, or a cancel when it is back at its start. A dehydrated row's value isn't mounted, so a move writes past it and it keeps its order relative to the other values (its index can shift by one where the moved value crosses it), never becoming a wrong destination.

Evidence: research-1.md §2, research-3.md §4, copilot-1.md F1, copilot-2.md P1 and prototype-2.md Q2 (a parent rejecting the write) in the 11af9183 work evidence; loozo's approval of the value model (B) and its rename to `value` on 2026-12-04.
