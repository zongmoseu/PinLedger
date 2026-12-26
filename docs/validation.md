# PinLedger 0.1 validation

## Constraints round trip

1. The [15-bit fixture](../examples/demo.v) was synthesized, placed and routed in Vivado 2019.2 for xc7a75tfgg484-2. The pin assignments and primary clock were read back using Tcl. Those values agree with the checked-in lab map. The first isolated pin-only run reported CFGBVS-1 because no project configuration voltage had been supplied.
2. PinLedger generated a fresh reference-only fragment from the Yosys port list and the map. That fragment was reviewed and applied with the separate [board settings](../examples/board-settings.xdc) to the same fixture. These two settings belong to this specific lab design. They should not be inferred by the pin tool.
3. Both selectors in [export.tcl](../tools/export.tcl) were run against the routed design. All 15 port directions, PACKAGE_PIN values, IOSTANDARD values, package banks and the 20 ns input period agreed with the first export. Final report_drc found zero violations. The [full CSV](../examples/vivado.csv) and [port-only CSV](../examples/top-only.csv) are consumed by the regression tests. No FPGA was programmed.

Reproduce after verifying the settings and fragment locally. Use a new directory. The Tcl flow takes a trusted XDC file and runs it through Vivado. Never supply an untrusted file from a third party.

```sh
mkdir build
node cli.js --net examples/ports.json --xdc examples/known.xdc --board examples/hx75.json --draft build/fragment.xdc
cd build
vivado -mode batch -source ../tools/vivado_check.tcl -tclargs fragment.xdc
```

The layout run cross-checks the static parser against Vivado. It cannot check physical board wiring, the schematic, supply voltage, mechanical inputs or signal integrity. No claim about timing closure on an arbitrary board follows from a clean DRC.

## Existing project checks

The following top-module port lists were extracted with Yosys and compared to the XDC files using the same reference. The existing project files were left unchanged. Out-of-scope statements include configuration settings and timing exceptions.

| Design | Bound | Parsed statements | Out of scope | Unsupported | Errors |
|---|---:|---:|---:|---:|---:|
| [CoreLab](https://github.com/zongmoseu/CoreLab/blob/d7011cfe8bd6628918f842717b139e0b47ef5855/board/corelab.xdc) | 7/7 | 8/13 | 5 | 0 | 0 |
| [SynthLab](https://github.com/zongmoseu/SynthLab/blob/fe7b8163fa57f700ee80738758c13b28dffe4fcd/board/synth.xdc) | 7/7 | 8/13 | 5 | 0 | 0 |
| Local FabricLab carrier | 15/15 | 16/22 | 6 | 0 | 0 |

The extra eight controls in the reference are the four switches and four keys of the local HX75 carrier. KEY1/2 and KEY3/4 have different I/O standards in that reference. The data is not a universal pinout for boards fitted with the same chip.

## Regression suite

Fourteen Node tests cover both export paths, offset and ascending buses, 15 individual omissions, all 105 pairwise swaps, line continuation, invalid profiles, dynamic Tcl, unsupported commands, output protection and CLI exit codes. The offline headless browser test checks selection, row jumps, filtering, file input, CSV and XDC output, incomplete coverage, and five viewport widths. The intentionally broken fixture yields nine diagnostics. An individual mistake can cause more than one diagnostic.
