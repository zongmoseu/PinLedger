# Read only the trusted example constraints or a hand-reviewed local fragment.
# Run in an empty build directory. No board connection or bitstream generation.
set here [file dirname [file normalize [info script]]]
if {$argc!=1} {error "Supply an explicitly reviewed XDC file"}
set xdc [file normalize [lindex $argv 0]]
if {[file exists pin-report.csv]} {error "Use a fresh build directory"}
read_verilog [file join $here .. examples demo.v]
synth_design -top pin_demo -part xc7a75tfgg484-2
read_xdc [file join $here .. examples board-settings.xdc]
read_xdc $xdc
opt_design
place_design
route_design
report_drc -file drc.rpt
report_io -file io.rpt
report_timing_summary -file timing.rpt
source [file join $here export.tcl]
pinledger_export exported.csv full
pinledger_export top-only.csv
set fp [open pin-report.csv {WRONLY CREAT EXCL}]
puts $fp "port,dir,pin,io,period_ns,bank"
set used {}
foreach name [lsort [get_ports]] {
    set port [get_ports [list $name]]
    set pin [get_property PACKAGE_PIN $port]
    set io [get_property IOSTANDARD $port]
    set dir [get_property DIRECTION $port]
    if {$pin eq "" || $io eq "DEFAULT" || $io eq ""} {error "Missing data at $name"}
    if {[lsearch -exact $used $pin]>=0} {error "Duplicate package pin"}
    lappend used $pin
    set pad [get_package_pins $pin]
    set bank [get_property BANK $pad]
    set period ""
    if {$name eq "clk"} {
        set period [get_property PERIOD [get_clocks -of_objects $port]]
        if {$period!=20.0} {error "Unexpected primary clock"}
    }
    puts $fp "$name,$dir,$pin,$io,$period,$bank"
}
close $fp
if {[llength $used]!=15} {error "Expected 15 pins"}
puts "PINLEDGER_VIVADO_OK 15"
exit
