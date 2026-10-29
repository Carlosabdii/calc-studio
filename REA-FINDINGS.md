# What REA found in Windows Calculator

Target: `Microsoft.WindowsCalculator_11.2607.0.0_arm64` (installed package on this PC).

## Commands run

```bash
rea inspect-desktop-application "C:/Program Files/WindowsApps/Microsoft.WindowsCalculator_11.2607.0.0_arm64__8wekyb3d8bbwe"
rea inspect-managed-members ".../CalculatorApp.ViewModel.winmd"
rea inspect-pe-imports ".../CalcViewModel.dll"   # also GraphingImpl.dll, CalculatorApp.dll
```

## Structure

- 10 native ARM64 PE images (machine 0xAA64): `CalculatorApp.exe` and `CalculatorApp.dll` (UI shell),
  `CalcViewModel.dll` (logic), `GraphingImpl.dll` and `GraphControl.dll` (graphing), plus WebView2 and TraceLogging.
- `CalculatorApp.ViewModel.winmd` declares 72 public types. These are the app's contract between UI and logic.

## Features recovered from the metadata

| Area | Evidence (type → members) |
|---|---|
| Modes | `ViewMode`: Standard, Scientific, Programmer, Date, Graphing, and 13 converters (Volume, Length, Weight, Temperature, Energy, Area, Speed, Time, Power, Data, Pressure, Angle, Currency) |
| Calculator | `StandardCalculatorViewModel`: DisplayValue, ExpressionTokens, IsInError, Hex/Dec/Octal/BinaryDisplayValue |
| Programmer | `NumberBase`: Hex/Dec/Oct/Bin; `BitLength`: Byte/Word/DWord/QWord; `IsBinaryBitFlippingEnabled` |
| History | `HistoryViewModel`: Items, ShowItem, DeleteItem, ClearCommand; `HistoryItemViewModel`: Expression, Result |
| Memory | `MemoryItemViewModel`: Value, Clear, MemoryAdd, MemorySubtract |
| Date | `DateCalculationEngine`: AddDuration, SubtractDuration, TryGetDateDifference; `DateUnit`: Year, Month, Week, Day |
| Graphing | `EquationViewModel`, `VariableViewModel` (Min, Max, Step, Value sliders), `GraphingSettingsViewModel` (XMin..YMax, trig units) |
| Converter | `UnitConverterViewModel`: Value1/Value2, Unit1/Unit2, SupplementaryResults ("also equals" list) |
| Clipboard | `CopyPasteManager`: per-mode max operand lengths, paste validation |

## Not examined

Function bodies (pseudocode) need a native engine (Ghidra, IDA, Hopper or Kuna), and none is installed.
Calc Studio reimplements the behaviour independently. It contains no code from Calculator.
