# Calc Studio

A desktop calculator for Windows with standard, scientific, programmer, date and graphing modes, plus 12 unit converters.

![Calc Studio icon](build/icon.png)

## Features

- **Standard and Scientific**: correct order of operations, live result preview, trig in DEG/RAD/GRAD, keyboard input, copy and paste
- **Programmer**: HEX/DEC/OCT/BIN side by side, QWORD/DWORD/WORD/BYTE word sizes, AND/OR/XOR/NOT and bit shifts, and a clickable bit grid
- **History and Memory**: saved between sessions
- **Date calculation**: the difference between two dates, or adding or subtracting years, months and days
- **Graphing**: up to 6 equations, variable sliders, pan and zoom, hover to read values
- **Converters**: volume, length, weight, temperature, energy, area, speed, time, power, data, pressure, angle

## Run from source

Requires Node.js 22 or later.

```bash
npm install
npm start
```

## Build the Windows installer

```bash
npm run dist
```

This writes `dist/CalcStudio-Setup-<version>.exe`, one installer for both x64 and ARM64. It installs per user without admin rights and adds desktop and Start Menu shortcuts.
The installer is unsigned, so Windows SmartScreen shows a warning on first run.

## How it was designed

The feature set was mapped by inspecting the Windows Calculator package with [REA](https://github.com/morluto/rea). The notes are in [REA-FINDINGS.md](REA-FINDINGS.md). Calc Studio is an independent implementation and contains no code from Calculator.
