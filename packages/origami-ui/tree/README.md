# Tree

Tree is a tree view: nested items that expand and collapse, with single or multiple selection, arrow-key navigation and typeahead, as the [APG tree view pattern](https://www.w3.org/WAI/ARIA/apg/patterns/treeview/) describes. You write the nested markup; Tree supplies the roles, levels, expansion, selection, one tab stop, the keys and typeahead. It's an [Angular Signal Forms](https://angular.dev/guide/forms/signals/overview) control, and it joins a [Field](../field/README.md) on its own. For a site's navigation sidebar, use links in [Collapsible sections](../collapsible/README.md#navigation-sidebar) instead: APG recommends a disclosure pattern there, and Tree has no links variant.

[src/tree/project-files.ts](../snippets/src/tree/project-files.ts "playground")

| Directive          | Configuration                                                                                                                                 |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `ogTreeSingle`     | `value: string \| null` model (default `null`), `expanded: readonly string[]` model (default `[]`), `disabled` (default `false`)              |
| `ogTreeMultiple`   | `value: readonly string[]` model (default `[]`), `expanded` and `disabled` as `ogTreeSingle`; adds `aria-multiselectable="true"`              |
| `ogTreeItem`       | `value: string` (required), `disabled` and `focusableWhenDisabled` (default `false`), `label` (default `null`), `hiding` (default `'hidden'`) |
| `ogTreeGroup`      | none: the `role="group"` container of an item's children; its presence makes the item a branch                                                |
| `ogTreeItemToggle` | none: an item's expand-collapse button for pointers and touch screen readers; must be a `<button>`, never a tab stop                          |

The root owns both facts: `value` is the selection and `expanded` the values of the open branches. Neither is ever pruned or normalized, and Tree writes them only on user action; your own writes always apply. Give every item a `value` that is distinct across the whole tree, lazily loaded items included: a path or a database ID, not a name. Nothing checks it. Renaming a value makes a new key: selection and expansion stay under the old one.

## A file tree

The children of an item go in its `ogTreeGroup`, inside the item's element. For data of any depth, render the items with a recursive template. The recursive outlet must pass `injector: 'outlet'`: without it, child items can't find their parent item, with no error. The Groups still hide on screen, since each belongs to the item it sits in, but every child item reports level 1 and Tree treats it as a visible top-level item: Down, Up and typeahead reach items inside a collapsed Group, and Left and Right go wrong. Name the template reference something other than the item variable (`#nodeTemplate`, not `#node let-node`), or the outlet receives the item instead of the template.

```ts
import { NgTemplateOutlet } from "@angular/common";
import {
  OrigamiTreeGroup,
  OrigamiTreeItem,
  OrigamiTreeItemToggle,
  OrigamiTreeSingle,
} from "@loozo/origami-ui/tree";
```

```html
<ul ogTreeSingle [(value)]="selected" [(expanded)]="open" aria-label="Files">
  <ng-template #nodeTemplate let-node>
    <li ogTreeItem [value]="node.id" #item="ogTreeItem" [attr.aria-label]="node.name">
      @if (node.children) {
      <button ogTreeItemToggle [attr.aria-label]="'Toggle ' + node.name">
        {{ item.state.expanded() ? "▾" : "▸" }}
      </button>
      } {{ node.name }} @if (node.children) {
      <ul ogTreeGroup>
        @for (child of node.children; track child.id) {
        <ng-container
          *ngTemplateOutlet="nodeTemplate; context: { $implicit: child }; injector: 'outlet'"
        />
        }
      </ul>
      }
    </li>
  </ng-template>
  @for (root of files; track root.id) {
  <ng-container *ngTemplateOutlet="nodeTemplate; context: { $implicit: root }" />
  }
</ul>
```

A recursive component works too: render the child items in the component's own template, inside the parent item's Group.

- A branch is an item with a Group. Its children stay mounted while it's collapsed: the Group is `hidden`, after any exit animation, and the hidden items are out of the arrow keys, typeahead and the tab stop.
- Name every item with `aria-label`, as the recipe does. Browsers name a `treeitem` by its content, and a named Toggle inside the row is content: without the label, Chromium, Firefox and WebKit all announce a branch as "Toggle Projects Projects". Keep row content passive, such as text, icons and badges. A link, button or input inside a row, a `<button>` or `<a>` as the item, and an independent tree inside an item are unsupported: a click on them still reaches the row.
- Render a Toggle only on branches, and name each one, such as "Toggle Projects". It isn't in the Tab order: keyboard users expand with Right and Left, and the Toggle is there for a pointer and for a screen reader without a keyboard, which can reach a button that isn't a tab stop (on iOS VoiceOver and Android TalkBack by swiping; not verified on a device). A click on it expands or collapses its item, focuses the item and never selects; on a leaf or a disabled item it only focuses the item.
- `disabled` on an item disables its whole subtree; on the root, every item. A disabled item writes nothing. With `focusableWhenDisabled`, a visible disabled item stays in the arrow keys and typeahead.
- `label` sets an item's typeahead text, such as when its text starts with an icon character. Without it, typeahead reads the item's own text outside its Group, its Toggle and any `aria-hidden="true"` element.

## Lazy children

To load a branch's children when it opens, keep the Group mounted, so the item is a branch before its children exist, and render the children inside it once it opens, gated on the Group's `state.open()`, which stays true through a closing animation. React to `expanded` containing the branch's value, load, and bind `aria-busy` yourself while loading:

```html
<li ogTreeItem [value]="dir.id" [attr.aria-label]="dir.name">
  <button ogTreeItemToggle [attr.aria-label]="'Toggle ' + dir.name">▸</button>
  {{ dir.name }}
  <ul ogTreeGroup #group="ogTreeGroup" [attr.aria-busy]="loading(dir.id) || null">
    @if (group.state.open()) { @for (child of children(dir.id); track child.id) {
    <li ogTreeItem [value]="child.id">{{ child.name }}</li>
    } }
  </ul>
</li>
```

Right on an open branch whose children haven't arrived does nothing; once they render, Right enters the first one. Loading text inside the Group isn't part of the row: a click on it selects nothing. Children that aren't mounted can't be found by find-in-page.

If you load a long sibling list in batches, the browser computes each item's position and set size from the siblings that are mounted. Write `aria-posinset` and `aria-setsize` on the items yourself; Tree doesn't bind them, so yours stay.

## Find in page

With `hiding="until-found"` on an item, the browser's find-in-page and fragment navigation can reveal its collapsed, mounted children: the match expands the item. Put it on every collapsible ancestor of the content to be found:

```html
<li ogTreeItem [value]="node.id" hiding="until-found">…</li>
```

- It works only in engines with `beforematch`, only while the item is enabled (a disabled item uses ordinary `hidden`), and only for mounted children, so not with lazy children.
- The server can't detect `beforematch`, so the server HTML has ordinary `hidden` and the client switches to `until-found` where it's supported.
- A CSS reset such as `[hidden] { display: none }` overrides `until-found` and blocks the reveal. Scope such a reset so it skips `[hidden="until-found"]`.
- Don't refuse the reveal: the browser shows the content as it dispatches `beforematch`. If an `expandedChange` listener or replaced Options take the expansion back before Angular renders, the Group stays visible while the item reports itself collapsed, until it next collapses (Collapsible's behavior).

