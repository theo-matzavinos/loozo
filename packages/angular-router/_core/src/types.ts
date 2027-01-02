import type {
  ActivatedRouteSnapshot,
  RouterStateSnapshot,
  Route as NativeRoute,
  GuardResult,
  MaybeAsync,
  PartialMatchRouteSnapshot,
  UrlSegment,
  UrlTree,
  RedirectCommand,
} from "@angular/router";
import type { Observable } from "rxjs";
import type { ParamCodec, CodecValue, HasFallback, IsArray } from "./codecs.js";
import type { CatchallName } from "./path.js";
import type { Destination } from "./destination.js";

declare const routeBrand: unique symbol;
/**
 * Type-only key of a route's method-free projection; never a runtime property.
 *
 * @internal
 */
export declare const routeSchema: unique symbol;

/**
 * A nominal route declaration created by `defineRoute`, not a native Angular Route.
 *
 * @remarks
 * Prefer inference from `defineRoute` over explicit generic arguments. The
 * optional `__params`, `__search`, `__data`, `__title` and `__outlet` members are type witnesses only;
 * they are not populated runtime properties. `path` is the only enumerable runtime
 * property; behavior and parent/codec/effective-path metadata are private. Spreading a
 * declaration does not produce another valid route.
 *
 * @typeParam Path - The local authored path literal, not the effective URL path.
 * @typeParam Params - Effective inherited and local logical path values.
 * @typeParam Search - Effective inherited and local logical search values; keys
 * without a fallback or array codec are optional. URL creation accepts every key as optional.
 * @typeParam Resolvers - Local resolver callbacks; data is the value Angular delivers for each
 * result (a stream's first emission, a promise's settled value) and excludes a delivered
 * Angular RedirectCommand.
 * @typeParam Fragments - This declaration's own allowed fragment-name union.
 * @typeParam Catchall - Whether the declaration is a terminal catchall leaf.
 * @typeParam Data - Effective resolver data: the ancestors' resolver results, then
 * this declaration's own, a nearer key hiding an ancestor's key of the same name.
 * Defaults to the local results alone.
 * @typeParam Title - `string` when this declaration or an ancestor declares a title,
 * otherwise `undefined`.
 * @typeParam Outlet - The named outlet the declaration renders in, its own `outlet` or
 * its branch ancestor's, or `undefined` in the primary outlet.
 */
export interface Route<
  Path extends string,
  Params,
  Search,
  Resolvers = {},
  Fragments extends string = string,
  Catchall extends boolean = CatchallName<Path> extends never ? false : true,
  Data = LocalData<Resolvers>,
  Title extends string | undefined = undefined,
  Outlet extends string | undefined = undefined,
> {
  /** Type-only: this declaration without step methods or extension witnesses. */
  readonly [routeSchema]: Route<
    Path,
    Params,
    Search,
    Resolvers,
    Fragments,
    Catchall,
    Data,
    Title,
    Outlet
  >;
  /** Type-only nominal brand carrying fragment and catchall metadata; not populated at runtime. */
  readonly [routeBrand]: {
    /** Type-only: this declaration's own allowed fragment-name union. */
    readonly fragments: Fragments;
    /** Type-only: whether this declaration is a terminal catchall leaf. */
    readonly catchall: Catchall;
  };
  /** The exact local authored path supplied to `defineRoute`. */
  readonly path: Path;
  /** Type-only witness for effective path values; not populated at runtime. */
  readonly __params?: Params;
  /** Type-only witness for effective search values; not populated at runtime. */
  readonly __search?: Search;
  /** Type-only witness for the effective resolver data Angular delivers, excluding redirects. */
  readonly __data?: Data;
  /** Type-only witness: string when this declaration or an ancestor declares a title. */
  readonly __title?: Title;
  /** Type-only witness: the named outlet, or undefined in the primary outlet. */
  readonly __outlet?: Outlet;
}

/** A method-free projection of an authored declaration, for generated consumers. */
export type RouteSchema<Target extends AnyRoute> = Target[typeof routeSchema];

/**
 * What Angular delivers for a resolver's result: a stream's first emission as it is, or a
 * promise's (or thenable's) settled value, which adopts any thenable it settles with, or the
 * value itself. A stream or promise inside that value stays one: Angular doesn't wait for it.
 */
