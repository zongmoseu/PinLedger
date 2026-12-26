# PinLedger

把 FPGA 顶层端口、XDC 和一份经过核对的板卡表放在一起，**在综合或上板前找出错接、互换和漏配**。例如 RX 与 TX 交换后仍然各占一个合法管脚，只检查重复分配发现不了这类错误。PinLedger 能直接指出两行约束、参考位置和受影响的端口。

An offline XDC reviewer for Yosys and Vivado port exports. Detect collisions, swapped signals, missing constraints, direction mismatches and incorrect primary clock periods. One shared engine for browser and CLI.

[下载单文件工作台](https://github.com/zongmoseu/PinLedger/releases/latest/download/PinLedger.html) · [完整源码](https://github.com/zongmoseu/PinLedger/releases/latest/download/PinLedger.zip) · [验证记录](docs/validation.md) · [MIT](LICENSE)

![端口核对、XDC 编辑和逐行报错](docs/workbench.png)

## 先试一下

1. 下载并打开 `PinLedger.html`，不需要安装软件。内置一份**故意写错、禁止实施**的 [XDC](examples/broken.xdc)。点第一个问题跳到第 3 行，观察 rx 与 tx 的管脚怎样互换。
2. 把 rx 改成 W20，tx 改成 W19，两个互换诊断会消失。点「只看问题」，再搜 KEY1，核对电平标准。
3. 选择「载入示例 → 参考示例」，15 个端口应全部匹配。页面不上传文件、不执行 Tcl、不访问设备。关闭页面前先保存编辑后的文本。

**安全边界**　所有参考值都需要依据具体板卡版本的原理图独立核对。内置材料来自指定实验工程，只覆盖该接口的 15 个端口。通过表示所选范围与输入的参考一致，无法证明参考表正确，也不验证供电、Bank 电气兼容性、时序或可布线性。最终仍需在 Vivado 中检查 DRC 和时序。普通型号相同不能保证管脚相同。

## 接入自己的工程

**已有 Vivado 工程**　打开综合后设计，在 Tcl 控制台执行以下命令。只读取当前设计的属性，给输出文件取一个尚未使用的名字。

```tcl
source tools/export.tcl
pinledger_export my-ports.csv
```

切换到**另一份已人工核对、实现过的基准设计**，重新加载脚本后可以导出完整参考表。两者需要相同的逻辑端口名称。不要拿待检的 XDC 自己当作参考。

```tcl
source tools/export.tcl
pinledger_export known-board.csv full
```

在页面按顺序载入顶层 CSV、参考 CSV 和待检 XDC。参考表只需覆盖当前设计使用的端口。可以额外包含未用到的管脚。完整 CSV 包含 `port,dir,pin,io,period_ns,bank`，示例为 [Vivado 的实测导出](examples/vivado.csv)。也可以复制 [hx75.json](examples/hx75.json)，根据原理图填入自己的信号名、方向、封装脚、IOSTANDARD、可选的标签、Bank 编号和输入时钟周期。

**使用 Yosys**　也可以直接选择 `write_json` 导出的网表。多模块设计默认寻找唯一顶层标记，必要时手动填顶层名。无需手写 Verilog 解析器。示例 [ports.ys](examples/ports.ys) 可重建演示网表。

```sh
yosys -p "read_verilog -sv my_top.sv; hierarchy -check -top my_top; proc; write_json ports.json"
```

**没有参考表**　关闭「对照板卡」仅做结构检查。仍能找出端口拼错、总线越界、缺少管脚或电平标准、冲突绑定及重复覆盖。无法确认原理图上的目标位置或时钟频率。

## 命令行

Node.js 20+，无 npm 依赖。输出文件必须是新文件。

```sh
node cli.js --net examples/ports.json --board examples/hx75.json --xdc examples/known.xdc
node cli.js --net examples/top-only.csv --board examples/vivado.csv --xdc examples/broken.xdc --json findings.json --csv pins.csv
node cli.js --net examples/ports.json --board examples/hx75.json --xdc examples/known.xdc --draft review-only.xdc
```

第二条命令会报告 9 个诊断并返回 1。`--draft` 只按板卡参考表重新生成同名、同方向端口的**独立片段**。它不读取原约束中的值，不会自动覆盖源文件，也不包含工程属性、内部时钟或时序例外。即便原文件有错，也可以单独得到片段供人工审阅。确认板型、参考和方向后再合并。

| 退出码 | 含义 |
|---|---|
| 0 | 范围内无错误。默认允许提醒和明确标出的范围外命令 |
| 1 | 有错误，或开启 `--strict` 时有提醒 |
| 2 | 未解析的命令、输入错误、文件冲突，或开启 `--strict` 时有范围外命令 |

## 支持范围

- 依据 [Yosys JSON 导出](https://github.com/YosysHQ/yosys/blob/main/backends/json/json.cc) 的顶层端口、offset 和 upto 展开位号。仅支持简单标识符及一个十进制位索引。Yosys 可能将 `[0:0]` 与标量合并，此时改用 Vivado CSV 核对。
- 解析 [PACKAGE_PIN](https://docs.amd.com/r/2023.1-English/ug912-vivado-properties/PACKAGE_PIN)、IOSTANDARD、单属性或 `set_property -dict {...}`、简单 `create_clock -period ... -name ...`。目标支持 `[get_ports clk]`、`[get_ports {led[0]}]`、`[get_ports {led[*] tx}]`。支持反斜线续行、整行注释和 `; #` 尾注。
- 这是静态子集。脚本变量、循环、动态命令、复合查询、复杂通配符、LOC、DRIVE、差分对及其他属性不在当前解析范围。遇到不支持的语句标记 INCOMPLETE。部分工程设置、内部时钟、生成时钟和时序例外单独计数，不检查其内容。
- 上限为 4,096 个端口位、40,000 行 XDC 和 150,000 个展开后的属性。浏览器的定位列表最多显示前 500 条，CLI JSON 保留完整诊断。Bank 号来源于参考表中对应的物理脚。

## 开发与验证

```sh
node --test tests/engine.test.js
node tools/build.js
python -m pip install playwright
python -m playwright install chromium
python tests/web.py
```

另见 [Vivado 交叉验证和现有工程记录](docs/validation.md)。V0.1 测试使用 Node 24.14、Vivado 2019.2 和 Yosys 0.66+115。项目以 MIT 授权，Vivado、Yosys 及浏览器测试工具按其各自许可安装。
