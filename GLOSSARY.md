# loozo packages

Terms for the router's typed routes and the packages built on them, for Origami's query field, Combobox, Autocomplete, Dialog, colour parts and Carousel, and for its Splitter.

## Language

**Owner**:
The declaration that declares a search key. Its descendants inherit the key and can't redeclare it.
_Avoid_: scope, parent route

**Retained search key**:
A search key its owner marks so that `link` and `navigate` keep its current value when the caller leaves it out.
_Avoid_: sticky param, persistent param

**Remembered search key**:
A search key its owner marks with a storage id, so that its last committed value is stored and written back into the URL when a navigation enters the owner without it.
_Avoid_: persisted param, hydrated param, saved search

**Search storage adapter**:
The `SearchStorage` the router reads and writes remembered values through. Browser storage is built in; a cookie adapter makes the server's first render use the values.
_Avoid_: persistence backend, store

**File input**:
A standard `File` value inside a mutation's input, sent in the request body and validated by the input schema.
_Avoid_: attachment (Estia's product word), upload field

**`file` procedure**:
A procedure of kind `file`, whose handler returns a file's bytes (a `Blob` or `File`), answered from a same-origin GET URL or a JS call.
_Avoid_: download procedure, asset

**File URL**:
The typed GET URL of a `file` procedure call, usable in `href`, `<img src>` and download links.
_Avoid_: download link (it's also shown inline)

**Query**:
The full text of a query field or SearchBar, such as `report status:submitted by:@me`. The consumer parses it; Origami and fold never do.
_Avoid_: search, search string (a search key is a router URL concept)

**Query token**:
A range of the query the consumer reports back after parsing, with an optional qualifier and value, valid or invalid, and a message when invalid.
_Avoid_: chip (a chip is a chosen Combobox value), tag, term

**Chip**:
One chosen value of a multiple Combobox (`ogComboboxMultiple`), shown before its input with a control that removes it. It is a value, never text the consumer parses out of a query.
_Avoid_: tag, token, pill

**Qualifier**:
The key part of a query token before its separator, such as `status` in `status:submitted`. An unknown qualifier is an invalid query token.

**Suggestion**:
A consumer-supplied completion for the query token at the caret: a label to show and the text it inserts over a range of the query.
_Avoid_: option (a Combobox or Select option commits a value; a suggestion edits text)

**Query analysis**:
The consumer's analysis of one query at one caret: its query tokens and the suggestions for the token at the caret, stamped with the query and caret it applies to.
_Avoid_: parse result

**Autocomplete item**:
One row of an Autocomplete's list. Choosing it emits its `chosen` output and, when it has a value, writes that value as the Autocomplete's text.
_Avoid_: option (a Combobox or Select option commits a value), suggestion (a query field suggestion edits a range of the query)

**Colour**:
An immutable `OrigamiColor`: an sRGB colour with alpha, held in one edit space (RGB, HSL or HSB) whose channel values it keeps exactly, so hue and saturation survive at black and grey.
_Avoid_: color string, CSS colour (a CSS string is one of its formats)

**Channel**:
One numeric component of a colour in an edit space: red, green, blue, hue, saturation, lightness, brightness or alpha, with its own range and step.
_Avoid_: component, axis (an axis is where a colour area shows a channel)

**Edit space**:
The colour space (RGB, HSL or HSB) whose channels a colour holds and a part edits; converting to another space may round and lose powerless channels.
_Avoid_: format (a format is text output such as hex)

**Colour area**:
A part that edits two channels of a colour on one plane: saturation on x and brightness or lightness on y, at the colour's hue. A press or drag writes both at once; its axis sliders are its keyboard controls.
_Avoid_: colour plane, 2D slider, colour field (a colour field is a text input)

**Axis slider**:
A colour area's focusable `role="slider"` for one axis, its own tab stop, whose arrow keys edit only that axis's channel.
_Avoid_: area thumb (the Thumb is the colour's position, which a press grabs), handle

**Swatch**:
A part that shows one colour. Inside a swatch group it's a selectable preset; standalone it's a preview.
_Avoid_: chip (a chosen Combobox value), tile

**Colour field**:
A part whose text Input takes a typed colour and commits it on blur or Enter; until then the text is the user's, and unparseable text stays as a parse error on the colour's form field.
_Avoid_: colour input (an Input is the field's text element), hex field (it reads every format)

**Draft**:
A colour field's text as the owner holds it: the colour in the field's format, or the unparseable text a commit kept. One per colour owner; any write to the colour replaces it.
_Avoid_: buffer, pending value (typed text isn't the draft until a commit)

**Splitter**:
An Origami group of panels laid out along one axis whose sizes the user changes by dragging or moving the Handles between them. Nested Splitters are independent groups; docking layouts aren't Splitters.
_Avoid_: resizable, panel group, split pane

**Handle**:
The focusable `role="separator"` part between two adjacent panels of a Splitter; dragging it or pressing its keys moves size between exactly those two panels.
_Avoid_: separator (Toolbar's separator is passive), gutter, resize trigger, divider

**Primary panel**:
The one of a Handle's two panels whose size the Handle announces and whose collapse Enter toggles: the panel before the Handle unless the Handle names the panel after it.
_Avoid_: controlled panel, target panel

**Collapsed size**:
The size a collapsible panel takes when collapsed; at or below it the panel renders collapsed. It isn't ordered against the panel's minimum: both default to 0. At collapsed size 0 the panel is inert.

**Swipe handle**:
The Dialog part a swipe starts on: a region of the sheet, such as a grab bar or header, that the user drags toward the sheet's edge to dismiss it.
_Avoid_: grabber, drag handle, swipe area (Base UI's swipe area opens a drawer)

**Slide picker**:
The Carousel's grouped buttons, one per slide, each jumping to its slide; the current slide's button is disabled but stays a Tab stop.
_Avoid_: indicators, dots (Origami's Indicators mark a selection's position; dots is a look)

**Reorder list**:
An Origami list whose items the user puts in a new order within the list by dragging an item's Grip, by a keyboard grab on the Grip, or with Move buttons; its value holds the item values in their order.
_Avoid_: sortable (Sort orders a table by a column), drag list, drop list

**Grip**:
The button in a Reorder item that starts a pointer drag or a keyboard grab of that item.
_Avoid_: handle (a Splitter's Handle resizes panels), drag handle