type Delivered<Value> = Value extends Observable<infer Emitted> ? Emitted : Awaited<Value>;
// Only a delivered RedirectCommand redirects the navigation instead of becoming data.
type Resolved<Callback> = Callback extends (...args: any[]) => infer Value
  ? Exclude<Delivered<Value>, RedirectCommand>
  : never;
export type AnyRoute = Route<string, any, any, any, any, boolean, any, any, any>;
/** Extracts a declaration's effective inherited and local path-value types. */
export type ParamsOf<Target> =
  Target extends Route<string, infer Params, any, any, any, boolean, any, any, any> ? Params : {};
/** Extracts effective parsed search-value types; keys without a fallback or array codec are optional. */
export type SearchOf<Target> =
  Target extends Route<string, any, infer Search, any, any, boolean, any, any, any> ? Search : {};
/**
 * Effective search values accepted by URL creation: every key may be omitted or
 * `undefined`, and a supplied value has the key's codec type.
 */
export type SearchInputOf<Target> = {
  readonly [Key in keyof SearchOf<Target>]?: SearchOf<Target>[Key] | undefined;
};
/** Extracts only the selected declaration's own allowed fragment-name union. */
export type FragmentsOf<Target> =
  Target extends Route<string, any, any, any, infer Fragments, boolean, any, any, any>
    ? Fragments
    : never;
export type CodecMap = Record<string, ParamCodec<any>>;
export type LocalParams<Path extends string, Codecs> = {
  readonly [Key in keyof Codecs]: Key extends CatchallName<Path>
    ? readonly CodecValue<Codecs[Key]>[]
    : CodecValue<Codecs[Key]>;
};
// An array key reads every value; other keys read one value.
type SearchValue<Codec> =
  IsArray<Codec> extends true ? readonly CodecValue<Codec>[] : CodecValue<Codec>;
// Fallback and array keys always read a value: the fallback, or an array that may be empty.
type AlwaysReads<Codec> = HasFallback<Codec> extends true ? true : IsArray<Codec>;
// A missing, repeated or invalid value leaves a plain key absent.
export type SearchValues<Codecs> = {
  readonly [
    Key in keyof Codecs as AlwaysReads<Codecs[Key]> extends true ? Key : never
  ]: SearchValue<Codecs[Key]>;
} & {
  readonly [
    Key in keyof Codecs as AlwaysReads<Codecs[Key]> extends true ? never : Key
  ]?: SearchValue<Codecs[Key]>;
};
export type EffectiveParams<Path extends string, Codecs, Parent> = ParamsOf<Parent> &
  LocalParams<Path, Codecs>;
export type EffectiveSearch<Codecs, Parent> = SearchOf<Parent> & SearchValues<Codecs>;
/** The data Angular delivers for a declaration's own resolvers, excluding redirects. */
export type LocalData<Resolvers> = { readonly [Key in keyof Resolvers]: Resolved<Resolvers[Key]> };
/**
 * Resolver data of a declaration's whole chain: the parent's effective data with the local
 * results laid over it. A required local key hides an inherited key of the same name; a local
 * key that may be absent (optional, or an index signature's) adds its result to the inherited
 * value it covers, which stays as required as it was. A name known only through an index may be
 * missing, so it reads as `undefined` too, and a read through an index gives every result its key
 * could select, inherited or local, the same map's names included. Keys are JavaScript property
 * keys: a string enum member is its string, and `1` is `"1"`; a name every object has, such as
 * `toString`, follows the same rules. Each alternative of a union of resolver maps is laid over
 * the parent's data on its own.
 */
export type EffectiveData<Resolvers, Parent> = Resolvers extends unknown
  ? Overlay<
      Parent extends { readonly __data?: infer Data } ? Data : {},
      // Most routes have no resolvers. Skip remapping an empty set of keys.
      keyof Resolvers extends never ? Resolvers : DeclaredResolvers<Resolvers>
    >
  : never;