When a form validates, its first invalid control, if it's mounted inside a collapsed Group, asks that Group's item to expand, whatever `hiding` says (Collapsible's rule). The request is dropped while the item is disabled, an `expandedChange` listener or replaced Options may refuse it, and a later invalid control or a lazy control that isn't mounted asks nothing.

## Selection

| Gesture               | `ogTreeSingle`  | `ogTreeMultiple`                                                                                               |
| --------------------- | --------------- | -------------------------------------------------------------------------------------------------------------- |
| Click, Enter, Space   | select the item | toggle the item; it becomes the anchor                                                                         |
| Ctrl/Meta+click       | select the item | as a click                                                                                                     |
| Shift+click           | select the item | add every visible enabled item from the anchor to it, keeping the others; without an anchor, add it and anchor |
| Shift+Down / Shift+Up | nothing         | move to the next or previous item and add it                                                                   |
| Ctrl+A / Meta+A       | nothing         | select every visible enabled item, or, when all are selected, deselect exactly those; held, it acts once       |

Selection never follows focus: arrow keys, Home, End and typeahead only move focus. Range gestures only add, so extending a range over selected items never deselects them, and they never move the anchor. Each gesture writes at most once. A click on a disabled or hidden item writes nothing; a click on the Group's padding, or anywhere inside the Group that isn't a child item, isn't the row's.

## Keyboard

| Key                                | Action                                                                                                                                         |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Down / Up                          | move to the next / previous visible item; they stop at the ends                                                                                |
| Home / End                         | move to the first / last visible item                                                                                                          |
| Right (Left in right-to-left text) | expand a closed enabled branch; on an open branch, move to its first child that can take focus; on a leaf or a closed disabled branch, nothing |
| Left (Right in right-to-left text) | collapse an open enabled branch; otherwise move to the parent, if it can take focus                                                            |
| `*`                                | expand every enabled sibling branch of the focused item, in one write; disabled ones are skipped                                               |
| Enter / Space                      | select (Single) or toggle (Multiple) the focused item; a held key acts once                                                                    |
| a character                        | move to the next visible item whose text starts with what you typed; a Space while typing is part of the search                                |

Every listed key prevents its default, also where it does nothing, so the page doesn't scroll. Other chords keep their default: Alt+Left still goes back. Keys pressed during IME composition, already cancelled by your own listener, or bubbled from inside an item's content are ignored. If your own listener collapses an ancestor of the focused item before Tree sees the key, the key is still handled but acts from no hidden item: it expands, selects and searches nothing. Direction comes from each item's computed `direction` when the key is pressed, so a right-to-left subtree inside a left-to-right tree maps its own arrows.

Only one item is in the Tab order (`tabindex="0"`): the focused one while focus is in the tree, otherwise the first visible enabled selected item in DOM order, otherwise the first visible enabled item, otherwise the first visible `focusableWhenDisabled` item (also while the root is disabled); with none of those, the tree has no tab stop. Hidden items never hold it. Reordering mounted items (a keyed `@for` move) doesn't move it until focus or the set of items changes, so after you move a selected item above another selected one, the old first one can keep the stop until the next focus. When you collapse a branch from outside while focus is inside it, focus moves to the item holding the tab stop, which can be in another branch; Left and a Toggle keep focus on the branch.

## Forms and Fields

- **Signal Forms:** put `[formField]` on the root. It binds the `value` model, writes `disabled` from the field's `disabled()` rules, and marks the field touched when focus leaves the tree, not while it moves between items. While the field is `readonly()`, clicks and keys don't change the selection, but focus still moves and branches still expand; ARIA has no readonly state for a tree, so it isn't announced. `focusBoundControl()` calls the root's `focus()`, which focuses the item holding the tab stop.
- **Single:** `required()` is invalid on `null` and on `''`, so don't use `''` as an item value with `required()`.
- **Multiple:** `required()` accepts an empty array. To require at least one item, use `minLength(path, 1)`. It sets no `aria-required`, so say it in a Field Description, as [Checkbox group](../checkbox-group/README.md) does.
- **Field:** inside an `ogField`, give the tree a Label on any element, such as `<span ogFieldLabel>`. The root's `aria-labelledby` names every Label of its Field, replacing a static one. Don't add `ogFieldControl`. Its `aria-describedby` names the Field's Descriptions and Errors, and `aria-invalid` and `aria-required` follow the Field. See [Field](../field/README.md).
- **Standalone:** without a Field, use `[(value)]` and name the tree yourself with `aria-label` or `aria-labelledby`.

```ts
import { FormField, form, minLength, required } from "@angular/forms/signals";

readonly pick = form(this.model, (path) => {
  required(path.folder); // Single: string | null
  minLength(path.folders, 1); // Multiple: readonly string[]
});
```

```html
<div ogField>
  <span ogFieldLabel>Folders</span>
  <span ogFieldDescription>Pick at least one folder.</span>
  <ul ogTreeMultiple [formField]="pick.folders" [(expanded)]="open">
    …
  </ul>
</div>
```

To wrap a root in your own component through `hostDirectives`, expose `value`, `valueChange`, `disabled` and `touch`, so `[formField]` on your component finds them, and give your component a `focus(options?: FocusOptions)` method that calls the injected root's `focus(options)`.

## Replacing Options

The roots and the item have their own Options. `OrigamiTreeSingleOptions` and `OrigamiTreeMultipleOptions` have `value`, `expanded` and `disabled`; `OrigamiTreeItemOptions` has `value`, `disabled`, `focusableWhenDisabled`, `label` and `hiding`. The Group and the Toggle have none. Other parts read an item's Options only after Angular has set its inputs, so replacement Options can use required inputs.

A root replacement owns the value, so `[formField]` doesn't bind it. A component that replaces the root Options and takes `[formField]` declares its own `value` model and its own `disabled` input, passes both to the tree as Options, and forwards `focus()` and the root's `touch` itself:

```ts
@Component({
  selector: "app-folder-picker",
  hostDirectives: [OrigamiTreeMultiple],
  providers: [
    OrigamiTreeMultipleOptions.provideFactory(() => {
      const picker = inject(FolderPicker);

      return { value: picker.value, expanded: picker.expanded, disabled: picker.disabled };
    }),
  ],
  template: `…`,
})
export class FolderPicker implements FormValueControl<readonly string[]> {
  readonly value = model<readonly string[]>([]);
  readonly disabled = input(false);
  readonly touch = output<void>();
  readonly expanded = signal<readonly string[]>([]);
  readonly #tree = inject(OrigamiTreeMultiple);

  constructor() {
    const subscription = this.#tree.touch.subscribe(() => this.touch.emit());

    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  focus(options?: FocusOptions): void {
    this.#tree.focus(options);
  }
}
```

Other replacement Options under `[formField]` are unsupported. See [How the primitives fit together](../README.md#how-the-primitives-fit-together).

## State and attributes

`OrigamiTreeState` has `expanded()` and `disabled()`; the value is the model's or the form's. The roots expose it as `state`, and descendants can inject it. `OrigamiTreeItemState` has `expanded()`, `selected()`, `disabled()` (the root's, its own or an ancestor's), `branch()` and `level()`; the item exposes it as `state`. The Group's `state` is its Presence State, whose `open()` gates lazy children.

| Element | Attributes                                                                                                                                                                                                               |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Root    | `role="tree"`; Multiple `aria-multiselectable="true"`; in a Field, `aria-labelledby`, `aria-describedby`, `aria-invalid` and `aria-required`. No `aria-orientation` and no `data-disabled`                               |
| Item    | `role="treeitem"`, `aria-level`, `aria-selected` (`"true"` or `"false"`), `aria-expanded` on branches only, `tabindex`, `data-selected`, `data-expanded`; when disabled, `aria-disabled="true"` and `data-disabled`      |
| Group   | `role="group"`, a generated `id`, `data-expanded` while open, `hidden` (or `hidden="until-found"`) once collapsed                                                                                                        |
| Toggle  | `type="button"`, `tabindex="-1"`, `aria-expanded` and `data-expanded` from its item; when its item is disabled, `aria-disabled="true"`, `data-disabled` and native `disabled` unless the item is `focusableWhenDisabled` |

## Unsupported layouts

None of these is guarded:

- a tree root on an `ogTreeItem`'s own element, whose `value` inputs collide; nest the tree inside the item's element, and know that a tree inside an item is unsupported row content;
- another root that keeps a roving focus, such as `ogToolbar`, `ogTabs` or a second tree root, on a root's element, which shares one `role` and one arrow sequence; or `ogTabsPanel` on a root's element, whose `value`, `role` and tab stop collide;
- `ogFieldset` or `ogCheckboxGroup` on a root's element, which collide on `aria-labelledby`;
- `ogTreeItem` on the same element as `ogTabsPanel`, whose `value`, `role` and `data-selected` collide; nest one inside the other;
- `ogTreeGroup` on the same element as `ogCollapsiblePanel` or `ogAccordionPanel`, which share one Collapsible Panel owned by the tree item, or as `ogTabsPanel`, whose `hidden`, `id` and `role` conflict; nest one inside the other;
- another `ogCollapsible`, or a component composing it, on the Group's own element or on any element between an item and its Group: it would own the Group's Panel and hide children the tree still treats as visible;
- `ogFieldset`, `ogCollapsible` or `ogField` on an item's element, which collide on `data-disabled`;
- `ogButton` or another button part on a Toggle;
- an item, its Group and its Toggle split across hydrate boundaries (below).

## Server rendering and hydration

The roles, levels, `aria-selected`, `aria-expanded` on branches, the collapsed Groups' `hidden`, the disabled attributes, the Toggles' attributes, a Field's ARIA and each tree's single `tabindex="0"` are in the server HTML, and hydration doesn't change their settled values, except an `until-found` Group's `hidden` (above).

- A click before hydration is replayed as a live click once the tree hydrates, once per click, in order: on an item it selects, on a Toggle it expands or collapses. A click or focus the browser delivers while Angular is still setting up a hydrating block (Chromium can, after a focus started the hydration) is applied once the block's first update has registered the tree's parts, with the same checks. Those clicks keep their order across the whole tree, also between rows of different child components, and while one waits, later clicks in that tree wait behind it; only a click still waiting in Angular's own replay queue can end up applying after one made later in that window. If one of them throws, for example from a replacement Options setter, the error reaches Angular's `ErrorHandler` and the clicks after it still apply. A Toggle clicked before it registers waits too, and never selects its row.
- A key pressed before hydration does nothing: Tree ignores a replayed keydown.
- Keep a tree inside one hydrate boundary. An item still dehydrated in a separate `@defer` block keeps its server attributes until it hydrates, and a branch whose Group is still dehydrated drops `aria-expanded` until the Group hydrates.

What holds for every primitive is in [Server rendering and hydration](../README.md#server-rendering-and-hydration).

## Not included

No links variant for navigation (use [Collapsible sections](../collapsible/README.md#navigation-sidebar)); no selection that follows focus; no Shift+Space or Ctrl+Shift+Home/End; no tri-state selection cascade; no `loading` input or loader; no drag-and-drop; no virtualization; no horizontal orientation; no `name`, hidden `<input>`, native form submission or reset.
