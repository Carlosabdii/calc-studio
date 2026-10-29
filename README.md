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

### Calculate Hub

Payer, tariff and planning maths in AED. These modes are styled with the Calculate Hub design system: teal theme, IBM Plex type, and every result shown with its formula.

- **Single value**: 29 calculators in Percent, Money (VAT, discount, margin, compound growth, loan), Dates (working days, notice and filing deadlines), RCM (tariff revision, escalation, DRG price, per diem, patient share, scenario compare, denial rate, net collection rate, days in A/R), Plan and Tools. Star any calculator to add it to Favourites.
- **Bulk file**: apply an uplift, VAT, multiplier or rounding to every row of a CSV, preview the result and export it.
- **Compare**: match two tariff versions by code and flag each line as Increase, Decrease, Unchanged, Missing or New, with the weighted change. Exports to CSV.
- **Payer**: a contract register with notice deadlines and status (Active, Act in Nd, Notice date passed, Expired), plus a price check for net price and payment due date.
- **Budget**: budget against actual for each line, with variance, usage bars, status and a next-year projection.
- **Compress**: shrink images and bundle files into one ZIP for portal uploads, entirely offline.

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