// An inline conditional's alternative gets the other's keys as `?: undefined`: no resolver there.
// A resolver typed `any` is one. A string enum member names the property its string does.
type DeclaredResolvers<Resolvers> = {
  [
    Key in keyof Resolvers as unknown extends Resolvers[Key]
      ? PropertyName<Key>
      : [Resolvers[Key]] extends [undefined]
        ? never
        : PropertyName<Key>
  ]: Resolvers[Key];
};
type PropertyName<Key> = Key extends string ? `${Key}` : Key;
/**
 * What any alternative of a union of resolver maps holds at Key: its own key's value, else what
 * its declared resolvers hold under Key's property name, so a string enum member and its string,
 * or `1` and `"1"`, find each other's callback.
 *
 * @internal
 */
export type Entries<New, Key extends PropertyKey> = New extends unknown
  ? Key extends keyof New
    ? New[Key]
    : Overlapping<DeclaredResolvers<New>, PropertyName<Key>>
  : never;
// Each inherited key stays unless a required local key replaces it, and adds every local result
// that may sit at its name. A local key that isn't required adds the inherited results that may
// sit at its name, unless an inherited name lays it over that one. A local key that isn't
// required also adds every result its own map's indexes may supply at its name, and a local index
// the results of the local names and indexes it can select. A name known only through an index
// may be missing, so it reads as `undefined` too. A required local name keeps its own result.
// A route that contributes no resolver keys leaves the whole inherited type intact.
type Overlay<Inherited, Own> = keyof Own extends never
  ? Inherited
  : Inherited extends unknown
    ? {
        readonly [
          Key in keyof Inherited as KeyIdentity<Key> extends KeyIdentity<RequiredKeys<Own>>
            ? never
            : Key
        ]: Inherited[Key] | Resolved<Overlapping<Own, Key>>;
      } & {
        readonly [
          Key in keyof Own as Key extends RequiredKeys<Own>
            ? Key
            : KeyIdentity<Key> extends KeyIdentity<Names<Inherited>>
              ? never
              : Key
        ]:
          | Resolved<Own[Key]>
          | (Key extends RequiredKeys<Own> ? never : Overlapping<Inherited, Key>)
          | (Key extends RequiredKeys<Own> ? never : Resolved<Overlapping<Own, Key>>)
          | ({} extends Record<Key, 1> ? undefined : never);
      }
    : never;
// The names a map always has, without its index signatures. `{} extends Pick<Map, Key>` would
// compare `{}`'s own `toString` or `valueOf` with the resolver instead of asking whether it's there.
type RequiredKeys<Map> = keyof {
  [
    Key in keyof Map as {} extends Record<Key, 1>
      ? never
      : Map extends Record<Key, unknown>
        ? Key
        : never
  ]: never;
};
// A map's keys without its index signatures.
type Names<Map> = keyof { [Key in keyof Map as {} extends Record<Key, 1> ? never : Key]: never };
// A name can be supplied by several indexes. A direct Map[Key] can select just the
// narrowest one or even an undeclared Object method. Check each declared key instead.
// A pattern can in turn absorb a declared name from keyof. Collect names separately so
// that an optional callback at an inherited name still contributes its own result.
// A read through an index also includes names and other indexes it can select.
type Overlapping<Map, Key extends PropertyKey> =
  {} extends Record<Key, 1>
    ? SharedIndex<Map, Key> | SharedIndex<Map, Key, NarrowerKeys<Map>> | IndexedNames<Map, Key>
    : ValuesAt<Map, Key> | ValuesAt<Map, Key, NarrowerKeys<Map>> | ValuesAt<Map, Key, Names<Map>>;
// Names of numbers that `${infer Value extends number}` infers no number from.
type NonFinite = "Infinity" | "-Infinity" | "NaN";
// Map's keys without a string index: `keyof` lets a string index absorb narrower patterns.
type NarrowerKeys<Map> = keyof {
  [Index in keyof Map as string extends Index ? never : Index]: never;
};
// For an index Key: the values of Map's indexes that can share a name with it, partly
// overlapping patterns included.
type SharedIndex<Map, Key, Other = keyof Map> = Other extends keyof Map
  ? {} extends Record<Other, 1>
    ? [KeyIdentity<Key> & KeyIdentity<Other>] extends [never]
      ? never
      : Map[Other]
    : never
  : never;
