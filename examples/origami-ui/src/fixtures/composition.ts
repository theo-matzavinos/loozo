import {
  APP_ID,
  Component,
  DestroyRef,
  ElementRef,
  EnvironmentInjector,
  InjectionToken,
  Service,
  computed,
  createComponent,
  createEnvironmentInjector,
  inject,
  input,
  runInInjectionContext,
  signal,
} from "@angular/core";
import { injectDeferred, injectUniqueId, injectUniqueValue } from "@loozo/origami-ui/utils";
import { CompositionConsumer } from "./seeds/composition-consumer.js";
import { createApplication } from "@angular/platform-browser";
import type { ApplicationRef } from "@angular/core";
import { Precedence } from "./precedence.js";
import { ToggleGroupPrecedence } from "./toggle-group-precedence.js";

/** An element ID owner: its generated ID is the host `id` until the consumer binds one. */
@Component({
  selector: "acceptance-identity-owner",
  host: {
    "[attr.data-generated-id]": "identity",
    "[attr.data-generated-allocations]": "allocations",
    "[id]": "effectiveId()",
  },
  template: `{{ identity }}`,
})
export class IdentityOwner {
  readonly domId = input<string | null>(null);
  readonly identity = injectUniqueId("identity-owner");
  // A value default on the same host and key: never rendered, and distinct from the ID.
  readonly allocations = JSON.stringify([this.identity, injectUniqueValue("identity-owner")]);
  readonly effectiveId = computed(() => this.domId() ?? this.identity);
}

/** Root service: an allocation without an element host. */
@Service()
export class CompositionApplicationIdentity {
  readonly identity = injectUniqueId("composition-without-element");
}

/** Created in router-style child EnvironmentInjectors, also without an element host. */
@Service({ autoProvided: false })
export class CompositionEnvironmentIdentity {
  readonly identity = injectUniqueId("composition-environment-repeated");
  readonly second = injectUniqueId("composition-environment-repeated");
}

@Component({ selector: "acceptance-application-host-identity", template: "" })
export class ApplicationHostIdentity {
  readonly identity = injectUniqueId("application-host");
}
@Component({
  selector: "acceptance-independent-identities",
  imports: [IdentityOwner],
  template: `<acceptance-identity-owner /><acceptance-identity-owner />`,
})
export class IndependentIdentities {}

