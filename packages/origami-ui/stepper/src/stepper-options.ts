import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";

/** Effective Stepper root configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiStepperOptions {
  /**
   * Writable current Step value; the direct directive model defaults to null. Null, or a value no
   * registered Step has, means the first eligible registered Step is current. It is never
   * normalized or written without a user move, and external writes stay authoritative, also to a
   * disabled Step or one linear mode would lock.
   */
  abstract readonly value: WritableSignal<string | null>;
  /**
   * Forward user moves need every eligible earlier Step's `field` to be `valid()`; default false.
   * Backward moves are never gated.
   */
  abstract readonly linear: Signal<boolean>;
  /**
   * Blocks every user move and disables every Trigger, Next and Previous; default false. It
   * changes no process facts: the current Step, completion and the Next/Previous targets stay as
   * they are, and external writes stay authoritative.
   */
  abstract readonly disabled: Signal<boolean>;

  /**
   * Replaces Stepper Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiStepperOptions> | AbstractType<OrigamiStepperOptions>,
  ): Provider {
    return { provide: OrigamiStepperOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Stepper Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply `value`, `linear` and
   *   `disabled`.
   * @returns A local provider. Ordinary writable signals do not emit an unused directive model's
   *   output.
   */
  static provideFactory(factory: () => OrigamiStepperOptions): Provider {
    return { provide: OrigamiStepperOptions, useFactory: factory };
  }
}