// For an index, collect each declared name it covers. For a name, collect each key
// that covers it. The same property spelling rules apply in both directions.
type IndexedNames<Map, Key, Other = Names<Map>> = Other extends keyof Map
  ? CoveredValue<Key, Other, Map[Other]>
  : never;
type ValuesAt<Map, Name, Key = keyof Map> = Key extends keyof Map
  ? CoveredValue<Key, Name, Map[Key]>
  : never;
// Numeric names use their canonical spelling. "01" and "1.0" are distinct from 1.
type CoveredValue<Index, Name, Result> = Name extends Index
  ? Result
  : Name extends number
    ? `${Name}` extends Index
      ? Result
      : never
    : Name extends NonFinite
      ? number extends Index
        ? Result
        : never
      : Name extends `${infer Value extends number}`
        ? number extends Value
          ? never
          : Value extends Index
            ? Result
            : never
        : never;
/**
 * The named outlet a declaration renders in, or `undefined` in the primary outlet.
 *
 * @internal
 */
export type OutletOf<Target> = Target extends { readonly __outlet?: infer Outlet }
  ? Outlet
  : undefined;
/**
 * A declaration's outlet: its own `outlet` fact, or its parent's outlet.
 *
 * @internal
 */
export type EffectiveOutlet<Own, Parent> = Own extends string ? Own : OutletOf<Parent>;
/** The title type of a declaration's chain: string when it or an ancestor declares one. */
export type TitleOf<Target> = Target extends { readonly __title?: infer Title } ? Title : undefined;
/** A local title makes the chain's title a string; otherwise the parent's title type carries over. */
export type EffectiveTitle<LocalTitle, Parent> = unknown extends LocalTitle
  ? TitleOf<Parent>
  : [LocalTitle] extends [undefined]
    ? TitleOf<Parent>
    : string;
/**
 * JavaScript property identity: a numeric key and its string spelling are one property.
 *
 * @internal
 */
export type KeyIdentity<Key> = Key extends number ? `${Key}` : Key;
/**
 * Shared parsed inputs supplied to typed guards and resolvers.
 * The container and maps are shallow-frozen; nested codec values remain opaque.
 */
export type Inputs<Params, Search> = {
  /** Logical positional path values, not Angular's matrix-merged params. */
  readonly params: Readonly<Params>;
  /** Logical declared search values; plain keys without a valid value are absent. */
  readonly search: Readonly<Search>;
};
/**
 * A local resolver invoked after successful effective input parsing.
 * Callback entry has Angular's injection context; later awaits do not inherit it.
 * Angular owns first-emission, empty, redirect, error and teardown behavior.
 *
 * @param inputs - Effective inherited and local parsed values.
 * @param snapshot - The declaring route's native snapshot.
 * @param state - The native router state being resolved.
 * @returns A scalar, Promise, Observable or RedirectCommand result.
 */
export type Resolver<Params, Search> = (
  inputs: Inputs<Params, Search>,
  snapshot: ActivatedRouteSnapshot,
  state: RouterStateSnapshot,
) => unknown;
/**
 * A title callback, run by Angular as a resolver: entered in Angular's injection context
 * after successful effective input parsing, alongside the route's local resolvers.
 *
 * @param inputs - Effective inherited and local parsed values.
 * @param snapshot - The declaring route's native snapshot.
 * @param state - The native router state being resolved.
 * @returns The page title, synchronously or via Promise/Observable.
 */
export type TitleResolver<Params, Search> = (
  inputs: Inputs<Params, Search>,
  snapshot: ActivatedRouteSnapshot,
  state: RouterStateSnapshot,
) => MaybeAsync<string>;
/**
 * An activation callback entered in Angular's injection context after parsing.
 * Parse failures prevent entry and propagate as navigation errors, not false.
 *
 * @param inputs - The declaring route's effective parsed params/search.
 * @param snapshot - The native route snapshot, or the child snapshot for
 * canActivateChild (whose inputs still belong to the declaring parent).
 * @param state - The native target router state.
 * @returns A native guard result, synchronously or via Promise/Observable.
 */