@Component({
  selector: "acceptance-composition-fixture",
  imports: [
    CompositionConsumer,
    IdentityOwner,
    Precedence,
    ToggleGroupPrecedence,
  ],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">Attach composition behavior</button>
    <output data-testid="fixture-attached">{{ attached() }}</output>
    <acceptance-composition />

    <button type="button" data-testid="utilities-outside" (click)="checkOutsideContext()">Check required injection context</button>
    <output data-testid="outside-injection-errors">{{ outsideErrors() }}</output>
    <button type="button" data-testid="identity-reorder" (click)="identityKeys.set(['second', 'first'])">Reorder identity owners</button>
    <button type="button" data-testid="identity-dom-id" (click)="identityDomain.set('changed-domain')">Change consumer DOM IDs</button>
    @for (key of identityKeys(); track key) {
      <acceptance-identity-owner [domId]="identityDomId(key)" [attr.data-key]="key" data-testid="identity-owner" />
    }
    <button type="button" data-testid="independent-applications" (click)="mountIndependentApplications()">Mount two independent Angular applications</button>
    <div data-testid="independent-host-a"></div><div data-testid="independent-host-b"></div>
    <button type="button" data-testid="application-isolation" (click)="verifyApplicationNamespaces()">Reuse a destroyed application's host</button>
    <output data-testid="application-isolation-result">{{ applicationIsolation() }}</output>
    @if (attached()) {
      <output data-testid="unhosted-identities">{{ unhostedIdentities }}</output>
    }
    <acceptance-precedence />
    <acceptance-toggle-group-precedence />
  `,
  styles: `
    :host {
      display: block;
      color-scheme: dark;
    }
    section {
      margin-block: 16px;
    }
    output {
      display: block;
    }
    .surface {
      inline-size: 160px;
      padding: 8px;
      background: #222;
      color: #eee;
    }
  `,
})
export class CompositionFixture {
  readonly attached = signal(false);
  readonly outsideErrors = signal(0);
  readonly identityKeys = signal(["first", "second"]);
  readonly identityDomain = signal<string | null>(null);
  readonly identityDomId = (key: string): string | null => {
    const domain = this.identityDomain();

    if (domain === null) {
      return null;
    }

    return `${domain}-${key}`;
  };
  readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly applications: ApplicationRef[] = [];
  readonly applicationIsolation = signal("unverified");
  readonly unhostedIdentities: string;

  constructor() {
    const parent = inject(EnvironmentInjector);
    const left = createEnvironmentInjector([CompositionEnvironmentIdentity], parent, "left");
    const right = createEnvironmentInjector([CompositionEnvironmentIdentity], parent, "right");
    const leftIdentity = left.get(CompositionEnvironmentIdentity);
    const rightIdentity = right.get(CompositionEnvironmentIdentity);

    this.unhostedIdentities = JSON.stringify([
      inject(CompositionApplicationIdentity).identity,
      leftIdentity.identity,
      leftIdentity.second,
      rightIdentity.identity,
      rightIdentity.second,
    ]);
    inject(DestroyRef).onDestroy(() => {
      left.destroy();
      right.destroy();

      for (const application of this.applications) {
        application.destroy();
      }
    });
  }

  /** A host reused after its application is destroyed takes a new ID from the new application. */
  async verifyApplicationNamespaces(): Promise<void> {
    const reusedHost = document.createElement("div");
    const freshHost = document.createElement("div");

    reusedHost.hidden = true;
    freshHost.hidden = true;
    document.body.append(reusedHost, freshHost);

    const first = await createApplication({
      providers: [{ provide: APP_ID, useValue: "identity-first" }],
    });
    const firstReference = createComponent(ApplicationHostIdentity, {
      environmentInjector: first.injector,
      hostElement: reusedHost,
    });

    first.attachView(firstReference.hostView);
    firstReference.destroy();
    first.destroy();

    const second = await createApplication({
      providers: [{ provide: APP_ID, useValue: "identity-second" }],
    });
    const bare = runInInjectionContext(second.injector, () => injectUniqueId("application-host"));
    const bareAgain = runInInjectionContext(second.injector, () =>
      injectUniqueId("application-host"),
    );
    const reused = createComponent(ApplicationHostIdentity, {
      environmentInjector: second.injector,
      hostElement: reusedHost,
    });
    const fresh = createComponent(ApplicationHostIdentity, {
      environmentInjector: second.injector,
      hostElement: freshHost,
    });

    try {
      second.attachView(reused.hostView);
      second.attachView(fresh.hostView);

      const identities = [bare, bareAgain, reused.instance.identity, fresh.instance.identity];
      let valid = true;

      for (const identity of identities) {
        if (typeof identity !== "string" || identity === "") {
          valid = false;
        }
      }

      this.applicationIsolation.set(String(valid && new Set(identities).size === 4));
    } finally {
      reused.destroy();
      fresh.destroy();
      second.destroy();
      reusedHost.remove();
      freshHost.remove();
    }
  }

  async mountIndependentApplications(): Promise<void> {
    for (const label of ["a", "b"]) {
      const host = this.element.querySelector(`[data-testid="independent-host-${label}"]`);

      if (!(host instanceof HTMLElement)) {
        throw new Error("Independent application host is missing");
      }

      const root = document.createElement("acceptance-independent-identities");

      host.append(root);

      const application = await createApplication();

      this.applications.push(application);
      application.bootstrap(IndependentIdentities, root);
    }
  }

  checkOutsideContext(): void {
    let errors = 0;

    try {
      injectUniqueId("outside");
    } catch {
      errors += 1;
    }

    try {
      injectUniqueValue("outside");
    } catch {
      errors += 1;
    }

    try {
      injectDeferred(new InjectionToken<string>("outside"));
    } catch {
      errors += 1;
    }

    this.outsideErrors.set(errors);
  }
}
