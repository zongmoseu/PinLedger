// SPDX-License-Identifier: MIT
// Small synthesis fixture covering clock, keys, switches, LEDs and UART pins.
// For constraints review only. Do not use this as a serial interface.
module pin_demo(input wire clk, rx,
                input wire [3:0] sw, key_n,
                output reg tx=1,
                output reg [3:0] led=0);
  (* ASYNC_REG="TRUE" *) reg [8:0] first=0, second=0;
  always @(posedge clk) begin
    first <= {rx,sw,key_n};
    second <= first;
    led <= second[7:4] ^ ~second[3:0];
    tx <= second[8];
  end
endmodule