export type ActivationGuard<Params, Search> = (
  inputs: Inputs<Params, Search>,
  snapshot: ActivatedRouteSnapshot,
  state: RouterStateSnapshot,
) => MaybeAsync<GuardResult>;
/**
 * A candidate matching callback entered in Angular's injection context after parsing.
 * Unlike activation callbacks, it has no ancestor positional path values. It isn't
 * entered when the candidate's own path params fail to parse; the route then
 * doesn't match, or its onInvalidParams handler decides.
 *
 * @param inputs - Local positional params plus effective inherited/local search.
 * @param routeConfig - Angular's native candidate configuration.
 * @param segments - Angular's candidate URL segments.
 * @param partialSnapshot - Angular's native partial matching snapshot.
 * @returns A native guard result; false permits Angular's next candidate.
 */
// oxlint-disable-next-line max-params -- Parsed inputs precede Angular's three CanMatchFn arguments.
export type MatchingGuard<Params, Search> = (
  inputs: Inputs<Params, Search>,
  routeConfig: NativeRoute,
  segments: UrlSegment[],
  partialSnapshot: PartialMatchRouteSnapshot,
) => MaybeAsync<GuardResult>;

/**
 * The error passed to onInvalidParams: the first of the candidate's own path
 * params that failed to parse. The error class is not exported.
 */
export type PathInputError = Error & {
  /** Always `"path"`: search never takes part in matching. */
  readonly source: "path";
  /** The failed param's name. */
  readonly key: string;
  /** Why the raw value was rejected; the codec failure is the error's `cause`. */
  readonly reason: "missing" | "repeated" | "invalid";
};
/**
 * Decides what a candidate whose own path params fail to parse does instead of
 * not matching. Entered in Angular's injection context; throwing or rejecting
 * fails the navigation.
 *
 * @param error - The path input error, with the codec failure as its cause.
 * @param routeConfig - Angular's native candidate configuration.
 * @param segments - Angular's candidate URL segments.
 * @param partialSnapshot - Angular's native partial matching snapshot.
 * @returns `false` to try Angular's next candidate, or a UrlTree/RedirectCommand
 * to redirect; `true` is rejected because the params are invalid.
 */
// oxlint-disable-next-line max-params -- The path error precedes Angular's three CanMatchFn arguments.
export type InvalidParamsHandler = (
  error: PathInputError,
  routeConfig: NativeRoute,
  segments: UrlSegment[],
  partialSnapshot: PartialMatchRouteSnapshot,
) => MaybeAsync<false | UrlTree | RedirectCommand>;

// Infer the supplied keys, then check only those values: absent fields must not
// constrain inherited native Object members. With no supplied keys, the whole
// all-optional schema keeps a callable (String's own `search`) from matching.
type SearchInput<Schema, Keys extends keyof Schema> = keyof Schema extends never
  ? Record<string, never>
  : [Keys] extends [never]
    ? Schema
    : Pick<Schema, Keys>;
/**
 * The `search` field type of URL values for supplied keys; `never` for a searchless
 * destination and for one in a named outlet, whose query belongs to the primary route.
 */
export type SearchFieldOf<Target extends AnyRoute, SearchKeys> =
  OutletOf<Target> extends string
    ? never
    : keyof SearchInputOf<Target> extends never
      ? never
      : SearchInput<SearchInputOf<Target>, SearchKeys & keyof SearchInputOf<Target>>;
