# SPDX-License-Identifier: MIT
# Source in Vivado with a synthesized/implemented design open.
# pinledger_export my-ports.csv
# pinledger_export trusted-reference.csv full
proc pinledger_export {path {mode ports}} {
    if {$mode ni {ports full}} {error "Use ports or full"}
    if {[file exists $path]} {error "Choose a new file name"}
    set rows {}
    if {$mode eq "full"} {lappend rows "port,dir,pin,io,period_ns,bank"} else {lappend rows "port,dir"}
    set names [lsort [get_ports]]
    if {![llength $names]} {error "Open a synthesized or implemented design first"}
    foreach name $names {
        if {![regexp {^[a-zA-Z_][a-zA-Z0-9_]*(\[-?[0-9]+\])?$} $name]} {
            error "Unsupported port name $name"
        }
        set p [get_ports [list $name]]
        set dir [get_property DIRECTION $p]
        if {$dir ni {IN OUT INOUT}} {error "Unknown direction on $name"}
        if {$mode eq "ports"} {
            lappend rows "$name,$dir"
            continue
        }
        set pin [get_property PACKAGE_PIN $p]
        set io [get_property IOSTANDARD $p]
        if {$pin eq "" || $io eq "" || $io eq "DEFAULT"} {error "Missing pin or IOSTANDARD on $name"}
        set bank [get_property BANK [get_package_pins $pin]]
        set period ""
        if {$dir eq "IN"} {
            set clocks [get_clocks -quiet -of_objects $p]
            if {[llength $clocks] > 1} {error "Multiple clocks on $name"}
            if {[llength $clocks] == 1} {set period [get_property PERIOD $clocks]}
        }
        lappend rows "$name,$dir,$pin,$io,$period,$bank"
    }
    set fp [open $path {WRONLY CREAT EXCL}]
    fconfigure $fp -encoding ascii -translation lf
    puts $fp [join $rows "\n"]
    close $fp
    puts "PinLedger $mode export complete ([llength $names] ports)"
}
