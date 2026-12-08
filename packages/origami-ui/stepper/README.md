# Stepper

Stepper moves through ordered steps with one current step, such as a multi-step form. In linear mode a step can't be left forwards until every earlier step's [Signal Forms](https://angular.dev/guide/forms/signals/overview) tree is valid.

[src/stepper/checkout.ts](../snippets/src/stepper/checkout.ts "playground")

| Directive           | Configuration                                                                                                                                                        |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ogStepper`         | `value: string \| null` model (default `null`), `linear` (default `false`), `disabled` (default `false`)                                                             |
| `ogStepperStep`     | `value: string` (required, unique within the Stepper), `field: FieldTree<unknown> \| undefined` (default `undefined`), `disabled` (default `false`)                  |
| `ogStepperTrigger`  | `value: string` (required), `id` (default generated), [`focusableWhenDisabled`](../button/README.md#focusable-when-disabled) (default `false`); must be a `<button>` |
| `ogStepperNext`     | none; must be a `<button>`                                                                                                                                           |
| `ogStepperPrevious` | none; must be a `<button>`                                                                                                                                           |

```html
<div ogStepper linear [(value)]="step">
  <ol aria-label="Checkout progress">
    <li><button ogStepperTrigger value="shipping">Shipping</button></li>
    <li><button ogStepperTrigger value="payment">Payment</button></li>
    <li><button ogStepperTrigger value="review">Review</button></li>
  </ol>

  <section ogStepperStep value="shipping" [field]="checkout.shipping" #shipping="ogStepperStep">
    @if (shipping.state.current()) {
    <h2>Shipping</h2>
    <div ogField #name="ogField">
      <label ogFieldLabel>Name</label>
      <input ogFieldControl [formField]="checkout.shipping.name" />
      @if (name.state.errorsShown()) {
      <p ogFieldError>Enter a name</p>
      }
    </div>
    <button ogStepperNext>Continue</button>
    }
  </section>

  <section ogStepperStep value="payment" [field]="checkout.payment" #payment="ogStepperStep">
    @if (payment.state.current()) { …
    <button ogStepperPrevious>Back</button>
    <button ogStepperNext>Continue</button>
    }
  </section>

  <section ogStepperStep value="review" #review="ogStepperStep">
    @if (review.state.current()) { …
    <button ogStepperPrevious>Back</button>
    <button type="button" (click)="placeOrder()">Place order</button>
    }
  </section>
</div>
```

- The order is the order of the Steps in the page. Triggers pair with their Step by `value` and can sit anywhere inside the Stepper, before or after the Steps; several Triggers can share a value, such as a list and a copy in a small-screen sheet.
- A Trigger makes its Step current; Next and Previous move to the next or previous Step that isn't disabled. Put Place order (your own button, or a `type="submit"` in your form) in the last Step instead of a Next: `state.hasNext()` says whether a next Step exists, not whether the form can be submitted. Next and Previous are `type="button"` by default. An authored `type="submit"` on Next overrides that and submits your form on every click, also when linear mode refuses the move, so leave Next's `type` alone.
- The value is yours. While it's `null`, or names no Step, the first Step that isn't disabled is current and the value stays as it is until the user moves; read `state.value()` for the effective current Step. Your own writes always apply, also to a disabled Step or one linear mode would lock.

## Laying out Steps

Every Step of the process is mounted, as a shell: each is `hidden` unless it's current. Put lazy content inside a Step, as `@if (step.state.current())` or a `@defer`, never a `@defer` or `@if` around the shell of a Step that's always part of the process: a Step that isn't registered isn't in the order, the gate or the count. A conditional Step, rendered only for some users, is the exception: it joins the order, and the gate for later moves, when it appears; inserted before the current Step, it isn't validated after the fact.

Content rendered only while its Step is current is destroyed on every move, Back included, so a control's unsaved text (a number field's unparsed input, for example) is lost and the form keeps its last committed value. Keep a Step's content mounted when its drafts must survive Back: Steps are only `hidden`.

Style `[hidden]` if your CSS sets a Step's `display`:

```css
[ogStepperStep][hidden] {
  display: none;
}
```

## Linear mode

With `linear`, a forward move (Next, or a Trigger after the current Step) needs every earlier Step's `field` to be `valid()`; going back never does. Give each Step its own tree: a standalone `form()` for the step, or the branch of one shared form whose controls live in that Step (`checkout.shipping`). A tree that includes another Step's required fields keeps the gate shut, because the user can't fix them where they are. A Step without a `field` never blocks, and a disabled Step is skipped and ignored.

A forward move first marks every earlier Step's tree as touched, which commits what the user typed into a debounced or blur-committed control, then checks the gate once:

- It moves when every earlier Step is valid.
- Otherwise it takes the user to the first Step with an error and focuses its first invalid control that can take focus, else the Step itself. On the current Step nothing moves; an earlier Step is moved back to; a Step between the current one and a Trigger's target, made invalid by the same touch, is moved to. Next stays enabled for that reason: a disabled Next couldn't explain itself. Touching also shows the Field errors and the `data-invalid` markers of every Step that blocks.
- A Step that is only pending (an async validator still running) isn't an error. An error on the current Step or an earlier one still takes focus with a pending Step before it, since the user can fix it there. An error on a Step between the current one and a Trigger's target doesn't when a pending Step comes before it, because that Step can't be entered yet. When no reachable Step has a known error, nothing moves and nothing is focused. When one does but none of its invalid controls can take focus, as with an error on the Step's tree itself, the Step takes focus. Show your own pending indicator so the user knows why:

```html
<section ogStepperStep value="shipping" [field]="checkout.shipping" #shipping="ogStepperStep">
  <!-- the Step's fields -->
  @if (checkout.shipping().pending()) {
  <p role="status">Checking the address…</p>
  }
  <button ogStepperNext>Continue</button>
</section>
```

If your root's `disabled` derives from form state, for example a lock that turns on once a Step is touched, only replacement Options whose `disabled` is a `computed` over that state stop the move whose touch turned it on (nothing moves or takes focus). A template binding such as `[disabled]="shipping().touched()"` reaches the root at the next change detection, so it locks the following move, not the current one.

Triggers of Steps the user can't reach yet are disabled; a validator on one Step that reads another Step's value can make an earlier Step invalid while the user is further on, and the next forward move then takes them back to it. Focus lands on a control, not on a message: render each control's Field error, and the branch's own errors when a validator reports on the whole Step, once the branch is touched, as Field shows its errors:

```html
@if (checkout.shipping().touched()) { @for (error of checkout.shipping().errors(); track error) {
<p>{{ error.message }}</p>
} }
```

## Focus

After a successful Next or Previous, the new Step takes focus (`tabindex="-1"`, a named group) once it renders, also when Next was inside the Step it left and was destroyed by the move: focus lands on a group named by its Trigger or heading. What a screen reader says at that moment isn't measured. If your own `(click)` handler, or anything else, moved focus elsewhere first, focus stays there, and so does focus a control's own focus handler moves on, such as a control that opens its own dialog when the error focus reaches it. A Trigger's move leaves focus on the Trigger, which keeps it only while the Trigger stays mounted and visible: a Trigger inside the Step it leaves is destroyed with active-only content, or hidden with its Step, and focus falls to the page. For navigation inside a Step, use Next and Previous, keep the Triggers in a progress list outside the Steps, or move focus yourself. A static `tabindex` on a Step replaces the `-1`.

## Naming and the progress list

A Step is a `role="group"` named by the first Trigger with its value. Give it its heading's ID as a static `aria-labelledby` too: the Step uses it while no Trigger is mounted, as in a small-screen layout whose progress list sits in a closed sheet:

```html
<section ogStepperStep value="payment" aria-labelledby="payment-heading" #payment="ogStepperStep">
  @if (payment.state.current()) {
  <h2 id="payment-heading">Payment</h2>
  }
</section>
```

Put the Triggers in an `<ol>` with an accessible name, which gives screen readers the order and the count; the current Trigger has `aria-current="step"`. Each Trigger is its own Tab stop: there are no arrow keys. A Trigger inside a sheet that closes when it's clicked is destroyed with it; the sheet returns focus to its opener, not to the new Step.

## State and attributes

`#stepper="ogStepper"` exposes `stepper.state`, also injectable as `OrigamiStepperState`: `value` (the effective current Step's value, or `null`), `index` (its position, or `-1`), `count` (all Steps, disabled ones included), `hasPrevious`, `hasNext`, `linear` and `disabled`. `#step="ogStepperStep"` exposes `step.state`, also injectable as `OrigamiStepperStepState`: `current`, `complete` (before the current Step, not disabled, and its tree valid), `reachable` (a move could make it current now), `invalid` (its tree invalid and touched) and `disabled`.

| Element | Attributes                                                                                                                                                                                                                                                          |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Root    | `data-linear`, `data-disabled`                                                                                                                                                                                                                                      |
| Step    | `role="group"`, `tabindex="-1"`, `aria-labelledby`, `hidden` unless current, `data-current`, `data-complete`, `data-invalid`, `data-disabled`                                                                                                                       |
| Trigger | `type="button"`, `id`, `aria-current="step"` while its Step is current, `data-current`, `data-complete` and `data-invalid` from its Step; while disabled (root disabled, no Step, a disabled Step, or a locked one) `disabled`, `aria-disabled` and `data-disabled` |
| Next    | `type="button"`; `disabled` while the root is disabled or there's no next Step                                                                                                                                                                                      |
| Back    | `type="button"`; `disabled` while the root is disabled or there's no previous Step                                                                                                                                                                                  |

`data-invalid` follows Field's rule: errors show once the tree is touched. A marker that also shows for edits the user hasn't left yet, `(dirty || touched) && invalid`, reads the tree directly:

```html
<button
  ogStepperTrigger
  value="shipping"
  [class.has-errors]="(checkout.shipping().dirty() || checkout.shipping().touched()) && checkout.shipping().invalid()"
>
  Shipping
</button>
```

The root's `disabled`, for example while saving, blocks every user move and disables every Trigger, Next and Previous; the current Step, completion and the targets stay as they are. A Step's own `disabled` instead takes it out of the process: Next and Previous skip it and its Triggers are disabled.

## Replacing Options

`OrigamiStepperOptions`, `OrigamiStepperStepOptions` and `OrigamiStepperTriggerOptions` replace a part's whole configuration, through `provideExisting` or `provideFactory`, typically from a directive that composes the part through `hostDirectives`. The root's `value` can be a plain `signal()`. A composer still exposes the Step's and the Trigger's required `value` input, which Angular requires, under any name:

```ts
@Directive({
  selector: "[appStep]",
  hostDirectives: [{ directive: OrigamiStepperStep, inputs: ["value: appStep"] }],
  providers: [OrigamiStepperStepOptions.provideExisting(() => AppStep)],
})
export class AppStep implements OrigamiStepperStepOptions {
  readonly value = input.required<string>({ alias: "appStep" });
  readonly field = input<FieldTree<unknown> | undefined>(undefined, { alias: "appStepField" });
  readonly disabled = signal(false);
}
```

## Server rendering and hydration

The server renders every attribute above from the same Steps and order as the browser, including Triggers rendered after their Step, and hydration keeps the nodes and settles on the same attributes. During the hydrating pass a Step's `aria-labelledby` is briefly its static value (or empty) until its Trigger registers again. A Next or Trigger clicked before hydration runs once after it. A Trigger in its own `@defer (hydrate …)` block names its Step and follows the current Step only once it hydrates; use a hydration trigger that doesn't depend on the Trigger (`on viewport`, `on idle`, `on timer`), because a disabled button can't start `on interaction` hydration. A Step in a `@defer (hydrate …)` block of its own, apart from its Stepper, is unsupported. Shadow DOM, nodes from another realm such as an iframe, and DOM named-access quirks aren't supported.

## Not included

Arrow-key navigation, per-step `optional`, `editable` or `completed` inputs (a Step without `field` is optional; disable a Step to lock it), progress-bar, separator or indicator parts (style the Triggers, or use [Progress](../progress/README.md)), orientation (it's styling), a built-in "Step 2 of 3" announcement (focus moves to the new Step, named by its Trigger or heading; render the count yourself where users need it), per-step URLs (bind `value` to a router search parameter), form submission, `ControlValueAccessor` and reactive forms: the gate reads Signal Forms only.