// A declared optional field takes `undefined` too, under exactOptionalPropertyTypes as
// well; a forbidden one stays `never`.
type OptionalField<Value> = [Value] extends [never] ? never : Value | undefined;
/** URL values for a destination without effective path params. */
export type PathlessUrlValues<Search, Fragment> = {
  /** Forbidden: the destination has no effective path params. */
  params?: never;
  /** Any declared search values; absent or undefined values are omitted, the whole record too. `never` when the destination declares no search. */
  search?: OptionalField<Search>;
  /** An optional logical name declared by this exact destination, without `#`; undefined omits it. `never` when it declares none. */
  fragment?: OptionalField<Fragment>;
};
/** URL values for a destination with effective path params. */
export type PathUrlValues<Params, Search, Fragment> = {
  /** All effective path values; catchalls are readonly element-value arrays. */
  params: Params;
  /** Any declared search values; absent or undefined values are omitted, the whole record too. `never` when the destination declares no search. */
  search?: OptionalField<Search>;
  /** An optional logical name declared by this exact destination, without `#`; undefined omits it. `never` when it declares none. */
  fragment?: OptionalField<Fragment>;
};
/**
 * Explicit values for URL creation and generated link/navigation calls.
 * Effective path keys must be present; every search key may be omitted, and a
 * declared search record or fragment may be `undefined`, which omits it.
 * Paramless/searchless routes forbid those fields. Fragment names come only
 * from the destination's own declaration. A destination in a named outlet takes
 * params only.
 *
 * @remarks
 * One object type literal, not an intersection: TypeScript relates a string to
 * each member of an intersection without its weak-type check, so String's own
 * `search` method would match the search field. A type literal, unlike an
 * interface, stays assignable to `Record<string, unknown>`.
 *
 * @typeParam Target - The selected route declaration.
 * @typeParam SearchKeys - Supplied search keys inferred by each call to preserve
 * optional-key typing, including keys that coincide with Object members.
 */
export type UrlValues<
  Target extends AnyRoute,
  SearchKeys extends keyof SearchOf<Target> = keyof SearchOf<Target>,
> = keyof ParamsOf<Target> extends never
  ? PathlessUrlValues<SearchFieldOf<Target, SearchKeys>, FragmentsOf<Target>>
  : PathUrlValues<ParamsOf<Target>, SearchFieldOf<Target, SearchKeys>, FragmentsOf<Target>>;

type CompatibleKeys<Source, Value> = {
  [Key in keyof Source]: Source[Key] extends Value ? Key : never;
}[keyof Source];
type Mapping<Source, Destination> = {
  [Key in keyof Destination]: CompatibleKeys<Source, Destination[Key]>;
};
type Forwardable<Source, Destination> = {
  [Key in keyof Destination]: Key extends keyof Source
    ? Source[Key] extends Destination[Key]
      ? never
      : Key
    : Key;
}[keyof Destination] extends never
  ? true
  : false;
/**
 * A typed redirect to a genuine destination, not a concrete URL.
 *
 * @remarks
 * Params map destination keys to compatible effective source path keys. Omission
 * forwards by name only when all target keys are compatible. Search and fragment
 * policies are mandatory. Search preserve retains the original query text, drop
 * removes it, and replace serializes explicit target-typed values (`{}` removes
 * the query). Fragment preserve retains the incoming raw name, whereas replace
 * requires a target-declared name. Angular executes the redirect.
 */
export type Redirect<
  SourceParams,
  Target extends AnyRoute,
  SearchKeys extends keyof SearchOf<Target>,
> = {
  /** A destination imported from the target route's `destination.generated.ts`. */
  to: Destination<Target>;
  /** Explicit query policy: preserve incoming text, drop it, or replace with values. */
  search:
    | {
        /** Discard incoming queries and serialize explicit target-typed values. */
        mode: "replace";
        /** Any target search keys; unknown keys fail. */
        values: SearchInput<
          SearchInputOf<NoInfer<Target>>,
          SearchKeys & keyof SearchInputOf<NoInfer<Target>>
        >;
      }
    | {
        /** Keep the original query text, or remove all incoming query values. */
        mode: "preserve" | "drop";
      };
  /** Explicit hash policy; preserved incoming names need not be declared. */
  fragment:
    | {
        /** Keep the raw incoming hash, or remove it entirely. */
        mode: "preserve" | "drop";
      }
    | (FragmentsOf<Target> extends never
        ? never
        : {
            /** Replace the incoming hash with an explicitly declared target name. */
            mode: "replace";
            /** A logical target fragment name without the `#` delimiter. */
            value: FragmentsOf<Target>;
          });
} & (Forwardable<SourceParams, ParamsOf<Target>> extends true
  ? {
      /** Optional destination-key to source-key mapping; otherwise forward by name. */
      params?: Mapping<SourceParams, ParamsOf<Target>>;
    }
  : {
      /** Required mapping of every destination path key to a compatible source key. */
      params: Mapping<SourceParams, ParamsOf<Target>>;
    });
