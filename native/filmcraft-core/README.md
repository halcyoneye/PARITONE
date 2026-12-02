# FilmCraft neutral SDR core

Isolated source extraction for the PARITONE dual-engine integration. The inputs
are already color-managed, oriented premultiplied linear sRGB RGBA `f32` pixels.
`color_match::solve` returns FilmCraft's native lightness, wheel, and saturation
grade. `Grade::apply` runs the original neutral SDR Lumetri operations and
`grade::bake` samples that pipeline on a red-fastest encoded sRGB lattice.

The neutral FilmCraft base is fixed; upstream timeline, unrelated effects,
creative presets, HDR, spatial masks, external LUTs, GUI, and brand assets are
not included. The separate `paritone` module implements adapter revision 1.
The desktop utility worker calls it through `desktop/filmcraft-fit.mjs`;
`desktop/filmcraft-input.mjs` validates the oriented, color-managed reference
crop. `scripts/build-filmcraft.mjs` checks PE imports and stages the helper and
source/notice files in `dist/native` for Electron's `resources/native`.

## Adapter revision 1

The native solver fits the selected reference. An optional second native solve
against the whole reference supplies only the lightness parameters. The native
grade renderer evaluates independent lightness-only and wheel/saturation-only
grades. A 513-node gray-axis grade ramp sets linear Rec. 709 luminance. The
color response modifies chroma at that luminance, reducing chroma only when
needed to reach the output gamut. Palette mode uses the fitted chroma vector;
Natural uses a neutral-axis cast that decreases with input chroma plus a
nonnegative radial response about the source color. Neutral and warm use soft
Oklab color-domain weights; the warm band is not face detection. Both protections
constrain chroma displacement, not tone. Overall mix is applied last in encoded
sRGB. Joint tone/color results can still couple at the gamut boundary.

This uses the native optimizer and grade, but is not intended to reproduce the
full upstream output with the PARITONE controls at maximum. The raw upstream
equivalence contract applies to `color_match` and `grade`, independent of this
adapter.

## One-shot helper protocol

`paritone-filmcraft-core.exe` requires stdin closure after a single request. All
integers and floats are little-endian. There are no filename arguments.

| Offset | Request field |
| --- | --- |
| 0 | Four-byte `FCQ1` magic |
| 4 | `u32` Cube edge, 2 through 65 |
| 8 | `u32` intent: 0 Natural, 1 Palette |
| 12 | Five `f32` controls in order: overall, tone, chroma, neutral, warm; each in [0, 1] |
| 32 | Three (`u32` width, `u32` height) pairs: source, selected reference, optional whole reference (0, 0 if absent) |
| 56 | Contiguous row-major RGBA `f32` rasters in the same order, premultiplied linear sRGB |

Each raster is limited to 4,096 pixels on either side and 3,240,000 pixels in
total, covering the existing 1,800 × 1,800 photo analysis envelope. Legal input
is reduced with the same native box filter and rejected if it has no remaining
visible support. Non-finite, out-of-range, invisible, truncated, and overlong inputs are
rejected. A success reply is `FCR1`, `u32` Cube edge, then exactly `edge^3`
triplets of encoded sRGB `f32` with red changing fastest. Failure exits nonzero
and writes a diagnostic to stderr. The caller must enforce its own deadline,
kill and reap the child on cancellation, and accept only an exit-zero response
of the exact expected shape. There is no automatic engine fallback.

The frozen upstream source workspace identifies itself as FilmCraft 0.20.1,
without a Git revision. Source SHA-256 and extraction boundaries are in
`source-map.json`. The FilmCraft source files carry MIT OR Apache-2.0 terms;
`LICENSE-MIT`, `LICENSE-APACHE`, and `NOTICE` are copied from that snapshot.
The upstream notice describes other upstream products/assets, not additional
dependencies of this crate. There are no third-party Cargo dependencies in
`Cargo.lock`; native Windows runtime imports must be checked against the actual
executable before making any deployment claim.

The initial extraction was checked against the full upstream Rust crate before
adding PARITONE behavior. Six fixtures matched at every float-grade and Cube
sample. The frozen fixture corpus and verification outputs are kept local in
`verification/filmcraft-engine-integration-20261118/`.
